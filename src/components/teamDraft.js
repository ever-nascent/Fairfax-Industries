// Team draft buttons, dropdowns and the Set Times pop-up: the setup menu, Accept / Decline on a Draft
// Request, Ready and Cancel Draft, the hero dropdowns and the lock button, Draft Again and the two
// exports.
// A Solo draft uses the same handlers. It skips the request and the Ready card, and stays in the one
// private message the command answered with.
// Also the step timeout: when a team runs out of time, a random hero is locked in for it.
// One route takes every custom id that starts with team_draft and hands it to the handler of its action.
// The rules: utils/server/teamDraft.js. Every message: teamDraftViews.js.
// The command: commands/general/team-draft.js.
const { AttachmentBuilder, MessageFlags } = require('discord.js');
const teamDraft = require('../utils/server/teamDraft');
const views = require('../utils/server/teamDraftViews');
const tournaments = require('../utils/server/tournaments');
const tournamentPlay = require('../utils/server/tournamentPlay');
const { privateReply, replyEmbed } = require('../utils/embeds');

// How long after a team's clock reaches 0 the Bot locks in for it. The countdown GIF starts when
// Discord loads it, so it runs a little behind the Bot's own clock.
const TIMEOUT_GRACE_MS = 2000;
// The pending timeout of each running draft, by draft id.
// ponytail: these are lost when the Bot restarts, so a draft running through a restart has no timeout
// until its next lock in. Set them again at startup from the saved drafts if that ever matters.
const stepTimeouts = new Map();
// The latest click of each Solo draft, by draft id. A Solo draft lives in one private message, which
// can only be edited through a click on it. Discord lets a click be answered for 15 minutes.
// ponytail: lost when the Bot restarts, so a Solo draft does not survive a restart. It is practice.
const soloClicks = new Map();
// The one screen of a Solo draft, shaped like a post that is for both teams.
const SOLO_SCREEN = { teamKeys: teamDraft.TEAM_KEYS };
const EXPORTERS = { json: teamDraft.exportJson, csv: teamDraft.exportCsv };

// Tells the member privately why the draft action was refused.
const refuse = (interaction, outcome) => privateReply(interaction, teamDraft.WHY_NOT[outcome.reason]);

// A message turned into a short notice: no ping, no buttons, no pictures.
const noticePayload = (text) => ({
  content: null,
  embeds: [replyEmbed(text)],
  components: [],
  attachments: [],
  allowedMentions: { parse: [] },
});

// The draft's teams grouped by the channel each is told things in: [{ channel, teamKeys }].
// Teams that share a channel share one group. A team that is gone, or whose channels are, is left out.
function channelGroups(guild, tournament, draft) {
  const groups = [];
  for (const teamKey of teamDraft.TEAM_KEYS) {
    const team = tournament?.teams[draft[teamKey].teamId];
    const channel = team && tournamentPlay.matchChannelOf(guild, tournament, team);
    if (!channel) continue;
    const sharedGroup = groups.find((group) => group.channel.id === channel.id);
    if (sharedGroup) sharedGroup.teamKeys.push(teamKey);
    if (!sharedGroup) groups.push({ channel, teamKeys: [teamKey] });
  }
  return groups;
}

// Posts the Ready card in a channel and pings the Captains it is for. Returns the post as the draft
// saves it, or null when the card could not be sent.
async function postReadyCard(draft, { channel, teamKeys }) {
  const captainIds = teamKeys.map((teamKey) => draft[teamKey].captainId);
  const message = await channel
    .send({
      ...views.readyView(draft),
      content: captainIds.map((captainId) => `<@${captainId}>`).join(' '),
      allowedMentions: { users: captainIds },
    })
    .catch((error) => console.error('[team-draft] Ready card failed:', error.message));
  return message ? { channelId: channel.id, messageId: message.id, teamKeys } : null;
}

// Posts the Ready card for both teams, one post per channel, and saves where the posts are.
// Returns the draft as it is saved.
async function postReadyCards(guild, draft) {
  const tournament = await tournaments.getTournament(draft.tournamentId);
  const posts = [];
  for (const group of channelGroups(guild, tournament, draft)) {
    const post = await postReadyCard(draft, group);
    if (post) posts.push(post);
  }
  const saved = await teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.setPosts(savedDraft, posts),
  );
  return saved.draft;
}

// Keeps this click as the Solo draft's latest. Call it only for a click that is answered by redrawing
// the draft's message: a click answered with a private refusal would have that refusal edited.
function keepSoloClick(interaction, draft) {
  if (draft.isSolo) soloClicks.set(draft.id, interaction);
}

// Redraws a Solo draft's private message through the member's latest click on it.
const editSoloScreen = (draft, payload) => soloClicks.get(draft.id)
  ?.editReply({ ...payload, attachments: [] })
  .catch((error) => console.error('[team-draft] Solo screen edit failed:', error.message));

// Edits every post of the draft into payloadFor(post), one at a time. The ping and the old pictures are
// dropped. A Solo draft has its one private message redrawn.
async function editPosts(guild, draft, payloadFor) {
  if (draft.isSolo) return editSoloScreen(draft, payloadFor(SOLO_SCREEN));
  for (const post of draft.posts) {
    await guild.channels.cache.get(post.channelId)?.messages
      .edit(post.messageId, { content: null, ...payloadFor(post), attachments: [] })
      .catch((error) => console.error('[team-draft] Card edit failed:', error.message));
  }
  return null;
}

// Forgets the draft's pending timeout.
function clearStepTimeout(draftId) {
  clearTimeout(stepTimeouts.get(draftId));
  stepTimeouts.delete(draftId);
}

// Runs when a step's time is up: locks in a random hero, unless the draft already moved past that step.
async function lockInForSlowTeam(guild, draftId, stepIndex) {
  const lock = await teamDraft.changeDraft(
    draftId,
    (savedDraft) => teamDraft.lockInRandom(savedDraft, stepIndex),
  );
  if (lock.ok) await showLockedIn(guild, lock.draft);
}

// Sets the timeout that locks in a random hero when the team drafting now runs out of time.
// It replaces the draft's earlier timeout.
function setStepTimeout(guild, draft) {
  clearStepTimeout(draft.id);
  const stepIndex = teamDraft.currentStepIndex(draft);
  const delayMs = teamDraft.timeRunsOutAt(draft) + TIMEOUT_GRACE_MS - Date.now();
  const timeout = setTimeout(() => {
    lockInForSlowTeam(guild, draft.id, stepIndex)
      .catch((error) => console.error('[team-draft] Timeout lock in failed:', error));
  }, delayMs);
  timeout.unref();
  stepTimeouts.set(draft.id, timeout);
}

// Shows the running draft's board on every post, with the hero dropdowns on the post of the team whose
// turn it is. Then restarts the step's clock, so drawing and uploading cost the team no time, and sets
// its timeout.
async function showBoard(guild, draft) {
  const board = await views.boardView(draft);
  const draftingTeamKey = draft.sides[teamDraft.currentStep(draft).side];
  await editPosts(guild, draft, (post) => ({
    ...board,
    components: post.teamKeys.includes(draftingTeamKey) ? views.pickerRows(draft, guild) : [],
  }));
  const clockStart = await teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.startStepClock(savedDraft),
  );
  if (clockStart.ok) setStepTimeout(guild, clockStart.draft);
}

// After a lock in: the next step's board, or the final draft when that was the last step.
async function showLockedIn(guild, draft) {
  if (draft.status !== 'finished') return showBoard(guild, draft);
  clearStepTimeout(draft.id);
  const finalDraft = await views.finalView(draft);
  return editPosts(guild, draft, () => finalDraft);
}

// Order, First Pick or Timer changed in the setup menu: saves it and redraws the menu.
// A dropdown sends its choice in `values`, a toggle button in its custom id.
const changeSetting = (settingKey) => async (interaction, draft, buttonChoice) => {
  const choice = buttonChoice ?? interaction.values[0];
  const change = await teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.setSetting(savedDraft, settingKey, choice),
  );
  if (!change.ok) return refuse(interaction, change);
  return interaction.update({ ...views.setupView(change.draft), attachments: [] });
};

// Set Times: opens the pop-up.
const openTimesPopup = (interaction, draft) => interaction.showModal(views.timesModal(draft));

// The Set Times pop-up was sent: saves the times and redraws the menu.
// A time outside its range is refused with the range it takes.
async function saveTimes(interaction, draft) {
  const typedText = (clock) => interaction.fields.getTextInputValue(clock).trim();
  const typedTimes = Object.fromEntries(
    teamDraft.clocksOf(draft.settings).map((clock) => [clock, typedText(clock)]),
  );
  const change = await teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.setTimes(savedDraft, typedTimes),
  );
  if (change.reason === 'badTime') return privateReply(interaction, views.badTimeText(change.clock));
  if (!change.ok) return refuse(interaction, change);
  return interaction.update({ ...views.setupView(change.draft), attachments: [] });
}

// Send Request: posts the Draft Request in the other team's channel and closes the setup menu.
// The menu stays as it is when the request can't be posted.
async function sendRequest(interaction, draft) {
  if (draft.status !== 'setup') return refuse(interaction, { reason: 'gone' });
  await interaction.deferUpdate();
  const tournament = await tournaments.getTournament(draft.tournamentId);
  const opponentTeam = tournament?.teams[draft.opponent.teamId];
  const message = opponentTeam && await tournamentPlay.tellMatch(
    interaction.guild,
    tournament,
    opponentTeam,
    views.requestView(draft),
  );
  if (!message) {
    return interaction.followUp({
      embeds: [replyEmbed('I could not post the Draft Request. Tell an organizer.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  await teamDraft.changeDraft(draft.id, teamDraft.markRequested);
  return interaction.editReply(noticePayload(views.sentText(draft)));
}

// Start Draft on a Solo draft's setup menu: the private message becomes the board.
async function startSoloDraft(interaction, draft) {
  const start = await teamDraft.changeDraft(draft.id, (savedDraft) => teamDraft.startSolo(savedDraft));
  if (!start.ok) return refuse(interaction, start);
  keepSoloClick(interaction, start.draft);
  await interaction.deferUpdate();
  return showBoard(interaction.guild, start.draft);
}

// Cancel on the setup menu: the draft is deleted.
async function cancelSetup(interaction, draft) {
  await teamDraft.deleteDraft(draft.id);
  return interaction.update(noticePayload('Cancelled.'));
}

// Decline on a Draft Request: the draft is deleted, the request says so and the challenging team is
// told.
async function declineRequest(interaction, draft) {
  const { challenger, opponent } = draft;
  await teamDraft.deleteDraft(draft.id);
  await interaction.update(
    noticePayload(`**${opponent.name}** declined **${challenger.name}**'s Draft Request.`),
  );
  const tournament = await tournaments.getTournament(draft.tournamentId);
  const challengerTeam = tournament?.teams[challenger.teamId];
  if (!challengerTeam) return null;
  return tournamentPlay.tellMatch(
    interaction.guild,
    tournament,
    challengerTeam,
    `**${opponent.name}** declined your Draft Request.`,
  );
}

// Accept or Decline on a Draft Request, for the other team's Captain only.
// Accept flips the coin for the sides and posts the Ready card for both teams.
const answerRequest = (isAccepted) => async (interaction, draft) => {
  const answer = await teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.answerRequest(savedDraft, interaction.user.id, isAccepted),
  );
  if (!answer.ok) return refuse(interaction, answer);
  if (!isAccepted) return declineRequest(interaction, answer.draft);
  const { challenger, opponent } = answer.draft;
  await interaction.update(
    noticePayload(`**${opponent.name}** accepted **${challenger.name}**'s Draft Request.`),
  );
  return postReadyCards(interaction.guild, answer.draft);
};

// Ready: marks the Captain ready. Once both are, the draft starts and the board replaces the Ready
// card.
async function pressReady(interaction, draft) {
  const ready = await teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.markReady(savedDraft, interaction.user.id),
  );
  if (!ready.ok) return refuse(interaction, ready);
  await interaction.deferUpdate();
  if (ready.draft.status === 'drafting') return showBoard(interaction.guild, ready.draft);
  return editPosts(interaction.guild, ready.draft, () => views.readyView(ready.draft));
}

// Cancel Draft on the Ready card: either Captain ends the draft before it starts.
async function cancelDraft(interaction, draft) {
  if (draft.status !== 'ready') return refuse(interaction, { reason: 'gone' });
  const isCaptain = teamDraft.isCaptainIn(draft, interaction.user.id);
  if (!isCaptain) return refuse(interaction, { reason: 'notCaptain' });
  await interaction.deferUpdate();
  await teamDraft.deleteDraft(draft.id);
  const cancelledNotice = noticePayload(`${interaction.user} cancelled the draft.`);
  return editPosts(interaction.guild, draft, () => cancelledNotice);
}

// A hero chosen in a dropdown: the lock button now names that hero. Nothing is locked in yet.
function chooseHero(interaction, draft) {
  const problem = teamDraft.turnProblem(draft, interaction.user.id);
  if (problem) return refuse(interaction, { reason: problem });
  keepSoloClick(interaction, draft);
  return interaction.update({
    components: views.pickerRows(draft, interaction.guild, interaction.values[0]),
  });
}

// The lock button: locks the chosen hero in and moves the draft on.
async function lockHero(interaction, draft, heroSlug) {
  const lock = await teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.lockIn(savedDraft, interaction.user.id, heroSlug),
  );
  if (!lock.ok) return refuse(interaction, lock);
  keepSoloClick(interaction, lock.draft);
  await interaction.deferUpdate();
  return showLockedIn(interaction.guild, lock.draft);
}

// Draft Again on a Solo draft: the new draft starts at once in the same private message.
async function restartSolo(interaction, newDraft) {
  keepSoloClick(interaction, newDraft);
  const start = await teamDraft.changeDraft(newDraft.id, (savedDraft) => teamDraft.startSolo(savedDraft));
  return showBoard(interaction.guild, start.draft);
}

// Draft Again: a new draft between the same teams with the same settings. The coin is flipped again and
// both teams get a new Ready card. It works once per finished draft.
async function draftAgain(interaction, draft) {
  const redraft = await teamDraft.changeDraft(
    draft.id,
    (savedDraft) => teamDraft.markRedrafted(savedDraft, interaction.user.id),
  );
  if (!redraft.ok) return refuse(interaction, redraft);
  await interaction.deferUpdate();
  const { guildId, tournamentId, isSolo, challenger, opponent, settings } = draft;
  const newDraft = await teamDraft.createDraft(
    { guildId, tournamentId, isSolo, challenger, opponent },
    settings,
  );
  if (isSolo) return restartSolo(interaction, newDraft);
  const flipped = await teamDraft.changeDraft(
    newDraft.id,
    (savedDraft) => teamDraft.flipForSides(savedDraft),
  );
  return postReadyCards(interaction.guild, flipped.draft);
}

// Export as JSON or Export as CSV: the finished draft as a file only the member who pressed it sees.
function exportDraft(interaction, draft, format) {
  if (draft.status !== 'finished') return refuse(interaction, { reason: 'gone' });
  const exportFile = new AttachmentBuilder(
    Buffer.from(EXPORTERS[format](draft)),
    { name: `draft-${draft.id}.${format}` },
  );
  return interaction.reply({ files: [exportFile], flags: MessageFlags.Ephemeral });
}

// What each action in a team_draft custom id runs, given the interaction, the saved draft and the id's
// choice.
const HANDLERS_BY_ACTION = {
  order:      changeSetting('order'),
  first:      changeSetting('firstPick'),
  timer:      changeSetting('timer'),
  times:      openTimesPopup,
  timesPopup: saveTimes,
  send:       sendRequest,
  start:      startSoloDraft,
  cancel:     cancelSetup,
  accept:     answerRequest(true),
  decline:    answerRequest(false),
  ready:      pressReady,
  stop:       cancelDraft,
  hero:       chooseHero,
  lock:       lockHero,
  again:      draftAgain,
  export:     exportDraft,
};

// True for a button, dropdown or pop-up of a team draft, by its custom id prefix.
const isDraftComponent = (interaction) => (
  interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()
) && interaction.customId.startsWith(`${views.DRAFT_ID}:`);

module.exports = [
  {
    name: 'team-draft',
    label: 'Team draft button, dropdown or pop-up',
    matches: isDraftComponent,
    // Finds the saved draft and runs the handler of the action in the custom id.
    // A draft that was cancelled, declined or deleted is gone.
    async execute(interaction) {
      const [, draftId, action, choice] = interaction.customId.split(':');
      const draft = await teamDraft.getDraft(draftId);
      if (!draft) return refuse(interaction, { reason: 'gone' });
      return HANDLERS_BY_ACTION[action](interaction, draft, choice);
    },
  },
];
