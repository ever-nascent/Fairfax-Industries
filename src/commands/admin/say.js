// /say, for staff with Manage Messages: post a plain message as the Bot in a channel.
// Same checks and ping as /embed, in embed.js.
const { TextInputStyle } = require('discord.js');
const { announce, commandData } = require('./embed');

module.exports = {
  data: commandData('say', 'Staff: post a message as the Bot in a channel.'),
  execute: (interaction) => announce(interaction, {
    modalTitle: 'Say Message',
    // 1900 leaves room for the ping line under Discord's 2000.
    inputs: [['message', 'Message', TextInputStyle.Paragraph, 1900]],
    build: (fields) => ({ content: fields.message.trim() }),
  }),
};
