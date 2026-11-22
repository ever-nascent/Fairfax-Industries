// /farm: every Hero Farming command in one, so they sit together in Discord's list
// and one /command-channels rule covers them all.
// /farm base | siege, /farm hero view|unlock, /farm jungle camp|roam|midboss,
// /farm lane guardian|walker|wave, /farm descend run|stats|leaderboard.
// A slash command. `data` is what Discord shows: name, description, options.
// `execute` runs when someone uses it.
// `autocomplete` lists the member's unlocked heroes for /farm descend run.
// The screens: utils/farm/commands.js and utils/farm/descentViews.js; buttons: components/farm.js.
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { openBase, openTarget, openHero, openUnlock, runRoam } = require('../../utils/farm/commands');
const { LANES } = require('../../utils/farm/targets');
const { getFarmUser, hasHero } = require('../../utils/farm/play');
const { roster } = require('../../utils/farm/hero');
const {
  screen,
  firstHeroView,
  leaderboardView,
  statsView,
} = require('../../utils/farm/descentViews');
const { leaderboard, startRun, ascensionOf, MAX_ASCENSION } = require('../../utils/farm/descent');

const CAMP_TARGET_BY_TIER = { 1: 'small-camp', 2: 'medium-camp', 3: 'large-camp' };

// every lane has its own Guardian and Walker
const laneChoices = Object.entries(LANES).map(([laneKey, lane]) => ({
  name: `${lane.name}, ${lane.color}`,
  value: laneKey,
}));
const laneOption = (option) => option
  .setName('lane')
  .setDescription('Which lane')
  .setRequired(true)
  .addChoices(...laneChoices);

// A plain text reply only the member sees. Not the embed reply from utils/embeds.
const privateTextReply = (interaction, content) => (
  interaction.reply({ content, flags: MessageFlags.Ephemeral })
);

// /farm descend stats: the member's Descend records, privately.
async function showDescendStats(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const farmRecord = await getFarmUser(interaction.user.id);
  return interaction.editReply(statsView(interaction.member, farmRecord, await leaderboard()));
}

// /farm descend leaderboard: the server's deepest runs, posted publicly.
async function showDescendLeaderboard(interaction) {
  await interaction.deferReply();
  const farmRecord = await getFarmUser(interaction.user.id);
  return interaction.editReply(leaderboardView(interaction.member, await leaderboard(), farmRecord));
}

// The line that refuses a hero or ascension the member can't start with,
// or null when the start is fine.
function refusalFor(farmRecord, typedHero, hero, askedAscension) {
  if (!hero) return `There is no hero called **${typedHero}**.`;
  if (!hasHero(farmRecord, hero)) return `You haven't unlocked **${hero}** yet.`;
  if (askedAscension != null && askedAscension > ascensionOf(farmRecord)) {
    return `You have unlocked up to **Ascension ${ascensionOf(farmRecord)}**.`;
  }
  return null;
}

// /farm descend run: Hero Farming's roguelite mode, see utils/farm/descent.js.
// Public like the rest of the farm; only the runner can press its buttons.
// With a hero it starts the run at once, no dropdown; ascension defaults to the highest unlocked,
// like the start screen.
async function runDescend(interaction) {
  const farmRecord = await getFarmUser(interaction.user.id);
  const typedHero = interaction.options.getString('hero');
  const askedAscension = interaction.options.getInteger('ascension');
  const hero = typedHero && roster().find(
    (heroName) => heroName.toLowerCase() === typedHero.trim().toLowerCase(),
  );
  const startsNewRun = typedHero && !farmRecord.descent;

  // a hero or an ascension that can't be used: a private line, nothing posted
  const refusal = startsNewRun && refusalFor(farmRecord, typedHero, hero, askedAscension);
  if (refusal) return privateTextReply(interaction, refusal);

  await interaction.deferReply();
  // a first hero is picked here, then the start screen
  if (!farmRecord.hero) return interaction.editReply(await firstHeroView(interaction.member));
  if (startsNewRun) {
    await startRun(interaction.user.id, hero, undefined, askedAscension ?? ascensionOf(farmRecord));
  }
  const askedForAnotherRun = farmRecord.descent && (typedHero || askedAscension != null);
  if (askedForAnotherRun) {
    await interaction.followUp({
      content: 'You already have a run going. Here it is.',
      flags: MessageFlags.Ephemeral,
    });
  }
  const freshFarmRecord = await getFarmUser(interaction.user.id);
  return interaction.editReply(await screen(interaction.member, freshFarmRecord));
}

// A handler that opens this lane target in the lane the member picked.
const openLaneTarget = (target) => (interaction) => (
  openTarget(interaction, target, interaction.options.getString('lane'))
);

// what each subcommand runs, by its group; '' is no group: /farm base, /farm siege
const HANDLERS_BY_GROUP = {
  '': { base: openBase, siege: (interaction) => openTarget(interaction, 'siege') },
  hero: { view: openHero, unlock: openUnlock },
  jungle: {
    camp: (interaction) => openTarget(
      interaction,
      CAMP_TARGET_BY_TIER[interaction.options.getInteger('tier')],
    ),
    roam: runRoam,
    midboss: (interaction) => openTarget(interaction, 'mid-boss'),
  },
  // /farm lane wave is the 'waves' target, an endless run once a day per lane
  lane: {
    guardian: openLaneTarget('guardian'),
    walker: openLaneTarget('walker'),
    wave: openLaneTarget('waves'),
  },
  descend: { run: runDescend, stats: showDescendStats, leaderboard: showDescendLeaderboard },
};

const buildHeroGroup = (group) => group
  .setName('hero')
  .setDescription('Your Hero Farming hero.')
  .addSubcommand((subcommand) => subcommand
    .setName('view')
    .setDescription("Your hero's level, abilities, stats and items."))
  .addSubcommand((subcommand) => subcommand
    .setName('unlock')
    .setDescription('Unlock another hero with a Character Unlock Token.'));

const buildJungleGroup = (group) => group
  .setName('jungle')
  .setDescription('Send your hero into the jungle.')
  .addSubcommand((subcommand) => subcommand
    .setName('camp')
    .setDescription('Take on a camp of Haunts.')
    .addIntegerOption((option) => option
      .setName('tier')
      .setDescription('How tough the camp is')
      .setRequired(true)
      .addChoices(
        { name: 'Tier 1', value: 1 },
        { name: 'Tier 2', value: 2 },
        { name: 'Tier 3', value: 3 },
      )))
  .addSubcommand((subcommand) => subcommand
    .setName('roam')
    .setDescription("Roam for Crates, Sinner's Sacrifices and buffs that make your hero stronger for good."))
  .addSubcommand((subcommand) => subcommand
    .setName('midboss')
    .setDescription('Take on the Mid-Boss for a Rejuv.'));

const buildLaneGroup = (group) => group
  .setName('lane')
  .setDescription('Send your hero down a lane.')
  .addSubcommand((subcommand) => subcommand
    .setName('guardian')
    .setDescription('Take on a lane Guardian.')
    .addStringOption(laneOption))
  .addSubcommand((subcommand) => subcommand
    .setName('walker')
    .setDescription('Take on a Walker. Its lane Guardian must be down.')
    .addStringOption(laneOption))
  .addSubcommand((subcommand) => subcommand
    .setName('wave')
    .setDescription('Hold a lane against wave after wave of troopers.')
    .addStringOption(laneOption));

const buildDescendGroup = (group) => group
  .setName('descend')
  .setDescription('Take a hero down room after room, from level 0, picking items as you go.')
  .addSubcommand((subcommand) => subcommand
    .setName('run')
    .setDescription('Start a run, or carry on with the one you have.')
    .addStringOption((option) => option
      .setName('hero')
      .setDescription('Start at once with this hero')
      .setAutocomplete(true))
    .addIntegerOption((option) => option
      .setName('ascension')
      .setDescription('The Ascension to start at. Default is your highest.')
      .setMinValue(0)
      .setMaxValue(MAX_ASCENSION)))
  .addSubcommand((subcommand) => subcommand
    .setName('stats')
    .setDescription('Your Descend records and run counters.'))
  .addSubcommand((subcommand) => subcommand
    .setName('leaderboard')
    .setDescription("The server's deepest runs."));

module.exports = {
  data: new SlashCommandBuilder()
    .setName('farm')
    .setDescription('Hero Farming: your base and hero, the jungle, the lanes, the Base Siege and Descend.')
    .addSubcommand((subcommand) => subcommand
      .setName('base')
      .setDescription('Your hero and your base: pick a hero, see your cooldowns, send them out.'))
    .addSubcommand((subcommand) => subcommand
      .setName('siege')
      .setDescription('Besiege the enemy base: Base Guardians, both Shrines and the Patron in one go.'))
    .addSubcommandGroup(buildHeroGroup)
    .addSubcommandGroup(buildJungleGroup)
    .addSubcommandGroup(buildLaneGroup)
    .addSubcommandGroup(buildDescendGroup),

  // only /farm descend run hero autocompletes: the member's unlocked heroes
  async autocomplete(interaction) {
    const farmRecord = await getFarmUser(interaction.user.id);
    const typedText = interaction.options.getFocused().toLowerCase();
    const unlockedMatches = roster().filter(
      (heroName) => hasHero(farmRecord, heroName) && heroName.toLowerCase().includes(typedText),
    );
    return interaction.respond(unlockedMatches
      .slice(0, 25)
      .map((heroName) => ({ name: heroName, value: heroName })));
  },

  // Runs the handler for the subcommand used, found by its group in HANDLERS_BY_GROUP.
  execute(interaction) {
    const groupName = interaction.options.getSubcommandGroup(false) ?? '';
    const handler = HANDLERS_BY_GROUP[groupName][interaction.options.getSubcommand()];
    return handler(interaction);
  },
};
