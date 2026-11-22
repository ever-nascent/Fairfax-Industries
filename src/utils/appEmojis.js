// The bot's own emojis. Every picture in assets/emojis/<name>.png is uploaded as an application emoji, which the bot
// can show in any server. Server emojis only showed where the bot shares the server. Run by src/index.js before the
// bot logs in: a missing one is uploaded, and one whose file changed is replaced. The sha1 of each uploaded file is
// kept in data/appEmojis.json. Emojis left in the app with no file are kept. Never fatal: lookups fall back to the
// server's emojis through emojiNamed in guild.js.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');

const FOLDER = path.join(__dirname, '..', '..', 'assets', 'emojis');
const UPLOADED_HASHES_FILE = path.join(DATA_DIR, 'appEmojis.json');
const appEmojisByName = new Map(); // name -> { id, name, animated, toString(), imageURL() }

// An app emoji as Discord sends it, made to print and link like a discord.js emoji.
const asEmoji = ({ id, name, animated }) => ({
  id, name, animated: !!animated,
  toString: () => `<${animated ? 'a' : ''}:${name}:${id}>`,
  imageURL: () => `https://cdn.discordapp.com/emojis/${id}.${animated ? 'gif' : 'png'}`,
});

// A response's JSON body, or an empty object when it has none.
const readJsonBody = (response) => response.json().catch(() => ({}));

// Calls Discord's REST API as the bot and returns the JSON answer, or null for an empty 204 answer.
// Waits and tries again when rate limited. Throws on any other error, and when Discord takes over 30 seconds.
async function callDiscordApi(method, route, body) {
  for (;;) {
    const response = await fetch(`https://discord.com/api/v10${route}`, {
      method,
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bot ${process.env.DISCORD_TOKEN}`,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
    if (response.status === 429) {
      const retryDelayMs = ((await readJsonBody(response)).retry_after ?? 1) * 1000;
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      continue;
    }
    if (!response.ok) {
      const errorMessage = (await readJsonBody(response)).message ?? response.statusText;
      throw new Error(`Discord answered ${response.status} (${errorMessage})`);
    }
    return response.status === 204 ? null : response.json();
  }
}

// The sha1 of each emoji file as last uploaded, by emoji name.
function readUploadedHashes() {
  try {
    return JSON.parse(fs.readFileSync(UPLOADED_HASHES_FILE, 'utf8'));
  } catch {
    return {}; // first run
  }
}

function saveUploadedHashes(uploadedHashes) {
  fs.mkdirSync(path.dirname(UPLOADED_HASHES_FILE), { recursive: true });
  fs.writeFileSync(UPLOADED_HASHES_FILE, JSON.stringify(uploadedHashes));
}

// The emojis the app has on Discord right now, by name.
async function fetchLiveEmojis(appId) {
  const { items } = await callDiscordApi('GET', `/applications/${appId}/emojis`);
  return new Map(items.map((emoji) => [emoji.name, emoji]));
}

// Uploads one emoji file unless the app already has it with the same picture, and replaces one whose file changed.
// Keeps liveEmojis and uploadedHashes in step and adds the name to report.uploaded or report.replaced.
// A failed upload is logged, never thrown.
async function syncEmojiFile(appId, fileName, liveEmojis, uploadedHashes, report) {
  const name = fileName.slice(0, -4);
  const pngBytes = fs.readFileSync(path.join(FOLDER, fileName));
  const sha1 = crypto.createHash('sha1').update(pngBytes).digest('hex');
  const existingEmoji = liveEmojis.get(name);
  // An emoji with no record is taken as this file.
  if (existingEmoji && (uploadedHashes[name] ?? sha1) === sha1) {
    uploadedHashes[name] = sha1;
    return;
  }
  try {
    // Names are unique, so the old one goes first.
    if (existingEmoji) await callDiscordApi('DELETE', `/applications/${appId}/emojis/${existingEmoji.id}`);
    const image = `data:image/png;base64,${pngBytes.toString('base64')}`;
    liveEmojis.set(name, await callDiscordApi('POST', `/applications/${appId}/emojis`, { name, image }));
    uploadedHashes[name] = sha1;
    (existingEmoji ? report.replaced : report.uploaded).push(name);
  } catch (error) {
    if (existingEmoji) liveEmojis.delete(name);
    console.error(`[emojis] :${name}: failed:`, error.message);
  }
}

// Brings the app's emojis in line with assets/emojis, one file at a time, then fills the lookup appEmoji reads.
// Saves each uploaded file's sha1 to data/appEmojis.json. Throws when Discord can't give the app or its emoji list.
async function syncAppEmojis() {
  const appId = (await callDiscordApi('GET', '/applications/@me')).id;
  const liveEmojis = await fetchLiveEmojis(appId);
  const uploadedHashes = readUploadedHashes();
  const report = { uploaded: [], replaced: [] };
  const pngFiles = fs.readdirSync(FOLDER).filter((fileName) => fileName.endsWith('.png'));
  for (const fileName of pngFiles) await syncEmojiFile(appId, fileName, liveEmojis, uploadedHashes, report);
  saveUploadedHashes(uploadedHashes);
  appEmojisByName.clear();
  for (const emoji of liveEmojis.values()) appEmojisByName.set(emoji.name, asEmoji(emoji));
  if (report.uploaded.length) console.log(`[emojis] Uploaded ${report.uploaded.length}: ${report.uploaded.join(', ')}`);
  if (report.replaced.length) console.log(`[emojis] Replaced ${report.replaced.length}: ${report.replaced.join(', ')}`);
  console.log(`[emojis] ${appEmojisByName.size} app emojis ready`);
}

// The app emoji called `name`, or undefined before the sync has run or when the app has none by that name.
const appEmoji = (name) => appEmojisByName.get(name);
// Fills the lookup without Discord (tests and the smoke tools: full-length emoji text when checking Discord's limits).

module.exports = { syncAppEmojis, appEmoji, asEmoji, FOLDER };
