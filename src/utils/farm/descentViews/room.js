// A room waiting to be fought, and the live fight.
const path = require('node:path');
const { AttachmentBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { HEROES: HERO_DATA, itemByName, enhancedCard } = require('../stats');
const { crackedPicture } = require('../itemArt');
const { buildHero } = require('../hero');
const { heroCard } = require('../heroCard');
const { buffText } = require('../buffs');
const { priceFor, SLOTS, MAX_LEVEL, UNLOCKS } = require('../levels');
const D = require('../descent');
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
async function roomView(member, d, { note = null, quit = false, viewing = null } = {}) {
  const spec = D.specOf(d);
  const e = dembed(undefined, d.ascension ?? 0).setTitle(roomTitle(spec)).setThumbnail('attachment://thumb.png');
  if (spec.kind === 'doors' && !quit) return doorsView(member, d, spec, note);
  const lines = note ? [note, ''] : [];
  let crackedShown = null; // the Fragile Item the stall shows (the one he is about to hand over, or the one you carry)
  if (quit) lines.push(`**Abandon the run?** It ends here with ${plural(d.room - 1, 'room')} cleared.`);
  else if (spec.final) {
    const [patron, weak] = patronNames(spec);
    // the other Patron grants your wish; a run from before Nov 4 has no side, so it keeps the plain line
    const side = D.patronOf(d);
    const wish = (who) => (side ? `Defeat ${who}, and the **${D.BOSSES[D.otherPatron(side)].name}** will grant your wish.` : 'Win and the descent is cleared.');
    if (spec.siege) lines.push(`**The whole siege** waits at the bottom of the descent: the **Base Guardian**, the **Shrine**, the **${patron}** and the **${weak}**.`, wish('them all'));
    else if (spec.first) lines.push(`**The ${D.BOSSES[spec.first].name}** stands before **the ${patron}** at the bottom of the descent.`, wish('them'));
    else lines.push(`The **${patron}** awaits you at the bottom of the descent.`, wish(side === 'hidden-king' ? 'him' : 'her'));
    if (d.blessing) lines.push(`> **The ${D.BOSSES[d.blessing].name}'s blessing:** both fight you with **${Math.round(D.BLESSING * 100)}%** less health and damage.`);
  }
  else if (spec.kind === 'boss') {
    const r = D.rules(d);
    lines.push(`**The ${D.bossName(spec, true)}** guards the end of Floor ${spec.floor}${D.escorted(spec) ? ' with **2 Swarmlings**' : ''}.`, ...(spec.affix ? [`> **Affix:** ${sentence(D.AFFIXES[spec.affix].text)}`] : []),
      `Beat it for a bigger pick and a ${rejuvIcon()}Rejuv${r.bossHeal ? `, and heal back to ${r.bossHeal < 1 ? `**${Math.round(r.bossHeal * 100)}%**` : "**full**"} health` : ""}.`);
  }
  else if (spec.kind === 'rival') lines.push(`${heroText(member.guild, spec.rival)}**${the(spec.rival)}** crosses your path.`, '', 'If you Defeat them, you can choose to Recruit them as a temporary Ally, or to pick an Item from their build.', '', `If you choose to Flee, **${the(spec.rival)}** won't allow you to leave unscathed.`);
  else if (spec.kind === 'broker') {
    const held = D.corruptibles(d);
    const due = D.fragileDue(d);
    const cracked = D.fragileOf(d)[0];
    crackedShown = due ? D.fragileGift(d) : cracked ?? null;
    if (crackedShown) e.setImage('attachment://fragile.jpg');
    lines.push("The Broker's stall calls to you. The Broker can corrupt one of your items, but it'll cost ya...");
    if (due) lines.push('', `He looks you over and shakes his head. "Nothing on ya worth my time, pal. I pity ya, I really do. So here, on the house: a cracked **${crackedShown}**. Ain't much to look at yet, but it's worth the taking."`, `**Fragile Item:** weaker than the real thing, and it shatters if a Rejuv goes off or you drop under **${Math.round(D.FRAGILE_BREAK * 100)}%** health. Keep it in one piece until the next stall and he'll mend it into an **Enhanced** one, free.`);
    else if (cracked) lines.push('', `He eyes your cracked **${cracked}**. "Still in one piece? I'll mend that into an **Enhanced** one. On the house."`);
    else if (!held.length) lines.push('', 'He needs an uncorrupted **Tier 3 or 4** Item to work on, and you hold none.');
    if (!due && held.length && d.health <= D.BROKER_COST) lines.push('', 'You are too hurt to pay him.');
    // one item at a time: all of them was too much text
    if (held.length) e.addFields({ name: 'Corrupted Effects', value: held.includes(viewing) ? brokerAbout(viewing) : 'Select an Item in the drop\ndown below to view what corrupting it changes.' });
  }
  else if (spec.kind === 'rest') {
    lines.push(d.replay ? `**A Rest Stop.**\n**Ivy** set you down here after Room ${d.replay.until}. Catch your breath, then fight the rooms again. There is no Level and no pick for a room you already cleared.` : '**A Rest Stop.**\nCatch your breath, or tinker with your Items.', '',
      `**Rest:** Heal **${Math.round(D.REST_HEAL * 100)}%** of your Max Health.`,
      `**Tinker:** Attempt to Enhance an Item.`);
    if (!D.tinkerables(d).length) lines.push('', 'None of your Items can be Enhanced right now.');
    else e.addFields({ name: 'Enhanced Bonuses', value: D.tinkerables(d).includes(viewing) ? `**${viewing}**\n${(bonusLines(viewing, 'enhanced').join('\n') || 'None Listed').slice(0, 960)}` : 'Select an Item in the drop\ndown below to view what enhancing it adds.' });
  }
  else if (spec.kind === 'breather') lines.push('**A Quiet Corner.** Crates are stacked against the wall, and a **Golden Statue** stands in the corner. Nothing here wants a fight.', '', 'Break them open for a small find, and gain a level.');
  else if (spec.kind === 'urn') {
    const [lo, hi] = D.URN_ROOMS;
    lines.push('**The Soul Urn** sits here, humming with souls.', '', `**Pick it up** and carry it through the next **${lo} to ${hi}** rooms. While you carry it: ${URN_CARRIER.text.replace(', No Parry', '')}. But you **can't parry** or use a **Teleporter**.`,
      `Survive until it's delivered for **${D.URN_BUFFS} permanent buffs**.`);
    if (d.urn) lines.push('', `You are already carrying one. **${plural(d.urn.left, 'room')}** to go.`);
  }
  else if (spec.kind === 'wounded') {
    const [lo, hi] = D.ALLY_FIGHTS;
    // fixed by the seed, so a redraw keeps its line
    const how = WOUNDED_LINES[Math.floor(D.dice(d.seed, spec.room, 'wounded-line')() * WOUNDED_LINES.length)];
    lines.push(`${heroText(member.guild, spec.rival)}**${the(spec.rival)}** ${how} They could use your assistance.`, '', `**Recruit:** they fight beside you for the next **${lo} to ${hi}** fights, at **${Math.round(D.allyHealth(d.ascension ?? 0) * 100)}%** health, then leave you any one Item from their build.`);
    if (d.ally) lines.push('', `You already have an ally: **${d.ally.hero}**.`);
  }
  else if (spec.kind === 'dealer') lines.push('**The Curiosity Dealer** waves you into his back room. No souls down here, so he trades.', '', '**Swap:** give him an Item for a pick of 3 a tier higher in the same slot.', '**Sell:** give him an Item for a **full heal**.');
  else if (spec.kind === 'patron') {
    const [patron, weak] = patronNames(D.specOf(d, D.LAST_ROOM));
    const by = D.BOSSES[D.otherPatron(D.patronOf(d) ?? 'archmother')].name;
    const [lo, hi] = D.ALLY_FIGHTS;
    lines.push(`**The ${by}** reaches out to you. "The ${patron} waits at the bottom. Take my blessing."`, '', 'Choose one:',
      '**Restore:** heal to **full health** now.',
      `**Weaken the ${patron}:** at the bottom, the **${patron}** and the **${weak}** fight you with **${Math.round(D.BLESSING * 100)}%** less health and damage.`,
      `**Empower:** **+${Math.round(D.EMPOWER * 100)}%** health, weapon damage and spirit power for the rest of the run.`,
      `**Send an Ally:** a hero fights beside you for the next **${lo} to ${hi}** fights, then leaves you any one item from their build.${d.ally ? ' You already have an ally.' : ''}`);
  }
  else if (spec.kind === 'teleporter') {
    lines.push('A **Teleporter** hums in the corner. Step in, and it sends you to a room with no fight: a rest stop, a quiet corner, the Broker\'s stall, the Soul Urn, a wounded rival or the Curiosity Dealer.');
    if (d.urn) lines.push('', "You carry the Soul Urn: the Teleporter won't take you.");
  }
  else if (spec.kind === 'visit') lines.push(...visitLines(member.guild, d, spec));
  else if (spec.kind === 'rift') {
    const n = spec.rivals.length;
    lines.push('**An Unstable Rift is Opening!**', '',
      `**${n}** ${n === 1 ? 'Hero is' : 'Heroes are'} Battling to Win it:`,
      ...spec.rivals.map((h, i) => `${heroText(member.guild, h)}${the(h)}${i === n - 1 ? '.' : ','}`), '',
      `Everyone fights everyone. **Win** and **${D.MINIONS.rift.count} Rift Troopers** fight beside you for the rest of this Floor, its boss included.`,
      `**Lose** and you flee with the health you have left, at least **${pct(D.RIFT.flee)}**, and gain nothing: the Rift can't end your run.`, '', spec.noPick ? 'Walk past it for a Level.' : 'Walk past it for a level and a pick.');
  }
  else lines.push(`**Next:** ${D.roomLine(spec)}`);
  if (spec.teleported) lines.unshift('The Teleporter brought you here.', '');
  if ((D.EVENT_KINDS.includes(spec.kind) || spec.kind === 'visit') && !['rest', 'breather'].includes(spec.kind)) lines.push('', spec.noPick ? 'You gain a Level either way.' : 'You gain a Level and a Pick either way.');
  e.setDescription(lines.join('\n'));
  if (spec.kind === 'fight' && !quit) {
    const seen = new Set();
    const affixes = (g) => [g.affix, g.affix2].filter(Boolean);
    const about = spec.groups.filter((g) => !seen.has(`${g.type}${g.family}${affixes(g)}`) && seen.add(`${g.type}${g.family}${affixes(g)}`))
      .map((g) => `**${[...affixes(g).map((a) => D.affixTag(a, true)), D.groupName(g)].join(' ')}**${D.groupSpecial(g) ? `\n> **Special Attack:** ${sentence(D.groupSpecial(g))}` : ''}${affixes(g).map((a) => `\n> **Affix:** ${sentence(D.AFFIXES[a].text)}`).join('')}`);
    e.addFields({ name: 'Enemies', value: about.join('\n\n') });
  }
  if (!quit) e.addFields(doorwayFields(d));
  e.addFields(runFields(d)).setFooter({ text: spec.kind === 'broker' ? brokerLine(d.seed, spec.room) : `Floor ${spec.floor} of ${D.FLOORS}: ${D.FLOOR_NAMES[spec.floor - 1]}` });
  const components = [];
  if (quit) components.push(row(button(`${DQUIT_ID}:${member.id}:yes`, 'Abandon Run', ButtonStyle.Danger), button(`${DBACK_ID}:${member.id}`, 'Back')));
  else {
    const points = pointMenu(member.id, d);
    if (points) components.push(points);
    if (spec.kind === 'broker') {
      const held = D.corruptibles(d);
      if (held.length) {
        components.push(row(new StringSelectMenuBuilder().setCustomId(`${DBVIEW_ID}:${member.id}:${d.room}`).setPlaceholder('View Item')
          .addOptions(held.slice(0, 25).map((n) => ({ label: n, value: n, default: n === viewing, description: `${KIND_NAME[itemByName(n).Slot]}, Tier ${itemByName(n).Tier}` })))));
      }
      if (held.length && d.health > D.BROKER_COST) {
        components.push(row(new StringSelectMenuBuilder().setCustomId(`${DCORRUPT_ID}:${member.id}:${d.room}`).setPlaceholder(`Corrupt an Item: Costs ${Math.round(D.BROKER_COST * 100)}% Health`)
          .addOptions(held.slice(0, 25).map((n) => ({ label: n, value: n, description: `${KIND_NAME[itemByName(n).Slot]}, Tier ${itemByName(n).Tier}` })))));
      }
      const cracked = D.fragileOf(d)[0];
      // forced: no Leave
      const deals = D.fragileDue(d) ? [button(`${DFRAGILE_ID}:${member.id}:${d.room}:take`, 'Take the Fragile Item', ButtonStyle.Success)]
        : [button(`${DWALK_ID}:${member.id}:${d.room}`, 'Leave', ButtonStyle.Danger), ...(cracked ? [button(`${DFRAGILE_ID}:${member.id}:${d.room}:mend`, `Mend ${cracked}`.slice(0, 80), ButtonStyle.Success)] : [])];
      components.push(row(...deals, button(`${DBUILD_ID}:${member.id}`, 'Your Build'), button(`${DQUIT_ID}:${member.id}`, 'Abandon Run')));
      return { embeds: [e], components, files: [soulsFile(), brokerPicture(), ...(crackedShown ? [new AttachmentBuilder(await crackedPicture(crackedShown), { name: 'fragile.jpg' })] : [])] };
    }
    if (spec.kind === 'rest' || spec.kind === 'breather') {
      if (spec.kind === 'rest' && D.tinkerables(d).length) {
        const options = (selected) => D.tinkerables(d).slice(0, 25).map((n) => ({ label: n, value: n, ...(selected && { default: n === viewing }), description: `${KIND_NAME[itemByName(n).Slot]}, Tier ${itemByName(n).Tier}` }));
        components.push(row(new StringSelectMenuBuilder().setCustomId(`${DTVIEW_ID}:${member.id}:${d.room}`).setPlaceholder('View Item').addOptions(options(true))));
        components.push(row(new StringSelectMenuBuilder().setCustomId(`${DTINKER_ID}:${member.id}:${d.room}`).setPlaceholder('Tinker: Attempt to Enhance an Item').addOptions(options(false))));
      }
      const act = spec.kind === 'rest' ? button(`${DREST_ID}:${member.id}:${d.room}:rest`, `Rest: Heal ${Math.round(D.REST_HEAL * 100)}%`, ButtonStyle.Success) : button(`${DREST_ID}:${member.id}:${d.room}:break`, 'Break Them Open', ButtonStyle.Success);
      components.push(row(act, button(`${DBUILD_ID}:${member.id}`, 'Your Build'), button(`${DQUIT_ID}:${member.id}`, 'Abandon Run')));
      return { embeds: [e], components, files: [soulsFile(), spec.kind === 'breather' ? picture(path.join(ASSETS, 'farm', 'icons', 'golden-statue.png')) : await runFace(d)] };
    }
    if (spec.kind === 'visit') { // a hero room: Accept, or a dropdown of the Items its deal takes, and Turn Down
      const act = (action, label, style = ButtonStyle.Success, disabled = false) => button(`${DREST_ID}:${member.id}:${d.room}:${action}`, label, style).setDisabled(disabled);
      const items = VISIT_ITEMS[spec.deal]?.(d);
      const opt = (n) => ({ label: n, value: n, description: `${KIND_NAME[itemByName(n).Slot]}, Tier ${itemByName(n).Tier}${spec.deal === 'capsule' && n === d.legendary ? ', Legendary' : ''}${visitChance(spec.deal, n)}`.slice(0, 100) });
      if (spec.deal === 'replica' && d.replicaPick) {
        const give = [...new Set(SLOTS.flatMap((s) => d.items[s]))].filter((n) => n !== d.replicaPick);
        components.push(row(new StringSelectMenuBuilder().setCustomId(`${DDEAL_ID}:${member.id}:${d.room}:replace`).setPlaceholder(`Give Up an Item for the ${d.replicaPick} Replica`.slice(0, 150)).addOptions(giveUp(d, give, opt))));
      } else if (spec.deal === 'upgrade' && d.upgradePick) {
        components.push(row(new StringSelectMenuBuilder().setCustomId(`${DDEAL_ID}:${member.id}:${d.room}:into`).setPlaceholder(`Upgrade your ${d.upgradePick} into...`.slice(0, 150)).addOptions(D.upgradesOf(d, d.upgradePick).slice(0, 25).map(itemOpt))));
      // McGinnis: one dropdown of Items, then Enhance It / Upgrade Item / Repair the Item
      } else if (spec.deal === 'upgrade' && !d.upgradePick) {
        const note = (n) => (D.fragileOf(d).includes(n) ? ', Fragile' : (d.enhanced ?? []).includes(n) ? ', Enhanced' : '');
        const options = D.workables(d).slice(0, 25).map((n) => ({ label: n, value: n, default: n === d.tinkerPick, description: `${KIND_NAME[itemByName(n).Slot]}, Tier ${itemByName(n).Tier}${note(n)}` }));
        if (options.length) components.push(row(new StringSelectMenuBuilder().setCustomId(`${DDEAL_ID}:${member.id}:${d.room}:item`).setPlaceholder('Select an Item to Tinker With').addOptions(options)));
      // Infernus: one dropdown of Items (until the first Stoke), then Stoke / Take It Back
      } else if (spec.deal === 'stoke') {
        const options = D.stokeables(d).slice(0, 25).map((n) => ({ ...opt(n), default: n === d.stoke?.name }));
        if (options.length && !d.stoke?.n) components.push(row(new StringSelectMenuBuilder().setCustomId(`${DDEAL_ID}:${member.id}:${d.room}:item`).setPlaceholder('Select an Item to Stoke').addOptions(options)));
      } else if (spec.deal === 'lesson') { // Dynamo: one dropdown of the kinds of enemy on the next Floor
        if (!d.lesson) components.push(row(new StringSelectMenuBuilder().setCustomId(`${DDEAL_ID}:${member.id}:${d.room}:lesson`).setPlaceholder('Pick an Enemy to Study')
          .addOptions(D.lessonKinds(spec.room).slice(0, 25).map((k) => ({ label: D.kindName(k), value: k, description: D.ARCHETYPES[k].text.slice(0, 100) })))));
      } else if (spec.deal === 'travel') { // Mirage: one dropdown of the room types, the pick is the choice
        const kinds = D.travelKinds(d, spec.room);
        if (kinds.length) components.push(row(new StringSelectMenuBuilder().setCustomId(`${DDEAL_ID}:${member.id}:${d.room}:travel`).setPlaceholder('Pick the Next Room').addOptions(kinds.map((k) => ({ label: TRAVEL_ROOMS[k][0], value: k, description: TRAVEL_ROOMS[k][1] })))));
      } else if (spec.deal === 'fuse') { // Victor: the first Item, then the second, then Stitch Them Together
        const { a, b } = d.fusePick ?? {};
        const loose = D.fuseables(d);
        if (loose.length >= 2) {
          const pickOpt = (chosen) => (n) => ({ ...itemOpt(n), default: n === chosen });
          components.push(row(new StringSelectMenuBuilder().setCustomId(`${DDEAL_ID}:${member.id}:${d.room}:fuseA`).setPlaceholder('Select the First Item').addOptions(loose.slice(0, 25).map(pickOpt(a)))));
          if (a) components.push(row(new StringSelectMenuBuilder().setCustomId(`${DDEAL_ID}:${member.id}:${d.room}:fuseB`).setPlaceholder('Select the Second Item').addOptions(loose.filter((n) => n !== a).slice(0, 25).map(pickOpt(b)))));
        }
      } else if (items?.length) components.push(row(new StringSelectMenuBuilder().setCustomId(`${DDEAL_ID}:${member.id}:${d.room}:${spec.deal}`).setPlaceholder(VISIT_PROMPT[spec.deal]).addOptions(items.slice(0, 25).map(opt))));
      const tinker = spec.deal === 'upgrade' && d.tinkerPick && !d.upgradePick ? (D.fragileOf(d).includes(d.tinkerPick) ? [act('repair', 'Repair the Item')]
        // (the picked Item decides)
        : [act('enhance', 'Enhance It', ButtonStyle.Success, !D.tinkerables(d).includes(d.tinkerPick)), act('upgrade', 'Upgrade Item', ButtonStyle.Success, !D.upgradeables(d).includes(d.tinkerPick))]) : [];
      // one a click, up to the third
      const accept = tinker.length ? tinker : spec.deal === 'ghouls' ? [act('ghoul', `Summon a ${D.MINIONS.ghoul.name}`)]
        : spec.deal === 'fuse' ? [act('fuse', 'Stitch Them Together', ButtonStyle.Success, !(d.fusePick?.a && d.fusePick?.b))]
          : spec.deal === 'stoke' ? [act('stoke', 'Stoke', ButtonStyle.Success, !d.stoke)]
          : spec.deal === 'harrow' ? [act('heal', 'Treat Me', ButtonStyle.Success, D.buffTotal(d) < D.HARROW.cost)]
          : spec.deal === 'burrow' ? [act('accept', 'Dig', ButtonStyle.Success, !!d.urn)]
          : ['assistant', 'plot', 'rescue', 'doorway', 'smash', 'venom', 'rats'].includes(spec.deal) ? [act('accept', 'Accept')] : [];
      const tail = [button(`${DBUILD_ID}:${member.id}`, 'Your Build'), button(`${DQUIT_ID}:${member.id}`, 'Abandon Run')];
      // some summoned: Turn Down becomes Done
      const summoned = spec.deal === 'ghouls' && d.minions?.some((m) => m.kind === 'ghoul');
      const treated = spec.deal === 'harrow' && d.harrowN; // treated: Turn Down becomes Done
      const stoked = spec.deal === 'stoke' && d.stoke?.n; // an Item in his fire: Turn Down becomes Take It Back
      components.push(row(...accept, summoned || treated ? act('done', 'Done') : stoked ? act('done', 'Take It Back', ButtonStyle.Secondary) : act('leave', 'Turn Down', ButtonStyle.Danger), ...tail));
      return { embeds: [e], components, files: [soulsFile(), await rivalFace(spec.hero)] };
    }
    if (spec.kind === 'rift') { // the Rift: fight for it or walk past
      components.push(row(button(`${DFIGHT_ID}:${member.id}:${d.room}`, 'Fight for the Rift', ButtonStyle.Danger), button(`${DREST_ID}:${member.id}:${d.room}:leave`, 'Walk Past'), button(`${DBUILD_ID}:${member.id}`, 'Your Build'), button(`${DQUIT_ID}:${member.id}`, 'Abandon Run')));
      // the Rift's icon as the thumbnail
      return { embeds: [e], components, files: [soulsFile(), picture(RIFT_PICTURE)] };
    }
    if (D.EVENT_KINDS.includes(spec.kind)) { // the second batch of event rooms
      const act = (action, label, style = ButtonStyle.Success, disabled = false) => button(`${DREST_ID}:${member.id}:${d.room}:${action}`, label, style).setDisabled(disabled);
      const leave = act('leave', spec.kind === 'teleporter' ? 'Walk Past' : spec.kind === 'patron' ? 'Refuse' : 'Leave', ButtonStyle.Danger);
      if (spec.kind === 'dealer') {
        const items = D.dealerItems(d);
        const swaps = items.filter((n) => D.swapChoices(d, n).length);
        const opt = (n) => ({ label: n, value: n, description: `${KIND_NAME[itemByName(n).Slot]}, Tier ${itemByName(n).Tier}` });
        if (swaps.length) components.push(row(new StringSelectMenuBuilder().setCustomId(`${DDEAL_ID}:${member.id}:${d.room}:swap`).setPlaceholder('Swap an Item Out for Another Item').addOptions(giveUp(d, swaps, opt))));
        if (items.length) components.push(row(new StringSelectMenuBuilder().setCustomId(`${DDEAL_ID}:${member.id}:${d.room}:sell`).setPlaceholder('Sell an Item in Exchange for a Full Heal').addOptions(giveUp(d, items, opt))));
      }
      const main = spec.kind === 'urn' ? [act('urn', 'Pick Up the Urn', ButtonStyle.Success, !!d.urn)]
        : spec.kind === 'wounded' ? [act('recruit', `Recruit ${the(spec.rival)}`.slice(0, 80), ButtonStyle.Success, !!d.ally)]
          : spec.kind === 'patron' ? [] // its four blessings get a row of their own (below)
            : spec.kind === 'teleporter' ? [act('step', 'Step In', ButtonStyle.Primary, !!d.urn)] : [];
      if (spec.kind === 'patron') {
        const patron = patronNames(D.specOf(d, D.LAST_ROOM))[0];
        components.push(row(act('heal', 'Restore'), act('bless', `Weaken the ${patron}`.slice(0, 80)), act('empower', 'Empower'), act('ally', 'Send an Ally', ButtonStyle.Success, !!d.ally)));
      }
      components.push(row(...main, leave, button(`${DBUILD_ID}:${member.id}`, 'Your Build'), button(`${DQUIT_ID}:${member.id}`, 'Abandon Run')));
      const pic = spec.kind === 'wounded' ? await rivalFace(spec.rival, 'critical')
        : picture(spec.kind === 'urn' ? path.join(ASSETS, 'farm', 'icons', 'soul-urn.png') : spec.kind === 'dealer' ? path.join(ASSETS, 'shop', 'art', 'curiosity_shop.png')
          : spec.kind === 'patron' ? D.BOSSES[D.otherPatron(D.patronOf(d) ?? 'archmother')].icon : path.join(ASSETS, 'farm', 'icons', 'teleporter.png'));
      return { embeds: [e], components, files: [soulsFile(), pic] };
    }
    const fight = button(`${DFIGHT_ID}:${member.id}:${d.room}`, spec.kind === 'rival' ? `Fight ${spec.rival}` : spec.final ? `Fight the ${D.BOSSES[D.finalKeys(spec)[0]].name}` : spec.kind === 'boss' ? `Fight the ${D.bossName(spec, true)}` : 'Fight', ButtonStyle.Danger);
    components.push(row(fight, ...(spec.kind === 'rival' ? [button(`${DWALK_ID}:${member.id}:${d.room}`, 'Flee')] : []), button(`${DQUIT_ID}:${member.id}`, 'Abandon Run')),
      row(button(`${DBUILD_ID}:${member.id}`, 'Your Build'), button(`${DENEMY_ID}:${member.id}:${d.room}`, "Enemy's Build")), ...doorwayRow(member, d));
  }
  return { embeds: [e], components, files: [soulsFile(), await roomFile(spec)] };
}
// One line per kind of minion, its health added up (Nov 7: a bar each, 5 Rift Troopers ran past a field's
// 1,024 characters and the whole
// message past Discord's 6,000 with Ghouls, a turret and an ally).
const minionLines = (minions) => [...Map.groupBy(minions, (m) => m.name)].map(([name, group]) => {
  const up = group.filter((m) => m.hp > 0);
  const hp = up.reduce((s, m) => s + m.hp, 0), max = group.reduce((s, m) => s + m.max, 0);
  return `${group.length > 1 ? `${name}s, ${up.length} of ${group.length}` : name}: ${up.length ? barLine(hp, max) : 'Down'}`;
});
// ---- the live fight, one snapshot (frames: play.js simulate) ----
async function fightView(run, frame) {
  const { spec } = run;
  const e = dembed(undefined, spec.ascension ?? 0).setTitle(roomTitle(spec)).setThumbnail('attachment://thumb.png')
    .addFields(
      { name: run.hero, value: `${barLine(frame.hero.hp, frame.hero.max)}${frame.hero.respawning ? '  -  Respawning' : ''}\nRejuvs Remaining: ${rejuvIcon()}${frame.rejuvs}` },
      // a recruited rival
      ...(frame.allies ?? []).map((a) => ({ name: `${a.name} (Ally)`, value: a.hp > 0 ? barLine(a.hp, a.max) : 'Down' })),
      // Rift Troopers, Ghouls, a Mini Turret
      ...(frame.minions?.length ? splitField('Minions', minionLines(frame.minions)) : []),
      ...enemyFields(frame),
      ...require('../icons').loadoutFields(frame),
      { name: 'Battle Log', value: frame.log.length ? frame.log.map(([t, text]) => `${clock(t)}   ${text}`).join('\n') : 'Empty' },
    ).setFooter({ text: `Total Time Elapsed: ${clock(frame.t)}` }); // no "one death ends the run" while fighting
  return { embeds: [e], components: [], files: [soulsFile(), await roomFile(spec, spec.kind === 'rival' ? rivalMood(frame) : null, false, frame.stage)], attachments: [] };
}
// The run's current build, shared by the Build and item-replacement screens.
async function runCard(d) {
  const hero = buildHero(d.hero, D.runKit(d));
  const abilities = Object.keys(HERO_DATA[d.hero].BoundAbilities).map(Number).map((slot) => ({ slot, name: abilityName(d.hero, slot), tier: d.tiers[slot] ?? 0, locked: slot > UNLOCKS(d.level) }));
  return heroCard({
    hero: d.hero, progress: { level: d.level, into: (d.room - 1) % D.ROOMS_PER_FLOOR, needed: D.ROOMS_PER_FLOOR, max: d.level >= MAX_LEVEL },
    // Ascension 8+: the locked slots and when they open
    maxItems: D.rules(d).maxItems, lockedNotes: (D.rules(d).lockedSlots ?? []).map((r) => `Unlocks: Room ${r + 1}`),
    pointsLeft: Math.max(0, D.pointsLeft(d)), abilities, stats: statsFor(hero.stats), items: d.items, fused: D.fusedOf(d), souls: 0, legendary: d.legendary ?? undefined, enhanced: d.enhanced ?? [], fragile: D.fragileOf(d), tempered: d.tempered ?? {}, replicas: d.replicas ?? [], corrupted: D.corruptedOf(d).map((c) => c.name), rebirth: d.rebirth ?? 0,
    counter: { top: `FLOOR ${Math.min(D.floorOf(d.room), D.FLOORS)}`, amount: `${d.room - 1}`, label: 'ROOMS CLEARED' },
  });
}
// What choice `i` of the run's offer does, in full.
const VIEW_PROMPT = 'Select an Item in the drop\ndown below to view its effect.';
function choiceAbout(d, i) {
  const { offer } = d;
  const n = offer.choices[i];
  if (offer.kind === 'buffs') return `**${buffText(n, D.rules(d).bossBuffs)}**`;
  const base = itemByName(n);
  const enhanced = offer.enhanced?.includes(n);
  const c = enhanced ? enhancedCard(base) : base;
  const used = priceFor(base, d.items).used;
  const effect = itemLines(base).join('\n');
  const improvement = enhanced ? enhancedEffect(base, c) : null;
  const head = `${enhanced ? '[Enhanced] ' : ''}**${n}**`;
  const type = `**${offer.kind === 'legendaries' ? 'Legendary' : KIND_NAME[c.Slot]}** ; __Tier ${c.Tier}__`;
  const upgrades = used.length ? `Upgrades **${used.join(' + ')}**` : '';
  const bonus = offer.bonuses?.[i] ? `**BONUS:** ${offer.bonuses[i]} ; __Tier ${itemByName(offer.bonuses[i]).Tier}__` : '';
  return choiceText([head, type, effect, improvement && `**Enhanced:** ${improvement}`, upgrades, bonus]);
}

module.exports = { roomView, fightView, runCard, VIEW_PROMPT, choiceAbout };
