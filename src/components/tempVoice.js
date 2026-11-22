// TempVoice panel dropdown, buttons, pickers and pop-ups.
// Custom ids: tv:menu, tv:<action>[:pick|modal], tv:admit|deny:<room>:<user>.
// What each action does: `act` in utils/server/tempVoice.js.
const {
  ActionRowBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
} = require('discord.js');
const { privateReply, replyEmbed } = require('../utils/embeds');
const tempVoice = require('../utils/server/tempVoice');

// Panel buttons that open a member picker, that open a pop-up to type in, and that run at once.
const USER_ACTIONS = ['trust', 'untrust', 'invite', 'block', 'unblock', 'kick', 'transfer'];
const TYPED_ACTIONS = ['name', 'limit', 'bitrate'];
const INSTANT_ACTIONS = ['lock', 'hide', 'waiting', 'thread', 'nsfw', 'claim', 'delete'];

const embedReply = (text) => ({ embeds: [replyEmbed(text)] });

// A waiting-room Admit / Deny button. The request message goes once the member is let in or
// turned away.
async function answerWaitingRoom(interaction, action) {
  const [, , roomId, waitingUserId] = interaction.customId.split(':');
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const isLetIn = action === 'admit';
  const answerText = await tempVoice.answerWaiting(interaction, roomId, waitingUserId, isLetIn);
  if (answerText.startsWith('Let in') || answerText.startsWith('Turned away')) {
    await interaction.message.delete().catch(() => null);
  }
  return interaction.editReply(embedReply(answerText));
}

// The panel's dropdown: that group's buttons, privately. Re-sending the panel clears the pick, so
// the same group can be picked again.
async function showGroupButtons(interaction) {
  const group = interaction.values[0];
  await interaction.reply({
    ...embedReply(`**${tempVoice.GROUPS[group].label}**`),
    components: [tempVoice.groupRow(group)],
    flags: MessageFlags.Ephemeral,
  });
  return interaction.message.edit(tempVoice.panelView()).catch(() => null);
}

// A pop-up's typed text as `act` takes it: the name as typed, the bitrate from kbps to bps, and the
// limit as a number.
function toActInput(action, typedText) {
  if (action === 'name') return typedText;
  if (action === 'bitrate') return Number(typedText) * 1000;
  return Number(typedText);
}

// A pop-up answered: applies the typed name, limit or bitrate.
async function applyTypedValue(interaction, member, action) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const typedText = interaction.fields.getTextInputValue('value').trim();
  const replyText = await tempVoice.act(member, action, toActInput(action, typedText));
  return interaction.editReply(embedReply(replyText));
}

// A picker answered: applies the picked region or members, then takes the picker away.
async function applyPicks(interaction, member, action) {
  await interaction.deferUpdate();
  const pickedInput = action === 'region' ? interaction.values[0] : [...interaction.users.keys()];
  const replyText = await tempVoice.act(member, action, pickedInput);
  return interaction.editReply({ ...embedReply(replyText), components: [] });
}

// The member picker for a user action. Transfer picks one member, the others up to 10.
const buildMemberPicker = (action) => new UserSelectMenuBuilder()
  .setCustomId(`tv:${action}:pick`)
  .setPlaceholder('Pick Members')
  .setMinValues(1)
  .setMaxValues(action === 'transfer' ? 1 : 10);

const buildRegionPicker = () => new StringSelectMenuBuilder()
  .setCustomId('tv:region:pick')
  .setPlaceholder('Pick a Region')
  .addOptions(tempVoice.regionChoices().map(({ name, value }) => ({ label: name, value })));

// Replies privately with `text` and the picker under it.
const offerPicker = (interaction, picker, text) => interaction.reply({
  ...embedReply(text),
  components: [new ActionRowBuilder().addComponents(picker)],
  flags: MessageFlags.Ephemeral,
});

// A panel button: says why not before opening a pop-up or picker, or before running the action.
async function answerPanelButton(interaction, member, action) {
  const room = await tempVoice.roomOf(member);
  if (!room) return privateReply(interaction, 'Join your temporary voice channel first.');
  if (action !== 'claim' && room.rec.ownerId !== member.id) {
    return privateReply(interaction, `Only the owner (<@${room.rec.ownerId}>) can do that.`);
  }

  if (TYPED_ACTIONS.includes(action)) {
    return interaction.showModal(tempVoice.inputModal(action, room.ch));
  }
  if (USER_ACTIONS.includes(action)) {
    return offerPicker(interaction, buildMemberPicker(action), `Who do you want to ${action}?`);
  }
  if (action === 'region') {
    return offerPicker(interaction, buildRegionPicker(), 'Which region should the channel use?');
  }
  if (INSTANT_ACTIONS.includes(action)) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const replyText = await tempVoice.act(member, action);
    return interaction.editReply(embedReply(replyText));
  }
}

// Every TempVoice control: sends it to its handler by the custom id. The third part of the id is
// 'pick' on a picker; on Admit / Deny it is the room instead.
async function onTempVoice(interaction) {
  const [, action, controlKind] = interaction.customId.split(':');
  const { member } = interaction;
  if (action === 'admit' || action === 'deny') return answerWaitingRoom(interaction, action);
  if (action === 'menu') return showGroupButtons(interaction);
  if (interaction.isModalSubmit()) return applyTypedValue(interaction, member, action);
  if (controlKind === 'pick') return applyPicks(interaction, member, action);
  return answerPanelButton(interaction, member, action);
}

module.exports = [
  {
    name: 'tempvoice',
    label: 'TempVoice panel',
    matches: (interaction) =>
      typeof interaction.customId === 'string'
      && interaction.customId.startsWith(`${tempVoice.PANEL_ID}:`),
    execute: onTempVoice,
  },
];
