// /auto-mod censor add|remove|list (Manage Server): the censored phrases. A slash command.
// `data` is what Discord shows (name, description, options); `execute` runs when someone uses it.
// Matching and deleting is utils/server/censor.js and events/censor.js.
const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { replyEmbed } = require('../../utils/embeds');
const { getPhrases, addPhrase, removePhrase } = require('../../utils/server/censor');

// Replies with a titled green embed only the person who used the command sees.
const replyTitled = (interaction, title, text) =>
  interaction.reply({ embeds: [replyEmbed(text).setTitle(title)], flags: MessageFlags.Ephemeral });

// /auto-mod censor list: every censored phrase, one per line.
async function showPhrases(interaction) {
  const phrases = await getPhrases(interaction.guildId);
  const text = phrases.length
    ? phrases.map((phrase) => `- ${phrase}`).join('\n')
    : 'Nothing censored yet.';
  return replyTitled(interaction, 'Censored Phrases', text.slice(0, 4000));
}

// /auto-mod censor add with commas in it: censors each phrase in turn and counts the ones
// already on the list.
async function addSeveralPhrases(interaction, phraseList) {
  const phrases = phraseList
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const addedPhrases = [];
  let skippedCount = 0;
  for (const phrase of phrases) {
    if (await addPhrase(interaction.guildId, phrase)) addedPhrases.push(phrase);
    else skippedCount++;
  }
  const skippedNote = skippedCount ? `, ${skippedCount} already on the list` : '';
  const text = `Added ${addedPhrases.length}${skippedNote}. Messages containing them will be deleted on sight.`;
  return replyTitled(interaction, `Now Censoring ${addedPhrases.length} Phrases`, text);
}

// /auto-mod censor add with one phrase.
async function addOnePhrase(interaction, phrase) {
  const isAdded = await addPhrase(interaction.guildId, phrase);
  if (isAdded) {
    return replyTitled(
      interaction,
      `Now Censoring: ${phrase}`,
      'Messages containing it will be deleted on sight.',
    );
  }
  return replyTitled(interaction, `Already Censored: ${phrase}`, 'It is already on the list.');
}

// /auto-mod censor add: one phrase, or several separated by commas.
function addPhrases(interaction) {
  const phrase = interaction.options.getString('phrase');
  if (phrase.includes(',')) return addSeveralPhrases(interaction, phrase);
  return addOnePhrase(interaction, phrase);
}

// /auto-mod censor remove: stops censoring a phrase.
async function removeCensoredPhrase(interaction) {
  const phrase = interaction.options.getString('phrase');
  const isRemoved = await removePhrase(interaction.guildId, phrase);
  if (isRemoved) {
    return replyTitled(
      interaction,
      `No Longer Censoring: ${phrase}`,
      'Messages containing it will be left alone.',
    );
  }
  return replyTitled(interaction, `Not Censored: ${phrase}`, "It isn't on the list.");
}

// The function each subcommand runs. `remove` is the fallback in `execute`.
const SUBCOMMAND_HANDLERS = {
  list: showPhrases,
  add:  addPhrases,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('auto-mod')
    .setDescription('Staff: the Shopkeeper keeps the shop clean.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommandGroup((group) =>
      group
        .setName('censor')
        .setDescription('Phrases that get deleted on sight.')
        .addSubcommand((subcommand) =>
          subcommand
            .setName('add')
            .setDescription('Censor a word or phrase. Whole words only.')
            .addStringOption((option) =>
              option
                .setName('phrase')
                .setDescription('Word or phrase; separate several with commas')
                .setMaxLength(1000)
                .setRequired(true),
            ),
        )
        .addSubcommand((subcommand) =>
          subcommand
            .setName('remove')
            .setDescription('Stop censoring a phrase.')
            .addStringOption((option) =>
              option
                .setName('phrase')
                .setDescription('Phrase to remove')
                .setMaxLength(100)
                .setRequired(true)
                .setAutocomplete(true),
            ),
        )
        .addSubcommand((subcommand) =>
          subcommand.setName('list').setDescription('Show the censored phrases.'),
        ),
    ),

  // Suggests up to 25 censored phrases that hold what staff typed.
  async autocomplete(interaction) {
    const typed = interaction.options.getFocused().toLowerCase();
    const phrases = await getPhrases(interaction.guildId);
    const choices = phrases
      .filter((phrase) => phrase.includes(typed))
      .slice(0, 25)
      .map((phrase) => ({ name: phrase, value: phrase }));
    await interaction.respond(choices);
  },

  // Runs the subcommand's handler. Anything else removes a phrase.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    // Only `censor` exists so far. More groups, like spam or links, go beside it.
    const subcommandName = interaction.options.getSubcommand();
    const runSubcommand = SUBCOMMAND_HANDLERS[subcommandName] ?? removeCensoredPhrase;
    return runSubcommand(interaction);
  },
};
