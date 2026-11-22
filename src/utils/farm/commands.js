// What the farm commands (/farm base, /farm jungle, /farm lane, /farm siege) do when run. The replies are
// public; only the member who ran
// one can press its buttons..
const { getFarmUser, play } = require('./play');
const { pickView, homeView, heroView, targetView, roamView, notReady } = require('./views');

const start = (interaction) => interaction.deferReply();

// /farm base: pick a hero (first time), then the base screen with every target and its cooldown.
async function openBase(interaction) {
  await start(interaction);
  const record = await getFarmUser(interaction.user.id);
  return interaction.editReply(record.hero
    ? await homeView(interaction.member, record)
    : await pickView(interaction.member));
}

// /farm hero view: the hero screen (level, abilities, stats, items). No hero yet: pick one first.
async function openHero(interaction) {
  await start(interaction);
  const record = await getFarmUser(interaction.user.id);
  if (!record.hero) return interaction.editReply(await pickView(interaction.member));
  return interaction.editReply(await heroView(interaction.member, record));
}

// /farm hero unlock: the Unlock Hero screen (the Switch Hero screen's Unlock Hero button). No hero yet: pick
// one first (the first is free).
async function openUnlock(interaction) {
  await start(interaction);
  const record = await getFarmUser(interaction.user.id);
  return interaction.editReply(await pickView(interaction.member, null, record.hero ? record : null, 'unlock'));
}

// A target's details screen with Send (a camp, a lane's Guardian or Walker, the Mid-Boss or the siege). No
// hero yet: pick one first.
async function openTarget(interaction, key, lane) {
  await start(interaction);
  const record = await getFarmUser(interaction.user.id);
  return interaction.editReply(record.hero
    ? await targetView(interaction.member, key, record, Date.now(), lane)
    : await pickView(interaction.member));
}

// /farm jungle roam: goes straight to the result (a roam can't fail, so there is nothing to confirm).
async function runRoam(interaction) {
  await start(interaction);
  const record = await getFarmUser(interaction.user.id);
  if (!record.hero) return interaction.editReply(await pickView(interaction.member));
  const roamResult = await play(interaction.user.id, 'roam');
  if (roamResult.error === 'cooldown') return interaction.editReply({
    content: notReady('Roaming', roamResult.left),
    embeds: [],
    components: [],
    files: [],
  });
  return interaction.editReply(await roamView(roamResult.haul));
}

module.exports = { openBase, openHero, openUnlock, openTarget, runRoam };
