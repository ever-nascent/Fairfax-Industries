// What every Descend screen shares: custom ids, the Descend embed, hero deal text and the run's fields.
const path = require('node:path');
const { ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { HEROES: HERO_DATA, ABILITIES, itemByName, TEMPERED } = require('../stats');
const { buildHero } = require('../hero');
const { SLOTS, MAX_TIER, TIER_COSTS, UNLOCKS } = require('../levels');
const descentLogic = require('../descent');
const { drawbackLine } = require('../corruption');
const { abilityIcon } = require('../icons');
const { embed, picture, plural, row, barLine, heroText, rivalFace, stackLines } = require('../views');
const { HEROES } = require('../../heroes');
const { rejuvIcon } = require('../../format');
const { ASSETS } = require('../../art');

const DHERO_ID = 'farm_dhero'; // select (start screen): farm_dhero:<user id>:<ascension picked>, value = hero
// select (a first hero, picked from /farm descend): farm_dfirst:<user id>[:1], value = hero
const DFIRST_ID = 'farm_dfirst';
const DFIRSTPICK_ID = 'farm_dfirstpick'; // button "Select": farm_dfirstpick:<user id>:<hero>
const DASC_ID = 'farm_dasc'; // select (start screen): farm_dasc:<user id>:<hero picked or empty>, value = ascension
const DBEGIN_ID = 'farm_dbegin'; // button "Begin Descent": farm_dbegin:<user id>:<hero>:<ascension>
const DFIGHT_ID = 'farm_dfight'; // button "Fight": farm_dfight:<user id>:<room>
// button "Flee" (a rival room) / "Leave" (the Broker's stall): farm_dwalk:<user id>:<room>
const DWALK_ID = 'farm_dwalk';
const DBVIEW_ID = 'farm_dbview'; // select "View Item" (the Broker's stall): farm_dbview:<user id>:<room>, value = item
const DFRAGILE_ID = 'farm_dfragile'; // buttons (the Broker's stall): farm_dfragile:<user id>:<room>:take|mend
// select (the Broker's stall): farm_dcorrupt:<user id>:<room>, value = item to corrupt
const DCORRUPT_ID = 'farm_dcorrupt';
// button (the pick): farm_dtake:<user id>:<room>:<choice 0-2>; a rival's build is a select: farm_dtake:<user
// id>:<room>, value = choice
const DTAKE_ID = 'farm_dtake';
const the = (hero) => (hero === 'Lash' ? 'The Lash' : hero); // only Lash is called "The", like the game
// button "Recruit <rival>" under a beaten rival's pick: farm_drecruit:<user id>:<room>
const DRECRUIT_ID = 'farm_drecruit';
const DSKIP_ID = 'farm_dskip'; // button "Skip": farm_dskip:<user id>:<room>
const DREROLL_ID = 'farm_dreroll'; // button "Reroll": farm_dreroll:<user id>:<room>
// Billy: button Take All (farm_dsmash:<user id>:<room>), or the give-up select when the build is full (value
// = the Items given up)
const DSMASH_ID = 'farm_dsmash';
// select (a full build): farm_dswap:<user id>:<room>:<choice>, value = the item given up for it
const DSWAP_ID = 'farm_dswap';
const DPOINT_ID = 'farm_dpoint'; // select: farm_dpoint:<user id>, value = ability slot
const DBUILD_ID = 'farm_dbuild'; // button "Build": farm_dbuild:<user id>
const DBACK_ID = 'farm_dback'; // button "Back": farm_dback:<user id> (the run's current screen)
const DENEMY_ID = 'farm_denemy'; // button "View Enemy Build": farm_denemy:<user id>:<room> (a private message)
const DQUIT_ID = 'farm_dquit'; // button "Abandon Run": farm_dquit:<user id>, then farm_dquit:<user id>:yes
const DAGAIN_ID = 'farm_dagain'; // button "Descend Again" (the end of a run): farm_dagain:<user id>
const DIMBUE_ID = 'farm_dimbue'; // select: farm_dimbue:<user id>, value = ability slot for the pending item
const DBONUSSWAP_ID = 'farm_dbonusswap'; // select: farm_dbonusswap:<user id>, value = item given up for a pending BONUS
// buttons "Left Door" / "Right Door" (a door run, Nov 13): farm_ddoor:<user id>:<room>:<door index>
const DDOOR_ID = 'farm_ddoor';
const DREST_ID = 'farm_drest'; // buttons (a rest stop / a quiet corner): farm_drest:<user id>:<room>:rest|break
// select (a rest stop): farm_dtinker:<user id>:<room>, value = item to try to enhance
const DTINKER_ID = 'farm_dtinker';
const DDEAL_ID = 'farm_ddeal'; // selects (the Curiosity Dealer): farm_ddeal:<user id>:<room>:swap|sell, value = item
// select "View Item" (a rest stop): farm_dtview:<user id>:<room>, value = item (its enhanced bonuses)
const DTVIEW_ID = 'farm_dtview';
// select (a pick, with a Lil Helper): farm_dfeed:<user id>:<room>, value = the offered choice to feed it
const DFEED_ID = 'farm_dfeed';
// select "View Item" (an item or legendary pick): farm_dview:<user id>:<room>, value = choice 0-2
const DVIEW_ID = 'farm_dview';
const TOKEN_ICON = path.join(ASSETS, 'farm', 'icons', 'unlock-token.png');
const KIND_NAME = { Weapon: 'Weapon', Armor: 'Vitality', Tech: 'Spirit' };
// The author line: "Descend  -  Ascension N" on a run's screens, "Descend" where there is no run.
const dembed = (color, ascension = null) =>
  embed(color).setAuthor({
    name: ascension == null ? 'Descend' : `Descend  -  Ascension ${ascension}`,
    iconURL: 'attachment://souls.png',
  });
const button = (id, label, style = ButtonStyle.Secondary) =>
  new ButtonBuilder().setCustomId(id).setLabel(label.slice(0, 80)).setStyle(style);
const slugOf = (name) => HEROES.find((hero) => hero.name === name).slug;
const abilityName = (hero, slot) => ABILITIES[HERO_DATA[hero].BoundAbilities[slot].Key].Name;
const EVENT_TITLE = {
  urn: 'The Soul Urn',
  wounded: 'A Wounded Rival',
  dealer: 'The Curiosity Dealer',
  patron: "A Patron's Favor",
  teleporter: 'Teleporter',
  rift: 'The Rift',
  visit: 'A Hero',
};
// the wiki's Unstable Rift icon (the thumbnail)
const RIFT_PICTURE = path.join(ASSETS, 'farm', 'icons', 'unstable-rift.png');
const pct = (fraction) => `${Math.round(fraction * 100)}%`;
// A hero room: what the hero offers or asks for, in full (the room screen), and the items each deal can take.
function visitLines(guild, descent, spec) {
  const who = `${heroText(guild, spec.hero)}**${the(spec.hero)}**`;
  const [m1, m2] = [descentLogic.MINIONS.ghoul, descentLogic.MINIONS.turret];
  if (spec.deal === 'replica') {
    const lines = [`${who} sets down her brushes.`, '"Mind if I borrow something? Just for reference."', '',
      '**A Replica**', 'Lend her one of your Items and she paints an **exact copy** of it.',
      'Enhanced, Fragile or Corrupted, her artistic prowess knows no bounds!', '',
      '**Chances of Replication**',
      ...descentLogic.REPLICA_CHANCE.map((chance, index) => `Tier ${index + 1}: **${pct(chance)}**`), '',
      '**If she fails to replicate your Item, it will be destroyed.**', '',
      "Violet can't replicate Legendaries, after all,", 'no one can create a copy of a masterpiece.'];
    if (descent.replicaPick) lines.push(
      '',
      `She'll copy your **${descent.replicaPick}**, **${pct(descentLogic.replicaChance(descent.replicaPick))}**. Your build is full: choose an Item to give up for the replica.`,
    );
    else if (descentLogic.slotsUsed(descent) >= descentLogic.rules(descent).maxItems) lines.push(
      '',
      'Your build is full: if she succeeds, you give up an Item for the replica. You choose it before she tries.',
    );
    if (!descentLogic.replicables(descent).length) lines.push('', 'You hold no Items for her to copy.');
    return lines;
  }
  if (spec.deal === 'upgrade') {
    const pick = descent.tinkerPick;
    return [`${who} squints at your gear. "I can make that better. Probably."`, '',
      'Select an Item to have McGinnis Tinker with.', '',
      `**Enhance It:** **${pct(descentLogic.TINKER_CHANCE)}** chance. If she fails, nothing happens.`,
      `**Upgrade Item:** she tries to turn it into an Item it builds into, the one you choose. Tier 1 **${pct(descentLogic.MCGINNIS_CHANCE[0])}**, Tier 2 **${pct(descentLogic.MCGINNIS_CHANCE[1])}**, Tier 3 **${pct(descentLogic.MCGINNIS_CHANCE[2])}**. **If she fails, the Item turns Fragile.**`,
      '**Repair the Item:** a Fragile Item becomes a normal one. Always works.', '',
      `**Whatever she does costs ${pct(descentLogic.UPGRADE_COST)} of your current Health**, win or lose. You have **${pct(descent.health)}**, so **${pct(descent.health * (1 - descentLogic.UPGRADE_COST))}** after.`,
      ...(descent.upgradePick ? [
        '',
        `She'll try to upgrade your **${descent.upgradePick}**, **${pct(descentLogic.mcginnisChance(descent.upgradePick))}**. Choose the Item she aims for.`,
      ]
        : pick
          ? [
            '',
            `She's tinkering with your **${pick}**${descentLogic.fragileOf(descent).includes(pick) ? ', which is Fragile' : ''}. What should she do?`,
          ]
          : []),
      ...(descentLogic.workables(descent).length ? [] : ['', 'She has nothing to work on right now.'])];
  }
  if (spec.deal === 'fuse') {
    const { a: firstPart, b: secondPart } = descent.fusePick ?? {};
    return [`${who} cracks his knuckles. "Spare parts make the best monsters."`, '',
      '**Abomination**',
      'Pick 2 of your Items. Victor stitches them into 1 Item that keeps both effects and uses **1** slot.',
      '',
      '**Chances of Stitching**', `Two Tier 1 Items: **${pct(descentLogic.FUSE_CHANCE - 0.2)}**`,
      `Two Tier 4 Items: **${pct(descentLogic.FUSE_CHANCE - 0.8)}**`, '',
      '**If he fails to stitch your Items, both will turn Fragile.**',
      ...(firstPart
        ? [
          '',
          secondPart
            ? `Victor will stitch your **${firstPart}** to your **${secondPart}**, **${pct(descentLogic.fuseChance(firstPart, secondPart))}**.`
            : `Stitching your **${firstPart}**. Choose the second Item.`,
        ]
        : []),
      ...(descentLogic.fuseables(descent).length >= 2
        ? []
        : ['', 'You need **2** Items that are not already stitched together.'])];
  }
  if (spec.deal === 'doorway') return [`${who} bows, one gloved hand on a door that was not in this wall a moment ago.`, '"Allow me. At The Baroness, no door is ever truly closed."', '',
    `${abilityIcon('Doorway')} **Doorway**`.trim(),
    'At your next choice of doors, the door you do not pick stays open.',
    'When the room you picked is done, you can step back through and play the other room too.', '',
    'It works **1** time. Until then it waits for you.',
    ...(descent.doorway ? ['', 'You already have a Doorway waiting.'] : [])];
  if (spec.deal === 'burrow') return [`${who} dig through the floor in a spray of dirt.`, '"We know a shortcut. Hold your breath."', '',
    '**Burrow**',
    `They dig straight to this Floor's boss. Every room between is passed: you get its **Level**, and no pick and no find.`,
    '',
    `**${plural(descentLogic.floorBoss(spec.room) - spec.room - 1, 'room')}** to dig past.`, ...(descent.urn
      ? ['', 'You carry the Soul Urn. They will not dig with it.']
      : [])];
  if (spec.deal === 'harrow') {
    const count = descent.harrowN ?? 0;
    return [`${who} checks your chart and frowns. "Sit. This will cost you."`, '',
      '**Treatment**',
      `Each treatment heals **${pct(descentLogic.HARROW.heal)}** of your Max Health and costs **${descentLogic.HARROW.cost}** Perma-Buffs. You can have as many as you have Perma-Buffs for, and leave when you like.`,
      '',
      `You have **${descentLogic.buffTotal(descent)}** Perma-Buffs and **${pct(descent.health)}** Health.${count ? ` Treatments so far: **${count}**.` : ''}`, ...(descentLogic.buffTotal(descent) < descentLogic.HARROW.cost ? ['', 'You cannot pay for another treatment.'] : [])];
  }
  if (spec.deal === 'venom') return [`${who} unscrews a small vial and tips it over your weapon.`, '"Don\'t lick it. Seriously."', '',
    '**Poisoned Weapon**',
    `For the next **${descentLogic.VENOM_ROOMS}** rooms, every bullet you hit leaves a poison on the enemy.`, ...(descent.venom
      ? ['', 'Your weapon is already poisoned.']
      : [])];
  if (spec.deal === 'rats') return [`${who} whistles, and something small scurries out of the dark.`, `"Keep this one in your sight. They're my idiots, and now they're yours."`, '',
    '**A Rat of Ratannia**',
    `A Rat joins you. It bites, and each bite takes a little Bullet Resist off the enemy. After every fight you win with a Rat standing, another joins, up to **${descentLogic.RAT.cap}** Rats.`,
    '',
    `They stay until they fall or this Floor's boss is beaten. Every Rat has a name. Watch out for **Rabies Ronnie**.`];
  if (spec.deal === 'smash') return [`${who} spins his bat and grins at the next shop window.`, '"Why pick one? Let\'s smash the case and take the lot."', '',
    '**Smash and Grab**', 'At your next Item pick, you take every Item on the screen.', 'Each one is Fragile.', '',
    '**Fragile Items** are weaker, and shatter when you fall below **10%** Health or use a Rejuv.',
    'It works **1** time. A full build only keeps what fits.',
    ...(descent.smash ? ['', 'You already have a Smash and Grab waiting.'] : [])];
  if (spec.deal === 'stoke') {
    const stoke = descent.stoke;
    const count = stoke?.n ?? 0;
    const line = count > 1
      ? '"You sure? I know how this goes. I used to be the guy who never stopped."'
      : count
        ? '"There. That\'s got some heat in it now."'
        : '"Lemme see what you\'re carryin\', pal. First one\'s on the house."';
    return [`${who} snaps his fingers and a flame sits in his palm.`, line, '',
      '**Stoke the Fire**',
      `Hand him **1** Item. Each Stoke tempers it: **+${pct(TEMPERED)}** to its stats.`,
      'You can take it back after any Stoke and keep the heat it has.', '',
      '**Chances of Burning**',
      ...descentLogic.STOKE.burn.map((chance, index) => `Stoke ${index + 1}: **${pct(chance)}**`), '',
      '**If it burns, the Item is destroyed.**',
      ...(stoke ? [
        '',
        count
          ? `Your **${stoke.name}** is at **+${pct(TEMPERED * count)}**. The next Stoke burns it **${pct(descentLogic.STOKE.burn[count])}** of the time.`
          : `He is holding your **${stoke.name}**.`,
      ]
        : descentLogic.stokeables(descent).length ? [] : ['', 'You hold no Items he can temper.'])];
  }
  if (spec.deal === 'lesson') {
    const grade = descentLogic.gradeOf(descent);
    const next = descentLogic.floorOf(spec.room) + 1;
    return [`${who} straightens his tie. "Class is in session. Let me see how you've done, then I'll teach you what's waiting below."`, '',
      `**Floor ${next}: ${descentLogic.FLOOR_NAMES[next - 1]}**`,
      `You will meet: **${descentLogic.lessonKinds(spec.room).map((kind) => descentLogic.kindName(kind)).join('**, **')}**.`,
      '',
      '**The Lesson**',
      `Pick **1** Enemy to study. For the whole of Floor ${next}, you take less damage from it and deal more damage to it.`,
      '',
      '**Your Grade**',
      `Dynamo grades you on the Health you have kept. You have **${pct(descent.health)}**, so your Grade is **${grade.letter}**.`,
      descentLogic.GRADES.map((gradeRow) => `${gradeRow.letter} **${pct(gradeRow.power)}**`).join(', '),
      `Right now your Lesson is worth **${pct(grade.power)}**.`,
      ...(descent.lesson ? ['', 'You already have a Lesson running.'] : [])];
  }
  if (spec.deal === 'helper') return [`${who} tucks a small bundle into your arms. "This one's a Lil Helper. Feed it, and it grows on you."`, '',
    `${abilityIcon('Lil Helpers')} **Lil Helper**`.trim(),
    `It fights beside you until it falls. While it lives, you gain **${pct(descentLogic.HELPER.aura)}** Bullet Resist and Spirit Resist.`,
    '',
    `**Feed It an Item** to take it. That Item is gone for good. The Item's slot picks the stat, and each Tier is worth **${pct(descentLogic.HELPER.perTier)}**:`,
    '**Weapon** Items: its Damage', '**Vitality** Items: its Health', '**Spirit** Items: the Resist it gives you', '',
    'After that, every pick screen lets you feed it any Item you were offered and are not taking. There is no limit.',
    ...(descentLogic.helperOf(descent)
      ? ['', 'You already have a Lil Helper.']
      : descentLogic.fuseables(descent).length ? [] : ['', 'You hold no Items to feed it.'])];
  if (spec.deal === 'travel') return [`${who} unfolds a map that was not there a moment ago. "Name a room. I'll take you there."`, '',
    '**The Traveler**',
    'Pick the type of the next room. Mirage teleports you there with his ultimate, and it replaces the next room.',
    '',
    ...(descent.urn
      ? ['You carry the **Soul Urn**, so the Traveler will not take you.']
      : descentLogic.travelKinds(descent, spec.room).length ? [] : ['There is nowhere else to go from here.'])];
  if (spec.deal === 'capsule') return [`${who} turns a dial. "Lend me something. I'll give it back, and it will have had time to think."`, '',
    '**Time Capsule**',
    `Seal **1** Item in her capsule. It comes back at a random moment before this Floor ends. Its Cooldown is **${pct(descentLogic.CAPSULE.perRoom)}** shorter for every room it was away, for the rest of the run, and its slot stays reserved while it is gone.`,
    '',
    `Only Items with a Cooldown can be sealed. If it is your **Legendary**, it shatters the capsule when it comes back and its Cooldown is rerolled, anywhere from **${pct(1 - descentLogic.CAPSULE.legendary[0])}** shorter to **${pct(descentLogic.CAPSULE.legendary[1] - 1)}** longer.`,
    ...(descentLogic.capsulables(descent).length ? [] : ['', 'You hold no Item with a Cooldown for her to take.'])];
  if (spec.deal === 'turret') return [`${who} pats her Mini Turret. "She's yours for a while, if you've got a part to spare."`, '',
    `**Give her a Tier 1 or 2 Item** and her **${m2.name}** fights beside you until it falls or this Floor's boss is beaten. A Tier 2 Item builds a sturdier one: **${pct(m2.tiers[1] - 1)}** more Health and damage.`, ...(descentLogic.parts(descent).length ? [] : ['', 'You hold no Tier 1 or 2 Items to give her.'])];
  if (spec.deal === 'ghouls') {
    const have = descent.minions?.find((minion) => minion.kind === 'ghoul')?.count ?? 0;
    return [`${who} rattles her jar. "Take a few of mine. They don't bite. Much."`, '',
      `Up to **${m1.count} ${m1.name}s** fight beside you until they fall or this Floor's boss is beaten. They claw at the enemies and draw fire. A ${m1.name} that falls is gone.`, '',
      `**Each ${m1.name} costs ${pct(descentLogic.GHOUL_COST)} of your current Health.** Click for one Ghoul at a time: **${have} / ${m1.count}**. You have **${pct(descent.health)}** Health${have < m1.count ? `; the next one leaves you **${pct(descent.health * (1 - descentLogic.GHOUL_COST))}**` : ''}.`];
  }
  if (spec.deal === 'castling') return [`${who} studies the board. "A sound move, if you're brave enough."`, '',
    '**Castling:** give up one of your Items for a pick of **3** Items of the same tier in another slot: Weapon, Vitality or Spirit.', ...(descentLogic.castleables(descent).length
      ? []
      : ['', 'None of your Items can be castled right now.'])];
  if (spec.deal === 'assistant') return [`${who} snaps his fingers. "My Assistant will see you through. Do try to return them in one piece."`, '',
    `**Accept:** his **Spectral Assistant** follows you for the next **${plural(descentLogic.ASSISTANT.fights, 'fight')}**: after every shot you land, it fires one at **${pct(descentLogic.ASSISTANT.echo)}** of its damage.`];
  if (spec.deal === 'rescue') return [`${who} lands beside you and shakes the dust off her wings. "If it goes badly down there, I'll be watching."`, '',
    '**Air Drop**',
    `The next time a fight would kill you, **Ivy** drops in and pulls you out. She takes you back **${descentLogic.RESCUE.back}** rooms, never past the start of the Floor, to a Rest Stop with **${pct(descentLogic.RESCUE.health)}** of your Health.`,
    '',
    'You fight the rooms from there again with fresh enemies, for no Level and no pick. The room you lost pays as usual. Once.', '',
    "She can't help with a boss, the Patron or the first room of a Floor."];
  return [
    `${who} opens her book. "Every hero deserves a happy ending."`,
    '',
    `**Plot Armor:** once you have no Rejuv left, the next time you would die this run you live at **${Math.round(require('../engine').PLOT_ARMOR.health * 100)}%** health instead, and nothing can hurt you for **${require('../engine').PLOT_ARMOR.safe}** seconds. Once.`,
  ];
}
// A give-up dropdown's options: each held item once, and Violet's copy of one as its own '<item> (Replica)' option.
const giveUp = (descent, names, opt) => names.flatMap((itemName) => {
  const count = SLOTS.reduce((total, slot) => total
    + descent.items[slot].filter((heldName) => heldName === itemName).length, 0);
  const reps = Math.min(count, (descent.replicas ?? []).filter((heldName) => heldName === itemName).length);
  // a fused part goes with its partner
  const partner = descentLogic
    .fusedOf(descent)
    .find((pair) => pair.includes(itemName))
    ?.find((partName) => partName !== itemName);
  const plainOpt = partner
    ? { ...opt(itemName), description: `Fused with ${partner}: both are lost`.slice(0, 100) }
    : opt(itemName);
  return [
    ...(count > reps ? [plainOpt] : []),
    ...(reps
      ? [{ ...opt(itemName), label: itemName + descentLogic.REPLICA, value: itemName + descentLogic.REPLICA }]
      : []),
  ];
}).slice(0, 25);
const itemOpt = (itemName) => ({
  label: itemName,
  value: itemName,
  description: `${KIND_NAME[itemByName(itemName).Slot]}, Tier ${itemByName(itemName).Tier}`,
});
// The room types Mirage can take you to: [name, what is there].
const TRAVEL_ROOMS = {
  rest: ['A Rest Stop', 'Heal, or Tinker with an Item'],
  breather: ['A Quiet Corner', 'Break the crates for a find'],
  broker: ["The Broker's Stall", 'Corrupt an Item'],
  urn: ['The Soul Urn', 'Carry it for permanent buffs'],
  wounded: ['A Wounded Rival', 'Recruit a hero as an ally'],
  dealer: ['The Curiosity Dealer', 'Swap an Item up, or sell one to heal'],
};
const VISIT_ITEMS = {
  replica: (descent) => (descent.replicaPick ? null : descentLogic.replicables(descent)),
  upgrade: () => null,
  turret: descentLogic.parts,
  castling: descentLogic.castleables,
  capsule: descentLogic.capsulables,
  helper: (descent) => (descentLogic.helperOf(descent) ? [] : descentLogic.fuseables(descent)),
};
const VISIT_PROMPT = {
  replica: 'Lend Violet an Item to copy',
  upgrade: 'Have McGinnis upgrade an Item',
  turret: 'Give McGinnis a Tier 1 or 2 Item',
  castling: 'Castle an Item',
  capsule: 'Seal an Item in the Capsule',
  helper: 'Feed the Lil Helper an Item',
};
// What feeding Item `n` to the Lil Helper adds: the stat its slot picks, per tier.
const feedGain = (itemName) =>
  `+${pct(descentLogic.HELPER.perTier * Math.min(4, itemByName(itemName).Tier))} ${{ Weapon: 'Damage', Armor: 'Health', Tech: 'Resist for You' }[itemByName(itemName).Slot]}`;
const visitChance = (deal, itemName) => (deal === 'helper'
  ? `, ${feedGain(itemName)}`
  : deal === 'replica'
    ? `, ${pct(descentLogic.replicaChance(itemName))} chance`
    : deal === 'upgrade'
      ? `, ${pct(descentLogic.mcginnisChance(itemName))} chance`
      : deal === 'turret' && itemByName(itemName).Tier > 1
        ? `, turret +${pct(descentLogic.MINIONS.turret.tiers[1] - 1)}`
        : '');
// The bottom's two Patrons, as the screens name them: the run's own (VERSION 3: the Archmother or the Hidden
// King), else the Patron.
const patronNames = (spec) => {
  const keys = descentLogic.finalKeys(spec).slice(-2);
  return keys.map((bossKey) => descentLogic.BOSSES[bossKey].name);
};
const roomTitle = (spec) =>
  `Floor ${spec.floor}  -  Room ${spec.room}${spec.kind === 'doors' ? `  -  ${['', 'One Door', 'Two Doors', 'Three Doors', 'Four Doors'][spec.doors.length]}` : spec.final ? '  -  The Bottom' : spec.kind === 'boss' ? '  -  Boss' : spec.kind === 'rival' ? '  -  Rival' : spec.kind === 'broker' ? '  -  The Broker' : spec.kind === 'rest' ? '  -  Rest Stop' : spec.kind === 'breather' ? '  -  A Quiet Corner' : spec.kind === 'visit' ? `  -  ${spec.hero}` : EVENT_TITLE[spec.kind] ? `  -  ${EVENT_TITLE[spec.kind]}` : ''}`;
const healthLine = (descent, hero = buildHero(descent.hero, descentLogic.runKit(descent))) =>
  barLine(descent.health * hero.stats.maxHealth, hero.stats.maxHealth);
const boldHealthLine = (descent) => healthLine(descent).replace(/(\d[\d,]* \/ \d[\d,]*)$/, '**$1**');
const bestText = (best) => (best?.rooms
  ? `${plural(best.rooms, 'room')}, ${best.hero}${best.ascension ? `, Ascension ${best.ascension}` : ''}`
  : 'None Yet');
// "Ascension 3" (no names) and what it adds (every level keeps the ones below it).
const ascensionName = (ascension) => (ascension ? `Ascension ${ascension}` : 'No Ascension');
const ascensionText = (ascension) => (ascension
  ? `${descentLogic.ASCENSIONS[ascension].text}${ascension > 1 ? `\nPlus every level below it (1-${ascension - 1}).` : ''}`
  : 'The descent as it is.')
const sentence = (text) => `${text[0].toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}`;
const UPGRADE_LABELS = {
  WeaponPowerPerStack: ['Weapon Damage per Hero Hit', '%'],
  WeaponPowerPerStackNonHero: ['Weapon Damage per Camp Hit', '%'],
  TechRangeMultiplier: ['Ability Range', '%'], TechRadiusMultiplier: ['Ability Radius', '%'],
  AbilityDuration: ['Duration', ' s'],
  ParryCooldownReduction: ['Parry Cooldown', ' s'], MeleeResistPercent: ['Melee Resist', '%'],
  BonusDamagePercent: ['Bonus Damage', '%'],
  BonusHealth: ['Health', ''], CloseRangeBonusWeaponPower: ['Close-Range Damage', '%'],
  SpiritDamage: ['Spirit Damage', ''], TechArmorDamageReduction: ['Spirit Resist', '%'],
  ItemCooldownReduction: ['Item Cooldown Reduction', '%'], CooldownReduction: ['Cooldown Reduction', '%'],
  OutOfCombatHealthRegen: ['Regen Out of Combat', ''],
};
const property = (card, key) =>
  Object
    .values(card)
    .filter((entry) => entry?.Main)
    .flatMap((entry) => [...entry.Main, ...entry.Alt])
    .find((entry) => entry.Key === key) ?? card.Other?.[key];
const propertyText = (card, key) => {
  const stat = property(card, key);
  if (!stat || typeof stat.Value !== 'number') return null;
  const [name, unit] = UPGRADE_LABELS[key]
    ?? [key.replace(/Tech/g, 'Spirit').replace(/([a-z])([A-Z])/g, '$1 $2'), stat.Postfix?.trim() ?? ''];
  return { name, value: `${stat.Value >= 0 ? '+' : ''}${+stat.Value.toFixed(2)}${unit}` };
};
const enhancedEffect = (base, card) => Object.keys(base.PropertyUpgrades ?? {}).map((key) => {
  const before = propertyText(base, key);
  const after = propertyText(card, key);
  return before && after ? `${before.name}: **${before.value} → ${after.value}**` : null;
}).filter(Boolean).join('; ');
// A choice in full (every item says exactly what it does, nothing cut): each choice is a field of its own
// (1,024 characters).
const choiceText = (lines) => {
  const text = lines.filter(Boolean).join('\n');
  return text.length > 1024 ? `${text.slice(0, 1021).replace(/\s+\S*$/, '')}...` : text;
};
// The fields every run screen shares: health, level, items, Rejuvs, points, rooms.
function runFields(descent) {
  const left = descentLogic.pointsLeft(descent);
  const rules = descentLogic.rules(descent);
  // abilities' and items' stacks, kept for the run
  const stacks = stackLines(buildHero(descent.hero, descentLogic.runKit(descent)));
  return [
    { name: descent.hero, value: boldHealthLine(descent) },
    ...(stacks.length ? [{ name: 'Stacks', value: stacks.join('\n').slice(0, 1024) }] : []),
    { name: 'Level', value: `**${descent.level}**`, inline: true },
    {
      name: 'Items',
      value: `**${descentLogic.slotsUsed(descent)} / ${rules.maxItems}${descent.legendary ? ' + 1' : ''}**`,
      inline: true,
    },
    { name: 'Rejuvs', value: `${rejuvIcon()}**${descent.rejuvs} / ${rules.maxRejuvs}**`, inline: true },
    ...(left > 0 ? [{ name: 'Ability Points', value: `**${left}** To Spend`, inline: true }] : []),
    { name: 'Rooms Cleared', value: `**${descent.room - 1}**`, inline: true },
    ...(rules.ascension ? [{ name: 'Ascension', value: `**${rules.ascension}**`, inline: true }] : []),
    // the event rooms' and hero rooms' lasting effects (Nov 4, Nov 6)
    ...(descent.urn
      || descent.ally
      || descent.blessing
      || descent.empowered
      || descent.minions?.length
      || descent.assistant
      || descent.plotArmor
      || descent.rescue
      || descent.capsule
      || descent.lesson
      || descent.doorway
      || descent.smash
      || descent.venom ? [{ name: 'With You', value: [
      descent.empowered
        && `**Empowered** by the ${descentLogic.BOSSES[descent.empowered].name}: **+${Math.round(descentLogic.EMPOWER * 100)}%** health, weapon damage and spirit power`,
      descent.urn && `**Soul Urn:** ${plural(descent.urn.left, 'room')} to deliver it`,
      descent.ally && `**${the(descent.ally.hero)}**`,
      ...(descent.minions ?? []).map((minion) => (minion.kind === 'helper'
        ? `${abilityIcon('Lil Helpers')}**Lil Helper**: Damage **+${Math.round(descentLogic.HELPER.perTier * (minion.w ?? 0) * 100)}%**, Health **+${Math.round(descentLogic.HELPER.perTier * (minion.v ?? 0) * 100)}%**, Resist **+${Math.round(descentLogic.helperAura(descent) * 100)}%**, until it falls`
        : null)
        ?? `**${minion.count} ${minion.count === 1 ? descentLogic.MINIONS[minion.kind].name : `${descentLogic.MINIONS[minion.kind].name}s`}**: ${minion.fights ? `${plural(minion.fights, 'more fight')}` : `until the Floor ${minion.floor} boss is beaten`}`),
      descent.assistant && `**Spectral Assistant**: ${plural(descent.assistant.fights, 'more fight')}`,
      descent.lesson
        && `**Dynamo's Lesson**, Grade ${descent.lesson.grade}: **${pct(descent.lesson.power)}** less damage from **${descentLogic.kindName(descent.lesson.kind)}** and **${pct(descent.lesson.power)}** more damage to them, for Floor ${descent.lesson.floor}`,
      descent.capsule
        && `**Time Capsule**: your **${descent.capsule.item}** is away and comes back before this Floor ends`,
      descent.rescue
        && `**Ivy's Rescue**: the next time a fight would kill you, she takes you back **${descentLogic.RESCUE.back}** rooms to a Rest Stop`,
      descent.plotArmor && '**Plot Armor**: the next time you would die with no Rejuv left, you live',
      descent.doorway
        && (descent.doorway === true
          ? "**The Doorman's Doorway**: at your next choice of doors, the door you do not pick stays open"
          : "**The Doorman's Doorway**: the door you left is still open"),
      descent.venom
        && `**Vyper's poison**: every bullet you hit poisons the enemy, ${plural(descent.venom.left, 'more room')}`,
      descent.smash && "**Billy's Smash and Grab**: at your next Item pick you take every Item on it, all Fragile",
      descent.blessing
        && `**The ${descentLogic.BOSSES[descent.blessing].name}'s blessing** against the Patron at the bottom`,
    ].filter(Boolean).join('\n') }] : []),
    ...(descentLogic.corruptedOf(descent).length
      ? [{
        name: 'Corrupted',
        value: descentLogic
          .corruptedOf(descent)
          .map((corruption) => `**${corruption.name}**  -  ${drawbackLine(corruption)}`)
          .join('\n').slice(0, 1024),
      }]
      : []),
  ];
}
// "Spend an ability point": the run's own abilities (the hero's farm record is never touched).
function pointMenu(userId, descent) {
  const left = descentLogic.pointsLeft(descent);
  const open = [1, 2, 3, 4].filter((slot) => slot <= UNLOCKS(descent.level) && (descent.tiers[slot] ?? 0) < MAX_TIER);
  if (left <= 0 || !open.length) return null;
  return row(new StringSelectMenuBuilder()
    .setCustomId(`${DPOINT_ID}:${userId}`)
    .setPlaceholder(`Spend an Ability Point: ${left} Remaining`)
    .addOptions(open.map((slot) => ({
      label: `${abilityName(descent.hero, slot)}  -  Tier ${(descent.tiers[slot] ?? 0) + 1}`,
      value: String(slot),
      description: `Costs ${plural(TIER_COSTS[descent.tiers[slot] ?? 0], 'Ability Point')}`,
    }))));
}
// The room's picture: a boss's icon, the trooper render of its first enemy, a rival's face.
const roomFile = async (spec, mood = null, wolf = false, stage = 0) => (spec.kind === 'rival'
  ? rivalFace(spec.rival, mood, wolf)
  : spec.kind === 'rift' ? picture(RIFT_PICTURE) : picture(descentLogic.roomPicture(spec, stage)));
// The run's hero while playing: the gloat portrait above half health, the beat-up one at or below it (the
// pick screen keeps the icon).
const runFace = (descent) => rivalFace(descent.hero, descent.health > 0.5 ? 'gloat' : 'critical');

module.exports = {
  DHERO_ID, DFIRST_ID, DFIRSTPICK_ID, DASC_ID, DBEGIN_ID, DFIGHT_ID, DWALK_ID, DBVIEW_ID, DFRAGILE_ID,
  DCORRUPT_ID, DTAKE_ID, the, DRECRUIT_ID, DSKIP_ID, DREROLL_ID, DSMASH_ID, DSWAP_ID, DPOINT_ID, DBUILD_ID,
  DBACK_ID, DENEMY_ID, DQUIT_ID, DAGAIN_ID, DIMBUE_ID, DBONUSSWAP_ID, DDOOR_ID, DREST_ID, DTINKER_ID,
  DDEAL_ID, DTVIEW_ID, DFEED_ID, DVIEW_ID, TOKEN_ICON, KIND_NAME, dembed, button, slugOf, abilityName,
  RIFT_PICTURE, pct, visitLines, giveUp, itemOpt, TRAVEL_ROOMS, VISIT_ITEMS, VISIT_PROMPT, feedGain,
  visitChance, patronNames, roomTitle, bestText, ascensionName, ascensionText, sentence, enhancedEffect,
  choiceText, runFields, pointMenu, roomFile, runFace,
};
