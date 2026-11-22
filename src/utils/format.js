// How numbers and souls are written in messages.

// A number with thousands separators: 1600 -> "1,600".
const fmt = (number) => number.toLocaleString('en-US');

// The server's :souls: emoji (xp.js looks it up by name on startup), put in front of every soul count.
let soulsEmoji = '';
const setSoulsEmoji = (emoji) => (soulsEmoji = emoji);
const soulsIcon = () => (soulsEmoji ? `${soulsEmoji} ` : ''); // with a trailing space

// The server's :rejuv: emoji (xp.js looks it up on startup), put in front of every "Rejuv" members read.
let rejuvEmoji = '';
const setRejuvEmoji = (emoji) => (rejuvEmoji = emoji);
const rejuvIcon = () => (rejuvEmoji ? `${rejuvEmoji} ` : ''); // with a trailing space

// ":souls: 1,600 souls" and ":souls: **1,600 souls**".
const soulsText = (souls) => `${soulsIcon()}${fmt(souls)} Souls`;
const boldSouls = (souls) => `${soulsIcon()}**${fmt(souls)} Souls**`;

// Shared display casing for short UI lines, including Hero Farming's Battle Log.
const SMALL_WORDS = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'at', 'for', 'on', 'by', 'per', 'vs']);
// A custom emoji like <:souls:123>, or a word.
const EMOJI_OR_WORD = /<a?:\w+:\d+>|(?<![\dA-Za-z'])[A-Za-z][A-Za-z']*/g;
const keepsItsCase = (word, position) => word[0] === '<' || (position > 0 && SMALL_WORDS.has(word));
const capitalize = (word) => word[0].toUpperCase() + word.slice(1);
// `text` with each word capitalized. Emojis and small words after the first are left as they are.
const titleCase = (text) => text.replace(
  EMOJI_OR_WORD,
  (word, position) => (keepsItsCase(word, position) ? word : capitalize(word)),
);

module.exports = { fmt, setSoulsEmoji, soulsIcon, soulsText, boldSouls, setRejuvEmoji, rejuvIcon, titleCase };
