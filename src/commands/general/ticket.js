// /ticket open|close|add|remove|rename|claim|unclaim|transfer|switchpanel|tag, /ticket stats user|server:
// tickets.bot's ticket commands, grouped under one command. A slash command.
// `data` is what Discord shows: its name, description and options. `execute` runs when someone uses it.
// Rules and messages: utils/server/tickets.js; buttons: components/tickets.js.
const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { BRAND_COLOR } = require('../../config');
const { privateReply, replyEmbed } = require('../../utils/embeds');
const tickets = require('../../utils/server/tickets');

// The staff subcommands that work in any channel, not only inside a ticket.
// The stats group works anywhere too.
const ANYWHERE_STAFF_SUBCOMMANDS = ['tag', 'on-call', 'reopen'];
// The subcommands that only work in a channel ticket, not a thread one.
const CHANNEL_ONLY_SUBCOMMANDS = ['claim', 'unclaim', 'transfer', 'switchpanel'];

// Option builders for `data`. Each sets up one option on the builder Discord passes in.
const memberOrRoleOption = (option) => option
  .setName('user_or_role')
  .setDescription('A member or a role')
  .setRequired(true);
const panelOption = (option) => option
  .setName('panel')
  .setDescription('The panel')
  .setAutocomplete(true)
  .setRequired(true);

// The subcommands that work inside a ticket. Its staff and the member who opened it can close it.
// Everything else is for its staff only.
async function runTicketSubcommand(interaction, subcommand, settings) {
  const { guild, member, channel } = interaction;
  const ticket = await tickets.getTicket(channel.id);
  if (!ticket) return privateReply(interaction, tickets.WHY_NOT.notTicket);
  const panel = await tickets.getPanel(ticket.panelId);
  const isStaff = tickets.isStaff(settings, member, interaction.memberPermissions, panel);
  const isOpener = ticket.openerId === member.id;

  if (subcommand === 'close') {
    if (!isStaff && !isOpener) return privateReply(interaction, tickets.WHY_NOT.staff);
    await interaction.reply({ embeds: [replyEmbed('Closing this ticket. Saving the transcript.')] });
    const reason = interaction.options.getString('reason');
    return tickets.closeTicket(guild, channel, ticket, interaction.user, reason);
  }
  if (!isStaff) return privateReply(interaction, tickets.WHY_NOT.staff);

  if (subcommand === 'closerequest') return sendCloseRequest(interaction, ticket);
  if (subcommand === 'add' || subcommand === 'remove') {
    return changeAccess(interaction, ticket, subcommand === 'add');
  }
  if (subcommand === 'autoclose-exclude') return toggleAutoclose(interaction, ticket);
  if (subcommand === 'rename') return renameTicket(interaction);

  if (ticket.thread && CHANNEL_ONLY_SUBCOMMANDS.includes(subcommand)) {
    return privateReply(interaction, tickets.WHY_NOT.channelOnly);
  }
  if (subcommand === 'claim') {
    if (ticket.claimedBy) return privateReply(interaction, tickets.WHY_NOT.claimed);
    return assignClaimer(interaction, ticket, member.id);
  }
  if (subcommand === 'unclaim' || subcommand === 'transfer') {
    return handOffClaim(interaction, subcommand, settings, ticket, panel);
  }
  if (subcommand === 'switchpanel') return switchPanel(interaction, settings);
}

// /ticket on-call: puts the member on call for new thread tickets, or takes them off.
async function toggleOnCall(interaction) {
  const isOnCall = await tickets.toggleOnCall(interaction.guild.id, interaction.member.id);
  return privateReply(interaction, isOnCall
    ? 'You are on call. You are added and pinged in new thread tickets.'
    : 'You are off call.');
}

// /ticket reopen: opens a closed thread ticket again, found by its number.
async function reopenTicket(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const reopening = await tickets.reopenTicket(interaction.guild, interaction.options.getInteger('ticket_id'));
  const replyText = reopening.ok ? `Reopened ${reopening.thread}.` : tickets.WHY_NOT[reopening.reason];
  return interaction.editReply({ embeds: [replyEmbed(replyText)] });
}

// /ticket closerequest: asks the member who opened the ticket to confirm it can close.
async function sendCloseRequest(interaction, ticket) {
  const closeRequest = await tickets.requestClose(interaction.channel, ticket, interaction.user, {
    delayHours: interaction.options.getInteger('close_delay'),
    reason: interaction.options.getString('reason'),
  });
  if (!closeRequest.ok) return privateReply(interaction, tickets.WHY_NOT[closeRequest.reason]);
  return interaction.reply({ embeds: [replyEmbed('Sent the close request.')], flags: MessageFlags.Ephemeral });
}

// /ticket add|remove: gives a member or a role access to this ticket, or takes it away.
async function changeAccess(interaction, ticket, isAdding) {
  const memberOrRole = interaction.options.getMentionable('user_or_role');
  const isRole = 'permissions' in memberOrRole && !memberOrRole.user; // a Role has no `user`
  if (!isRole && memberOrRole.id === ticket.openerId && !isAdding) {
    return privateReply(interaction, 'You can\'t remove the person who opened the ticket.');
  }
  if (ticket.thread) return changeThreadMember(interaction, memberOrRole, isRole, isAdding);
  if (isRole) await changeRoleAccess(interaction.channel, memberOrRole.id, isAdding);
  else await changeMemberAccess(interaction, memberOrRole, isAdding);
  return interaction.reply({ embeds: [replyEmbed(accessChangedText(memberOrRole, isAdding))] });
}

// A thread has a member list, no roles. So a thread ticket adds or removes the member on the thread itself.
async function changeThreadMember(interaction, memberOrRole, isRole, isAdding) {
  if (isRole) return privateReply(interaction, 'A thread ticket takes members one at a time, not roles.');
  const threadMembers = interaction.channel.members;
  const isChanged = await (isAdding ? threadMembers.add(memberOrRole.id) : threadMembers.remove(memberOrRole.id))
    .then(() => true, () => false);
  if (!isChanged) {
    return privateReply(interaction, 'I could not change that member. They may not be on this server.');
  }
  return interaction.reply({ embeds: [replyEmbed(accessChangedText(memberOrRole, isAdding))] });
}

// A role in a channel ticket: may see it, write and attach files, or loses its own access again.
async function changeRoleAccess(channel, roleId, isAdding) {
  if (!isAdding) return channel.permissionOverwrites.delete(roleId);
  return channel.permissionOverwrites.edit(roleId, {
    ViewChannel: true,
    SendMessages: true,
    ReadMessageHistory: true,
    AttachFiles: true,
  });
}

// A member in a channel ticket: put on the ticket's user list or taken off it.
// Then the channel's access is set to match.
async function changeMemberAccess(interaction, memberOrUser, isAdding) {
  const memberId = memberOrUser.id ?? memberOrUser.user?.id;
  await updateTicketAccess(interaction, interaction.channel.id, (savedTicket) => ({
    ...savedTicket,
    users: [...savedTicket.users.filter((userId) => userId !== memberId), ...(isAdding ? [memberId] : [])],
  }));
}

// What everyone in the ticket is told after a member or role is added or removed.
const accessChangedText = (memberOrRole, isAdding) => (isAdding
  ? `Added ${memberOrRole} to this ticket.`
  : `Removed ${memberOrRole} from this ticket.`);

// Saves a change to the ticket, then sets who can see and write in its channel to match.
// `updateSavedTicket` gets the saved ticket and returns the new one.
async function updateTicketAccess(interaction, ticketId, updateSavedTicket) {
  await tickets.changeTicket(ticketId, updateSavedTicket);
  await tickets.applyAccess(interaction.guild, interaction.channel, await tickets.getTicket(ticketId));
}

// /ticket autoclose-exclude: stops auto-close for this ticket, or starts it again.
async function toggleAutoclose(interaction, ticket) {
  const isNowExcluded = !ticket.noAutoclose;
  await tickets.changeTicket(interaction.channel.id, (savedTicket) => ({
    ...savedTicket,
    noAutoclose: isNowExcluded,
  }));
  const replyText = isNowExcluded
    ? 'This ticket will not close by itself.'
    : 'This ticket can close by itself again.';
  return interaction.reply({ embeds: [replyEmbed(replyText)] });
}

// /ticket rename: renames the ticket's channel or thread. The trimmed name has to be 1 to 90 characters.
async function renameTicket(interaction) {
  const name = interaction.options.getString('name').trim();
  if (!name || name.length > 90) return privateReply(interaction, tickets.WHY_NOT.rename);
  await interaction.channel.setName(name);
  return interaction.reply({ embeds: [replyEmbed(`Renamed this ticket to **${interaction.channel.name}**.`)] });
}

// /ticket unclaim|transfer: only the claimer or a ticket admin can give a claimed ticket back or hand it on.
// A transfer only goes to someone who is staff on this ticket's panel.
async function handOffClaim(interaction, subcommand, settings, ticket, panel) {
  const { member } = interaction;
  if (!ticket.claimedBy) return privateReply(interaction, tickets.WHY_NOT.notClaimed);
  const isClaimer = ticket.claimedBy === member.id;
  if (!isClaimer && !tickets.isAdmin(settings, member, interaction.memberPermissions)) {
    return privateReply(interaction, tickets.WHY_NOT.notYours);
  }
  if (subcommand === 'unclaim') {
    await updateTicketAccess(interaction, interaction.channel.id, (savedTicket) => ({
      ...savedTicket,
      claimedBy: null,
    }));
    return interaction.reply({
      embeds: [replyEmbed(`${interaction.user} gave this ticket back. Any staff member can claim it.`)],
    });
  }
  const newClaimer = interaction.options.getMember('user');
  if (!newClaimer || !tickets.isStaff(settings, newClaimer, newClaimer.permissions, panel)) {
    return privateReply(interaction, 'That person is not ticket staff.');
  }
  return assignClaimer(interaction, ticket, newClaimer.id);
}

// /ticket switchpanel: moves the ticket to another panel and into its category.
// Then it sets who can see and write in it again.
async function switchPanel(interaction, settings) {
  const { guild, channel } = interaction;
  const newPanel = await tickets.getPanel(interaction.options.getString('panel'));
  if (!newPanel || newPanel.guildId !== guild.id) return privateReply(interaction, tickets.WHY_NOT.gone);
  await tickets.changeTicket(channel.id, (savedTicket) => ({ ...savedTicket, panelId: newPanel.id }));
  const categoryId = newPanel.categoryId ?? settings.categoryId;
  if (categoryId) await channel.setParent(categoryId, { lockPermissions: false });
  await tickets.applyAccess(guild, channel, await tickets.getTicket(channel.id));
  return interaction.reply({ embeds: [replyEmbed(`Moved this ticket to **${newPanel.name}**.`)] });
}

// Sets the claimer, updates who can write and says so.
async function assignClaimer(interaction, ticket, userId) {
  await updateTicketAccess(interaction, ticket.id, (savedTicket) => ({
    ...savedTicket,
    claimedBy: userId,
  }));
  return interaction.reply({ embeds: [replyEmbed(`<@${userId}> is handling this ticket.`)] });
}

// /ticket tag: one of the server's saved tags, sent in this channel.
async function sendTag(interaction) {
  const tagId = interaction.options.getString('id');
  const tag = await tickets.getTag(interaction.guildId, tagId);
  if (!tag) return privateReply(interaction, `There is no tag \`${tagId.slice(0, 40)}\`. Pick one from the list.`);
  // Never @everyone or a role.
  return interaction.reply({ content: tag.content, allowedMentions: { parse: ['users'] } });
}

// /ticket stats user|server: numbers from closed tickets saved since tickets were switched on.
async function statsReply(interaction, subcommand) {
  const ticketRecords = await tickets.statsData(interaction.guildId);
  const embed = subcommand === 'user'
    ? buildUserStatsEmbed(interaction.options.getUser('user') ?? interaction.user, ticketRecords)
    : buildServerStatsEmbed(ticketRecords);
  return interaction.reply({
    embeds: [embed.setFooter({ text: 'Counted from tickets closed since tickets were switched on.' })],
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
}

// The stats embed for one member: tickets opened and claimed, first answer time and rating.
function buildUserStatsEmbed(user, { history, feedback, open: openTickets }) {
  const userStats = tickets.userStats(user.id, history, feedback, openTickets);
  return new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(`Ticket Stats: ${user.username}`)
    .addFields(
      { name: 'Tickets Opened',            value: `**${userStats.opened}**`,            inline: true },
      { name: 'Tickets Claimed',           value: `**${userStats.claimed}**`,           inline: true },
      { name: 'First Answer Time',         value: tickets.duration(userStats.response), inline: true },
      { name: 'Rating of Claimed Tickets', value: tickets.stars(userStats.ratings) },
    );
}

// The stats embed for the whole server: ticket counts, answer time, length, rating and the top claimers.
function buildServerStatsEmbed({ history, feedback, open: openTickets }) {
  const serverStats = tickets.serverStats(history, feedback, openTickets);
  return new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle('Ticket Stats: Server')
    .addFields(
      { name: 'Tickets Opened',    value: `**${serverStats.opened}**`,            inline: true },
      { name: 'Open Now',          value: `**${serverStats.open}**`,              inline: true },
      { name: 'Closed',            value: `**${serverStats.closed}**`,            inline: true },
      { name: 'First Answer Time', value: tickets.duration(serverStats.response), inline: true },
      { name: 'Ticket Length',     value: tickets.duration(serverStats.length),   inline: true },
      { name: 'Rating',            value: tickets.stars(serverStats.ratings),     inline: true },
      { name: 'Most Claims',       value: topClaimersText(serverStats.top) },
    );
}

// The staff with the most claimed tickets, one numbered line each, or None.
// `topClaimers` is a list of [member id, claim count] pairs.
function topClaimersText(topClaimers) {
  if (!topClaimers.length) return 'None';
  return topClaimers
    .map(([memberId, claimCount], place) => `**${place + 1}.** <@${memberId}>: **${claimCount}**`)
    .join('\n');
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Open and manage support tickets.')
    .addSubcommand((subcommand) => subcommand
      .setName('open')
      .setDescription('Open a new ticket.')
      .addStringOption(panelOption))
    .addSubcommand((subcommand) => subcommand
      .setName('close')
      .setDescription('Close this ticket and save its transcript.')
      .addStringOption((option) => option.setName('reason').setDescription('Why it is closed')))
    .addSubcommand((subcommand) => subcommand
      .setName('closerequest')
      .setDescription('Ask the person who opened this ticket to confirm it can close.')
      .addIntegerOption((option) => option
        .setName('close_delay')
        .setDescription(`Hours until it closes by itself if they don't answer. Max ${tickets.MAX_DELAY_HOURS}.`)
        .setMinValue(1)
        .setMaxValue(tickets.MAX_DELAY_HOURS))
      .addStringOption((option) => option.setName('reason').setDescription('Why it can close')))
    .addSubcommand((subcommand) => subcommand
      .setName('add')
      .setDescription('Add a member or role to this ticket.')
      .addMentionableOption(memberOrRoleOption))
    .addSubcommand((subcommand) => subcommand
      .setName('remove')
      .setDescription('Remove a member or role from this ticket.')
      .addMentionableOption(memberOrRoleOption))
    .addSubcommand((subcommand) => subcommand
      .setName('rename')
      .setDescription('Rename this ticket.')
      .addStringOption((option) => option.setName('name').setDescription('The new name').setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('reopen')
      .setDescription('Open a closed thread ticket again.')
      .addIntegerOption((option) => option
        .setName('ticket_id')
        .setDescription('The ticket number. ticket-0007 is 7.')
        .setMinValue(1)
        .setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('on-call')
      .setDescription('Be added and pinged on new thread tickets. Run again to stop.'))
    .addSubcommand((subcommand) => subcommand
      .setName('autoclose-exclude')
      .setDescription('Stop or start auto-close for this ticket.'))
    .addSubcommand((subcommand) => subcommand.setName('claim').setDescription('Take this ticket.'))
    .addSubcommand((subcommand) => subcommand.setName('unclaim').setDescription('Give this ticket back.'))
    .addSubcommand((subcommand) => subcommand
      .setName('transfer')
      .setDescription('Hand a claimed ticket to another staff member.')
      .addUserOption((option) => option.setName('user').setDescription('Who takes it').setRequired(true)))
    .addSubcommand((subcommand) => subcommand
      .setName('switchpanel')
      .setDescription('Move this ticket to another panel.')
      .addStringOption(panelOption))
    .addSubcommand((subcommand) => subcommand
      .setName('tag')
      .setDescription('Staff: send a saved tag here. Tags are made with /managetags.')
      .addStringOption((option) => option
        .setName('id')
        .setDescription('The Tag')
        .setAutocomplete(true)
        .setRequired(true)))
    .addSubcommandGroup((group) => group
      .setName('stats')
      .setDescription('Staff: ticket statistics.')
      .addSubcommand((subcommand) => subcommand
        .setName('user')
        .setDescription('Ticket statistics for one member.')
        .addUserOption((option) => option.setName('user').setDescription('Who. Leave empty for you.')))
      .addSubcommand((subcommand) => subcommand
        .setName('server')
        .setDescription('Ticket statistics for the whole server.'))),

  // Lists the panels as they type, or the saved tags for `tag`.
  async autocomplete(interaction) {
    const typedText = interaction.options.getFocused().toLowerCase();
    if (interaction.options.getSubcommand() === 'tag') {
      const tags = await tickets.guildTags(interaction.guildId);
      return interaction.respond(tags
        .filter((tag) => tag.id.includes(typedText))
        .slice(0, 25)
        .map((tag) => ({ name: tag.id, value: tag.id })));
    }
    const panels = await tickets.guildPanels(interaction.guildId);
    return interaction.respond(panels
      .filter((panel) => panel.name.toLowerCase().includes(typedText))
      .slice(0, 25)
      .map((panel) => ({ name: panel.name.slice(0, 100), value: panel.id })));
  },

  // Runs the subcommand. Stats, tag, on-call and reopen are for staff and work in any channel.
  // open starts a new ticket. Everything else has to be run inside a ticket.
  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();
    const settings = await tickets.getSettings(interaction.guild.id);
    const isStatsSubcommand = interaction.options.getSubcommandGroup(false) === 'stats';

    if (isStatsSubcommand || ANYWHERE_STAFF_SUBCOMMANDS.includes(subcommand)) {
      if (!tickets.isStaff(settings, interaction.member, interaction.memberPermissions)) {
        return privateReply(interaction, tickets.WHY_NOT.staff);
      }
      if (isStatsSubcommand) return statsReply(interaction, subcommand);
      if (subcommand === 'tag') return sendTag(interaction);
      if (subcommand === 'on-call') return toggleOnCall(interaction);
      return reopenTicket(interaction);
    }

    if (subcommand === 'open') {
      return tickets.startOpen(interaction, await tickets.getPanel(interaction.options.getString('panel')));
    }

    return runTicketSubcommand(interaction, subcommand, settings);
  },
};
