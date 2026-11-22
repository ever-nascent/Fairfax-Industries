// Message memory for the audit log: the last 7 days of messages saved in data/, with their text,
// mentions and copies of their images and GIFs, so deleted and edited messages can still be shown
// after a restart. Our own bot's messages are only marked, so its deletes can be skipped.
const fs = require('node:fs');
const path = require('node:path');
const { DATA_DIR } = require('../../storage/jsonAdapter');

const MESSAGES_FILE = path.join(DATA_DIR, 'auditMessages.json');
const COPIES_DIR = path.join(DATA_DIR, 'auditFiles');
const KEEP_MS = 7 * 24 * 60 * 60_000;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // the bot's upload limit

let savedMessages = null; // message id → saved message, read from disk on first use
let hasUnsavedChanges = false;

// Every saved message by id. The first call reads the file
// and starts saving it every 30 s and on exit.
function allSavedMessages() {
  if (savedMessages) return savedMessages;
  try {
    savedMessages = JSON.parse(fs.readFileSync(MESSAGES_FILE, 'utf8'));
  } catch {
    savedMessages = {}; // no file yet, or it can't be read: start fresh, it's only a cache
  }
  setInterval(save, 30_000).unref();
  process.on('exit', save);
  return savedMessages;
}

// Where a saved image copy is on disk.
const copyPath = (file) => path.join(COPIES_DIR, file.copy);

// Deletes a saved message's image copies from disk.
function deleteCopies(saved) {
  for (const file of saved?.files ?? []) if (file.copy) fs.rmSync(copyPath(file), { force: true });
}

// Drops messages older than 7 days, then writes the file if anything changed.
// rewrites the whole file every 30 s; fine for a community server, a database if it ever gets huge.
function save() {
  if (!savedMessages) return;
  const cutoff = Date.now() - KEEP_MS;
  for (const [messageId, saved] of Object.entries(savedMessages)) {
    if (saved.at >= cutoff) continue;
    deleteCopies(saved);
    delete savedMessages[messageId];
    hasUnsavedChanges = true;
  }
  if (!hasUnsavedChanges) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  // temp file + rename, like the main store: a crash mid-write can't leave half a file,
  // which would wipe the memory
  fs.writeFileSync(`${MESSAGES_FILE}.tmp`, JSON.stringify(savedMessages));
  fs.renameSync(`${MESSAGES_FILE}.tmp`, MESSAGES_FILE);
  hasUnsavedChanges = false;
}

// Who a message pings, minus its author, for the ghost ping flag. null when it pings no one.
function mentionsOf(message) {
  const users = [...message.mentions.users.keys()].filter((id) => id !== message.author.id);
  const roles = [...message.mentions.roles.keys()];
  const everyone = message.mentions.everyone;
  return users.length || roles.length || everyone ? { users, roles, everyone } : null;
}

// What the log shows about an attachment. Never its link: that dies with the message.
const fileInfo = (attachment) => ({
  id: attachment.id,
  name: attachment.name,
  size: attachment.size,
  type: attachment.contentType,
  width: attachment.width,
  height: attachment.height,
  seconds: attachment.duration,
  spoiler: attachment.spoiler,
  alt: attachment.description,
});

// Downloads one image or GIF attachment into COPIES_DIR and notes the copy on its saved entry.
// Anything that isn't an image, is over the upload limit or fails to download is skipped.
async function copyImage(message, entry, attachment, attachmentIndex) {
  if (!attachment.contentType?.startsWith('image/') || attachment.size > MAX_IMAGE_BYTES) return;
  const response = await fetch(attachment.url, { signal: AbortSignal.timeout(20_000) })
    .catch(() => null);
  if (!response?.ok) return;
  const copyName = `${message.id}-${attachmentIndex}${path.extname(attachment.name) || '.png'}`;
  const copyFilePath = path.join(COPIES_DIR, copyName);
  fs.mkdirSync(COPIES_DIR, { recursive: true });
  // a timeout can also hit while the body downloads
  const imageBytes = await response.arrayBuffer().catch(() => null);
  if (!imageBytes) return;
  fs.writeFileSync(copyFilePath, Buffer.from(imageBytes));
  // Deleted while downloading: its log entry has gone out already, so the copy isn't needed.
  if (allSavedMessages()[message.id] !== entry) {
    fs.rmSync(copyFilePath, { force: true });
    return;
  }
  entry.files[attachmentIndex].copy = copyName;
  hasUnsavedChanges = true;
}

// Saves a new message so its edit or delete can be logged, then copies its images one at a time.
// Our own bot's messages are only marked.
async function remember(message) {
  const messagesById = allSavedMessages();
  if (message.author.id === message.client.user.id) {
    messagesById[message.id] = { own: true, at: message.createdTimestamp };
    hasUnsavedChanges = true;
    return;
  }
  const entry = {
    author: message.author.id,
    username: message.author.username,
    channel: message.channelId,
    at: message.createdTimestamp,
    content: message.content,
    mentions: mentionsOf(message),
    files: message.attachments.map(fileInfo),
    stickers: message.stickers.map((sticker) => sticker.name),
  };
  messagesById[message.id] = entry;
  hasUnsavedChanges = true;

  // Copy images and GIFs now: Discord removes the file once the message is deleted.
  const attachments = [...message.attachments.values()];
  for (const [attachmentIndex, attachment] of attachments.entries()) {
    await copyImage(message, entry, attachment, attachmentIndex);
  }
}

// The saved message with this id, or null if none is saved.
const get = (id) => allSavedMessages()[id] ?? null;

// Keeps the saved text and mentions in step with an edit.
function update(message) {
  const saved = get(message.id);
  if (!saved || saved.own) return;
  saved.content = message.content;
  saved.mentions = mentionsOf(message);
  hasUnsavedChanges = true;
}

// Removes a deleted message and returns what was saved. Call `deleteCopies` once its images are posted.
function take(id) {
  const saved = get(id);
  if (saved) {
    delete savedMessages[id];
    hasUnsavedChanges = true;
  }
  return saved;
}

module.exports = { remember, get, update, take, deleteCopies, copyPath, mentionsOf, fileInfo, save };
