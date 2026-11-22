// /managetags add|delete|list: ticket tags, text snippets staff send with /ticket tag.
// Ticket admins only. A slash command.
// `data` is what Discord shows (name, description, options); `execute` runs when someone uses it.
// Rules: utils/server/tickets.js. The text pop-up: components/tickets.js.
const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const { privateReply } = require('../../utils/embeds');
const tickets = require('../../utils/server/tickets');

// The required tag `id` option.
const tagOption = (option) => option.setName('id').setDescription('The tag id').setRequired(true);

// One tag as a line of /managetags list: its id, then the start of its text on one line.
const describeTag = (tag) => `\`${tag.id}\`: ${tag.content.replace(/\s+/g, ' ').slice(0, 60)}`;

// /managetags list: every tag in this server.
async function listTags(interaction) {
  const tags = await tickets.guildTags(interaction.guildId);
  const tagLines = tags.length
    ? tags.map(describeTag).join('\n')
    : 'None. Make one with `/managetags add`.';
  return privateReply(interaction, `**Tags**\n${tagLines}`.slice(0, 4000));
}

// /managetags delete: deletes the tag, or says there is no such tag.
async function deleteTagById(interaction, tagId) {
  const isDeleted = await tickets.deleteTag(interaction.guildId, tagId);
  return privateReply(
    interaction,
    isDeleted ? `Deleted the tag \`${tagId}\`.` : `There is no tag \`${tagId}\`.`,
  );
}

// /managetags add: opens the pop-up for the tag's text, filled in when the tag already exists.
// Saving what staff type is components/tickets.js.
async function openTagEditor(interaction, tagId) {
  if (!tickets.TAG_ID.test(tagId)) return privateReply(interaction, tickets.WHY_NOT.tagId);
  const existingTag = await tickets.getTag(interaction.guildId, tagId);
  const contentInput = new TextInputBuilder()
    .setCustomId('content')
    .setLabel('The Text to Send')
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(2000)
    .setRequired(true)
    .setValue(existingTag?.content ?? '');
  const modal = new ModalBuilder()
    .setCustomId(`${tickets.TAGSET_ID}:${tagId}`)
    .setTitle(`Tag: ${tagId}`)
    .addComponents(new ActionRowBuilder().addComponents(contentInput));
  return interaction.showModal(modal);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('managetags')
    .setDescription('Ticket admins: the tags staff send with /ticket tag.')
    .addSubcommand((subcommand) =>
      subcommand
        .setName('add')
        .setDescription('Make a tag or change one.')
        .addStringOption(tagOption),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName('delete')
        .setDescription('Delete a tag.')
        .addStringOption((option) => tagOption(option).setAutocomplete(true)),
    )
    .addSubcommand((subcommand) =>
      subcommand.setName('list').setDescription('Every tag.'),
    ),

  // Fills in the list under the `id` option of `delete`: the tags whose id has the typed text.
  async autocomplete(interaction) {
    const typed = interaction.options.getFocused().toLowerCase();
    const tags = await tickets.guildTags(interaction.guildId);
    const choices = tags
      .filter((tag) => tag.id.includes(typed))
      .slice(0, 25)
      .map((tag) => ({ name: tag.id, value: tag.id }));
    return interaction.respond(choices);
  },

  // Ticket admins only. `list` needs no tag; `delete` and `add` work on the typed tag id.
  async execute(interaction) {
    const settings = await tickets.getSettings(interaction.guildId);
    if (!tickets.isAdmin(settings, interaction.member, interaction.memberPermissions)) {
      return privateReply(interaction, 'Only ticket admins can manage tags.');
    }
    const subcommandName = interaction.options.getSubcommand();
    if (subcommandName === 'list') return listTags(interaction);
    const tagId = interaction.options.getString('id').trim().toLowerCase();
    if (subcommandName === 'delete') return deleteTagById(interaction, tagId);
    return openTagEditor(interaction, tagId);
  },
};
