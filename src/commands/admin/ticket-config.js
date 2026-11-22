// /ticket-config (Manage Server): set tickets up (`setup`), make and post panels (`panel-*`),
// choose staff (`addadmin`, `addsupport`,...), the blacklist and the transcript channel.
// A slash command. `data` is what Discord shows (name, description, options);
// `execute` runs when someone uses it.
// Rules and messages: utils/server/tickets.js.
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { privateReply, replyEmbed } = require('../../utils/embeds');
const tickets = require('../../utils/server/tickets');
const { preview, filled } = require('../../utils/preview');

const TEXT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

const roleMention = (id) => `<@&${id}>`;
const memberMention = (id) => `<@${id}>`;
// The ids written with `toMention` and joined by commas, or 'None' when there are none.
const mentionList = (ids, toMention) => (ids.length ? ids.map(toMention).join(', ') : 'None');
const hoursOrOff = (hours) => (hours ? `**${hours}** hours` : 'Off');

// The `user_or_role` option of addadmin, removeadmin and blacklist.
const userOrRoleOption = (option) => option
  .setName('user_or_role')
  .setDescription('A member or a role')
  .setRequired(true);
// The `panel` option, which autocompletes this server's panels by name.
const panelOption = (option) => option
  .setName('panel')
  .setDescription('The panel')
  .setAutocomplete(true)
  .setRequired(true);
const roleOption = (option) => option.setName('role').setDescription('Role').setRequired(true);

// The panel at the `panel` option, or null when it is gone or belongs to another server.
async function getPickedPanel(interaction) {
  const panel = await tickets.getPanel(interaction.options.getString('panel'));
  if (!panel || panel.guildId !== interaction.guild.id) return null;
  return panel;
}

// /ticket-config setup: makes the staff roles, a transcripts channel and a ticket category.
// Refuses when tickets already have admin or support roles.
async function setUpTickets(interaction) {
  const { guild } = interaction;
  const settings = await tickets.getSettings(guild.id);
  if (settings.adminRoles.length || settings.supportRoles.length) {
    return privateReply(interaction, 'Tickets are already set up. Use `viewstaff`, `addsupport` and `transcripts` to change them.');
  }
  await interaction.deferReply({ flags: 64 });
  const { admin, support, transcripts, category } = await tickets.setupStaff(guild);
  return interaction.editReply({
    embeds: [replyEmbed(`Tickets are set up.\n\n**Roles**\n${admin}, ${support}\n\n**Transcripts**\n${transcripts}\n\n**Category**\n${category}\n\nMake a panel with \`/ticket-config panel-create\`.`)],
  });
}

// The panel staff are making, from the panel-create options. Nothing is saved until it is posted.
function readDraftPanel(interaction, channel) {
  const { options } = interaction;
  const supportRole = options.getRole('support_role');
  return {
    name: options.getString('name').slice(0, 100),
    channelId: channel.id,
    categoryId: options.getChannel('category')?.id,
    supportRoles: supportRole ? [supportRole.id] : [],
    welcome: options.getString('message')?.slice(0, 1500) ?? null,
    label: options.getString('button')?.slice(0, 80) ?? 'Open a Ticket',
    thread: options.getBoolean('thread'),
  };
}

// The Edit Text pop-up's inputs, filled in with the draft panel's title, text and button label.
const buildPanelTextInputs = (draftPanel) => [
  new TextInputBuilder()
    .setCustomId('name')
    .setLabel('Title')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(100)
    .setValue(draftPanel.name),
  filled(
    new TextInputBuilder()
      .setCustomId('welcome')
      .setLabel('Text')
      .setStyle(TextInputStyle.Paragraph)
      .setMaxLength(1500)
      .setRequired(false),
    draftPanel.welcome,
  ),
  new TextInputBuilder()
    .setCustomId('label')
    .setLabel('Button')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(80)
    .setValue(draftPanel.label),
];

// Saves the draft panel and posts it in `channel`. Returns { done } once posted.
// If the post fails, it deletes the saved panel again and returns { retry }: the preview stays up.
async function postDraftPanel(guild, channel, draftPanel) {
  const panel = await tickets.createPanel(guild.id, draftPanel);
  try {
    await tickets.postPanel(guild, panel);
  } catch (error) {
    console.error('[tickets] Panel post failed:', error);
    await tickets.deletePanel(guild, panel.id);
    return { retry: `I could not post in ${channel}. I need View Channel, Send Messages and Embed Links there.` };
  }
  return { done: `Posted the **${panel.name}** panel in ${channel}.` };
}

// /ticket-config panel-create: a private preview of the new panel,
// with buttons to edit its text and post it.
function previewNewPanel(interaction) {
  const { guild } = interaction;
  const channel = interaction.options.getChannel('channel') ?? interaction.channel;
  const draftPanel = readDraftPanel(interaction, channel);
  return preview(interaction, {
    view: () => {
      const panelMessage = tickets.panelMessage(draftPanel, guild);
      return {
        embeds: [replyEmbed(`Members will see this in ${channel}.`), ...panelMessage.embeds],
        components: panelMessage.components,
      };
    },
    edits: [{
      label: 'Edit Text',
      title: 'Ticket Panel',
      inputs: () => buildPanelTextInputs(draftPanel),
      apply: (fields) => {
        Object.assign(draftPanel, {
          name: fields.name,
          welcome: fields.welcome || null,
          label: fields.label,
        });
        return null;
      },
    }],
    post: () => postDraftPanel(guild, channel, draftPanel),
  });
}

// /ticket-config panel-delete: deletes a panel and its message. Tickets already open stay open.
async function deletePickedPanel(interaction) {
  const panelId = interaction.options.getString('panel');
  const wasDeleted = await tickets.deletePanel(interaction.guild, panelId);
  return privateReply(
    interaction,
    wasDeleted ? 'Deleted the panel. Tickets already open stay open.' : tickets.WHY_NOT.gone,
  );
}

// /ticket-config form-set: opens a pop-up where staff type the panel's questions, one per line.
// Its submit is handled in components/tickets.js by its FORMSET_ID.
async function showFormQuestionsPopup(interaction) {
  const panel = await getPickedPanel(interaction);
  if (!panel) return privateReply(interaction, tickets.WHY_NOT.gone);
  const questionsInput = new TextInputBuilder()
    .setCustomId('questions')
    .setLabel('Up to 5 Questions, One per Line')
    .setStyle(TextInputStyle.Paragraph)
    .setValue((panel.form ?? []).join('\n'))
    .setMaxLength(500)
    .setRequired(true);
  return interaction.showModal(new ModalBuilder()
    .setCustomId(`${tickets.FORMSET_ID}:${panel.id}`)
    .setTitle('Form Questions')
    .addComponents(new ActionRowBuilder().addComponents(questionsInput)));
}

// /ticket-config form-clear: removes a panel's form questions.
async function clearPanelForm(interaction) {
  const panel = await getPickedPanel(interaction);
  if (!panel) return privateReply(interaction, tickets.WHY_NOT.gone);
  await tickets.clearForm(panel.id);
  return privateReply(interaction, `**${panel.name}** has no form now.`);
}

// /ticket-config panel-mode: switches a panel between channel tickets and private thread tickets.
async function setPanelMode(interaction) {
  const panel = await getPickedPanel(interaction);
  if (!panel) return privateReply(interaction, tickets.WHY_NOT.gone);
  const isThread = interaction.options.getBoolean('thread');
  await tickets.setPanelMode(panel.id, isThread);
  return privateReply(
    interaction,
    isThread
      ? `**${panel.name}** makes private threads in <#${panel.channelId}> now. I need Create Private Threads, Send Messages in Threads and Manage Threads there.`
      : `**${panel.name}** makes channels now.`,
  );
}

// One line of the panel list: its name and channel, and whether it makes threads or has a form.
function describePanel(panel) {
  const threadNote = panel.thread ? ', threads' : '';
  const formNote = panel.form?.length ? `, **${panel.form.length}** form questions` : '';
  return `**${panel.name}** in <#${panel.channelId}>${threadNote}${formNote}`;
}

// /ticket-config panel-list: every panel on this server.
async function listPanels(interaction) {
  const panels = await tickets.guildPanels(interaction.guild.id);
  const panelLines = panels.length
    ? panels.map(describePanel).join('\n')
    : 'None. Make one with `/ticket-config panel-create`.';
  return privateReply(interaction, `**Panels**\n${panelLines}`);
}

// /ticket-config feedback: turns the DM that asks members to rate a closed ticket on or off.
async function setFeedback(interaction) {
  const isOn = interaction.options.getBoolean('on');
  await tickets.saveSettings(interaction.guild.id, (settings) => ({ ...settings, feedback: isOn }));
  return privateReply(
    interaction,
    isOn
      ? 'Members are asked to rate their ticket after it closes.'
      : 'Members are no longer asked to rate their tickets.',
  );
}

// /ticket-config autoclose: saves the auto-close rules that were given, then shows all of them.
// An option left empty keeps its saved value.
async function setAutoClose(interaction) {
  const { options } = interaction;
  const savedSettings = await tickets.saveSettings(interaction.guild.id, (settings) => ({
    ...settings,
    autoclose: {
      inactiveHours: options.getInteger('inactive_hours') ?? settings.autoclose.inactiveHours,
      noResponseHours: options.getInteger('no_response_hours') ?? settings.autoclose.noResponseHours,
      onLeave: options.getBoolean('on_leave') ?? settings.autoclose.onLeave,
    },
  }));
  const { autoclose } = savedSettings;
  return privateReply(
    interaction,
    `**Auto-Close**\nNo message for: ${hoursOrOff(autoclose.inactiveHours)}\nNo staff answer for: ${hoursOrOff(autoclose.noResponseHours)}\nOpener leaves the server: ${autoclose.onLeave ? 'On' : 'Off'}`,
  );
}

// /ticket-config viewstaff: the ticket admin and support roles, and who is blacklisted.
async function showStaff(interaction) {
  const settings = await tickets.getSettings(interaction.guild.id);
  const adminMentions = mentionList(settings.adminRoles, roleMention);
  const supportMentions = mentionList(settings.supportRoles, roleMention);
  const blacklistedMentions = mentionList(settings.blacklist, memberMention);
  return privateReply(
    interaction,
    `**Ticket Admins**\n${adminMentions}\n\n**Ticket Support**\n${supportMentions}\n\n**Blacklisted**\n${blacklistedMentions}`,
  );
}

// /ticket-config transcripts: where closed tickets' transcripts are posted.
async function setTranscriptChannel(interaction) {
  const channel = interaction.options.getChannel('channel');
  await tickets.saveSettings(interaction.guild.id, (settings) => ({
    ...settings,
    transcriptChannelId: channel.id,
  }));
  return privateReply(interaction, `Transcripts go to ${channel}.`);
}

// /ticket-config addsupport and removesupport: makes a role ticket support, or takes it away.
async function setSupportRole(interaction) {
  const role = interaction.options.getRole('role');
  const isAdding = interaction.options.getSubcommand() === 'addsupport';
  await tickets.toggleIn(interaction.guild.id, 'supportRoles', role.id, isAdding);
  return privateReply(
    interaction,
    isAdding ? `${role} is now ticket support.` : `${role} is no longer ticket support.`,
  );
}

// /ticket-config blacklist: blocks a member or role from opening tickets,
// or unblocks one already blocked.
async function toggleBlacklisted(interaction) {
  const settings = await tickets.getSettings(interaction.guild.id);
  const memberOrRole = interaction.options.getMentionable('user_or_role');
  const isBlocking = !settings.blacklist.includes(memberOrRole.id);
  await tickets.toggleIn(interaction.guild.id, 'blacklist', memberOrRole.id, isBlocking);
  return privateReply(
    interaction,
    isBlocking
      ? `${memberOrRole} can no longer open tickets.`
      : `${memberOrRole} can open tickets again.`,
  );
}

// /ticket-config addadmin and removeadmin: gives a role ticket admin access, or takes it away.
// Admin roles only: a single member gets no role list entry, so admins are roles.
async function setAdminRole(interaction) {
  const memberOrRole = interaction.options.getMentionable('user_or_role');
  const isRole = 'permissions' in memberOrRole && !memberOrRole.user;
  if (!isRole) {
    return privateReply(interaction, 'Ticket admin is given to a role. Pick a role, then give it to the member.');
  }
  const isAdding = interaction.options.getSubcommand() === 'addadmin';
  await tickets.toggleIn(interaction.guild.id, 'adminRoles', memberOrRole.id, isAdding);
  return privateReply(
    interaction,
    isAdding
      ? `${memberOrRole} is now ticket admin.`
      : `${memberOrRole} is no longer ticket admin.`,
  );
}

// The function each subcommand runs. addadmin and removeadmin are the fallback in `execute`.
const SUBCOMMAND_HANDLERS = {
  setup:           setUpTickets,
  'panel-create':  previewNewPanel,
  'panel-delete':  deletePickedPanel,
  'form-set':      showFormQuestionsPopup,
  'form-clear':    clearPanelForm,
  'panel-mode':    setPanelMode,
  'panel-list':    listPanels,
  feedback:        setFeedback,
  autoclose:       setAutoClose,
  viewstaff:       showStaff,
  transcripts:     setTranscriptChannel,
  addsupport:      setSupportRole,
  removesupport:   setSupportRole,
  blacklist:       toggleBlacklisted,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ticket-config')
    .setDescription('Staff: set up tickets, panels, staff and the blacklist.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) => subcommand
      .setName('setup')
      .setDescription('Make the Ticket Admin and Ticket Support roles, a transcripts channel and a ticket category.'))
    .addSubcommand((subcommand) => subcommand
      .setName('panel-create')
      .setDescription('Make a panel: you see a preview before it is posted.')
      .addStringOption((option) => option
        .setName('name')
        .setDescription('The panel title')
        .setRequired(true))
      .addChannelOption((option) => option
        .setName('channel')
        .setDescription('Where to post it. Leave empty for here.')
        .addChannelTypes(...TEXT_CHANNEL_TYPES))
      .addChannelOption((option) => option
        .setName('category')
        .setDescription('Where its tickets are made')
        .addChannelTypes(ChannelType.GuildCategory))
      .addRoleOption((option) => option
        .setName('support_role')
        .setDescription('Staff for this panel only. Leave empty for the server\'s support roles.'))
      .addStringOption((option) => option
        .setName('message')
        .setDescription('The text on the panel and in each ticket'))
      .addStringOption((option) => option.setName('button').setDescription('The button\'s label'))
      .addBooleanOption((option) => option
        .setName('thread')
        .setDescription('Make each ticket a private thread in the panel\'s channel instead of a channel')))
    .addSubcommand((subcommand) => subcommand
      .setName('panel-mode')
      .setDescription('Switch a panel between channel tickets and thread tickets.')
      .addStringOption(panelOption)
      .addBooleanOption((option) => option
        .setName('thread')
        .setDescription('True = private threads, false = channels')
        .setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('panel-delete')
      .setDescription('Delete a panel and its message.')
      .addStringOption(panelOption))
    .addSubcommand((subcommand) => subcommand.setName('panel-list').setDescription('Every panel.'))
    .addSubcommand((subcommand) => subcommand
      .setName('form-set')
      .setDescription('Ask questions before a ticket opens.')
      .addStringOption(panelOption))
    .addSubcommand((subcommand) => subcommand
      .setName('form-clear')
      .setDescription('Remove a panel\'s form.')
      .addStringOption(panelOption))
    .addSubcommand((subcommand) => subcommand
      .setName('feedback')
      .setDescription('Ask members to rate and comment on a ticket in a DM after it closes.')
      .addBooleanOption((option) => option
        .setName('on')
        .setDescription('On or off')
        .setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('autoclose')
      .setDescription('Close tickets by themselves. With no options, shows the rules.')
      .addIntegerOption((option) => option
        .setName('inactive_hours')
        .setDescription('Close after this many hours with no message (0 = off)')
        .setMinValue(0)
        .setMaxValue(720))
      .addIntegerOption((option) => option
        .setName('no_response_hours')
        .setDescription('Close after this many hours with no staff answer (0 = off)')
        .setMinValue(0)
        .setMaxValue(720))
      .addBooleanOption((option) => option
        .setName('on_leave')
        .setDescription('Close a ticket when its opener leaves the server')))
    .addSubcommand((subcommand) => subcommand
      .setName('addadmin')
      .setDescription('Give a member or role ticket admin access.')
      .addMentionableOption(userOrRoleOption))
    .addSubcommand((subcommand) => subcommand
      .setName('removeadmin')
      .setDescription('Take ticket admin access away.')
      .addMentionableOption(userOrRoleOption))
    .addSubcommand((subcommand) => subcommand
      .setName('addsupport')
      .setDescription('Make a role ticket support.')
      .addRoleOption(roleOption))
    .addSubcommand((subcommand) => subcommand
      .setName('removesupport')
      .setDescription('Take ticket support away from a role.')
      .addRoleOption(roleOption))
    .addSubcommand((subcommand) => subcommand
      .setName('viewstaff')
      .setDescription('Who has ticket admin and support access.'))
    .addSubcommand((subcommand) => subcommand
      .setName('blacklist')
      .setDescription('Block or unblock a member or role from opening tickets.')
      .addMentionableOption(userOrRoleOption))
    .addSubcommand((subcommand) => subcommand
      .setName('transcripts')
      .setDescription('Where closed tickets\' transcripts are posted.')
      .addChannelOption((option) => option
        .setName('channel')
        .setDescription('Channel')
        .addChannelTypes(...TEXT_CHANNEL_TYPES)
        .setRequired(true))),

  // Answers the `panel` option with up to 25 of this server's panels whose name holds the typed text.
  async autocomplete(interaction) {
    const typed = interaction.options.getFocused().toLowerCase();
    const panels = (await tickets.guildPanels(interaction.guildId))
      .filter((panel) => panel.name.toLowerCase().includes(typed));
    return interaction.respond(panels
      .slice(0, 25)
      .map((panel) => ({ name: panel.name.slice(0, 100), value: panel.id })));
  },

  // Runs the subcommand's handler. Anything else is addadmin or removeadmin.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    const runSubcommand = SUBCOMMAND_HANDLERS[interaction.options.getSubcommand()] ?? setAdminRole;
    return runSubcommand(interaction);
  },
};
