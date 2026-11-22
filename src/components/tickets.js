// Ticket buttons: Open A Ticket on a panel, Close and Claim in a ticket.
// Button routes: each route has `matches` and `execute`. `matches` says by the customId prefix
// whether a click is the route's own. components/index.js lists every route file.
// The rules and messages: utils/server/tickets.js.
// The commands: commands/general/ticket.js, commands/admin/ticket-config.js.
const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const tickets = require('../utils/server/tickets');
const { privateReply, replyEmbed } = require('../utils/embeds');

const CLOSING_TEXT = 'Closing this ticket. Saving the transcript.';

// Route matchers for the buttons and pop-ups whose custom ids start with `<idPrefix>:`.
const isButtonFor = (idPrefix) => (interaction) =>
  interaction.isButton() && interaction.customId.startsWith(`${idPrefix}:`);
const isModalFor = (idPrefix) => (interaction) =>
  interaction.isModalSubmit() && interaction.customId.startsWith(`${idPrefix}:`);

// Swaps the close request message for `text`, with its buttons gone.
const replaceRequestWith = (interaction, text) =>
  interaction.update({ content: '', embeds: [replyEmbed(text)], components: [] });

// Whether the clicker is staff for this ticket, by the server's ticket settings and the
// ticket's panel.
async function isTicketStaff(interaction, ticket) {
  const settings = await tickets.getSettings(interaction.guildId);
  const panel = await tickets.getPanel(ticket.panelId);
  return tickets.isStaff(settings, interaction.member, interaction.memberPermissions, panel);
}

module.exports = [
  {
    name: 'tickets',
    label: 'Open a ticket',
    matches: isButtonFor(tickets.OPEN_ID),
    async execute(interaction) {
      const [, panelId] = interaction.customId.split(':');
      return tickets.startOpen(interaction, await tickets.getPanel(panelId));
    },
  },
  {
    name: 'tickets',
    label: 'Ticket form',
    matches: isModalFor(tickets.FORM_ID),
    // The form's answers: opens the ticket and posts them in it.
    async execute(interaction) {
      const [, panelId] = interaction.customId.split(':');
      const panel = await tickets.getPanel(panelId);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const answers = panel?.form ? tickets.answersOf(panel, interaction.fields) : [];
      const { guild, member } = interaction;
      const opening = await tickets.openTicket(guild, member, panel, answers);
      const openingText = opening.ok
        ? `Your ticket is open: ${opening.channel}`
        : tickets.WHY_NOT[opening.reason];
      return interaction.editReply({ embeds: [replyEmbed(openingText)] });
    },
  },
  {
    name: 'tickets',
    label: 'Form questions (staff)',
    matches: isModalFor(tickets.FORMSET_ID),
    // Staff typed a panel's questions.
    async execute(interaction) {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return privateReply(interaction, tickets.WHY_NOT.staff);
      }
      const [, panelId] = interaction.customId.split(':');
      const panel = await tickets.getPanel(panelId);
      if (!panel || panel.guildId !== interaction.guildId) {
        return privateReply(interaction, tickets.WHY_NOT.gone);
      }
      const typedQuestions = interaction.fields.getTextInputValue('questions');
      const questions = await tickets.setForm(panel.id, typedQuestions);
      if (!questions) return privateReply(interaction, tickets.WHY_NOT.noQuestions);
      return privateReply(interaction, `**${panel.name}** now asks **${questions.length}** questions before a ticket opens.`);
    },
  },
  {
    name: 'tickets',
    label: 'Tag text (staff)',
    matches: isModalFor(tickets.TAGSET_ID),
    // A ticket admin typed a tag's text.
    async execute(interaction) {
      const settings = await tickets.getSettings(interaction.guildId);
      if (!tickets.isAdmin(settings, interaction.member, interaction.memberPermissions)) {
        return privateReply(interaction, 'Only ticket admins can manage tags.');
      }
      const [, tagId] = interaction.customId.split(':');
      const tagText = interaction.fields.getTextInputValue('content');
      const saving = await tickets.saveTag(interaction.guildId, tagId, tagText);
      const savingText = saving.ok
        ? `Saved the tag \`${saving.tag.id}\`. Staff send it with \`/ticket tag\`.`
        : tickets.WHY_NOT[saving.reason];
      return privateReply(interaction, savingText);
    },
  },
  {
    name: 'tickets',
    label: 'Ticket rating',
    matches: isButtonFor(tickets.FEEDBACK_ID),
    // A star button in the opener's DM: saves the rating, then offers the optional comment pop-up.
    // Runs in a DM, so there is no server on the interaction.
    async execute(interaction) {
      const [, guildId, ticketNumber, stars] = interaction.customId.split(':');
      const savedFeedback = await tickets.saveFeedback(
        guildId,
        Number(ticketNumber),
        interaction.user.id,
        { rating: Number(stars) },
      );
      if (!savedFeedback) return privateReply(interaction, tickets.WHY_NOT.noFeedback);
      const ratingText = `rated ticket **${savedFeedback.number}**: **${savedFeedback.rating}** out of **5**.`;
      await tickets.tellFeedback(interaction.client, savedFeedback, ratingText);
      return interaction.showModal(tickets.commentModal(guildId, savedFeedback.number));
    },
  },
  {
    name: 'tickets',
    label: 'Ticket comment',
    matches: isModalFor(tickets.FEEDBACKC_ID),
    async execute(interaction) {
      const [, guildId, ticketNumber] = interaction.customId.split(':');
      const comment = interaction.fields.getTextInputValue('comment').trim();
      const savedFeedback = await tickets.saveFeedback(
        guildId,
        Number(ticketNumber),
        interaction.user.id,
        { comment: comment || null },
      );
      if (!savedFeedback) return privateReply(interaction, tickets.WHY_NOT.noFeedback);
      if (comment) {
        const commentText = `added a comment on ticket **${savedFeedback.number}**:\n>>> ${comment.slice(0, 1000)}`;
        await tickets.tellFeedback(interaction.client, savedFeedback, commentText);
      }
      const thanksText = `Thank you. You rated the ticket **${savedFeedback.rating ?? '-'}** out of **5**.`;
      if (interaction.isFromMessage()) {
        return interaction.update({ embeds: [replyEmbed(thanksText)], components: [] });
      }
      return privateReply(interaction, thanksText);
    },
  },
  {
    name: 'tickets',
    label: 'Close request answer',
    matches: isButtonFor(tickets.CREQ_ID),
    // Accept closes the ticket, Deny keeps it open. Only the person who opened it.
    async execute(interaction) {
      const [, channelId, answer] = interaction.customId.split(':');
      const ticket = await tickets.getTicket(channelId);
      if (!ticket?.closeRequest) return privateReply(interaction, tickets.WHY_NOT.noRequest);
      if (interaction.user.id !== ticket.openerId) {
        return privateReply(interaction, tickets.WHY_NOT.notOpener);
      }
      // 'd' is Deny
      if (answer === 'd') {
        await tickets.clearRequest(channelId);
        return replaceRequestWith(interaction, `${interaction.user} denied the close request. The ticket stays open.`);
      }
      await replaceRequestWith(interaction, CLOSING_TEXT);
      const closeReason = ticket.closeRequest.reason ?? 'Close request accepted.';
      const { guild, channel, user } = interaction;
      return tickets.closeTicket(guild, channel, ticket, user, closeReason);
    },
  },
  {
    name: 'tickets',
    label: 'Close a ticket',
    matches: isButtonFor(tickets.CLOSE_ID),
    async execute(interaction) {
      const ticket = await tickets.getTicket(interaction.channelId);
      if (!ticket) return privateReply(interaction, tickets.WHY_NOT.notTicket);
      const isStaff = await isTicketStaff(interaction, ticket);
      if (ticket.openerId !== interaction.user.id && !isStaff) {
        return privateReply(interaction, tickets.WHY_NOT.staff);
      }
      await interaction.reply({ embeds: [replyEmbed(CLOSING_TEXT)] });
      const { guild, channel, user } = interaction;
      return tickets.closeTicket(guild, channel, ticket, user, null);
    },
  },
  {
    name: 'tickets',
    label: 'Claim a ticket',
    matches: isButtonFor(tickets.CLAIM_ID),
    async execute(interaction) {
      const ticket = await tickets.getTicket(interaction.channelId);
      if (!ticket) return privateReply(interaction, tickets.WHY_NOT.notTicket);
      const isStaff = await isTicketStaff(interaction, ticket);
      if (!isStaff) return privateReply(interaction, tickets.WHY_NOT.staff);
      if (ticket.claimedBy) return privateReply(interaction, tickets.WHY_NOT.claimed);
      await tickets.changeTicket(
        ticket.id,
        (savedTicket) => ({ ...savedTicket, claimedBy: interaction.user.id }),
      );
      const claimedTicket = await tickets.getTicket(ticket.id);
      await tickets.applyAccess(interaction.guild, interaction.channel, claimedTicket);
      await interaction.message
        .edit({ components: [tickets.ticketButtons(ticket.id, true)] })
        .catch(() => null);
      return interaction.reply({ embeds: [replyEmbed(`${interaction.user} is handling this ticket.`)] });
    },
  },
];
