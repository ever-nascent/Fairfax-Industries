// /giveaway start | end | reroll | list (Manage Server):
// giveaways members join with an Enter button. A slash command.
// `data` is what Discord shows (name, description, options); `execute` runs when someone uses it.
// The rules: utils/server/giveaways.js. The Enter button: components/giveaways.js.
// The clock that ends them: events/giveawaysReady.js.
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { privateReply, replyEmbed } = require('../../utils/embeds');
const { preview } = require('../../utils/preview');
const giveaways = require('../../utils/server/giveaways');

const BAD_DURATION = 'Give a duration like `30m`, `2h` or `1d 12h`, from 1 minute to 30 days.';

// The required `giveaway` option, with autocomplete.
const giveawayOption = (option) =>
  option
    .setName('giveaway')
    .setDescription('Which giveaway')
    .setRequired(true)
    .setAutocomplete(true);

// A Discord timestamp that shows how long until, or since, `timeMs`.
const relativeTime = (timeMs) => `<t:${Math.floor(timeMs / 1000)}:R>`;

// The /giveaway start preview: a note on where it goes and how long it runs,
// above the giveaway as members will see it.
function buildStartPreview(channel, draft, giveawaySettings) {
  const giveawayMessage = giveaways.view({
    ...giveawaySettings,
    endsAt: Date.now() + giveawaySettings.ms,
    entries: [],
    ended: false,
    winnerIds: [],
  });
  const note = replyEmbed(`Members will see this in ${channel}. It runs for **${draft.duration}** from when you post it.`);
  return { embeds: [note, ...giveawayMessage.embeds], components: giveawayMessage.components };
}

// Copies the Edit Giveaway pop-up's fields into `draft`.
// Returns null when it worked, or why the fields can't be used.
function applyDraftEdit(draft, fields) {
  const winners = Number(fields.winners);
  if (!giveaways.parseDuration(fields.duration)) return BAD_DURATION;
  if (!Number.isInteger(winners) || winners < 1 || winners > 20) {
    return 'Winners has to be a number from **1** to **20**.';
  }
  Object.assign(draft, { prize: fields.prize, duration: fields.duration, winners });
  return null;
}

// The Edit Giveaway button and its pop-up, filled in with what `draft` holds now.
function buildDraftEdit(draft) {
  return {
    label: 'Edit Giveaway',
    title: 'Giveaway',
    inputs: () => [
      new TextInputBuilder()
        .setCustomId('prize')
        .setLabel('Prize')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(200)
        .setValue(draft.prize),
      new TextInputBuilder()
        .setCustomId('duration')
        .setLabel('How Long (30m, 2h, 1d 12h)')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(20)
        .setValue(draft.duration),
      new TextInputBuilder()
        .setCustomId('winners')
        .setLabel('Winners, 1 to 20')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(2)
        .setValue(String(draft.winners)),
    ],
    apply: (fields) => applyDraftEdit(draft, fields),
  };
}

// Posts the giveaway and saves it. Returns { done } once it is up,
// or { retry } to keep staff on the preview.
async function postGiveaway(channel, giveawaySettings) {
  const giveaway = await giveaways.create(channel, giveawaySettings);
  if (!giveaway) {
    return { retry: `I can't post in ${channel}. I need View Channel, Send Messages and Embed Links there.` };
  }
  return { done: `Giveaway started in ${channel}. It ends ${relativeTime(giveaway.endsAt)}.` };
}

// /giveaway start: a private preview staff can edit. Nothing is saved until they press Post It.
// `draft` holds what staff typed and changes with each edit.
function startGiveaway(interaction) {
  const draft = {
    prize: interaction.options.getString('prize').trim(),
    duration: interaction.options.getString('duration').trim(),
    winners: interaction.options.getInteger('winners') ?? 1,
  };
  if (!giveaways.parseDuration(draft.duration)) return privateReply(interaction, BAD_DURATION);
  const channel = interaction.options.getChannel('channel') ?? interaction.channel;
  const buildGiveawaySettings = () => ({
    guildId: interaction.guildId,
    prize: draft.prize,
    winners: draft.winners,
    ms: giveaways.parseDuration(draft.duration),
    hostId: interaction.user.id,
  });
  return preview(interaction, {
    view: () => buildStartPreview(channel, draft, buildGiveawaySettings()),
    edits: [buildDraftEdit(draft)],
    post: () => postGiveaway(channel, buildGiveawaySettings()),
  });
}

// One running giveaway as a line of /giveaway list.
const describeRunningGiveaway = (giveaway) =>
  `- **${giveaway.prize}** in <#${giveaway.channelId}>, ends ${relativeTime(giveaway.endsAt)}, **${giveaway.entries.length}** entries`;

// /giveaway list: the giveaways still running in this server.
async function showRunningGiveaways(interaction) {
  const runningGiveaways = await giveaways.list(interaction.guildId, { active: true });
  const text = runningGiveaways.length
    ? runningGiveaways.map(describeRunningGiveaway).join('\n')
    : 'No giveaways are running.';
  return privateReply(interaction, text.slice(0, 4000));
}

// /giveaway end: ends the giveaway now and draws its winners.
async function endGiveaway(interaction, giveawayId) {
  if (!(await giveaways.finish(interaction.guild, giveawayId))) {
    return privateReply(interaction, 'That giveaway is already over.');
  }
  return privateReply(interaction, 'Ended. The winners are announced under it.');
}

// /giveaway reroll: draws new winners for an ended giveaway.
async function rerollGiveaway(interaction, giveawayId) {
  if (!(await giveaways.reroll(interaction.guild, giveawayId))) {
    return privateReply(interaction, 'Only an ended giveaway can be rerolled.');
  }
  return privateReply(interaction, 'Rerolled. The new winners are announced under the giveaway.');
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Staff: run giveaways.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) =>
      subcommand
        .setName('start')
        .setDescription('Start a giveaway: you see a preview before it is posted.')
        .addStringOption((option) =>
          option
            .setName('prize')
            .setDescription('What is being given away')
            .setMaxLength(200)
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName('duration')
            .setDescription('How long: 30m, 2h, 1d 12h (1 minute to 30 days)')
            .setMaxLength(20)
            .setRequired(true),
        )
        .addIntegerOption((option) =>
          option
            .setName('winners')
            .setDescription('How many winners. Default 1.')
            .setMinValue(1)
            .setMaxValue(20),
        )
        .addChannelOption((option) =>
          option
            .setName('channel')
            .setDescription('Where to post it. Leave empty for here.')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('end')
        .setDescription('End a giveaway now and draw the winners.')
        .addStringOption(giveawayOption),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('reroll')
        .setDescription('Draw new winners for an ended giveaway.')
        .addStringOption(giveawayOption),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('list').setDescription('Show the running giveaways.'),
    ),

  // end: running ones. reroll: ended ones.
  async autocomplete(interaction) {
    const typed = interaction.options.getFocused().toLowerCase();
    const wantsEnded = interaction.options.getSubcommand() === 'reroll';
    const guildGiveaways = await giveaways.list(interaction.guildId);
    const choices = guildGiveaways
      .filter((giveaway) => giveaway.ended === wantsEnded)
      .filter((giveaway) => giveaway.prize.toLowerCase().includes(typed))
      .slice(0, 25)
      .map((giveaway) => ({ name: giveaway.prize.slice(0, 100), value: giveaway.messageId }));
    await interaction.respond(choices);
  },

  // start and list run on their own. end and reroll first check the giveaway is this server's.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    const subcommandName = interaction.options.getSubcommand();
    if (subcommandName === 'start') return startGiveaway(interaction);
    if (subcommandName === 'list') return showRunningGiveaways(interaction);

    const giveawayId = interaction.options.getString('giveaway');
    // Only this server's giveaways count, so staff can't end or reroll another server's.
    const guildGiveaways = await giveaways.list(interaction.guildId);
    const isKnown = guildGiveaways.some((giveaway) => giveaway.messageId === giveawayId);
    if (!isKnown) {
      return privateReply(interaction, 'I do not know that giveaway. Pick one from the list.');
    }
    if (subcommandName === 'end') return endGiveaway(interaction, giveawayId);
    return rerollGiveaway(interaction, giveawayId);
  },
};
