// The bracket as a picture, for /tournament bracket and the practice tournament. Single and Double Elimination only:
// Round Robin is a table, and the embed already shows it as one.
// Columns are rounds. A match sits level with the matches that feed it, so the lines read like a printed bracket.
// Byes keep their place but are not drawn, so the team that skipped round 1 simply appears in round 2.
const { createCanvas } = require('@napi-rs/canvas');
const { jpeg } = require('../art'); // also registers the Radiance + Retail fonts
const { fit, TEXT_FONT } = require('../economy/rankCard');
const B = require('./bracket');

const BOX_W = 250;
const ROW_H = 30;
const BOX_H = ROW_H * 2;
const GAP_X = 56; // between columns
const GAP_Y = 22; // between the first round's matches
const PAD = 36;
const HEAD = 44; // a round's name above its column
const LABEL = 46; // "Upper Bracket" / "Lower Bracket" above a section
const C = {
  bg: '#131a18',
  box: '#1d2623',
  seed: '#0f1513',
  line: '#3c4a45',
  text: '#fcf0da',
  muted: '#8fa39b',
  dim: '#55645e',
  win: '#6aa98a',
  title: '#fcf0da',
};

// Positions every drawn match of one section (the R/W side, or L). Returns { cols: [[id]], y: { id: centre } }.
function layout(bracket, ids, now) {
  const rounds = Math.max(...ids.map((id) => bracket.matches[id].round));
  const cols = Array.from({ length: rounds }, (_, r) => ids.filter((id) => bracket.matches[id].round === r + 1));
  const inSection = new Set(ids);
  const y = {};
  let slot = 0;
  for (const col of cols) {
    for (const id of col) {
      const m = bracket.matches[id];
      const from = [m.a, m.b].map((s) => s.win).filter((src) => inSection.has(src) && y[src] !== undefined);
      y[id] = from.length ? from.reduce((sum, src) => sum + y[src], 0) / from.length : (slot++ + 0.5) * (BOX_H + GAP_Y);
    }
  }
  const drawn = (id) => now[id].state !== 'bye';
  return { cols, y, drawn, height: Math.max(...Object.values(y)) + BOX_H / 2 + GAP_Y / 2 };
}

// One team's row in a match box.
function teamRow(g, x, y, { seed, name, score, state }) {
  g.fillStyle = C.seed;
  g.fillRect(x, y, 30, ROW_H);
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.font = '15px Retail';
  g.fillStyle = C.muted;
  if (seed) g.fillText(String(seed), x + 15, y + ROW_H / 2 + 1);
  g.textAlign = 'left';
  g.font = `16px ${TEXT_FONT}`;
  g.fillStyle = { won: C.text, lost: C.dim, open: C.text, unknown: C.dim }[state];
  g.fillText(fit(g, name, BOX_W - 30 - 16 - 34), x + 40, y + ROW_H / 2 + 1);
  if (score !== null) {
    g.textAlign = 'right';
    g.font = '17px Retail';
    g.fillStyle = state === 'won' ? C.win : C.dim;
    g.fillText(String(score), x + BOX_W - 10, y + ROW_H / 2 + 1);
  }
  if (state === 'won') {
    g.fillStyle = C.win;
    g.fillRect(x + BOX_W - 3, y, 3, ROW_H);
  }
}

function matchBox(g, t, x, cy, id, now, seedOf) {
  const m = t.bracket.matches[id];
  const r = now[id];
  const top = cy - BOX_H / 2;
  g.font = `12px ${TEXT_FONT}`; // the game font has no dash, and the code is what /tournament result asks for
  g.textAlign = 'left';
  g.textBaseline = 'bottom';
  g.fillStyle = C.dim;
  g.fillText(id, x, top - 3);
  g.fillStyle = C.box;
  g.fillRect(x, top, BOX_W, BOX_H);
  const score = r.state === 'done' && m.score ? (side) => (side === r.winner ? m.score[0] : m.score[1]) : () => null;
  [r.a, r.b].forEach((side, i) => {
    const state = side === undefined ? 'unknown' : r.state === 'done' ? (side === r.winner ? 'won' : 'lost') : 'open';
    const name = side === undefined ? 'To Be Decided' : t.teams[side]?.name ?? 'Unknown Team';
    teamRow(g, x, top + i * ROW_H, { seed: side ? seedOf(side) : null, name, score: score(side), state });
  });
  g.fillStyle = C.bg;
  g.fillRect(x, top + ROW_H - 0.5, BOX_W, 1); // the split between the two rows
}

// `t`: the tournament (name, teams, bracket). Returns a JPEG buffer, or null for Round Robin or no bracket.
function renderBracket(t) {
  const bracket = t.bracket;
  if (!bracket || bracket.format === 'robin') return null;
  const now = B.resolve(bracket);
  const seedOf = (team) => bracket.seeds.indexOf(team) + 1;
  const upper = bracket.order.filter((id) => bracket.matches[id].bracket !== 'L' && bracket.matches[id].bracket !== 'GF');
  const sections = [{ label: bracket.format === 'double' ? 'Upper Bracket' : null, ids: upper }];
  const lower = bracket.order.filter((id) => bracket.matches[id].bracket === 'L');
  if (lower.length) sections.push({ label: 'Lower Bracket', ids: lower });
  for (const s of sections) Object.assign(s, layout(bracket, s.ids, now));
  const gf = bracket.matches.GF;

  const colW = BOX_W + GAP_X;
  const widest = Math.max(...sections.map((s) => s.cols.length)) + (gf ? 1 : 0);
  const title = 64;
  let top = PAD + title;
  for (const s of sections) {
    s.top = top + (s.label ? LABEL : 0) + HEAD;
    top = s.top + s.height + 16;
  }
  const W = PAD * 2 + widest * colW - GAP_X;
  const H = top + PAD - 16;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext('2d');
  g.fillStyle = C.bg;
  g.fillRect(0, 0, W, H);

  g.textBaseline = 'top';
  g.textAlign = 'left';
  g.font = `34px Retail, ${TEXT_FONT}`;
  g.fillStyle = C.title;
  g.fillText(fit(g, t.name, W - PAD * 2), PAD, PAD);

  for (const s of sections) {
    if (s.label) {
      g.textBaseline = 'top';
      g.textAlign = 'left';
      g.font = '22px Retail';
      g.fillStyle = C.win;
      g.fillText(s.label, PAD, s.top - HEAD - LABEL + 8);
    }
    s.cols.forEach((col, c) => {
      const x = PAD + c * colW;
      g.textBaseline = 'top';
      g.textAlign = 'left';
      g.font = '16px Retail';
      g.fillStyle = C.muted;
      g.fillText(B.roundName(bracket, bracket.matches[col[0]]), x, s.top - HEAD + 4);
      for (const id of col) {
        if (!s.drawn(id)) continue;
        // Lines back to the matches that feed this one.
        const m = bracket.matches[id];
        g.strokeStyle = C.line;
        g.lineWidth = 2;
        for (const src of [m.a.win, m.b.win]) {
          if (s.y[src] === undefined || !s.drawn(src)) continue;
          const [x0, y0, y1] = [x - GAP_X, s.top + s.y[src], s.top + s.y[id]];
          g.beginPath();
          g.moveTo(x0, y0);
          g.lineTo(x0 + GAP_X / 2, y0);
          g.lineTo(x0 + GAP_X / 2, y1);
          g.lineTo(x, y1);
          g.stroke();
        }
        matchBox(g, t, x, s.top + s.y[id], id, now, seedOf);
      }
    });
  }

  if (gf) {
    const x = PAD + (widest - 1) * colW;
    const up = sections[0];
    const low = sections[1];
    const ends = [[up, gf.a.win], [low, gf.b.win]].filter(([s, src]) => s && s.y[src] !== undefined);
    const ys = ends.map(([s, src]) => s.top + s.y[src]);
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    g.textBaseline = 'top';
    g.textAlign = 'left';
    g.font = '16px Retail';
    g.fillStyle = C.muted;
    g.fillText('Grand Final', x, cy - BOX_H / 2 - 40);
    g.strokeStyle = C.line;
    g.lineWidth = 2;
    for (const [s, src] of ends) {
      const sx = PAD + (s.cols.length) * colW - GAP_X;
      const sy = s.top + s.y[src];
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(x - GAP_X / 2, sy);
      g.lineTo(x - GAP_X / 2, cy);
      g.lineTo(x, cy);
      g.stroke();
    }
    matchBox(g, t, x, cy, 'GF', now, seedOf);
  }
  return jpeg(canvas);
}

module.exports = { renderBracket };
