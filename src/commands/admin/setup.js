// /setup, for staff with Manage Server: walks the person who ran it through everything a new
// server can switch on, one step at a time: welcome message, audit log, support tickets,
// temporary voice channels, go-live alerts, level-up announcements, Hideouts, LFG, the Jackpot
// and tournament organizers. Every step can be skipped, and each does what its own config command
// does: /welcome-config, /audit-log-config, /ticket-config, /tempvoice, /stream-config, /xp-config,
// /shop-config, /lfg-config, /jackpot-config, /tournament-config.
// A slash command. `data` is what Discord shows: name, description, options. `execute` runs when
// someone uses it, and the buttons and menus are answered by a collector on its own message.
// A wizard left for 10 minutes, or a restart, just stops.
// Run /setup again: it never undoes anything.
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  RoleSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const { requirePermission, botMissing } = require('../../utils/permissions');
const tickets = require('../../utils/server/tickets');
const tempVoice = require('../../utils/server/tempVoice');
const { replyEmbed } = require('../../utils/embeds');
const { runInGuild } = require('../../utils/guildContext');
const { updateWelcome } = require('../../utils/server/welcome');
const audit = require('../../utils/audit/auditLog');
const streams = require('../../utils/server/streams');
const xp = require('../../utils/economy/xp');
const jackpot = require('../../utils/economy/jackpot');
const hideout = require('../../utils/shop/hideout');
const { updateShopConfig } = require('../../utils/shop/shopSettings');
const lfg = require('../../utils/server/lfg');
const tournaments = require('../../utils/server/tournaments');

const TEXT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const CUSTOM_ID_PREFIX = 'setup';

// A Streamer name as typed in the pop-up: trimmed, without a leading @, and '' when left empty.
const cleanStreamerName = (typedName) => (typedName ?? '').trim().replace(/^@/, '');

// Saves where Hideouts are made and returns that category's id: a new category for the Make
// button, the picked one otherwise.
async function saveHideoutCategory(guild, pickedCategoryId, buttonId) {
  if (buttonId === 'make') return hideout.ensureCategory(guild);
  await hideout.setCategory(guild, guild.channels.cache.get(pickedCategoryId));
  return pickedCategoryId;
}

// Each step: what it is, what it asks for and what it does with the answer. `pick` is a channel,
// a category or a role. A step without one asks with buttons only.
// `apply(guild, pickedId, typedFields, buttonId)` returns the line for the summary. Anything that
// throws is reported in the summary instead of stopping the wizard.
const STEPS = [
  {
    key: 'welcome',
    title: 'Welcome Message',
    text: 'New members get a welcome message in a channel you pick. Change the text with `/welcome-config message`.\n\n**Pick the channel for it.**',
    pick: 'channel',
    apply: async (guild, channelId) => {
      await updateWelcome(guild.id, { on: true, channelId });
      return `Welcome message: on, in <#${channelId}>.`;
    },
  },
  {
    key: 'audit',
    title: 'Audit Log',
    text: 'The Bot can record deleted and edited messages, joins and leaves, role changes, voice activity, mod actions and more, in one channel. Make it private for your staff.\n\n**Pick the channel for it.**',
    pick: 'channel',
    apply: async (guild, channelId) => {
      await audit.updateSettings(guild.id, (settings) => { settings.channelId = channelId; });
      await audit.snapshotInvites(guild);
      await audit.findDeleter(guild);
      return `Audit log: on, in <#${channelId}>. Turn single events off with \`/audit-log-config event\`.`;
    },
  },
  {
    key: 'tickets',
    title: 'Support Tickets',
    text: 'Members press a button to open a private ticket with your staff. This makes the **Ticket Admin** and **Ticket Support** roles, a staff-only **ticket-transcripts** channel and a **Tickets** category. Give the roles to your staff after.\n\n**Pick the channel for the ticket panel.**',
    pick: 'channel',
    apply: async (guild, channelId) => {
      const missing = botMissing(guild, null, ['ManageRoles', 'ManageChannels'])
        ?? botMissing(
          guild,
          guild.channels.cache.get(channelId),
          ['ViewChannel', 'SendMessages', 'EmbedLinks'],
        );
      if (missing) throw new Error(missing);
      const ticketSettings = await tickets.getSettings(guild.id);
      const hasStaffRoles = ticketSettings.adminRoles.length || ticketSettings.supportRoles.length;
      const madeRoles = hasStaffRoles ? null : await tickets.setupStaff(guild);
      const panel = await tickets.createPanel(guild.id, { name: 'Support Tickets', channelId });
      await tickets.postPanel(guild, panel);
      return `Tickets: panel posted in <#${channelId}>.${madeRoles ? ` Give ${madeRoles.support} to your staff.` : ''} Change it with \`/ticket-config\`.`;
    },
  },
  {
    key: 'tempvoice',
    title: 'Temporary Voice Channels',
    text: 'Members join a **Create Channel** voice channel and get their own voice channel, which is deleted when it empties. They change it from a control panel.\n\n**Pick the category** for it, or let me make one called **Temporary Voice**.',
    pick: 'category',
    buttons: [{ id: 'make', label: 'Make a Category', style: ButtonStyle.Primary }],
    apply: async (guild, categoryId) => {
      const category = categoryId ? guild.channels.cache.get(categoryId) : null;
      const missing = botMissing(guild, category, tempVoice.NEEDS);
      if (missing) throw new Error(missing);
      const { creator, controls } = await tempVoice.setup(guild, category);
      return `Temporary voice channels: join ${creator} to get one. The controls are in ${controls}.`;
    },
  },
  {
    key: 'streams',
    title: 'Go-Live Alerts',
    text: 'The Bot can post when a Streamer goes live on Twitch or TikTok.\n\n**Pick the channel for the alerts.** Then it asks for the Streamer names. Alerts ping nobody until you pick a role with `/stream-config ping`.',
    pick: 'channel',
    modal: {
      title: 'Who Do You Watch?',
      fields: [
        { id: 'twitch', label: 'Twitch Channel Name',        max: 25 },
        { id: 'tiktok', label: 'TikTok Name, Without the @', max: 24 },
      ],
    },
    apply: async (guild, channelId, typedFields) => {
      const twitch = cleanStreamerName(typedFields.twitch);
      const tiktok = cleanStreamerName(typedFields.tiktok);
      const invalidPlatforms = [
        twitch && !streams.NAME_OK.twitch.test(twitch) && 'Twitch',
        tiktok && !streams.NAME_OK.tiktok.test(tiktok) && 'TikTok',
      ].filter(Boolean);
      if (invalidPlatforms.length) {
        throw new Error(`the ${invalidPlatforms.join(' and ')} name isn't valid. Use /stream-config`);
      }
      await streams.updateConfig(guild.id, {
        channelId,
        twitch: twitch || null,
        tiktok: tiktok || null,
      });
      for (const platform of ['twitch', 'tiktok']) await streams.forgetStream(guild.id, platform);
      const watchedNames = [twitch && `Twitch **${twitch}**`, tiktok && `TikTok **${tiktok}**`]
        .filter(Boolean)
        .join(' and ');
      if (!watchedNames) {
        return `Go-live alerts: channel <#${channelId}>, no Streamer yet. Add one with \`/stream-config twitch\` or \`/stream-config tiktok\`.`;
      }
      return `Go-live alerts: ${watchedNames}, in <#${channelId}>.`;
    },
  },
  {
    key: 'levels',
    title: 'Level-Up Announcements',
    text: 'Members earn XP for chatting and level up for Souls. A channel announces each level-up. Without one, nobody sees them.\n\n**Pick the channel for them.**',
    pick: 'channel',
    apply: async (guild, channelId) => {
      await xp.updateSettings(guild.id, (settings) => {
        settings.levelUpChannelId = channelId;
        settings.levelUpsOn = true;
      });
      return `Level-ups: announced in <#${channelId}>.`;
    },
  },
  {
    key: 'hideouts',
    title: 'Hideouts',
    text: 'In the Shop, members level **20** and up can buy a private voice and text channel for **64,000** Souls. The price and level are set with `/shop-config`.\n\n**Pick the category** they are made in, or let me make one called **Hideouts**.',
    pick: 'category',
    buttons: [
      { id: 'make', label: 'Make a Hideouts Category', style: ButtonStyle.Primary },
      { id: 'off',  label: 'Turn Hideouts Off',        style: ButtonStyle.Danger },
    ],
    apply: async (guild, pickedCategoryId, _typedFields, buttonId) => {
      if (buttonId === 'off') {
        await updateShopConfig(guild.id, (shopSettings) => ({
          ...shopSettings,
          off: [...new Set([...(shopSettings.off ?? []), 'hideout'])],
        }));
        return 'Hideouts: off. Turn them on with `/shop-config section`.';
      }
      await updateShopConfig(guild.id, (shopSettings) => ({
        ...shopSettings,
        off: (shopSettings.off ?? []).filter((section) => section !== 'hideout'),
      }));
      const categoryId = await saveHideoutCategory(guild, pickedCategoryId, buttonId);
      return `Hideouts: on, made in <#${categoryId}>.`;
    },
  },
  {
    key: 'lfg',
    title: 'Looking for Group',
    text: 'LFG lets members start a Deadlock lobby: it pings the ones looking for a game and makes a voice channel. Setting it up creates the **rank roles**, the **LFG ping roles**, an **LFG** category and a first region channel. I need **Manage Roles** and **Manage Channels** for that.',
    buttons: [{ id: 'go', label: 'Set Up LFG', style: ButtonStyle.Primary }],
    apply: async (guild) => {
      await lfg.ensureInfrastructure(guild, {
        regions: {
          [lfg.regionKey('Any', {})]: { label: 'Any', name: lfg.regionChannelName('Any') },
        },
      });
      return 'LFG: set up. Post the ping menu with `/lfg-config pings-menu`, add regions with `/lfg-config region-add`.';
    },
  },
  {
    key: 'jackpot',
    title: 'Jackpot',
    text: 'Members buy tickets for **1,000** Souls with `/jackpot`, and every Monday one ticket wins the pot. A channel announces the winner.\n\n**Pick the channel for it.** Without one the winner is still paid, nobody is told.',
    pick: 'channel',
    apply: async (guild, channelId) => {
      await jackpot.setChannel(guild.id, channelId);
      return `Jackpot: winners announced in <#${channelId}>.`;
    },
  },
  {
    key: 'tournaments',
    title: 'Tournament Organizers',
    text: 'People with **Manage Server** can always run tournaments. You can also let a role do it. `/tournament simulate` runs a practice tournament with fake teams.\n\n**Pick the organizer role.**',
    pick: 'role',
    apply: async (guild, roleId) => {
      await tournaments.setOrganizerRole(guild.id, roleId, true);
      return `Tournaments: <@&${roleId}> can run them.`;
    },
  },
];

// A customId on this run's message, `setup:<run id>:<part>:...`. The run id is the id of the
// /setup interaction, so an old wizard's buttons never answer a new one.
const customId = (runId, ...parts) => [CUSTOM_ID_PREFIX, runId, ...parts].join(':');

// The menu a step asks with: channels, categories or roles. Null for a step with only buttons.
function buildPickMenu(runId, pick) {
  if (pick === 'role') {
    return new RoleSelectMenuBuilder()
      .setCustomId(customId(runId, 'pick'))
      .setPlaceholder('Choose a Role');
  }
  if (pick !== 'channel' && pick !== 'category') return null;
  const isCategory = pick === 'category';
  return new ChannelSelectMenuBuilder()
    .setCustomId(customId(runId, 'pick'))
    .setPlaceholder(isCategory ? 'Choose a Category' : 'Choose a Channel')
    .setChannelTypes(isCategory ? [ChannelType.GuildCategory] : TEXT_CHANNEL_TYPES);
}

// A grey button that every step has, like Skip. `action` is the part of its customId that says
// what a press does.
const buildWizardButton = (runId, action, label) => new ButtonBuilder()
  .setCustomId(customId(runId, action))
  .setLabel(label)
  .setStyle(ButtonStyle.Secondary);

// The step's own buttons, then Skip and Finish.
function buildStepButtons(runId, step) {
  const stepButtons = (step.buttons ?? []).map((stepButton) => new ButtonBuilder()
    .setCustomId(customId(runId, 'button', stepButton.id))
    .setLabel(stepButton.label)
    .setStyle(stepButton.style));
  return [
    ...stepButtons,
    buildWizardButton(runId, 'skip', 'Skip'),
    buildWizardButton(runId, 'stop', 'Finish'),
  ];
}

// The wizard's message: the step, its menu, its buttons, and what has been done so far.
function buildStepView(runId, stepIndex, summaryLines) {
  const step = STEPS[stepIndex];
  const componentRows = [];
  const pickMenu = buildPickMenu(runId, step.pick);
  if (pickMenu) componentRows.push(new ActionRowBuilder().addComponents(pickMenu));
  componentRows.push(new ActionRowBuilder().addComponents(buildStepButtons(runId, step)));
  const embed = replyEmbed(step.text)
    .setTitle(`Setup, Step **${stepIndex + 1}** of **${STEPS.length}**: ${step.title}`);
  if (summaryLines.length) {
    embed.addFields({
      name: 'Done So Far',
      value: summaryLines.slice(-8).join('\n').slice(0, 1024),
    });
  }
  return { embeds: [embed], components: componentRows };
}

// The first message: what /setup does, and a Start button.
function buildStartView(runId) {
  const startButton = new ButtonBuilder()
    .setCustomId(customId(runId, 'begin'))
    .setLabel('Start')
    .setStyle(ButtonStyle.Primary);
  const introEmbed = replyEmbed('This setup allows you to modify what features the server has access to.\nEach step can be skipped and the setup can be finished early.')
    .setTitle('Server Setup');
  return { embeds: [introEmbed], components: [new ActionRowBuilder().addComponents(startButton)] };
}

// The last message: every summary line, or Cancelled when nothing was done.
const buildSummaryView = (summaryLines) => ({
  embeds: [replyEmbed(summaryLines.length ? summaryLines.join('\n') : 'Cancelled.')
    .setTitle('Setup Finished')
    .setFooter({ text: 'Run /setup again to change something. /help lists every command.' })],
  components: [],
});

// Shown when the wizard waited too long: what was done, and how to carry on.
const buildStoppedView = (summaryLines) => ({
  embeds: [replyEmbed(`Setup stopped waiting.${summaryLines.length ? `\n\n${summaryLines.join('\n')}` : ''}\nRun \`/setup\` again to carry on.`)],
  components: [],
});

// The pop-up for a step that needs words as well as a pick: one short, optional text box a field.
function buildWordsModal(modalId, { title, fields }) {
  const textRows = fields.map((field) => new ActionRowBuilder().addComponents(
    new TextInputBuilder()
      .setCustomId(field.id)
      .setLabel(field.label)
      .setStyle(TextInputStyle.Short)
      .setRequired(false)
      .setMaxLength(field.max),
  ));
  return new ModalBuilder().setCustomId(modalId).setTitle(title).addComponents(...textRows);
}

// Ends the wizard and shows its summary.
function finishWizard(wizard, click) {
  wizard.collector.stop('finished');
  return click.update(buildSummaryView(wizard.summaryLines));
}

// Moves past the current step without doing it. After the last step, ends the wizard.
function skipStep(wizard, click) {
  wizard.stepIndex += 1;
  if (wizard.stepIndex >= STEPS.length) return finishWizard(wizard, click);
  return click.update(buildStepView(wizard.runId, wizard.stepIndex, wizard.summaryLines));
}

// Runs a step's apply inside this server, since storage needs to know which server. Notes the line
// it returns, or why it failed, then shows the next step. After the last step, the summary.
// `stepAnswer` is the click or pop-up submit that answered the step.
async function finishStep(wizard, apply, stepAnswer) {
  const step = STEPS[wizard.stepIndex];
  // a step can take over the 3 seconds Discord allows for a first answer
  await stepAnswer.deferUpdate();
  const summaryLine = await runInGuild(wizard.guild.id, apply).then(
    (line) => `${line}`,
    (error) => `${step.title}: **not done**, ${error.message}`,
  );
  wizard.summaryLines.push(summaryLine);
  wizard.stepIndex += 1;
  const isPastLastStep = wizard.stepIndex >= STEPS.length;
  const view = isPastLastStep
    ? buildSummaryView(wizard.summaryLines)
    : buildStepView(wizard.runId, wizard.stepIndex, wizard.summaryLines);
  if (isPastLastStep) wizard.collector.stop('finished');
  return stepAnswer.editReply(view);
}

// A channel, category or role was picked. A step that needs words as well, the Streamer names,
// asks for them in a pop-up first, then applies both.
async function answerPick(wizard, click, step) {
  const pickedId = click.values[0];
  if (!step.modal) return finishStep(wizard, () => step.apply(wizard.guild, pickedId, {}), click);
  // The click's own id: a pop-up closed earlier keeps waiting, and must not also take this one's
  // submit.
  const modalId = customId(wizard.runId, 'modal', click.id);
  await click.showModal(buildWordsModal(modalId, step.modal));
  const modalSubmit = await click.awaitModalSubmit({
    filter: (submitted) => submitted.customId === modalId && submitted.user.id === click.user.id,
    time: 5 * 60_000,
  }).catch(() => null);
  if (!modalSubmit) return; // closed it: the step stays open
  const typedFields = Object.fromEntries(
    step.modal.fields.map((field) => [field.id, modalSubmit.fields.getTextInputValue(field.id)]),
  );
  return finishStep(wizard, () => step.apply(wizard.guild, pickedId, typedFields), modalSubmit);
}

// Does what a press or pick on the wizard's message asks for.
async function runClickAction(wizard, click) {
  const [, , action, buttonId] = click.customId.split(':');
  const step = STEPS[wizard.stepIndex];
  if (action === 'begin') return click.update(buildStepView(wizard.runId, 0, wizard.summaryLines));
  if (action === 'stop') return finishWizard(wizard, click);
  if (action === 'skip') return skipStep(wizard, click);
  if (action === 'button') {
    return finishStep(wizard, () => step.apply(wizard.guild, null, {}, buttonId), click);
  }
  if (action === 'pick') return answerPick(wizard, click, step);
}

// Answers one press or pick. A failure is logged, never thrown, so the wizard keeps listening.
async function answerClick(wizard, click) {
  try {
    await runClickAction(wizard, click);
  } catch (error) {
    console.error('[setup] A step failed:', error);
  }
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Staff: set this server up step by step.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    if (!interaction.guild) {
      return interaction.reply({ content: 'Run this in a server.', flags: MessageFlags.Ephemeral });
    }
    const { guild } = interaction;
    const runId = interaction.id;

    const message = await interaction.reply({
      ...buildStartView(runId),
      flags: MessageFlags.Ephemeral,
      withResponse: true,
    }).then((response) => response.resource.message);

    const collector = message.createMessageComponentCollector({
      filter: (click) => click.user.id === interaction.user.id
        && click.customId.startsWith(`${CUSTOM_ID_PREFIX}:${runId}:`),
      idle: 10 * 60_000,
    });
    // This run's progress. Each click reads it and moves it on.
    const wizard = { guild, runId, collector, stepIndex: 0, summaryLines: [] };

    collector.on('collect', (click) => answerClick(wizard, click));
    collector.on('end', (_collected, reason) => {
      if (reason === 'finished') return;
      interaction.editReply(buildStoppedView(wizard.summaryLines)).catch(() => {});
    });
  },
};
