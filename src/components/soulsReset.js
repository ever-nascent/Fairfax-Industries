// The Reset Everyone / Cancel buttons under /souls reset-all.
// The rules: utils/economy/soulsReset.js. Only the staff member who ran it can press them.
const path = require('node:path');
const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const { RESET_ID, saveCopy } = require('../utils/economy/soulsReset');
const { resetAllSouls } = require('../utils/economy/xp');
const { replyEmbed } = require('../utils/embeds');
const { fmt, boldSouls } = require('../utils/format');
const audit = require('../utils/audit/auditLog');

// Redraws the question as just `text`, with the buttons gone.
const replaceQuestionWith = (interaction, text) =>
  interaction.update({ embeds: [replyEmbed(text)], components: [] });

// The audit log entry for a reset: who ran it, how many members and Souls it took, and where the
// copy was saved.
function buildResetAuditEntry(staffUser, memberCount, soulsTaken, copyPath) {
  return audit.entryEmbed({
    color: audit.COLOR.edit,
    title: 'Staff Edit: Souls Reset for Everyone',
    fields: [
      { name: 'Staff', value: audit.who(staffUser), inline: true },
      { name: 'Members', value: fmt(memberCount), inline: true },
      { name: 'Souls Taken', value: fmt(soulsTaken), inline: true },
      { name: 'Copy Saved As', value: `\`${copyPath}\`` },
    ],
  });
}

// Reset Everyone saves a copy of the souls files, sets every member's Souls to 0 and logs it.
// Cancel changes nothing. Needs Manage Server.
async function answerResetButton(interaction) {
  const [, runnerId, choice] = interaction.customId.split(':');
  if (runnerId !== interaction.user.id) {
    return interaction.reply({ content: 'That is not your reset.', flags: MessageFlags.Ephemeral });
  }
  if (choice !== 'yes') return replaceQuestionWith(interaction, 'Cancelled. Nobody lost anything.');
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    return replaceQuestionWith(interaction, 'You need Manage Server for that.');
  }
  // answers at once; the reset can take a while
  await replaceQuestionWith(interaction, 'Resetting...');
  // the folder's name only, never where the bot's files are
  const copyPath = `resetBackups/${path.basename(saveCopy())}`;
  const { members: memberCount, souls: soulsTaken } = await resetAllSouls();
  const auditEntry = buildResetAuditEntry(interaction.user, memberCount, soulsTaken, copyPath);
  await audit.log(interaction.guild, 'staff-edit', auditEntry, { userIds: [interaction.user.id] });
  return interaction.editReply({
    embeds: [replyEmbed(`Done. **${fmt(memberCount)} members** are at 0, ${boldSouls(soulsTaken)} gone. A copy is in \`${copyPath}\`.`)],
  });
}

module.exports = [
  {
    name: 'soulsReset',
    label: 'Reset everyone button',
    matches: (interaction) =>
      interaction.isButton() && interaction.customId.startsWith(`${RESET_ID}:`),
    execute: answerResetButton,
  },
];
