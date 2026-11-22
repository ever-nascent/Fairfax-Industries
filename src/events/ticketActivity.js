// Tickets: a message in a ticket channel remembers when it was written, for auto-close, and the first
// staff answer. Both go through utils/server/tickets.js `noteActivity`.
// An opener who leaves the server gets their tickets closed when auto-close is told to, through
// `closeForLeaver`. A file may export an array of events.
const tickets = require('../utils/server/tickets');

module.exports = [
  {
    name: 'messageCreate',
    async execute(message) {
      if (message.guild) await tickets.noteActivity(message);
    },
  },
  {
    name: 'guildMemberRemove',
    async execute(member) {
      await tickets.closeForLeaver(member.guild, member.id);
    },
  },
];
