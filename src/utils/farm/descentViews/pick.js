// The pick after a won room, and the run's build.
const { AttachmentBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { itemByName, TEMPERED } = require('../stats');
const { NO_ULT_IMBUE } = require('../items');
const { buffText, BRIDGE } = require('../buffs');
const { priceFor, SLOTS, UNLOCKS } = require('../levels');
const descentLogic = require('../descent');
const { pickPicture, choicesOf } = require('../descentCard');
const { rivalBuildView } = require('../enemyBuild');
const { powerupIcon, withIcon } = require('../icons');
const { soulsFile, plural, row, rivalFace, voiceLine, clock, titleCase, WIN, LOSS } = require('../views');
const { rejuvIcon } = require('../../format');
const {
  DBACK_ID, DBONUSSWAP_ID, DBUILD_ID, DFEED_ID, DIMBUE_ID, DRECRUIT_ID, DREROLL_ID, DREST_ID, DSKIP_ID,
  DSMASH_ID, DSWAP_ID, DTAKE_ID, DVIEW_ID, KIND_NAME, TRAVEL_ROOMS, abilityName, button, dembed, feedGain,
  giveUp, itemOpt, pct, pointMenu, roomTitle, runFace, runFields, the,
} = require('./shared');
const { VIEW_PROMPT, choiceAbout, runCard } = require('./room');

// ---- the pick: after a won room (with `run`, the fight's result on top), or redrawn while picking ----
// `animate`: the cylinder spins (the first time it is shown); `replace`: the choice the member picked with a
// full build (which item to give up).
// What happened in an event room (descent.js passEvent keeps it on the run as `event`): one line for the pick screen.
const upgradeCost = (ev) => ` It cost you **${pct(ev.from)}** to **${pct(ev.to)}** Health.`;
function eventText(ev, hero = 'You') {
  if (ev.action === 'rest') return `You rested and healed **${Math.round(ev.healed * 100)}%**.`;
  // the hero rooms
  if (ev.action === 'leave' && ev.kind === 'visit') return `You turned down **${the(ev.hero)}**.`;
  if (ev.action === 'leave' && ev.kind === 'rift') return 'You walked past the Rift and let them fight it out.';
  if (ev.action === 'burrow') return `**Mo & Krill** dug past **${plural(ev.rooms, 'room')}** to the boss. You gained **${plural(ev.rooms + 1, 'Level')}**.`;
  if (ev.action === 'harrow') return `**Nurse Harrow** treated you **${plural(ev.count, 'time')}**. Health **${pct(ev.from)}** to **${pct(ev.to)}**.`;
  if (ev.action === 'ghouls') return `**Graves** lent you **${plural(ev.count, 'Ghoul')}** until they fall or this Floor's boss is beaten. They cost you **${pct(ev.from)}** to **${pct(ev.to)}** Health.`;
  if (ev.action === 'accept') return {
    assistant: `**Sinclair's Spectral Assistant** follows you for the next **${plural(descentLogic.ASSISTANT.fights, 'fight')}**.`,
    plot: '**Paige** wrote you **Plot Armor**: the next time you would die with no Rejuv left, you live.',
    rescue: `**Ivy** promised to pluck you out of the next fight that would kill you, and take you back **${descentLogic.RESCUE.back}** rooms.`,
    venom: `**Vyper** poisoned your weapon for **${descentLogic.VENOM_ROOMS}** rooms.`,
    rats: '**The Rat King** sent you a Rat. More will follow while one stands.',
    smash: '**Billy** smashed the case.',
    doorway: "**The Doorman** placed a **Doorway** for you. At your next choice of doors, the door you do not pick stays open.",
  }[ev.deal];
  if (ev.action === 'replica') return ev.success
    ? `**Violet** painted an exact replica of your **${ev.name}**!${ev.replaced ? ` You gave up your **${ev.replaced}** for it.` : ''}`
    : `**Violet** ruined your **${ev.name}**. It's gone.`;
  if (ev.action === 'enhance') return ev.success
    ? `**McGinnis** enhanced your **${ev.name}**!${upgradeCost(ev)}`
    : `**McGinnis** tried to enhance your **${ev.name}**, but it didn't take.${upgradeCost(ev)}`;
  if (ev.action === 'repair') return `**McGinnis** repaired your **${ev.name}**. It is no longer Fragile.${upgradeCost(ev)}`;
  if (ev.action === 'upgrade') return ev.success
    ? `**McGinnis** upgraded your **${ev.name}** into **${ev.into}**.${upgradeCost(ev)}`
    : `**McGinnis** botched it: your **${ev.name}** is now **Fragile**.${upgradeCost(ev)}`;
  if (ev.action === 'stoke') return ev.burned ? `"Ahh, hell. Sorry, buddy. Old habits." **Infernus** burned your **${ev.name}** to ash. It is destroyed.`
    : `"${ev.stokes >= descentLogic.STOKE.burn.length ? 'There. Nobody\'s takin\' that any hotter.' : 'Smart. Took me years to learn that one.'}" **Infernus** tempered your **${ev.name}**: **+${pct(TEMPERED * ev.stokes)}** to its stats.`;
  if (ev.action === 'fuse') return ev.success
    ? `**Victor** stitched your **${ev.a}** and your **${ev.b}** into one **Abomination**. Both keep working and use **1** slot.`
    : `**Victor** failed to stitch your **${ev.a}** and your **${ev.b}**. Both are **Fragile** now.`;
  if (ev.action === 'lesson') return `**Dynamo** graded **${hero === 'You' ? 'you' : hero}**: **${ev.grade}**.\nLesson on **${descentLogic.kindName(ev.kind)}**: for the whole of Floor ${ev.floor}, you take **${pct(ev.power)}** less damage from them and deal **${pct(ev.power)}** more damage to them.`;
  if (ev.action === 'helper') return `**Rem** tucked a **Lil Helper** in beside you and fed it your **${ev.name}**. It fights beside you until it falls.`;
  if (ev.action === 'travel') return ev.door
    ? `**Mirage** opened a door for you. **${TRAVEL_ROOMS[ev.kind][0]}** is one of your next doors.`
    : `**Mirage** teleported you ahead. The next room is **${TRAVEL_ROOMS[ev.kind][0]}**.`;
  if (ev.action === 'capsule') return `**Paradox** sealed your ${ev.legendary ? 'Legendary ' : ''}**${ev.name}** in a **Time Capsule**. It comes back before this Floor ends.`;
  if (ev.action === 'turret') return `**McGinnis** took your **${ev.name}** for parts. Her **Mini Turret** fights beside you until it falls or this Floor's boss is beaten.`;
  if (ev.action === 'castling') return `**Solomon** took your **${ev.name}**. Pick what takes its place.`;
  if (ev.action === 'leave') return {
    urn: 'You left the Soul Urn where it was.',
    wounded: 'You left the wounded rival to it.',
    dealer: 'You left the Curiosity Dealer without a deal.',
    patron: 'You refused the blessing.',
    teleporter: 'You walked past the Teleporter.',
  }[ev.kind] ?? 'You moved on.';
  if (ev.action === 'urn') return `You picked up the **Soul Urn**. Carry it **${plural(ev.rooms, 'room')}** to deliver it.`;
  if (ev.action === 'recruit') return `**${ev.hero}** joined you for the next **${plural(ev.fights, 'fight')}**.`;
  if (ev.action === 'sell') return `The Curiosity Dealer took your **${ev.name}** and patched you up to **full health**.`;
  if (ev.action === 'swap') return `The Curiosity Dealer took your **${ev.name}**. Pick what you get for it.`;
  if (ev.action === 'bless') return `**The ${descentLogic.BOSSES[ev.by].name}** blessed you against the Patron at the bottom.`;
  if (ev.action === 'heal') return `**The ${descentLogic.BOSSES[ev.by].name}** restored you to **full health**.`;
  if (ev.action === 'empower') return `**The ${descentLogic.BOSSES[ev.by].name}** empowered you: **+${Math.round(descentLogic.EMPOWER * 100)}%** health, weapon damage and spirit power for the rest of the run.`;
  if (ev.action === 'ally') return `**The ${descentLogic.BOSSES[ev.by].name}** sent **${ev.hero}** to fight beside you for the next **${plural(ev.fights, 'fight')}**.`;
  if (ev.action === 'tinker') return `${hero} tinkered with their **${ev.name}**${ev.enhanced ? ', and it was a success!' : ', but did not succeed.'}`;
  const findEvent = ev.find;
  const found = findEvent.kind === 'little'
    ? `a **${buffText(findEvent.key, 1)}** buff, permanent for this run`
    : findEvent.kind === 'heal'
      ? `a moment's peace: you healed **${Math.round(findEvent.healed * 100)}%**`
      : `a ${withIcon(powerupIcon(findEvent.key), `**${BRIDGE[findEvent.key].name} Bridge Buff**`)}: ${BRIDGE[findEvent.key].text}, until this Floor's boss`;
  return `You broke open the crates and the Golden Statue and found ${found}.`;
}
// Violet's try, on a screen of its own before the pick: what happened, then Continue.
async function revealView(member, descent) {
  const ev = descent.event;
  const spec = descentLogic.specOf(descent, ev.room);
  const lines = ev.action !== 'replica' ? [eventText(ev, descent.hero)] // McGinnis' enhance / upgrade / repair
    : ev.success
      ? [
        '**Violet** painted an exact replica of your',
        `**${ev.name}**!`,
        ...(ev.replaced ? ['', `You gave up your **${ev.replaced}** for it.`] : []),
      ]
      : ['**Violet** ruined your', `**${ev.name}**. It's gone.`];
  lines.push('', `${descent.hero} reached **Level ${descent.level}**.`);
  const revealEmbed = dembed((ev.success ?? ev.mood !== 'critical') ? WIN : LOSS, descent.ascension ?? 0)
    .setTitle(roomTitle(spec))
    .setThumbnail('attachment://thumb.png')
    .setDescription(lines.join('\n'))
    .addFields(runFields(descent))
    .setFooter({ text: `Floor ${spec.floor} of ${descentLogic.FLOORS}` });
  const components = [row(
    button(`${DREST_ID}:${member.id}:${ev.room}:continue`, 'Continue', ButtonStyle.Success),
    button(`${DBUILD_ID}:${member.id}`, 'Your Build'),
  )];
  return { embeds: [revealEmbed], components, files: [soulsFile(), await rivalFace(ev.hero, ev.mood)] };
}
async function offerView(member, descent, { run = null, animate = false, replace = null } = {}) {
  const { offer } = descent;
  if (descent.event?.reveal && descent.event.room === offer.room) return revealView(member, descent);
  const spec = descentLogic.specOf(descent, offer.room);
  const rules = descentLogic.rules(descent);
  const cleared = spec.kind === 'boss'
    ? `${descentLogic.bossName(spec, true)} Defeated`
    : spec.kind === 'rival' ? `${spec.rival} Defeated` : `Room ${spec.room} Cleared`;
  // the title is always the ascension
  const offerEmbed = dembed(run ? WIN : undefined, descent.ascension ?? 0).setThumbnail('attachment://thumb.png');
  const lines = [];
  const addEvent = (text) => {
    if (lines.length) lines.push('');
    lines.push(text);
  };
  if (run) {
    const voice = voiceLine(descent.hero, spec.kind === 'rival' ? spec.rival : null).trim();
    if (voice) addEvent(voice);
    const unlocked = UNLOCKS(descent.level) > UNLOCKS(descent.level - 1)
      ? ` and unlocked **${abilityName(descent.hero, UNLOCKS(descent.level))}**`
      : '';
    addEvent(`${descent.hero} reached **Level ${descent.level}**${unlocked}${spec.kind === 'boss' ? `, and earnt +${rejuvIcon()}1 Rejuv` : ''}.`);
  }
  // an event room: what happened there, then its pick
  if (descent.event?.room === offer.room) addEvent(`${eventText(descent.event, descent.hero)}\n${descent.hero} reached **Level ${descent.level}**.`);
  if (descent.returned?.room === offer.room) addEvent(descent.returned.legendary
    ? `Your Legendary **${descent.returned.item}** shattered the Time Capsule. Its Cooldown was rerolled: **${Math.abs(Math.round((1 - descent.returned.mult) * 100))}% ${descent.returned.mult <= 1 ? 'shorter' : 'longer'}**.`
    : `The Time Capsule opened: your **${descent.returned.item}** is back after **${plural(descent.returned.rooms, 'room')}**, with a Cooldown **${Math.round((1 - descent.returned.mult) * 100)}% shorter**.`);
  if (offer.fed?.length) addEvent(`You fed the **Lil Helper** your offered **${offer.fed.join('**, **')}**.`);
  // the leaving ally's gift is a rival-style offer, but nobody was defeated for it
  const isAllyGift = descent.allyLeft?.room === offer.room;
  if (isAllyGift) addEvent(`**${descent.allyLeft.hero}** is strong enough to go on alone. As thanks, take any one Item from their build.`);
  if (descent.delivered?.room === offer.room) addEvent(`You delivered the **Soul Urn**: **${descent.delivered.buffs.map((buffName) => buffText(buffName, 1)).join('**, **')}**, permanent for this run.`);
  if (descent.shattered?.room === offer.room) addEvent(`${descent.shattered.why === 'health' ? `You fell below **${Math.round(descentLogic.FRAGILE_BREAK * 100)}%** health and` : `A ${rejuvIcon()}Rejuv went off and`} your Fragile ${descent.shattered.names.length > 1 ? 'Items' : 'Item'} shattered.\n**${descent.shattered.names.join('**, **')}** ${descent.shattered.names.length > 1 ? 'are' : 'is'} gone.`);
  const upgrades = new Set(offer.kind === 'items'
    ? offer.choices.filter((itemName) => priceFor(itemByName(itemName), descent.items).used.length)
    : []);
  const heal = `Heal **${Math.round(rules.skipHeal * 100)}%**`;
  const skipText = offer.kind === 'buffs'
    ? `Skip: ${heal}.`
    : offer.kind === 'legendaries'
      ? `Skip: Gain **${descentLogic.LEGEND_SKIP_BUFFS} Perma-Buffs**.`
      : `Skip: ${heal} and **${rules.skipBuffs} Perma-Buffs**.`;
  if (replace != null) {
    const name = offer.choices[replace];
    addEvent(`Your build is full at **${rules.maxItems}** Items. Choose an Item to give up for **${name}**. It is lost, and there are no souls in a run.`);
  } else if (offer.kind === 'buffs') addEvent(`Pick a Permanent Buff as a reward. ${skipText}`);
  else if (offer.kind === 'legendaries') addEvent(`Pick a legendary for the legendary slot${descent.legendary ? `, replacing ${descent.legendary},` : ''}, or ${skipText}`);
  else if (offer.rival) addEvent(`${isAllyGift ? '' : `${descent.hero} defeated ${the(offer.rival)}.\n\n`}Retrieve **1** Item from ${the(offer.rival)},${offer.recruit ? ` Recruit ${the(offer.rival)},\nor` : ' or'} Skip and Heal ${Math.round(rules.skipHeal * 100)}% HP and ${rules.skipBuffs} Perma-Buffs${descentLogic.slotsUsed(descent) >= rules.maxItems ? "\n\nYour build is full: an upgrade takes its part's place, anything else replaces an Item." : ''}`);
  else if (descent.smash) addEvent(`**Smash and Grab:** Take All **${offer.choices.length}** Items, each Fragile. Or ${skipText}${descentLogic.smashNeed(descent) ? ` You must give up **${descentLogic.smashNeed(descent)}** of your Items to make room.` : ''}`);
  else addEvent(`Pick **1 of ${offer.choices.length}** items, or ${skipText}${descentLogic.slotsUsed(descent) >= rules.maxItems ? ' Your build is full: an upgrade takes its part\'s place, anything else replaces an Item.' : ''}`);
  offerEmbed.setDescription(lines.join('\n'));
  // what each choice does: buffs all at once; an item only once it is picked in View Item (three in full was
  // too much to read)
  const about = offer.kind === 'buffs'
    ? offer.choices.map((choice, index) => choiceAbout(descent, index))
    : [VIEW_PROMPT];
  // buffs are short, so they share one field, a line each (a field per buff left a blank row between them)
  const fields = offer.kind === 'buffs'
    ? [{ name: 'Buff Choices', value: about.join('\n') }]
    : about.map((text, index) => ({ name: index ? '​' : 'Item Choices', value: text }));
  offerEmbed.addFields(...fields, ...runFields(descent));
  if (run) offerEmbed.addFields({ name: 'Fight Time', value: `**${clock(run.seconds)}**`, inline: true });
  const pic = offer.rival ? { png: (await rivalBuildView(
    offer.rival,
    offer.theirs,
  )).files[2].attachment } : await pickPicture({
    choices: choicesOf(offer, upgrades, rules.bossBuffs), animate: animate && replace == null,
    title: offer.kind === 'buffs'
      ? 'SELECT A BUFF'
      : offer.kind === 'legendaries' ? 'SELECT A LEGENDARY' : 'SELECT ITEMS',
    line: `${cleared.toUpperCase().replace(/[^A-Z0-9 ]/g, '')}`,
  });
  const file = replace != null ? new AttachmentBuilder(await runCard(descent), { name: 'hero.jpg' })
    : pic.gif
      ? new AttachmentBuilder(pic.gif, { name: 'pick.gif' })
      : new AttachmentBuilder(pic.png, { name: 'pick.png' });
  offerEmbed
    .setImage(`attachment://${replace != null ? 'hero.jpg' : pic.gif ? 'pick.gif' : 'pick.png'}`)
    .setFooter({ text: `Floor ${spec.floor} of ${descentLogic.FLOORS}  -  ${descent.room - 1} ${descent.room - 1 === 1 ? 'Room' : 'Rooms'} of ${descentLogic.LAST_ROOM} Cleared` });
  const components = [];
  if (replace != null) {
    // once each (dropdown values must differ); giveUp adds Violet's copy apart
    const all = [...new Set(SLOTS.flatMap((slot) => descent.items[slot]))];
    components.push(row(new StringSelectMenuBuilder()
      .setCustomId(`${DSWAP_ID}:${member.id}:${offer.room}:${replace}`)
      .setPlaceholder(titleCase(`Give Up an Item for ${offer.choices[replace]}`).slice(0, 150))
      .addOptions(giveUp(descent, all, itemOpt))));
    components.push(row(button(`${DBACK_ID}:${member.id}`, 'Back')));
  } else {
    const points = pointMenu(member.id, descent);
    if (points) components.push(points);
    const short = (itemName) => (offer.kind === 'buffs' ? buffText(itemName, rules.bossBuffs) : itemName);
    // a rival's whole build is too many for buttons: a dropdown
    const need = descentLogic.smashOpen(descent) ? descentLogic.smashNeed(descent) : 0;
    if (need) components.push(row(new StringSelectMenuBuilder()
      .setCustomId(`${DSMASH_ID}:${member.id}:${offer.room}`)
      .setPlaceholder(titleCase(`Give Up ${need} ${need === 1 ? 'Item' : 'Items'} to Take All`))
      .setMinValues(need)
      .setMaxValues(need)
      .addOptions(giveUp(descent, [...new Set(SLOTS.flatMap((slot) => descent.items[slot]))], itemOpt))));
    const picks = descentLogic.smashOpen(descent) ? (need
      ? []
      : [button(
        `${DSMASH_ID}:${member.id}:${offer.room}`,
        'Take All',
        ButtonStyle.Success,
      )]) : offer.rival ? [new StringSelectMenuBuilder()
        .setCustomId(`${DTAKE_ID}:${member.id}:${offer.room}`)
        .setPlaceholder(`Take an Item from ${the(offer.rival)}`)
      .addOptions(offer.choices.map((itemName, index) => ({
        label: itemName,
        value: String(index),
        description: `${KIND_NAME[itemByName(itemName).Slot]}, Tier ${itemByName(itemName).Tier}${SLOTS.some((slot) => descent.items[slot].includes(itemName)) ? ', enhances yours' : ''}${upgrades.has(itemName) ? `, upgrades ${priceFor(itemByName(itemName), descent.items).used.join(' + ')}` : ''}`.slice(0, 100),
      })))]
      : offer.choices.map((itemName, index) => button(
        `${DTAKE_ID}:${member.id}:${offer.room}:${index}`,
        short(itemName),
        ButtonStyle.Primary,
      ));
    if (offer.kind !== 'buffs') components.push(row(new StringSelectMenuBuilder()
      .setCustomId(`${DVIEW_ID}:${member.id}:${offer.room}`)
      .setPlaceholder('View Item')
      .addOptions(offer.choices.map((itemName, index) => ({
        label: `${offer.enhanced?.includes(itemName) ? '[Enhanced] ' : ''}${itemName}`,
        value: String(index),
      })))));
    const actions = [
      button(
        `${DSKIP_ID}:${member.id}:${offer.room}`,
        offer.kind === 'buffs'
          ? `Skip ; Heal ${Math.round(rules.skipHeal * 100)}%`
          : offer.kind === 'legendaries'
            ? `Skip ; Gain ${descentLogic.LEGEND_SKIP_BUFFS} Perma-Buffs`
            : `Skip ; Heal ${Math.round(rules.skipHeal * 100)}% and gain ${rules.skipBuffs} Buffs`,
        ButtonStyle.Danger,
      ),
      button(`${DBUILD_ID}:${member.id}`, 'Your Build'),
    ];
    if (offer.recruit) actions.push(button(
      `${DRECRUIT_ID}:${member.id}:${offer.room}`,
      `Recruit ${the(offer.recruit.hero)}`.slice(0, 80),
      ButtonStyle.Success,
    ).setDisabled(!!descent.ally));
    if (offer.kind === 'items' && !offer.rival) actions.push(button(
      `${DREROLL_ID}:${member.id}:${offer.room}`,
      `Reroll: ${descent.rerolls ?? rules.rerolls} Left`,
      ButtonStyle.Success,
    ).setDisabled((descent.rerolls ?? rules.rerolls) <= 0));
    // Rem's Lil Helper: the Items you are not taking can go to it
    if (descentLogic.helperOf(descent) && offer.kind === 'items' && !offer.rival && offer.choices.length > 0) {
      components.push(row(new StringSelectMenuBuilder()
        .setCustomId(`${DFEED_ID}:${member.id}:${offer.room}`)
        .setPlaceholder('Feed the Lil Helper an Item')
        .addOptions(offer.choices.map((itemName, index) => ({
          label: itemName,
          value: String(index),
          description: `${KIND_NAME[itemByName(itemName).Slot]}, Tier ${itemByName(itemName).Tier}: ${feedGain(itemName)}`.slice(0, 100),
        })))));
    }
    // Smash and Grab with a full build has no pick buttons (its dropdown takes all), and Discord rejects an empty row.
    if (picks.length) components.push(row(...picks));
    components.push(row(...actions));
  }
  // always the hero's own face: a visiting hero's (Violet's, McGinnis') stays on their own screens
  return { embeds: [offerEmbed], components, files: [soulsFile(), await runFace(descent), file] };
}
// ---- the run's build: the hero card (heroCard.js) with the run's level, abilities, items and stats ----
async function buildView(member, descent) {
  const card = await runCard(descent);
  const buildEmbed = dembed(undefined, descent.ascension ?? 0)
    .setTitle(`${descent.hero}  -  Level ${descent.level}  -  This Run`)
    .setImage('attachment://hero.jpg')
    .setThumbnail('attachment://thumb.png');
  const buffs = Object.entries(descent.buffs);
  if (buffs.length) buildEmbed.addFields({
    name: 'Permanent Buffs: This Run',
    value: buffs.map(([buffName, count]) => buffText(buffName, count)).join('\n'),
    inline: true,
  });
  if (descent.bridge?.length) buildEmbed.addFields({
    name: 'Big Buffs: This Floor',
    value: descent.bridge
      .map((buffName) => withIcon(powerupIcon(buffName), `${BRIDGE[buffName].name}: ${BRIDGE[buffName].text}`))
      .join('\n'),
    inline: true,
  });
  if (descent.enhanced?.length) buildEmbed.addFields({
    name: 'Enhanced Items',
    value: descent.enhanced.join('\n'),
    inline: true,
  });
  if (descentLogic.fragileOf(descent).length) buildEmbed.addFields({
    name: 'Fragile Items',
    value: descentLogic.fragileOf(descent).join('\n'),
    inline: true,
  });
  const imbued = Object.keys(descent.imbues);
  if (imbued.length) buildEmbed.addFields({
    name: 'Imbued',
    value: imbued
      .map((itemName) => `${itemName} into ${abilityName(descent.hero, descent.imbues[itemName])}`)
      .join('\n'),
    inline: true,
  });
  buildEmbed.setFooter({ text: 'This run\s build, items, and ability upgrades will not impact /farm hero\s.' });
  const components = [];
  const points = pointMenu(member.id, descent);
  if (points) components.push(points);
  components.push(row(button(`${DBACK_ID}:${member.id}`, 'Back')));
  return {
    embeds: [buildEmbed],
    components,
    files: [soulsFile(), await runFace(descent), new AttachmentBuilder(card, { name: 'hero.jpg' })],
  };
}
// Descend owns its build, so an imbue item must ask here rather than borrowing the
// farm hero's picker. There is no bypass: the run waits for t.
async function imbueView(member, descent) {
  const name = descent.imbuing;
  const slots = [1, 2, 3, 4].filter((slot) => slot <= UNLOCKS(descent.level)
    && (!NO_ULT_IMBUE.has(name) || slot !== 4));
  const imbueEmbed = dembed(undefined, descent.ascension ?? 0)
    .setTitle(`Imbue ${name}`)
    .setThumbnail('attachment://thumb.png')
    .setDescription(`Choose which unlocked ability receives **${name}**. This Item must be imbued before you can continue.`)
    .setFooter({ text: `Floor ${descentLogic.floorOf(descent.room)} of ${descentLogic.FLOORS}` });
  return {
    embeds: [imbueEmbed],
    components: [row(new StringSelectMenuBuilder()
      .setCustomId(`${DIMBUE_ID}:${member.id}`)
      .setPlaceholder(`Imbue ${name} into`)
      .addOptions(slots.map((slot) => ({
        label: abilityName(descent.hero, slot),
        value: String(slot),
        description: slot === 4 ? 'Ultimate' : `Ability ${slot}`,
      }))))],
    files: [soulsFile(), await runFace(descent)],
  };
}
async function bonusView(member, descent) {
  const pending = descent.pendingBonus;
  // everything but the item just upgraded into
  const all = [...new Set(SLOTS.flatMap((slot) => descent.items[slot]))].filter((itemName) => itemName !== pending.upgraded);
  const bonusEmbed = dembed(undefined, descent.ascension ?? 0)
    .setTitle('Upgrade Taken')
    .setThumbnail('attachment://thumb.png')
    .setDescription(`**${pending.upgraded}** replaced **${pending.used.join(' + ')}**.\n\n**BONUS: ${pending.name}**\nChoose an Item to give up for the bonus.`)
    .setImage('attachment://hero.jpg');
  return {
    embeds: [bonusEmbed],
    components: [row(new StringSelectMenuBuilder()
      .setCustomId(`${DBONUSSWAP_ID}:${member.id}`)
      .setPlaceholder(`Give Up an Item for ${pending.name}`)
      .addOptions(giveUp(descent, all, itemOpt)))],
    files: [soulsFile(), await runFace(descent), new AttachmentBuilder(await runCard(descent), { name: 'hero.jpg' })],
  };
}

module.exports = { eventText, offerView, buildView, imbueView, bonusView };
