// A page for checking Abrams' Interrogation answers: pick a hero, page through the questions, press Yes or No.
// Every press is saved into the hero's line in src/utils/games/abramsCase.js at once.
// Run: node tools/abrams-answers.js, then open http://localhost:4747. Ctrl+C stops it.
// Keys on the page: Y and N answer and move on, the arrow keys page without answering.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const CASE_FILE = path.join(__dirname, '..', 'src', 'utils', 'games', 'abramsCase.js');
const PORT = 4747;

// The questions and every hero's answers as the file has them right now.
function loadCase() {
  delete require.cache[require.resolve(CASE_FILE)];
  const { QUESTIONS, ANSWERS } = require(CASE_FILE);
  return { questions: QUESTIONS.map(({ text, group }) => ({ text, group })), answers: ANSWERS };
}

// Saves one answer: rewrites the hero's line in abramsCase.js with that letter changed.
// Returns the hero's new answer string, or null when the hero or question does not exist.
function saveAnswer(hero, questionIndex, isYes) {
  const { questions, answers } = loadCase();
  const current = answers[hero];
  if (!current || !(questionIndex in questions)) return null;
  const updated = `${current.slice(0, questionIndex)}${isYes ? 'Y' : 'N'}${current.slice(questionIndex + 1)}`;
  const source = fs.readFileSync(CASE_FILE, 'utf8');
  const heroLine = `'${hero}': '${current}'`;
  if (!source.includes(heroLine)) return null;
  fs.writeFileSync(CASE_FILE, source.replace(heroLine, `'${hero}': '${updated}'`));
  return updated;
}

const PAGE = `<!doctype html>
<meta charset="utf-8">
<title>Abrams Answers</title>
<style>
  body { font: 18px system-ui; background: #15171c; color: #eee; max-width: 640px; margin: 40px auto; padding: 0 16px; }
  select, button { font: inherit; padding: 10px 16px; border-radius: 6px; border: 0; cursor: pointer; }
  #group { color: #9aa; margin-top: 28px; }
  #question { font-size: 26px; margin: 8px 0 24px; min-height: 70px; }
  .row { display: flex; gap: 12px; margin-bottom: 12px; }
  .row button { flex: 1; font-size: 22px; padding: 18px; color: #fff; }
  #yes { background: #248046; } #no { background: #da373c; } .page { background: #333; color: #eee; }
  .picked { outline: 4px solid #fff; }
  #count { color: #9aa; text-align: center; }
</style>
<select id="hero"></select>
<div id="group"></div>
<div id="question"></div>
<div class="row"><button id="yes">Yes (Y)</button><button id="no">No (N)</button></div>
<div class="row"><button class="page" id="back">Back</button><button class="page" id="next">Next</button></div>
<div id="count"></div>
<script>
  let questions = [], answers = {}, position = 0;
  const $ = (id) => document.getElementById(id);
  const hero = () => $('hero').value;
  const savedAnswer = () => answers[hero()][position];

  function draw() {
    const question = questions[position];
    $('group').textContent = question.group;
    $('question').innerHTML = question.text.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    $('yes').classList.toggle('picked', savedAnswer() === 'Y');
    $('no').classList.toggle('picked', savedAnswer() === 'N');
    $('count').textContent = hero() + ': question ' + (position + 1) + ' of ' + questions.length;
  }
  const goTo = (index) => { position = Math.min(Math.max(index, 0), questions.length - 1); draw(); };
  async function answer(isYes) {
    const response = await fetch('/answer', { method: 'POST', body: JSON.stringify({ hero: hero(), position, isYes }) });
    answers[hero()] = (await response.json()).answers;
    goTo(position + 1);
  }
  async function start() {
    ({ questions, answers } = await (await fetch('/data')).json());
    $('hero').innerHTML = Object.keys(answers).map((name) => '<option>' + name + '</option>').join('');
    goTo(0);
  }
  $('hero').onchange = () => goTo(0);
  $('yes').onclick = () => answer(true);
  $('no').onclick = () => answer(false);
  $('back').onclick = () => goTo(position - 1);
  $('next').onclick = () => goTo(position + 1);
  addEventListener('keydown', (event) => {
    if (event.target === $('hero')) return;
    if (event.key === 'y') answer(true);
    if (event.key === 'n') answer(false);
    if (event.key === 'ArrowLeft') goTo(position - 1);
    if (event.key === 'ArrowRight') goTo(position + 1);
  });
  start();
</script>`;

const sendJson = (response, body) => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));

function readBody(request) {
  return new Promise((resolve) => {
    let text = '';
    request.on('data', (chunk) => { text += chunk; });
    request.on('end', () => resolve(JSON.parse(text)));
  });
}

const server = http.createServer(async (request, response) => {
  if (request.method === 'GET' && request.url === '/data') return sendJson(response, loadCase());
  if (request.method === 'POST' && request.url === '/answer') {
    const { hero, position, isYes } = await readBody(request);
    const answers = saveAnswer(hero, position, isYes);
    return answers ? sendJson(response, { answers }) : response.writeHead(400).end();
  }
  return response.writeHead(200, { 'Content-Type': 'text/html' }).end(PAGE);
});

server.listen(PORT, '127.0.0.1', () => console.log(`Abrams answers: http://localhost:${PORT}`));
