// A target's details, a fight live and finished, and the duel with a rival hero.
const path = require('node:path');
const fs = require('node:fs');
const { AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');
const { ASSETS } = require('../../art');
const { TARGETS, SIEGE, WAVES, wavePay, wavesPay, LANES, WALKER_STEP, clearPower } = require('../targets');
const { siegeCard } = require('../siegeCard');
const { buffText } = require('../buffs');
const {
  MAX_REJUVS, cooldownSeconds, cooldownLeft, hauntFile, campFamilies, CAMP_SIZE, PER_LANE, slotOf, isDown,
  lockedBy,
} = require('../play');
const { SPECIALS } = require('../haunts');
const { heroArt } = require('../../heroes');
const { fmt, rejuvIcon, titleCase } = require('../../format');
const { pickRandom } = require('../../random');
const { loadoutFields } = require('../icons');
const { heroes: triviaHeroes } = require('../../games/trivia');
const {
  BACK_ID, CAMP_ENEMIES, DUEL_ID, ENEMY_ID, HEROCARD_ID, ICONS, LOSS, SEND_ID, TEXT, WALK_ID, WIN, barLine,
  clock, embed, every, heroPicture, nameOf, picture, plural, row, slugOf, souls, soulsFile, span, timeLeft,
} = require('./shared');
const { grownField, payText, targetMenu } = require('./screens');
const { trimmed } = require('./shop');

// ---- a target's details, with Send / Back ----
// What the siege card (siegeCard.js) shows: each lane's Walker, and the five stages as the member would meet
// them (grown with their clears).
const siegeCardData = (record, now) => ({
  lanes: Object.entries(LANES).map(([key, lane]) => {
    const down = isDown(record, 'walker', key, now);
    return {
      name: lane.name,
      icon: lane.icon,
      down,
      back: down ? timeLeft(cooldownLeft(record, slotOf('walker', key), now)) : null,
    };
  }),
  stages: SIEGE.stages.map((stage) => {
    const foes = stage.enemies();
    return {
      name: stage.name,
      icon: stage.icon,
      count: foes.length,
      health: foes[0].stats.maxHealth * clearPower(record.clears?.siege, 'siege'),
      damageType: foes[0].stats.damageType,
      curses: !!foes[0].stats.blast,
    };
  }),
});
// Every target's screen is in Title Case. A camp's has the minimap triangle as the author icon and one of its
// Haunts in the corner;
// `family` is that Haunt's family (random unless given), and Send carries it so the fight is against the one shown.
// A Guardian or Walker is its lane's (`variant` is the lane, York unless given): its screen says which lane,
// and when it is down or locked.
async function targetView(member, key, record, now = Date.now(), variant = null) {
  const hero = record.hero;
  const family = !CAMP_SIZE[key] ? null : campFamilies(key).includes(variant) ? variant : pickRandom(campFamilies(key));
  const lane = !PER_LANE.has(key) ? undefined : LANES[variant] ? variant : Object.keys(LANES)[0];
  const left = cooldownLeft(record, slotOf(key, lane), now);
  const by = lockedBy(record, key, lane, now);
  const fightEmbed = embed().setTitle(nameOf(key, lane)).setThumbnail('attachment://thumb.png');
  let footer;
  let pic;
  if (key === 'siege') {
    fightEmbed.setDescription(`${hero} fights through the enemy base in one go. No stopping,\nand health carries from one stage to the next.`)
      .addFields(
        { name: 'Pays', value: payText('siege', record), inline: true }, {
          name: 'Cooldown',
          value: 'Once a Day',
          inline: true,
        }, { name: 'Rejuvs', value: `${rejuvIcon()}${record.rejuvs} / ${MAX_REJUVS}`, inline: true }, {
          ...grownField('siege', record),
          inline: true,
        },
      ).setImage('attachment://siege.jpg');
    footer = `Pays only if every stage is cleared. If ${hero} dies at any stage, it all restarts, nothing is paid, and the cooldown starts.`;
    pic = SIEGE.stages[3].icon;
  } else if (key === 'waves') {
    const best = record.bestWave ?? 0;
    fightEmbed.setDescription(`${hero} holds the lane against wave after wave of troopers.\nEvery wave is stronger than the last, and health carries on.`)
      .addFields([
        { name: 'Lane', value: `${LANES[lane].name}, ${LANES[lane].color}` },
        { name: 'Each Wave', value: `3 troopers + 1 medic. A melee trooper joins after wave ${WAVES.early}.` },
        { name: 'Pays', value: `${souls(wavePay(1))} for wave 1, a little more each wave` },
        { name: 'Cooldown', value: 'Once a Day' },
        { name: 'Best Run', value: best ? `${plural(best, 'wave')}, ${souls(wavesPay(best))}` : 'None Yet' },
      ].map((field) => ({ ...field, inline: true })));
    footer = `Every wave cleared pays. The run ends when ${hero} falls.`;
    pic = path.join(ICONS, 'trooper.png');
  } else {
    const targetData = TARGETS[key];
    const foes = targetData.enemies();
    const stats = foes[0].stats;
    const camp = CAMP_ENEMIES[key];
    const fields = [];
    if (camp) {
      fields.push(
        { name: 'Enemies', value: camp },
        { name: 'Health', value: key === 'medium-camp' ? '322 or 129' : `${fmt(stats.maxHealth)} each` },
      );
    } else {
      if (lane) fields.push({ name: 'Lane', value: `${LANES[lane].name}, ${LANES[lane].color}` });
      // a Walker is tougher for every other Walker that is down
      fields.push({
        name: 'Health',
        value: fmt(stats.maxHealth
          + (key === 'walker'
            ? WALKER_STEP
              * Object
                .keys(LANES)
                .filter((laneName) => laneName !== lane && isDown(record, 'walker', laneName, now)).length
            : 0)),
      });
      if (stats.healthRegen) fields.push({ name: 'Health Regen', value: `${stats.healthRegen} per second` });
      fields.push({
        name: 'Damage',
        value: `${+stats.dps.toFixed(1)} per second, ${stats.damageType === 'spirit' || stats.damageType === 'melee' ? stats.damageType : 'weapon'}`,
      });
    }
    fields.push({ name: 'Bullet Resist', value: `${Math.round(stats.bulletResist * 100)}%` });
    if (camp) fields.push({ name: 'Spirit Resist', value: `${Math.round(stats.spiritResist * 100)}%` });
    // the family's special attack (haunts.js): small Haunts have none, so a Tier 1 camp never shows one
    if (SPECIALS[family] && CAMP_SIZE[key] !== 'small') fields.push({
      name: key === 'medium-camp' ? 'Special Attack: Medium Haunts' : 'Special Attack',
      value: SPECIALS[family].text,
    });
    fields.push({ name: 'Pays', value: payText(key, record) }, { name: 'Cooldown', value: every(targetData.cooldown) });
    if (targetData.rejuv) fields.push({ name: 'Rejuvs Held', value: `${rejuvIcon()}${record.rejuvs}` });
    fields.push(grownField(key, record));
    fightEmbed
      .setDescription(typeof TEXT[key] === 'function' ? TEXT[key]() : TEXT[key])
      .addFields(fields.map((field) => ({ ...field, inline: true })));
    footer = targetData.rejuv
      ? `No Rejuvs work in this fight. If ${hero} dies, nothing is paid and the cooldown still starts.`
      : `If ${hero} dies, nothing is paid and the cooldown still starts.`;
    pic = targetData.icon;
  }
  const why = left > 0 ? (lane && isDown(record, key, lane, now)
    ? `Down: back in ${timeLeft(left)}.`
    : `Not ready yet: ${timeLeft(left)} left.`)
    : by === 'guardian'
      ? `Locked: ${LANES[lane].name}'s Guardian must fall first.`
      : by === 'walkers' ? 'Locked: all three Walkers must be down first.' : '';
  const text = why ? `${why} ${footer}` : footer;
  // every line of text on a target's screen is in Title Case (not the souls emoji's own text)
  const cased = (line) => line.split(/(<[^>]*>)/).map((part, index) => (index % 2 ? part : titleCase(part))).join('');
  fightEmbed
    .setDescription(cased(fightEmbed.data.description))
    .setFields(fightEmbed.data.fields.map((field) => ({ ...field, value: cased(field.value) })))
    .setFooter({ text: titleCase(text) });
  const send = new ButtonBuilder()
    .setCustomId(`${SEND_ID}:${member.id}:${key}${family || lane ? `:${family || lane}` : ''}`)
    .setLabel('Send')
    .setStyle(ButtonStyle.Success)
    .setDisabled(left > 0 || !!by);
  const back = new ButtonBuilder()
    .setCustomId(`${BACK_ID}:${member.id}`)
    .setLabel('Back')
    .setStyle(ButtonStyle.Secondary);
  const build = new ButtonBuilder()
    .setCustomId(`${HEROCARD_ID}:${member.id}`)
    .setLabel('Your Build')
    .setStyle(ButtonStyle.Secondary);
  const enemy = new ButtonBuilder()
    .setCustomId(`${ENEMY_ID}:${member.id}:${key}${family || lane ? `:${family || lane}` : ''}`)
    .setLabel('View Enemy Build')
    .setStyle(ButtonStyle.Secondary);
  if (family) { // the camp's triangle moves to the author line, the Haunt takes the corner
    fightEmbed.setAuthor({ name: 'Hero Farming', iconURL: 'attachment://icon.png' });
    return {
      embeds: [fightEmbed],
      components: [row(targetMenu(member.id, record, now, key)), row(send, build, back), row(enemy)],
      files: [
        new AttachmentBuilder(await trimmed(pic), { name: 'icon.png' }),
        picture(hauntFile(family, CAMP_SIZE[key])),
      ],
    };
  }
  if (lane) { // a lane's Guardian or Walker: the lane's badge is the author icon
    fightEmbed.setAuthor({ name: 'Hero Farming', iconURL: 'attachment://icon.png' });
    return {
      embeds: [fightEmbed],
      components: [row(targetMenu(member.id, record, now, slotOf(key, lane))), row(send, build, back), row(enemy)],
      files: [new AttachmentBuilder(LANES[lane].icon, { name: 'icon.png' }), picture(pic)],
    };
  }
  const files = [soulsFile(), picture(pic)];
  if (key === 'siege') files.push(new AttachmentBuilder(
    await siegeCard(siegeCardData(record, now)),
    { name: 'siege.jpg' },
  ));
  return {
    embeds: [fightEmbed],
    components: [row(targetMenu(member.id, record, now, key)), row(send, build, back), row(enemy)],
    files,
  };
}
// ---- a fight, live and finished ----
// The troopers of a wave run (his renders, Oct 3): the picture is the trooper the hero is shooting at, the
// first one still standing.
const TROOPER_PIC = { 'Ranged Trooper': 'trooper', 'Medic Trooper': 'trooper-medic', 'Melee Trooper': 'trooper-melee' };
const trooperPicture = (frame) => {
  const foe = frame?.enemies.find((enemyFrame) => enemyFrame.hp > 0) ?? frame?.enemies[0];
  return path.join(ICONS, `${TROOPER_PIC[foe?.name.replace(/ \d+$/, '')] ?? 'trooper'}.png`);
};
const enemyGroup = (run, frame) => (run.family
  ? `${run.family.name}s`
  : run.siege || run.waves ? run.stageNames[frame.stage] : nameOf(run.key, run.lane));
const enemyPicture = (run, frame) => (run.waves
  ? trooperPicture(frame)
  : run.family
    ? hauntFile(run.family.key, run.family.size)
    : run.siege ? SIEGE.stages[frame.stage].icon : TARGETS[run.key].icon);
// A defeated enemy: "Down" in red. Discord only colours text inside an `ansi` code block ([31m = red, [0m =
// back to normal);
// desktop and web show the colour, a client without ANSI support shows plain text.
const DOWN = '```ansi\n\u001b[31mDown\u001b[0m\n```';
// One field per enemy: a bar made of the server's emojis is about 380 characters, and a field holds at most 1,024.
const enemyFields = (frame) =>
  frame.enemies.map((enemyFrame) => (enemyFrame.fled
    ? { name: enemyFrame.name, value: 'Fled' }
    : {
      name: enemyFrame.hp > 0
        ? `${enemyFrame.name}${enemyFrame.asleep ? ' 💤' : ''}${enemyFrame.stunned ? ' 💫' : ''}${enemyFrame.guarded ? ' 🛡️' : ''}`
        : enemyFrame.name,
      value: enemyFrame.hp > 0 ? barLine(enemyFrame.hp, enemyFrame.max) : DOWN,
    }));
// One snapshot of the fight (frames come from play.simulate).
function fightView(run, frame) {
  const hero = run.hero;
  const fightEmbed = embed()
    .setTitle(run.siege ? 'Base Siege' : nameOf(run.key, run.lane))
    .setThumbnail('attachment://thumb.png');
  if (run.siege) fightEmbed.setDescription(`Stage ${frame.stage + 1} of ${run.stageNames.length}: ${hero} is fighting the ${run.stageNames[frame.stage]}.`);
  else if (run.waves) fightEmbed.setDescription(`${run.stageNames[frame.stage]}: ${hero} is holding the lane against ${frame.enemies.length} troopers.`);
  else if (run.family) fightEmbed.setDescription(`${hero} is fighting ${frame.enemies.length} ${run.family.name}s.`);
  else fightEmbed.setDescription(`${hero} is fighting the ${nameOf(run.key, run.lane)}.`);
  const fields = [];
  if (run.siege) {
    fields.push({
      name: 'Stages',
      value: run.stageNames
        .map((stageName, index) => `${stageName}  -  ${index < frame.stage ? 'Cleared' : index === frame.stage ? 'Fighting' : 'Waiting'}`)
        .join('\n'),
    });
  }
  fields.push({
    name: hero,
    value: `${barLine(frame.hero.hp, frame.hero.max)}${frame.hero.respawning ? '  -  Respawning' : ''}${run.siege ? `\nRejuvs Remaining: ${rejuvIcon()}${frame.rejuvs}` : ''}`,
  });
  fields.push(...enemyFields(frame));
  fields.push(...loadoutFields(frame));
  fields.push({
    name: 'Battle Log',
    value: frame.log.length ? frame.log.map(([second, text]) => `${clock(second)}   ${text}`).join('\n') : 'Empty',
  });
  fightEmbed
    .addFields(fields)
    .setFooter({ text: `Total Time Elapsed: ${clock(frame.t)}${run.siege ? '  -  one death and the whole siege restarts' : ''}` });
  return {
    embeds: [fightEmbed],
    components: [],
    files: [soulsFile(), picture(enemyPicture(run, frame))],
    attachments: [],
  };
}
// The winner's voice line under a fight's result (every fight, text in the embed, said by the winner): one of
// the hero's lines
// from deadlock.wiki that /trivia keeps (assets/trivia/trivia.json). Oct 16: the lines go with who was
// fought. Beating a hero
// (`beat`) uses the winner's kill lines about that hero, else its generic kill lines; a camp or a boss, lines
// that name no hero and
// aren't a kill line about one (Oct 20: Wraith's 'Tch. "Savior of Spanish Harlem."' is about Ivy without naming her).
// Nothing when the hero has no such lines yet.
// Nov 5 (the right lines for the moment): a won fight or room uses the hero's Killstreak and generic kill
// lines, a cleared run or siege
// (`win`) its Post-Game and Win MVP lines (else the fight ones). Never the page's other lines (picking the
// hero, item reminders, pain, dying...).
function voiceLine(hero, beat, rng, win = false) {
  const all = triviaHeroes();
  const me = all.find((candidate) => candidate.name === hero);
  let lines;
  if (beat) lines = me?.kills?.heroes?.[beat]?.length ? me.kills.heroes[beat] : me?.kills?.any;
  else {
    const names = new RegExp(`\\b(${all.flatMap((candidate) => candidate.name.split(/[\s&]+/)).filter((word) => word && word !== 'The').join('|')}|Doorman)\\b`);
    const aboutHero = new Set(Object.values(me?.kills?.heroes ?? {}).flat());
    // Oct 23: Rejuv lines left out, Rejuvs are barely used
    const fit = (entries) =>
      (entries ?? []).filter((text) => !names.test(text) && !aboutHero.has(text) && !/rejuv/i.test(text));
    const fight = fit([...(me?.kills?.streak ?? []), ...(me?.kills?.any ?? [])]);
    lines = win && fit(me?.kills?.win).length ? fit(me.kills.win) : fight;
  }
  return lines?.length ? `\n\n**${hero}:** *"${pickRandom(lines, rng)}"*` : '';
}
function resultView(run) {
  const hero = run.hero;
  const last = run.frames[run.frames.length - 1];
  const group = enemyGroup(run, last);
  const label = run.siege ? 'Base Siege' : nameOf(run.key, run.lane);
  const cooldown = cooldownSeconds(run.siege ? 'siege' : run.key);
  const fightEmbed = embed(run.won ? WIN : LOSS).setThumbnail('attachment://thumb.png');
  if (run.waves) { // a wave run always ends with the hero down; what counts is how far it got
    fightEmbed
      .setTitle(`${label}: ${plural(run.cleared, 'Wave')} Cleared`)
      .setDescription(run.timedOut
        ? `${hero} ran out of time on ${run.stageNames[run.cleared]}.`
        : `${hero} fell on ${run.stageNames[Math.min(run.cleared, run.stageNames.length - 1)]}.`);
  } else if (run.won) {
    fightEmbed.setTitle(`${label} Cleared`).setDescription(run.siege ? `${hero} took down the Base Guardians, both Shrines and the Patron.`
      : run.family
        ? `${hero} took down all ${last.enemies.length} ${group}.`
        : run.key === 'mid-boss' ? null : `${hero} took down the ${label}.`);
  } else if (run.siege) {
    fightEmbed
      .setTitle('Base Siege Failed')
      .setDescription(run.timedOut
        ? `${hero} ran out of time at the ${run.stageNames[run.cleared]}. The siege starts over.`
        : `${hero} fell to the ${run.stageNames[run.cleared]}. The siege starts over.`);
  } else {
    fightEmbed
      .setTitle(`${hero} Was Defeated`)
      .setDescription(run.timedOut
        ? `${hero} ran out of time and the ${group} is back to full health.`
        : `The ${group} won and ${run.family ? 'the camp' : 'the target'} is back to full health.`);
  }
  // a camp or a boss has no lines: a lost fight has none. The Mid-Boss has no line of its own, so trim the
  // gap (none at all if no voice line)
  if (run.won) fightEmbed.setDescription(((fightEmbed.data.description ?? '')
    + voiceLine(hero, null, undefined, run.siege)).trim() || null);
  fightEmbed.addFields(
    { name: 'Souls Earned', value: run.won ? `+${souls(run.souls)}` : souls(0), inline: true },
    { name: 'Fight Time', value: clock(run.seconds), inline: true },
    { name: 'Next Attempt', value: `In ${span(cooldown)}`, inline: true },
  );
  if (run.rejuvsEarned) fightEmbed.addFields({
    name: 'Rejuv Earned',
    value: `+${rejuvIcon()}${run.rejuvsEarned}`,
    inline: true,
  });
  // Trophy Collector, Cultist Sacrifice (already in Souls Earned)
  if (run.itemSouls) fightEmbed.addFields({ name: 'From Items', value: `+${souls(run.itemSouls)}`, inline: true });
  if (run.gifts?.length) { // Eternal Gift's permanent buffs
    const got = {};
    for (const buff of run.gifts) got[buff] = (got[buff] ?? 0) + 1;
    fightEmbed.addFields({
      name: `Eternal Gift  -  ${hero} keeps these for good`,
      value: Object.entries(got).map(([buffName, count]) => buffText(buffName, count)).join('\n'),
    });
  }
  if (run.siege) {
    fightEmbed.addFields({
      name: 'Stages',
      value: run.stageNames
        .map((stageName, index) => `${stageName}  -  ${index < run.cleared ? 'Cleared' : index === run.cleared ? 'Failed' : 'Not Reached'}`)
        .join('\n'),
    });
  }
  if (run.waves) fightEmbed.addFields({
    name: 'Best Run',
    value: plural(Math.max(run.best ?? 0, run.cleared), 'Wave'),
    inline: true,
  });
  fightEmbed.addFields({ name: hero, value: barLine(last.hero.hp, last.hero.max) });
  if (!run.won || run.waves) fightEmbed.addFields(enemyFields(last));
  const lines = run.log.slice(-(run.won ? 8 : 5));
  fightEmbed.addFields({
    name: 'Battle Log',
    value: lines.length ? lines.map(([second, text]) => `${clock(second)}   ${text}`).join('\n') : 'Nothing Happened',
  });
  fightEmbed.setFooter({ text: run.waves
    ? `Every wave cleared paid. ${hero} can hold this lane again in ${span(cooldown)}.`
    : run.won
      ? `${hero} can clear this ${run.family ? 'Camp' : label} again in ${span(cooldown).replace(/hour|minute/, (letter) => letter[0].toUpperCase() + letter.slice(1))}.`
      : `Nothing is paid, and the cooldown has started. ${hero} can try again in ${span(cooldown)}.` });
  return {
    embeds: [fightEmbed],
    components: [],
    files: [soulsFile(), picture(enemyPicture(run, last))],
    attachments: [],
  };
}
// ---- encounters: the duel with a rival hero (rules: encounter.js; the offer and the unlock: play.js) ----
// The offer: a hero the member hasn't unlocked showed up (play.js meet) and waits OFFER_MS. Its own embed
// under the fight's result
// , in the rival's colour with its picture, and the Fight / Walk Away buttons, which name their rival (Oct
// 11: several can wait).
async function withRival(view, rival, ownerId) {
  const { color } = await heroArt(slugOf(rival), 'icon');
  view.embeds.push(new EmbedBuilder().setColor(color).setTitle('A Rival Appears').setThumbnail('attachment://rival.png')
    .setDescription(`**${rival}** steps out and wants a duel.`)
    .addFields(
      { name: 'Win', value: `${rival} is yours to play`, inline: true },
      { name: 'Lose', value: `Costs nothing but ${rejuvIcon()}Rejuvs used`, inline: true },
    ).setFooter({ text: `${rival} waits for 5 minutes.` }));
  view.files.push((await heroPicture(rival)).setName('rival.png'));
  view.components.push(row(
    new ButtonBuilder()
      .setCustomId(`${DUEL_ID}:${ownerId}:${rival}`)
      .setLabel(`Fight ${rival}`)
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`${WALK_ID}:${ownerId}:${rival}`).setLabel('Flee').setStyle(ButtonStyle.Secondary),
  ), row(new ButtonBuilder()
    .setCustomId(`${ENEMY_ID}:${ownerId}:rival:${rival}`)
    .setLabel('View Enemy Build')
    .setStyle(ButtonStyle.Secondary)));
  return view;
}
// The rival's face: its portrait from the wiki where one was downloaded (assets/farm/rivals: gloating when it
// won, hurt when it was beaten),
// else the hero's icon. Silver in wolf form (her ultimate) shows the wolf's face first.
async function rivalFace(name, mood = null, wolf = false) {
  const dir = path.join(ASSETS, 'farm', 'rivals');
  const file = mood
    && [wolf && `silver wolf_${mood}.png`, `${name.toLowerCase()}_${mood}.png`]
      .filter(Boolean)
      .map((fileName) => path.join(dir, fileName))
      .find((fileName) => fs.existsSync(fileName));
  return file ? picture(file) : heroPicture(name);
}
// The rival's mood in a snapshot: gloating while it has more of its health left than the member's hero, hurt
// while it has less.
function rivalMood(frame) {
  const rival = frame.enemies[0];
  const ahead = rival.hp / rival.max - frame.hero.hp / frame.hero.max;
  return ahead > 0 ? 'gloat' : ahead < 0 ? 'critical' : null;
}
// One snapshot of a duel (frames come from encounter.duel, the same shape as a trip's).
async function duelView(run, frame) {
  const fightEmbed = embed()
    .setTitle(`${run.hero} vs ${run.rival}`)
    .setThumbnail('attachment://thumb.png')
    .setDescription(`${run.hero} is duelling ${run.rival}.`)
    .addFields(
      { name: run.hero, value: `${barLine(frame.hero.hp, frame.hero.max)}${frame.hero.respawning ? '  -  Respawning' : ''}
Rejuvs Remaining: ${rejuvIcon()}${frame.rejuvs}` },
      ...enemyFields(frame),
      ...loadoutFields(frame),
      {
        name: 'Battle Log',
        value: frame.log.length ? frame.log.map(([second, text]) => `${clock(second)}   ${text}`).join('\n') : 'Empty',
      },
    ).setFooter({ text: `Total Time Elapsed: ${clock(frame.t)}  -  win and ${run.rival} is unlocked` });
  return {
    embeds: [fightEmbed],
    components: [],
    files: [soulsFile(), await rivalFace(run.rival, rivalMood(frame), frame.enemies[0].wolf)],
    attachments: [],
  };
}
async function duelResultView(run) {
  const { hero, rival } = run;
  const last = run.frames[run.frames.length - 1];
  const cost = `It cost you ${run.rejuvsUsed ? rejuvIcon() + plural(run.rejuvsUsed, 'Rejuv') : 'nothing'}.`;
  const fightEmbed = embed(run.won ? WIN : LOSS).setThumbnail('attachment://thumb.png');
  if (run.won) fightEmbed
    .setTitle(`${rival} Unlocked`)
    .setDescription(`${hero} won the duel. ${rival} is yours now, at level 0 with no items.\nSwitch with **Switch Hero** on \`/farm base\`.`);
  else if (run.timedOut) fightEmbed
    .setTitle(`${rival} Got Away`)
    .setDescription(`Nobody went down in time and ${rival} slipped away. ${cost}`);
  else fightEmbed
    .setTitle(`${hero} Was Defeated`)
    .setDescription(`${rival} won the duel and moved on. ${cost}${voiceLine(rival, hero)}`);
  // the winner speaks; a duel that ran out of time has no winner
  if (run.won) fightEmbed.setDescription(fightEmbed.data.description + voiceLine(hero, rival));
  const lines = run.log.slice(-6);
  fightEmbed.addFields(
    { name: 'Fight Time', value: clock(run.seconds), inline: true },
    { name: 'Rejuvs Used', value: `${rejuvIcon()}${run.rejuvsUsed}`, inline: true },
    { name: hero, value: barLine(last.hero.hp, last.hero.max) },
    ...enemyFields(last),
    {
      name: 'Battle Log',
      value: lines.length ? lines.map(([second, text]) => `${clock(second)}   ${text}`).join('\n') : 'Nothing Happened',
    },
  ).setFooter({ text: run.won
    ? 'Each hero keeps its own souls, items and cooldowns.'
    : 'Another rival may show up after a won fight.' });
  return {
    embeds: [fightEmbed],
    components: [],
    files: [soulsFile(), await rivalFace(rival, run.won ? 'critical' : 'gloat', last.enemies[0].wolf)],
    attachments: [],
  };
}

module.exports = {
  targetView, enemyFields, fightView, voiceLine, resultView, withRival, rivalFace, rivalMood, duelView,
  duelResultView,
};
