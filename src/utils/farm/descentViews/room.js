// A room waiting to be fought, and the live fight.
const path = require('node:path');
const { AttachmentBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { HEROES: HERO_DATA, itemByName, enhancedCard } = require('../stats');
const { crackedPicture } = require('../itemArt');
const { buildHero } = require('../hero');
const { heroCard } = require('../heroCard');
const { buffText } = require('../buffs');
const { priceFor, SLOTS, MAX_LEVEL, UNLOCKS } = require('../levels');
const descentLogic = require('../descent');
const { bonusLines } = require('../corruption');
const { splitField } = require('../icons');
const { URN_CARRIER } = require('../buffs');
const {
  soulsFile, picture, brokerPicture, plural, row, barLine, enemyFields, heroText, rivalFace, rivalMood, clock,
  itemLines, statsFor,
} = require('../views');
const { rejuvIcon } = require('../../format');
const { ASSETS } = require('../../art');
const {
  DBACK_ID, DBUILD_ID, DBVIEW_ID, DCORRUPT_ID, DDEAL_ID, DENEMY_ID, DFIGHT_ID, DFRAGILE_ID, DQUIT_ID,
  DREST_ID, DTINKER_ID, DTVIEW_ID, DWALK_ID, KIND_NAME, RIFT_PICTURE, TRAVEL_ROOMS, VISIT_ITEMS, VISIT_PROMPT,
  abilityName, button, choiceText, dembed, enhancedEffect, giveUp, itemOpt, patronNames, pct, pointMenu,
  roomFile, roomTitle, runFace, runFields, sentence, the, visitChance, visitLines,
} = require('./shared');
const { WOUNDED_LINES, brokerAbout, brokerLine, doorsView, doorwayFields, doorwayRow } = require('./start');

// ---- a room waiting to be fought (the telegraph: what is in it, so a pick can answer it) ----
async function roomView(member, descent, { note = null, quit = false, viewing = null } = {}) {
  const spec = descentLogic.specOf(descent);
  const roomEmbed = dembed(undefined, descent.ascension ?? 0)
    .setTitle(roomTitle(spec))
    .setThumbnail('attachment://thumb.png');
  if (spec.kind === 'doors' && !quit) return doorsView(member, descent, spec, note);
  const lines = note ? [note, ''] : [];
  let crackedShown = null; // the Fragile Item the stall shows (the one he is about to hand over, or the one you carry)
  if (quit) lines.push(`**Abandon the run?** It ends here with ${plural(descent.room - 1, 'room')} cleared.`);
  else if (spec.final) {
    const [patron, weak] = patronNames(spec);
    // the other Patron grants your wish; a run from before Nov 4 has no side, so it keeps the plain line
    const side = descentLogic.patronOf(descent);
    const wish = (who) => (side
      ? `Defeat ${who}, and the **${descentLogic.BOSSES[descentLogic.otherPatron(side)].name}** will grant your wish.`
      : 'Win and the descent is cleared.');
    if (spec.siege) lines.push(
      `**The whole siege** waits at the bottom of the descent: the **Base Guardian**, the **Shrine**, the **${patron}** and the **${weak}**.`,
      wish('them all'),
    );
    else if (spec.first) lines.push(
      `**The ${descentLogic.BOSSES[spec.first].name}** stands before **the ${patron}** at the bottom of the descent.`,
      wish('them'),
    );
    else lines.push(
      `The **${patron}** awaits you at the bottom of the descent.`,
      wish(side === 'hidden-king' ? 'him' : 'her'),
    );
    if (descent.blessing) lines.push(`> **The ${descentLogic.BOSSES[descent.blessing].name}'s blessing:** both fight you with **${Math.round(descentLogic.BLESSING * 100)}%** less health and damage.`);
  }
  else if (spec.kind === 'boss') {
    const rules = descentLogic.rules(descent);
    lines.push(`**The ${descentLogic.bossName(spec, true)}** guards the end of Floor ${spec.floor}${descentLogic.escorted(spec) ? ' with **2 Swarmlings**' : ''}.`, ...(spec.affix
      ? [`> **Affix:** ${sentence(descentLogic.AFFIXES[spec.affix].text)}`]
      : []),
      `Beat it for a bigger pick and a ${rejuvIcon()}Rejuv${rules.bossHeal ? `, and heal back to ${rules.bossHeal < 1 ? `**${Math.round(rules.bossHeal * 100)}%**` : "**full**"} health` : ""}.`);
  }
  else if (spec.kind === 'rival') lines.push(
    `${heroText(member.guild, spec.rival)}**${the(spec.rival)}** crosses your path.`,
    '',
    'If you Defeat them, you can choose to Recruit them as a temporary Ally, or to pick an Item from their build.',
    '',
    `If you choose to Flee, **${the(spec.rival)}** won't allow you to leave unscathed.`,
  );
  else if (spec.kind === 'broker') {
    const held = descentLogic.corruptibles(descent);
    const due = descentLogic.fragileDue(descent);
    const cracked = descentLogic.fragileOf(descent)[0];
    crackedShown = due ? descentLogic.fragileGift(descent) : cracked ?? null;
    if (crackedShown) roomEmbed.setImage('attachment://fragile.jpg');
    lines.push("The Broker's stall calls to you. The Broker can corrupt one of your items, but it'll cost ya...");
    if (due) lines.push(
      '',
      `He looks you over and shakes his head. "Nothing on ya worth my time, pal. I pity ya, I really do. So here, on the house: a cracked **${crackedShown}**. Ain't much to look at yet, but it's worth the taking."`,
      `**Fragile Item:** weaker than the real thing, and it shatters if a Rejuv goes off or you drop under **${Math.round(descentLogic.FRAGILE_BREAK * 100)}%** health. Keep it in one piece until the next stall and he'll mend it into an **Enhanced** one, free.`,
    );
    else if (cracked) lines.push(
      '',
      `He eyes your cracked **${cracked}**. "Still in one piece? I'll mend that into an **Enhanced** one. On the house."`,
    );
    else if (!held.length) lines.push(
      '',
      'He needs an uncorrupted **Tier 3 or 4** Item to work on, and you hold none.',
    );
    if (!due && held.length && descent.health <= descentLogic.BROKER_COST) lines.push(
      '',
      'You are too hurt to pay him.',
    );
    // one item at a time: all of them was too much text
    if (held.length) roomEmbed.addFields({
      name: 'Corrupted Effects',
      value: held.includes(viewing)
        ? brokerAbout(viewing)
        : 'Select an Item in the drop\ndown below to view what corrupting it changes.',
    });
  }
  else if (spec.kind === 'rest') {
    lines.push(descent.replay
      ? `**A Rest Stop.**\n**Ivy** set you down here after Room ${descent.replay.until}. Catch your breath, then fight the rooms again. There is no Level and no pick for a room you already cleared.`
      : '**A Rest Stop.**\nCatch your breath, or tinker with your Items.', '',
      `**Rest:** Heal **${Math.round(descentLogic.REST_HEAL * 100)}%** of your Max Health.`,
      `**Tinker:** Attempt to Enhance an Item.`);
    if (!descentLogic.tinkerables(descent).length) lines.push('', 'None of your Items can be Enhanced right now.');
    else roomEmbed.addFields({
      name: 'Enhanced Bonuses',
      value: descentLogic.tinkerables(descent).includes(viewing)
        ? `**${viewing}**\n${(bonusLines(viewing, 'enhanced').join('\n') || 'None Listed').slice(0, 960)}`
        : 'Select an Item in the drop\ndown below to view what enhancing it adds.',
    });
  }
  else if (spec.kind === 'breather') lines.push(
    '**A Quiet Corner.** Crates are stacked against the wall, and a **Golden Statue** stands in the corner. Nothing here wants a fight.',
    '',
    'Break them open for a small find, and gain a level.',
  );
  else if (spec.kind === 'urn') {
    const [lo, hi] = descentLogic.URN_ROOMS;
    lines.push('**The Soul Urn** sits here, humming with souls.', '', `**Pick it up** and carry it through the next **${lo} to ${hi}** rooms. While you carry it: ${URN_CARRIER.text.replace(', No Parry', '')}. But you **can't parry** or use a **Teleporter**.`,
      `Survive until it's delivered for **${descentLogic.URN_BUFFS} permanent buffs**.`);
    if (descent.urn) lines.push('', `You are already carrying one. **${plural(descent.urn.left, 'room')}** to go.`);
  }
  else if (spec.kind === 'wounded') {
    const [lo, hi] = descentLogic.ALLY_FIGHTS;
    // fixed by the seed, so a redraw keeps its line
    const how = WOUNDED_LINES[Math.floor(descentLogic.dice(descent.seed, spec.room, 'wounded-line')()
      * WOUNDED_LINES.length)];
    lines.push(
      `${heroText(member.guild, spec.rival)}**${the(spec.rival)}** ${how} They could use your assistance.`,
      '',
      `**Recruit:** they fight beside you for the next **${lo} to ${hi}** fights, at **${Math.round(descentLogic.allyHealth(descent.ascension ?? 0) * 100)}%** health, then leave you any one Item from their build.`,
    );
    if (descent.ally) lines.push('', `You already have an ally: **${descent.ally.hero}**.`);
  }
  else if (spec.kind === 'dealer') lines.push(
    '**The Curiosity Dealer** waves you into his back room. No souls down here, so he trades.',
    '',
    '**Swap:** give him an Item for a pick of 3 a tier higher in the same slot.',
    '**Sell:** give him an Item for a **full heal**.',
  );
  else if (spec.kind === 'patron') {
    const [patron, weak] = patronNames(descentLogic.specOf(descent, descentLogic.LAST_ROOM));
    const by = descentLogic.BOSSES[descentLogic.otherPatron(descentLogic.patronOf(descent) ?? 'archmother')].name;
    const [lo, hi] = descentLogic.ALLY_FIGHTS;
    lines.push(`**The ${by}** reaches out to you. "The ${patron} waits at the bottom. Take my blessing."`, '', 'Choose one:',
      '**Restore:** heal to **full health** now.',
      `**Weaken the ${patron}:** at the bottom, the **${patron}** and the **${weak}** fight you with **${Math.round(descentLogic.BLESSING * 100)}%** less health and damage.`,
      `**Empower:** **+${Math.round(descentLogic.EMPOWER * 100)}%** health, weapon damage and spirit power for the rest of the run.`,
      `**Send an Ally:** a hero fights beside you for the next **${lo} to ${hi}** fights, then leaves you any one item from their build.${descent.ally ? ' You already have an ally.' : ''}`);
  }
  else if (spec.kind === 'teleporter') {
    lines.push('A **Teleporter** hums in the corner. Step in, and it sends you to a room with no fight: a rest stop, a quiet corner, the Broker\'s stall, the Soul Urn, a wounded rival or the Curiosity Dealer.');
    if (descent.urn) lines.push('', "You carry the Soul Urn: the Teleporter won't take you.");
  }
  else if (spec.kind === 'visit') lines.push(...visitLines(member.guild, descent, spec));
  else if (spec.kind === 'rift') {
    const rivalCount = spec.rivals.length;
    lines.push('**An Unstable Rift is Opening!**', '',
      `**${rivalCount}** ${rivalCount === 1 ? 'Hero is' : 'Heroes are'} Battling to Win it:`,
      ...spec.rivals.map((rivalName, index) => `${heroText(member.guild, rivalName)}${the(rivalName)}${index === rivalCount - 1 ? '.' : ','}`), '',
      `Everyone fights everyone. **Win** and **${descentLogic.MINIONS.rift.count} Rift Troopers** fight beside you for the rest of this Floor, its boss included.`,
      `**Lose** and you flee with the health you have left, at least **${pct(descentLogic.RIFT.flee)}**, and gain nothing: the Rift can't end your run.`, '', spec.noPick
        ? 'Walk past it for a Level.'
        : 'Walk past it for a level and a pick.');
  }
  if (spec.teleported) lines.unshift('The Teleporter brought you here.', '');
  if ((descentLogic.EVENT_KINDS.includes(spec.kind) || spec.kind === 'visit')
    && !['rest', 'breather'].includes(spec.kind)) lines.push(
      '',
      spec.noPick ? 'You gain a Level either way.' : 'You gain a Level and a Pick either way.',
    );
  // A fight room has no lines: its Enemies field says it all, and Discord rejects an empty description.
  roomEmbed.setDescription(lines.length ? lines.join('\n') : null);
  if (spec.kind === 'fight' && !quit) {
    const seen = new Set();
    const affixes = (group) => [group.affix, group.affix2].filter(Boolean);
    const about = spec.groups.filter((group) => !seen.has(`${group.type}${group.family}${affixes(group)}`)
      && seen.add(`${group.type}${group.family}${affixes(group)}`))
      .map((group) => `**${[...affixes(group).map((affix) => descentLogic.affixTag(affix, true)), descentLogic.groupName(group)].join(' ')}**${descentLogic.groupSpecial(group) ? `\n> **Special Attack:** ${sentence(descentLogic.groupSpecial(group))}` : ''}${affixes(group).map((affix) => `\n> **Affix:** ${sentence(descentLogic.AFFIXES[affix].text)}`).join('')}`);
    roomEmbed.addFields({ name: 'Enemies', value: about.join('\n\n') });
  }
  if (!quit) roomEmbed.addFields(doorwayFields(descent));
  roomEmbed
    .addFields(runFields(descent))
    .setFooter({ text: spec.kind === 'broker'
      ? brokerLine(descent.seed, spec.room)
      : `Floor ${spec.floor} of ${descentLogic.FLOORS}: ${descentLogic.FLOOR_NAMES[spec.floor - 1]}` });
  const components = [];
  if (quit) components.push(row(
    button(`${DQUIT_ID}:${member.id}:yes`, 'Abandon Run', ButtonStyle.Danger),
    button(`${DBACK_ID}:${member.id}`, 'Back'),
  ));
  else {
    const points = pointMenu(member.id, descent);
    if (points) components.push(points);
    if (spec.kind === 'broker') {
      const held = descentLogic.corruptibles(descent);
      if (held.length) {
        components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${DBVIEW_ID}:${member.id}:${descent.room}`)
          .setPlaceholder('View Item')
          .addOptions(held
            .slice(0, 25)
            .map((itemName) => ({
              label: itemName,
              value: itemName,
              default: itemName === viewing,
              description: `${KIND_NAME[itemByName(itemName).Slot]}, Tier ${itemByName(itemName).Tier}`,
            })))));
      }
      if (held.length && descent.health > descentLogic.BROKER_COST) {
        components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${DCORRUPT_ID}:${member.id}:${descent.room}`)
          .setPlaceholder(`Corrupt an Item: Costs ${Math.round(descentLogic.BROKER_COST * 100)}% Health`)
          .addOptions(held
            .slice(0, 25)
            .map((itemName) => ({
              label: itemName,
              value: itemName,
              description: `${KIND_NAME[itemByName(itemName).Slot]}, Tier ${itemByName(itemName).Tier}`,
            })))));
      }
      const cracked = descentLogic.fragileOf(descent)[0];
      // forced: no Leave
      const deals = descentLogic.fragileDue(descent) ? [button(
        `${DFRAGILE_ID}:${member.id}:${descent.room}:take`,
        'Take the Fragile Item',
        ButtonStyle.Success,
      )]
        : [
          button(`${DWALK_ID}:${member.id}:${descent.room}`, 'Leave', ButtonStyle.Danger),
          ...(cracked
            ? [button(
              `${DFRAGILE_ID}:${member.id}:${descent.room}:mend`,
              `Mend ${cracked}`.slice(0, 80),
              ButtonStyle.Success,
            )]
            : []),
        ];
      components.push(row(
        ...deals,
        button(`${DBUILD_ID}:${member.id}`, 'Your Build'),
        button(`${DQUIT_ID}:${member.id}`, 'Abandon Run'),
      ));
      return {
        embeds: [roomEmbed],
        components,
        files: [
          soulsFile(),
          brokerPicture(),
          ...(crackedShown ? [new AttachmentBuilder(await crackedPicture(crackedShown), { name: 'fragile.jpg' })] : []),
        ],
      };
    }
    if (spec.kind === 'rest' || spec.kind === 'breather') {
      if (spec.kind === 'rest' && descentLogic.tinkerables(descent).length) {
        const options = (selected) =>
          descentLogic
            .tinkerables(descent)
            .slice(0, 25)
            .map((itemName) => ({
              label: itemName,
              value: itemName,
              ...(selected && { default: itemName === viewing }),
              description: `${KIND_NAME[itemByName(itemName).Slot]}, Tier ${itemByName(itemName).Tier}`,
            }));
        components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${DTVIEW_ID}:${member.id}:${descent.room}`)
          .setPlaceholder('View Item')
          .addOptions(options(true))));
        components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${DTINKER_ID}:${member.id}:${descent.room}`)
          .setPlaceholder('Tinker: Attempt to Enhance an Item')
          .addOptions(options(false))));
      }
      const act = spec.kind === 'rest'
        ? button(
          `${DREST_ID}:${member.id}:${descent.room}:rest`,
          `Rest: Heal ${Math.round(descentLogic.REST_HEAL * 100)}%`,
          ButtonStyle.Success,
        )
        : button(`${DREST_ID}:${member.id}:${descent.room}:break`, 'Break Them Open', ButtonStyle.Success);
      components.push(row(
        act,
        button(`${DBUILD_ID}:${member.id}`, 'Your Build'),
        button(`${DQUIT_ID}:${member.id}`, 'Abandon Run'),
      ));
      return {
        embeds: [roomEmbed],
        components,
        files: [
          soulsFile(),
          spec.kind === 'breather'
            ? picture(path.join(ASSETS, 'farm', 'icons', 'golden-statue.png'))
            : await runFace(descent),
        ],
      };
    }
    if (spec.kind === 'visit') { // a hero room: Accept, or a dropdown of the Items its deal takes, and Turn Down
      const act = (action, label, style = ButtonStyle.Success, disabled = false) =>
        button(`${DREST_ID}:${member.id}:${descent.room}:${action}`, label, style).setDisabled(disabled);
      const items = VISIT_ITEMS[spec.deal]?.(descent);
      const opt = (itemName) => ({
        label: itemName,
        value: itemName,
        description: `${KIND_NAME[itemByName(itemName).Slot]}, Tier ${itemByName(itemName).Tier}${spec.deal === 'capsule' && itemName === descent.legendary ? ', Legendary' : ''}${visitChance(spec.deal, itemName)}`.slice(0, 100),
      });
      if (spec.deal === 'replica' && descent.replicaPick) {
        const give = [...new Set(SLOTS.flatMap((slot) => descent.items[slot]))].filter((itemName) => itemName !== descent.replicaPick);
        components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${DDEAL_ID}:${member.id}:${descent.room}:replace`)
          .setPlaceholder(`Give Up an Item for the ${descent.replicaPick} Replica`.slice(0, 150))
          .addOptions(giveUp(descent, give, opt))));
      } else if (spec.deal === 'upgrade' && descent.upgradePick) {
        components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${DDEAL_ID}:${member.id}:${descent.room}:into`)
          .setPlaceholder(`Upgrade your ${descent.upgradePick} into...`.slice(0, 150))
          .addOptions(descentLogic.upgradesOf(descent, descent.upgradePick).slice(0, 25).map(itemOpt))));
      // McGinnis: one dropdown of Items, then Enhance It / Upgrade Item / Repair the Item
      } else if (spec.deal === 'upgrade' && !descent.upgradePick) {
        const note = (itemName) => (descentLogic.fragileOf(descent).includes(itemName)
          ? ', Fragile'
          : (descent.enhanced ?? []).includes(itemName) ? ', Enhanced' : '');
        const options = descentLogic
          .workables(descent)
          .slice(0, 25)
          .map((itemName) => ({
            label: itemName,
            value: itemName,
            default: itemName === descent.tinkerPick,
            description: `${KIND_NAME[itemByName(itemName).Slot]}, Tier ${itemByName(itemName).Tier}${note(itemName)}`,
          }));
        if (options.length) components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${DDEAL_ID}:${member.id}:${descent.room}:item`)
          .setPlaceholder('Select an Item to Tinker With')
          .addOptions(options)));
      // Infernus: one dropdown of Items (until the first Stoke), then Stoke / Take It Back
      } else if (spec.deal === 'stoke') {
        const options = descentLogic
          .stokeables(descent)
          .slice(0, 25)
          .map((itemName) => ({ ...opt(itemName), default: itemName === descent.stoke?.name }));
        if (options.length && !descent.stoke?.n) components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${DDEAL_ID}:${member.id}:${descent.room}:item`)
          .setPlaceholder('Select an Item to Stoke')
          .addOptions(options)));
      } else if (spec.deal === 'lesson') { // Dynamo: one dropdown of the kinds of enemy on the next Floor
        if (!descent.lesson) components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${DDEAL_ID}:${member.id}:${descent.room}:lesson`)
          .setPlaceholder('Pick an Enemy to Study')
          .addOptions(descentLogic
            .lessonKinds(spec.room)
            .slice(0, 25)
            .map((kind) => ({
              label: descentLogic.kindName(kind),
              value: kind,
              description: descentLogic.ARCHETYPES[kind].text.slice(0, 100),
            })))));
      } else if (spec.deal === 'travel') { // Mirage: one dropdown of the room types, the pick is the choice
        const kinds = descentLogic.travelKinds(descent, spec.room);
        if (kinds.length) components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${DDEAL_ID}:${member.id}:${descent.room}:travel`)
          .setPlaceholder('Pick the Next Room')
          .addOptions(kinds.map((kind) => ({
            label: TRAVEL_ROOMS[kind][0],
            value: kind,
            description: TRAVEL_ROOMS[kind][1],
          })))));
      } else if (spec.deal === 'fuse') { // Victor: the first Item, then the second, then Stitch Them Together
        const { a: firstPart, b: secondPart } = descent.fusePick ?? {};
        const loose = descentLogic.fuseables(descent);
        if (loose.length >= 2) {
          const pickOpt = (chosen) => (itemName) => ({ ...itemOpt(itemName), default: itemName === chosen });
          components.push(row(new StringSelectMenuBuilder()
            .setCustomId(`${DDEAL_ID}:${member.id}:${descent.room}:fuseA`)
            .setPlaceholder('Select the First Item')
            .addOptions(loose.slice(0, 25).map(pickOpt(firstPart)))));
          if (firstPart) components.push(row(new StringSelectMenuBuilder()
            .setCustomId(`${DDEAL_ID}:${member.id}:${descent.room}:fuseB`)
            .setPlaceholder('Select the Second Item')
            .addOptions(loose.filter((itemName) => itemName !== firstPart).slice(0, 25).map(pickOpt(secondPart)))));
        }
      } else if (items?.length) components.push(row(new StringSelectMenuBuilder()
        .setCustomId(`${DDEAL_ID}:${member.id}:${descent.room}:${spec.deal}`)
        .setPlaceholder(VISIT_PROMPT[spec.deal])
        .addOptions(items.slice(0, 25).map(opt))));
      const tinker = spec.deal === 'upgrade' && descent.tinkerPick && !descent.upgradePick ? (descentLogic
        .fragileOf(descent)
        .includes(descent.tinkerPick) ? [act('repair', 'Repair the Item')]
        // (the picked Item decides)
        : [
          act(
            'enhance',
            'Enhance It',
            ButtonStyle.Success,
            !descentLogic.tinkerables(descent).includes(descent.tinkerPick),
          ),
          act(
            'upgrade',
            'Upgrade Item',
            ButtonStyle.Success,
            !descentLogic.upgradeables(descent).includes(descent.tinkerPick),
          ),
        ]) : [];
      // one a click, up to the third
      const accept = tinker.length ? tinker : spec.deal === 'ghouls' ? [act(
        'ghoul',
        `Summon a ${descentLogic.MINIONS.ghoul.name}`,
      )]
        : spec.deal === 'fuse' ? [act(
          'fuse',
          'Stitch Them Together',
          ButtonStyle.Success,
          !(descent.fusePick?.a && descent.fusePick?.b),
        )]
          : spec.deal === 'stoke' ? [act('stoke', 'Stoke', ButtonStyle.Success, !descent.stoke)]
          : spec.deal === 'harrow' ? [act(
            'heal',
            'Treat Me',
            ButtonStyle.Success,
            descentLogic.buffTotal(descent) < descentLogic.HARROW.cost,
          )]
          : spec.deal === 'burrow' ? [act('accept', 'Dig', ButtonStyle.Success, !!descent.urn)]
          : ['assistant', 'plot', 'rescue', 'doorway', 'smash', 'venom', 'rats'].includes(spec.deal)
            ? [act('accept', 'Accept')]
            : [];
      const tail = [
        button(`${DBUILD_ID}:${member.id}`, 'Your Build'),
        button(`${DQUIT_ID}:${member.id}`, 'Abandon Run'),
      ];
      // some summoned: Turn Down becomes Done
      const summoned = spec.deal === 'ghouls' && descent.minions?.some((minion) => minion.kind === 'ghoul');
      const treated = spec.deal === 'harrow' && descent.harrowN; // treated: Turn Down becomes Done
      const stoked = spec.deal === 'stoke' && descent.stoke?.n; // an Item in his fire: Turn Down becomes Take It Back
      components.push(row(
        ...accept,
        summoned || treated
          ? act('done', 'Done')
          : stoked ? act('done', 'Take It Back', ButtonStyle.Secondary) : act('leave', 'Turn Down', ButtonStyle.Danger),
        ...tail,
      ));
      return { embeds: [roomEmbed], components, files: [soulsFile(), await rivalFace(spec.hero)] };
    }
    if (spec.kind === 'rift') { // the Rift: fight for it or walk past
      components.push(row(
        button(`${DFIGHT_ID}:${member.id}:${descent.room}`, 'Fight for the Rift', ButtonStyle.Danger),
        button(`${DREST_ID}:${member.id}:${descent.room}:leave`, 'Walk Past'),
        button(`${DBUILD_ID}:${member.id}`, 'Your Build'),
        button(`${DQUIT_ID}:${member.id}`, 'Abandon Run'),
      ));
      // the Rift's icon as the thumbnail
      return { embeds: [roomEmbed], components, files: [soulsFile(), picture(RIFT_PICTURE)] };
    }
    if (descentLogic.EVENT_KINDS.includes(spec.kind)) { // the second batch of event rooms
      const act = (action, label, style = ButtonStyle.Success, disabled = false) =>
        button(`${DREST_ID}:${member.id}:${descent.room}:${action}`, label, style).setDisabled(disabled);
      const leave = act(
        'leave',
        spec.kind === 'teleporter' ? 'Walk Past' : spec.kind === 'patron' ? 'Refuse' : 'Leave',
        ButtonStyle.Danger,
      );
      if (spec.kind === 'dealer') {
        const items = descentLogic.dealerItems(descent);
        const swaps = items.filter((itemName) => descentLogic.swapChoices(descent, itemName).length);
        const opt = (itemName) => ({
          label: itemName,
          value: itemName,
          description: `${KIND_NAME[itemByName(itemName).Slot]}, Tier ${itemByName(itemName).Tier}`,
        });
        if (swaps.length) components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${DDEAL_ID}:${member.id}:${descent.room}:swap`)
          .setPlaceholder('Swap an Item Out for Another Item')
          .addOptions(giveUp(descent, swaps, opt))));
        if (items.length) components.push(row(new StringSelectMenuBuilder()
          .setCustomId(`${DDEAL_ID}:${member.id}:${descent.room}:sell`)
          .setPlaceholder('Sell an Item in Exchange for a Full Heal')
          .addOptions(giveUp(descent, items, opt))));
      }
      const main = spec.kind === 'urn' ? [act('urn', 'Pick Up the Urn', ButtonStyle.Success, !!descent.urn)]
        : spec.kind === 'wounded' ? [act(
          'recruit',
          `Recruit ${the(spec.rival)}`.slice(0, 80),
          ButtonStyle.Success,
          !!descent.ally,
        )]
          : spec.kind === 'patron' ? [] // its four blessings get a row of their own (below)
            : spec.kind === 'teleporter' ? [act('step', 'Step In', ButtonStyle.Primary, !!descent.urn)] : [];
      if (spec.kind === 'patron') {
        const patron = patronNames(descentLogic.specOf(descent, descentLogic.LAST_ROOM))[0];
        components.push(row(
          act('heal', 'Restore'),
          act('bless', `Weaken the ${patron}`.slice(0, 80)),
          act('empower', 'Empower'),
          act('ally', 'Send an Ally', ButtonStyle.Success, !!descent.ally),
        ));
      }
      components.push(row(
        ...main,
        leave,
        button(`${DBUILD_ID}:${member.id}`, 'Your Build'),
        button(`${DQUIT_ID}:${member.id}`, 'Abandon Run'),
      ));
      const pic = spec.kind === 'wounded' ? await rivalFace(spec.rival, 'critical')
        : picture(spec.kind === 'urn' ? path.join(
          ASSETS,
          'farm',
          'icons',
          'soul-urn.png',
        ) : spec.kind === 'dealer' ? path.join(
          ASSETS,
          'shop',
          'art',
          'curiosity_shop.png',
        )
          : spec.kind === 'patron'
            ? descentLogic.BOSSES[descentLogic.otherPatron(descentLogic.patronOf(descent) ?? 'archmother')].icon
            : path.join(ASSETS, 'farm', 'icons', 'teleporter.png'));
      return { embeds: [roomEmbed], components, files: [soulsFile(), pic] };
    }
    const fight = button(
      `${DFIGHT_ID}:${member.id}:${descent.room}`,
      spec.kind === 'rival'
        ? `Fight ${spec.rival}`
        : spec.final
          ? `Fight the ${descentLogic.BOSSES[descentLogic.finalKeys(spec)[0]].name}`
          : spec.kind === 'boss' ? `Fight the ${descentLogic.bossName(spec, true)}` : 'Fight',
      ButtonStyle.Danger,
    );
    components.push(row(
      fight,
      ...(spec.kind === 'rival' ? [button(`${DWALK_ID}:${member.id}:${descent.room}`, 'Flee')] : []),
      button(`${DQUIT_ID}:${member.id}`, 'Abandon Run'),
    ),
      row(
        button(`${DBUILD_ID}:${member.id}`, 'Your Build'),
        button(`${DENEMY_ID}:${member.id}:${descent.room}`, "Enemy's Build"),
      ), ...doorwayRow(member, descent));
  }
  return { embeds: [roomEmbed], components, files: [soulsFile(), await roomFile(spec)] };
}
// One line per kind of minion, its health added up (Nov 7: a bar each, 5 Rift Troopers ran past a field's
// 1,024 characters and the whole
// message past Discord's 6,000 with Ghouls, a turret and an ally).
const minionLines = (minions) => [...Map.groupBy(minions, (minion) => minion.name)].map(([name, group]) => {
  const up = group.filter((minion) => minion.hp > 0);
  const hp = up.reduce((total, minion) => total + minion.hp, 0), max = group.reduce((total, minion) => total
    + minion.max, 0);
  return `${group.length > 1 ? `${name}s, ${up.length} of ${group.length}` : name}: ${up.length ? barLine(hp, max) : 'Down'}`;
});
// ---- the live fight, one snapshot (frames: play.js simulate) ----
async function fightView(run, frame) {
  const { spec } = run;
  const roomEmbed = dembed(undefined, spec.ascension ?? 0)
    .setTitle(roomTitle(spec))
    .setThumbnail('attachment://thumb.png')
    .addFields(
      {
        name: run.hero,
        value: `${barLine(frame.hero.hp, frame.hero.max)}${frame.hero.respawning ? '  -  Respawning' : ''}\nRejuvs Remaining: ${rejuvIcon()}${frame.rejuvs}`,
      },
      // a recruited rival
      ...(frame.allies ?? []).map((ally) => ({
        name: `${ally.name} (Ally)`,
        value: ally.hp > 0 ? barLine(ally.hp, ally.max) : 'Down',
      })),
      // Rift Troopers, Ghouls, a Mini Turret
      ...(frame.minions?.length ? splitField('Minions', minionLines(frame.minions)) : []),
      ...enemyFields(frame),
      ...require('../icons').loadoutFields(frame),
      {
        name: 'Battle Log',
        value: frame.log.length ? frame.log.map(([second, text]) => `${clock(second)}   ${text}`).join('\n') : 'Empty',
      },
    ).setFooter({ text: `Total Time Elapsed: ${clock(frame.t)}` }); // no "one death ends the run" while fighting
  return {
    embeds: [roomEmbed],
    components: [],
    files: [soulsFile(), await roomFile(spec, spec.kind === 'rival' ? rivalMood(frame) : null, false, frame.stage)],
    attachments: [],
  };
}
// The run's current build, shared by the Build and item-replacement screens.
async function runCard(descent) {
  const hero = buildHero(descent.hero, descentLogic.runKit(descent));
  const abilities = Object
    .keys(HERO_DATA[descent.hero].BoundAbilities)
    .map(Number)
    .map((slot) => ({
      slot,
      name: abilityName(descent.hero, slot),
      tier: descent.tiers[slot] ?? 0,
      locked: slot > UNLOCKS(descent.level),
    }));
  return heroCard({
    hero: descent.hero, progress: {
      level: descent.level,
      into: (descent.room - 1) % descentLogic.ROOMS_PER_FLOOR,
      needed: descentLogic.ROOMS_PER_FLOOR,
      max: descent.level >= MAX_LEVEL,
    },
    // Ascension 8+: the locked slots and when they open
    maxItems: descentLogic.rules(descent).maxItems, lockedNotes: (descentLogic.rules(descent).lockedSlots
      ?? []).map((slotIndex) => `Unlocks: Room ${slotIndex + 1}`),
    pointsLeft: Math.max(
      0,
      descentLogic.pointsLeft(descent),
    ), abilities, stats: statsFor(hero.stats), items: descent.items, fused: descentLogic.fusedOf(descent),
    souls: 0, legendary: descent.legendary
      ?? undefined, enhanced: descent.enhanced
        ?? [], fragile: descentLogic.fragileOf(descent), tempered: descent.tempered
        ?? {}, replicas: descent.replicas ?? [], corrupted: descentLogic
          .corruptedOf(descent)
          .map((fusedItem) => fusedItem.name), rebirth: descent.rebirth ?? 0,
    counter: {
      top: `FLOOR ${Math.min(descentLogic.floorOf(descent.room), descentLogic.FLOORS)}`,
      amount: `${descent.room - 1}`,
      label: 'ROOMS CLEARED',
    },
  });
}
// What choice `i` of the run's offer does, in full.
const VIEW_PROMPT = 'Select an Item in the drop\ndown below to view its effect.';
function choiceAbout(descent, index) {
  const { offer } = descent;
  const itemName = offer.choices[index];
  if (offer.kind === 'buffs') return `**${buffText(itemName, descentLogic.rules(descent).bossBuffs)}**`;
  const base = itemByName(itemName);
  const enhanced = offer.enhanced?.includes(itemName);
  const card = enhanced ? enhancedCard(base) : base;
  const used = priceFor(base, descent.items).used;
  const effect = itemLines(base).join('\n');
  const improvement = enhanced ? enhancedEffect(base, card) : null;
  const head = `${enhanced ? '[Enhanced] ' : ''}**${itemName}**`;
  const type = `**${offer.kind === 'legendaries' ? 'Legendary' : KIND_NAME[card.Slot]}** ; __Tier ${card.Tier}__`;
  const upgrades = used.length ? `Upgrades **${used.join(' + ')}**` : '';
  const bonus = offer.bonuses?.[index]
    ? `**BONUS:** ${offer.bonuses[index]} ; __Tier ${itemByName(offer.bonuses[index]).Tier}__`
    : '';
  return choiceText([head, type, effect, improvement && `**Enhanced:** ${improvement}`, upgrades, bonus]);
}

module.exports = { roomView, fightView, runCard, VIEW_PROMPT, choiceAbout };
