// /souls reset-all: every member's server balance to 0. Staff only, with a Confirm button.
// Hero Farming's hero souls are separate and stay.
// The prompt is built here; the buttons are components/soulsReset.js.
// A copy of xp.json and the ledger is saved first in data/resetBackups/<time>/.
const fs = require('node:fs');
const path = require('node:path');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { DATA_DIR, flushPending } = require('../../storage/jsonAdapter');
const { replyEmbed } = require('../embeds');
const { fmt, boldSouls } = require('../format');
const { totalSouls } = require('./xp');

const RESET_ID = 'soulsreset';

// The private reply to /souls reset-all: how many members and souls it would reset, with
// Reset Everyone and Cancel buttons that only the staff member who ran it can press.
// Says so when nobody has souls.
async function prompt(interaction) {
  const { members, souls } = await totalSouls();
  if (!members) {
    return { embeds: [replyEmbed('Nobody has any souls to reset.')], flags: MessageFlags.Ephemeral };
  }
  const confirmRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${RESET_ID}:${interaction.user.id}:yes`)
      .setLabel('Reset Everyone')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`${RESET_ID}:${interaction.user.id}:no`)
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Secondary),
  );
  const warningText = `This sets the server balance of **${fmt(members)} members**, ${boldSouls(souls)} in all, to 0. Hero Farming hero souls stay.`;
  return { embeds: [replyEmbed(warningText)], components: [confirmRow], flags: MessageFlags.Ephemeral };
}

// Copies the souls files to data/resetBackups/<time>/, so a mistake can be put back by hand.
// Writes every pending store change to disk first. Returns the folder's path.
function saveCopy(now = new Date()) {
  flushPending(); // chat XP is held in memory for a few seconds
  const backupDir = path.join(DATA_DIR, 'resetBackups', now.toISOString().replace(/[:.]/g, '-'));
  fs.mkdirSync(backupDir, { recursive: true });
  for (const fileName of ['xp.json', 'soulsLedger.jsonl']) {
    const sourcePath = path.join(DATA_DIR, fileName);
    if (fs.existsSync(sourcePath)) fs.copyFileSync(sourcePath, path.join(backupDir, fileName));
  }
  return backupDir;
}

module.exports = { RESET_ID, prompt, saveCopy };
