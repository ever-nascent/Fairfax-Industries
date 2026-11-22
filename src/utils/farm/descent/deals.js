// Hero rooms' deals: what each visiting hero offers and what accepting it does to the run. Also the Broker's stall.
const { POOL, ITEM_POOL, canBuy, SLOTS, SLOT_OF, priceFor, heldIn, MAX_LEVEL } = require('../levels');
const { itemByName } = require('../stats');
const { corruptible, rollDrawback } = require('../levels');
const descentLog = require('../descentLog');
const {
  ASC, ASSISTANT, BROKER_COST, BROKER_FROM, BURROW_MIN, FLOORS, GHOUL_COST, GRADES, HARROW, HELPER,
  MCGINNIS_CHANCE, MINIONS, REPLICA_CHANCE, ROOMS_PER_FLOOR, STOKE, TELEPORT_TO, TINKER_CHANCE, TUNE,
  UPGRADE_COST, VENOM_ROOMS, VERSION, dice, floorOf, pick, rules, take,
} = require('./tuning');
const { ARCHETYPES, BOSS, FLOOR_ENEMIES, sizeWord } = require('./enemies');
const { DOORS_ON, buffTotal, specOf, stallsLeft } = require('./doors');
const { RIVAL, corruptedOf, fragileOf } = require('./runHero');
const { lend, rollRat } = require('./minions');
const { NO_RUN_ITEMS, TIER_WEIGHTS } = require('./offers');
const {
  addItem, beginImbues, dropItem, fuseChance, fusedParts, giveUp, held, plain, slotsUsed, tierOf,
} = require('./runChanges');
const { passEvent, roomPassed, tinkerables } = require('./events');

const replicaChance = (name) => REPLICA_CHANCE[tierOf(name) - 1];
// The held items not stitched into a fusion, once each (the deals that take, copy or trade an item skip a fusion).
const loose = (descent) => [...new Set(held(descent))].filter((itemName) => !fusedParts(descent).includes(itemName));
// The items Violet can copy: any held one (Enhanced, Fragile or corrupted too; the legendary slot never).
const replicables = loose;
// Victor's Abomination: two different held Items, any slots. The chance falls with their tiers; a success
// fuses them into one slot, a fail
// leaves both in the build but Fragile. The pair is picked in two steps (`fusePick.a`, then `.b`), then the
// Stitch button.
const fuseables = loose;
// Dynamo's Lesson: the kinds of enemy on the NEXT floor (archetype keys, once each), the grade the hero has
// earned (the health it has kept) and the lesson in force.
// (the array is 0-based: index floor = the next floor)
const lessonKinds = (room) => [...new Set(FLOOR_ENEMIES[Math.min(FLOORS - 1, floorOf(room))])];
const gradeOf = (descent) => GRADES.find((grade) => descent.health >= grade.min) ?? GRADES[GRADES.length - 1];
// What a kind is called: a Haunt size has no plural of its own.
const kindName = (kind) => ARCHETYPES[kind].plural ?? `${sizeWord(ARCHETYPES[kind].size ?? kind)} Haunts`;
// Rem's Lil Helper: the minion record carries what it was fed (w, v, s = tier points of Weapon, Vitality,
// Spirit Items; fed = how many).
const helperOf = (descent) => descent.minions?.find((minion) => minion.kind === 'helper');
// 2% to start, then each tier point takes 2% of what is still let through
const helperAura = (descent) => {
  const helper = helperOf(descent);
  return helper ? 1 - (1 - HELPER.aura) * (1 - HELPER.perTier) ** (helper.s ?? 0) : 0;
};
const feedStat = (name) => ({ Weapon: 'w', Armor: 'v', Tech: 's' })[itemByName(name).Slot];
function addFeed(helper, name) {
  const key = feedStat(name);
  helper[key] = (helper[key] ?? 0) + tierOf(name);
  helper.fed = (helper.fed ?? 0) + 1;
}
// Feeds the Lil Helper an offered Item on a pick screen (the ones you are not taking): the choice leaves the
// offer. Feed the last one and the pick is over
// (nothing taken, no Skip reward). { ok, pick: true, name } (`done: true` when the offer ended).
function feedOffer(descent, index) {
  const offer = descent.offer;
  const helper = helperOf(descent);
  if (descent.phase !== 'offer'
    || !offer
    || offer.kind !== 'items'
    || offer.rival
    || !helper
    || !offer.choices[index]) return { error: 'none' };
  const name = offer.choices[index];
  addFeed(helper, name);
  offer.choices.splice(index, 1);
  if (offer.bonuses) offer.bonuses = Object.fromEntries(Object
    .entries(offer.bonuses)
    .filter(([choiceIndex]) => +choiceIndex !== index)
    .map(([choiceIndex, bonus]) => [+choiceIndex > index ? +choiceIndex - 1 : +choiceIndex, bonus]));
  offer.fed = [...(offer.fed ?? []), name];
  if (!offer.choices.length) {
    descent.fedAll = { room: offer.room, names: offer.fed };
    descent.offer = null;
    descent.phase = 'ready';
    return { ok: true, pick: true, done: true, name };
  }
  return { ok: true, pick: true, name };
}
// Mirage's Traveler (and calls, Nov 7): the member picks what the NEXT room is, from the no-fight rooms the
// Teleporter can reach, and Mirage's ult takes them
// there (`teleported`, like the Teleporter, but for the next room and by choice). Only this floor (the room
// before a boss never gets her, see visitOf), the Urn's
// carrier can't be teleported, a Broker's stall only from BROKER_FROM, a wounded hero only without an ally, a
// second Urn never; not a kind the next room already is.
const travelKinds = (descent, room = descent.room) => (descent.urn
  ? []
  : TELEPORT_TO.filter((kind) => (kind !== 'broker' || (room + 1 >= BROKER_FROM && stallsLeft(descent)))
    && (kind !== 'wounded' || !descent.ally)
    && specOf(descent, room + 1).kind !== kind));
// Paradox's Time Capsule: any loose held Item with a cooldown, or the legendary if it has one (the only deal
// that takes it).
const hasCooldown = (name) => {
  const card = itemByName(name);
  return !!card
    && Object
      .keys(card)
      .some((fieldName) => fieldName.startsWith('Info')
        && card[fieldName].Type !== 'Innate'
        && card[fieldName].Cooldown);
};
const capsulables = (descent) => (descent.capsule
  ? []
  : [
    ...loose(descent).filter(hasCooldown),
    ...(descent.legendary && hasCooldown(descent.legendary) ? [descent.legendary] : []),
  ]);
// McGinnis' upgrade: a held Tier 1-3 item (not Fragile) with an item it builds into; it becomes one of those
// (from the room's dice).
const upgradesOf = (descent, name) =>
  ITEM_POOL.filter((itemName) => {
    const otherCard = itemByName(itemName);
    return otherCard.Tier === itemByName(name).Tier + 1
      && priceFor(otherCard, { weapon: [name], vitality: [name], spirit: [name] }).used.includes(name)
      && canBuy(descent.hero, itemName)
      && !NO_RUN_ITEMS.has(itemName)
      && !held(descent).includes(itemName);
  });
const upgradeables = (descent) =>
  [...new Set(held(descent))].filter((itemName) => itemByName(itemName).Tier <= 3
    && !fragileOf(descent).includes(itemName)
    && upgradesOf(descent, itemName).length);
// The Items McGinnis can work on: a Fragile one (repair), an upgradeable one, an enhanceable one.
// What Infernus can temper: an Item in the build that is not Fragile, not half of an Abomination and not
// tempered before (never the legendary).
const stokeables = (descent) =>
  loose(descent).filter((itemName) => !fragileOf(descent).includes(itemName) && !descent.tempered?.[itemName]);
const workables = (descent) => [...new Set([...fragileOf(descent), ...upgradeables(descent), ...tinkerables(descent)])];
const mcginnisChance = (name) => MCGINNIS_CHANCE[itemByName(name).Tier - 1];
// McGinnis' help: she takes a Tier 1 or 2 item for a part.
const parts = (descent) => loose(descent).filter((itemName) => itemByName(itemName).Tier <= 2);
// Solomon's Castling: an item swapped for one of the same tier in another slot, a pick of 3 (from the room's dice).
function castleChoices(descent, name) {
  const card = itemByName(name);
  const pool = ITEM_POOL.filter((itemName) => {
    const otherCard = itemByName(itemName);
    return otherCard.Tier === card.Tier
      && otherCard.Slot !== card.Slot
      && !NO_RUN_ITEMS.has(itemName)
      && canBuy(descent.hero, itemName)
      && !held(descent).includes(itemName)
      && !heldIn(itemName, descent.items);
  });
  return take(pool, 3, dice(descent.seed, descent.room, 'castling', name));
}
const castleables = (descent) => loose(descent).filter((itemName) => castleChoices(descent, itemName).length);
// A hero room's choice (not Turn Down, which is eventAct's 'leave'). Returns { ok,... } or { error }; `pick:
// true` when Violet still needs to know
// which item her replica replaces (a full build).
function visitAct(descent, spec, action, name) {
  const passed = (details) => passEvent(descent, { action, hero: spec.hero, deal: spec.deal, ...details }, spec);
  // Graves' Ghouls: the member chooses how many (1 to 3, `ghouls-<n>`; 'accept' = all of them), each costs
  // GHOUL_COST of the current health.
  const ghouls = spec.deal === 'ghouls'
    && (action === 'accept' ? MINIONS.ghoul.count : Number(/^ghouls-(\d)$/.exec(action)?.[1]));
  if (ghouls) {
    if (ghouls > MINIONS.ghoul.count) return { error: 'none' };
    const from = descent.health;
    descent.health = from * (1 - GHOUL_COST * ghouls);
    lend(descent, 'ghoul', { count: ghouls, floor: spec.floor });
    passed({ action: 'ghouls', count: ghouls, from, to: descent.health });
    return { ok: true, action: 'ghouls', deal: spec.deal, hero: spec.hero, count: ghouls, from, to: descent.health };
  }
  // Graves, one Ghoul a click: 'ghoul' summons one for GHOUL_COST of the current health and stays in the room
  // until the third (or 'done').
  if ((action === 'ghoul' || action === 'done') && spec.deal === 'ghouls') {
    const have = descent.minions?.find((minion) => minion.kind === 'ghoul')?.count ?? 0;
    if (action === 'ghoul' ? have >= MINIONS.ghoul.count : have < 1) return { error: 'none' };
    if (action === 'ghoul') {
      descent.ghoulFrom ??= descent.health;
      descent.health *= 1 - GHOUL_COST;
      lend(descent, 'ghoul', { count: have + 1, floor: spec.floor });
    }
    const count = have + (action === 'ghoul' ? 1 : 0);
    // the room stays, with another click to spend
    if (count < MINIONS.ghoul.count && action === 'ghoul') return { ok: true, pick: true, count };
    const from = descent.ghoulFrom; delete descent.ghoulFrom;
    passed({ action: 'ghouls', count, from, to: descent.health });
    return { ok: true, action: 'ghouls', deal: spec.deal, hero: spec.hero, count, from, to: descent.health };
  }
  // Mo & Krill's Burrow: straight to this Floor's boss. Every room between is passed with its Level and nothing else.
  if (action === 'accept' && spec.deal === 'burrow') {
    if (descent.urn) return { error: 'carrying' };
    const boss = floorOf(spec.room) * ROOMS_PER_FLOOR;
    if (boss - spec.room - 1 < BURROW_MIN) return { error: 'none' };
    passed({ action: 'burrow', rooms: boss - spec.room - 1, boss });
    for (let room = descent.room; room < boss; room++) {
      descent.level = Math.min(MAX_LEVEL, descent.level + 1);
      roomPassed(descent, room);
    }
    descent.room = boss;
    return { ok: true, action: 'burrow', deal: spec.deal, hero: spec.hero, rooms: boss - spec.room - 1 };
  }
  // Nurse Harrow: heal as often as you have Perma-Buffs to pay with (`heal`), leave when you like (`done`,
  // Turn Down before the first).
  if ((action === 'heal' || action === 'done') && spec.deal === 'harrow') {
    if (action === 'heal') {
      if (buffTotal(descent) < HARROW.cost) return { error: 'none' };
      descent.harrowFrom ??= descent.health;
      for (let healStep = 0; healStep < HARROW.cost; healStep++) {
        const key = Object.keys(descent.buffs).sort((left, right) => descent.buffs[right] - descent.buffs[left])[0];
        if (--descent.buffs[key] <= 0) delete descent.buffs[key];
      }
      descent.health = Math.min(1, descent.health + HARROW.heal);
      descent.harrowN = (descent.harrowN ?? 0) + 1;
      return { ok: true, pick: true, count: descent.harrowN };
    }
    if (!descent.harrowN) return { error: 'none' };
    const [count, from] = [descent.harrowN, descent.harrowFrom];
    delete descent.harrowN; delete descent.harrowFrom;
    passed({ action: 'harrow', count, from, to: descent.health });
    return { ok: true, action: 'harrow', deal: spec.deal, hero: spec.hero, count, from, to: descent.health };
  }
  if (action === 'accept' && ['assistant', 'plot', 'rescue', 'doorway', 'smash', 'venom', 'rats'].includes(spec.deal)) {
    if (spec.deal === 'venom') descent.venom = { left: VENOM_ROOMS, from: spec.room };
    else if (spec.deal === 'rats') lend(descent, 'rat', { floor: spec.floor, rats: [rollRat(descent, spec.room)] });
    else if (spec.deal === 'assistant') descent.assistant = { fights: ASSISTANT.fights };
    else if (spec.deal === 'smash') descent.smash = true;
    else if (spec.deal === 'doorway') descent.doorway = true;
    else if (spec.deal === 'rescue') descent.rescue = true;
    else descent.plotArmor = true;
    passed({});
    return { ok: true, action, deal: spec.deal, hero: spec.hero };
  }
  if (action === 'replica' && spec.deal === 'replica') {
    if (!replicables(descent).includes(name)) return { error: 'item' };
    // which item to give up, asked next
    if (slotsUsed(descent) >= rules(descent).maxItems) {
      descent.replicaPick = name;
      return { ok: true, pick: true, name };
    }
    return replicate(descent, spec, name, null);
  }
  if (action === 'replace' && spec.deal === 'replica') {
    const want = descent.replicaPick;
    if (!want || !held(descent).includes(plain(name)) || plain(name) === want) return { error: 'item' };
    return replicate(descent, spec, want, name);
  }
  // McGinnis' tinkering: the member picks an Item (`item`, kept as tinkerPick), then a button: Enhance It,
  // Upgrade Item (which Item
  // in its tree she tries for is asked next when there are several) or, for a Fragile one, Repair the Item.
  // Each costs UPGRADE_COST of the current
  // health, win or fail. A name passed with the button overrides the pick (the tests).
  if (spec.deal === 'upgrade' && ['item', 'upgrade', 'enhance', 'repair', 'into'].includes(action)) {
    if (action === 'item') {
      if (!workables(descent).includes(name)) return { error: 'item' };
      descent.tinkerPick = name; delete descent.upgradePick;
      return { ok: true, pick: true, name };
    }
    const heldItem = action === 'into' ? descent.upgradePick : (name ?? descent.tinkerPick);
    const cost = () => { const from = descent.health; descent.health = from * (1 - UPGRADE_COST); return from; };
    const finish = (details) => {
      delete descent.tinkerPick;
      delete descent.upgradePick;
      return { ok: true, action: details.action ?? action, ...details };
    };
    if (action === 'upgrade' || action === 'into') {
      if (!heldItem || !upgradeables(descent).includes(heldItem)) return { error: 'item' };
      const into = action === 'into' ? name : upgradesOf(descent, heldItem)[0];
      // which Item to try for, asked next
      if (action === 'upgrade' && upgradesOf(descent, heldItem).length > 1) {
        descent.tinkerPick = heldItem;
        descent.upgradePick = heldItem;
        return { ok: true, pick: true, name: heldItem };
      }
      if (!upgradesOf(descent, heldItem).includes(into)) return { error: 'item' };
      const success = dice(descent.seed, spec.room, 'mcginnis')() < mcginnisChance(heldItem);
      if (success) {
        const added = addItem(descent, into);
        if (added.error) return added;
      // the fail: the item turns Fragile
      } else if (!fragileOf(descent).includes(heldItem)) (descent.fragile ??= []).push(heldItem);
      const from = cost();
      passed({
        action: 'upgrade',
        name: heldItem,
        into: success ? into : null,
        success,
        from,
        to: descent.health,
        mood: success ? 'gloat' : 'critical',
        reveal: true,
      });
      if (success) beginImbues(descent, [into]);
      return finish({
        action: 'upgrade',
        name: heldItem,
        into: success ? into : null,
        success,
        from,
        to: descent.health,
      });
    }
    const repair = action === 'repair';
    if (!heldItem || !(repair ? fragileOf(descent) : tinkerables(descent)).includes(heldItem)) return { error: 'item' };
    // enhance: the rest stop's Tinker odds; a fail does nothing
    const success = repair || dice(descent.seed, spec.room, 'mcginnis-enhance')() < TINKER_CHANCE;
    if (repair) descent.fragile = fragileOf(descent).filter((itemName) => itemName !== heldItem);
    else if (success) (descent.enhanced ??= []).push(heldItem);
    const from = cost();
    // her try gets its own result screen with Continue, like Violet's
    passed({ name: heldItem, success, from, to: descent.health, mood: success ? 'gloat' : 'critical', reveal: true });
    return finish({ name: heldItem, success, from, to: descent.health });
  }
  // Infernus' Stoke the Fire: pick an Item (`item`, kept as `stoke` with its Stokes so far), then `stoke` as
  // often as you dare, then `done` (Take It
  // Back). A burn takes one copy of the Item; the temper is only written once the Item is handed back.
  if (spec.deal === 'stoke' && ['item', 'stoke', 'done'].includes(action)) {
    if (action === 'item') {
      if (descent.stoke?.n || !stokeables(descent).includes(name)) return { error: 'item' };
      descent.stoke = { name, n: 0 };
      return { ok: true, pick: true, name };
    }
    const stoke = descent.stoke;
    if (!stoke || !stokeables(descent).includes(stoke.name)) return { error: 'item' };
    const end = (burned) => {
      delete descent.stoke;
      if (burned) dropItem(descent, stoke.name);
      else (descent.tempered ??= {})[stoke.name] = stoke.n;
      passed({
        action: 'stoke',
        name: stoke.name,
        stokes: stoke.n,
        burned,
        success: !burned,
        mood: burned ? 'critical' : 'gloat',
        reveal: true,
      });
      return { ok: true, action: 'stoke', name: stoke.name, stokes: stoke.n, burned };
    };
    if (action === 'done') return stoke.n ? end(false) : { error: 'none' };
    if (dice(descent.seed, spec.room, 'stoke', stoke.n)() < STOKE.burn[stoke.n]) return end(true);
    stoke.n += 1;
    return stoke.n >= STOKE.burn.length ? end(false) : { ok: true, pick: true, name: stoke.name, stokes: stoke.n };
  }
  // Victor's Abomination: pick a first Item (`fuseA`), a second (`fuseB`), then `fuse` (the Stitch button). A
  // fail leaves both in the build, Fragile.
  if (spec.deal === 'fuse' && ['fuseA', 'fuseB', 'fuse'].includes(action)) {
    if (action === 'fuseA') {
      if (!fuseables(descent).includes(name)) return { error: 'item' };
      descent.fusePick = { a: name };
      return { ok: true, pick: true, name };
    }
    const firstPart = descent.fusePick?.a;
    if (!firstPart || !fuseables(descent).includes(firstPart)) return { error: 'item' };
    if (action === 'fuseB') {
      if (name === firstPart || !fuseables(descent).includes(name)) return { error: 'item' };
      descent.fusePick.b = name;
      return { ok: true, pick: true, name };
    }
    const secondPart = descent.fusePick.b;
    if (!secondPart || secondPart === firstPart || !fuseables(descent).includes(secondPart)) return { error: 'item' };
    delete descent.fusePick;
    const success = dice(descent.seed, spec.room, 'fuse')() < fuseChance(firstPart, secondPart);
    if (success) (descent.fused ??= []).push([firstPart, secondPart]);
    else for (const itemName of [
      firstPart,
      secondPart,
    ]) if (!fragileOf(descent).includes(itemName)) (descent.fragile ??= []).push(itemName);
    passed({
      action: 'fuse',
      a: firstPart,
      b: secondPart,
      success,
      mood: success ? 'gloat' : 'critical',
      reveal: true,
    });
    return { ok: true, action: 'fuse', a: firstPart, b: secondPart, success };
  }
  // Paradox's Time Capsule: seal an Item; it returns before the floor ends (a random room after this one, the
  // boss's at the latest).
  if (action === 'capsule' && spec.deal === 'capsule') {
    if (!capsulables(descent).includes(name)) return { error: 'item' };
    const legendary = name === descent.legendary;
    const bossRoom = floorOf(spec.room) * ROOMS_PER_FLOOR;
    const back = spec.room + 1 + Math.floor(dice(descent.seed, spec.room, 'capsule')() * (bossRoom - spec.room));
    const capsule = { item: name, from: spec.room, back, ...(legendary && { legendary: true }) };
    if (legendary) delete descent.legendary;
    else {
      const slot = SLOTS.find((eachSlot) => descent.items[eachSlot].includes(name));
      descent.items[slot].splice(descent.items[slot].indexOf(name), 1);
      capsule.slot = slot;
      if (!held(descent).includes(name)) { // the last copy: its state goes in with it
        capsule.enhanced = (descent.enhanced ?? []).includes(name);
        capsule.fragile = fragileOf(descent).includes(name);
        capsule.corrupted = corruptedOf(descent).find((corruption) => corruption.name === name) ?? null;
        descent.enhanced = (descent.enhanced ?? []).filter((itemName) => itemName !== name);
        descent.fragile = fragileOf(descent).filter((itemName) => itemName !== name);
        if (descent.corrupted) descent.corrupted = corruptedOf(descent).filter((corruption) => corruption.name !== name);
      }
    }
    descent.capsule = capsule;
    passed({ name, legendary });
    return { ok: true, action, name, legendary };
  }
  if (action === 'travel' && spec.deal === 'travel') {
    if (descent.urn) return { error: 'carrying' };
    if (!travelKinds(descent, spec.room).includes(name)) return { error: 'item' };
    // a door run: one more door, not the only way
    if (DOORS_ON && descent.v >= 8) descent.extraDoor = { room: spec.room + 1, kind: name };
    else descent.teleported = { room: spec.room + 1, kind: name };
    passed({ kind: name, ...(descent.extraDoor ? { door: true } : {}) });
    return { ok: true, action, kind: name, ...(descent.extraDoor ? { door: true } : {}) };
  }
  // Rem's Lil Helper: feed it one of your Items to take it (the Item is given up).
  if (action === 'helper' && spec.deal === 'helper') {
    if (helperOf(descent) || !loose(descent).includes(name)) return { error: 'item' };
    const helper = {};
    addFeed(helper, name);
    dropItem(descent, name);
    lend(descent, 'helper', helper);
    passed({ name });
    return { ok: true, action, name };
  }
  // Dynamo's Lesson: pick the kind of enemy to study; he grades the hero by the health it has kept, and the
  // grade sets the lesson's strength for the next floor.
  if (action === 'lesson' && spec.deal === 'lesson') {
    if (descent.lesson || !lessonKinds(spec.room).includes(name)) return { error: 'item' };
    const grade = gradeOf(descent);
    descent.lesson = { floor: floorOf(spec.room) + 1, kind: name, grade: grade.letter, power: grade.power };
    passed({
      kind: name,
      grade: grade.letter,
      power: grade.power,
      floor: floorOf(spec.room) + 1,
      mood: grade.power >= 0.28 ? 'gloat' : grade.power <= 0.12 ? 'critical' : null,
      reveal: true,
    });
    return { ok: true, action, kind: name, grade: grade.letter, power: grade.power };
  }
  if (action === 'turret' && spec.deal === 'turret') {
    if (!parts(descent).includes(name)) return { error: 'item' };
    dropItem(descent, name);
    lend(descent, 'turret', { floor: spec.floor, tier: Math.min(2, itemByName(name).Tier) });
    passed({ name });
    return { ok: true, action, name };
  }
  if (action === 'castling' && spec.deal === 'castling') {
    const choices = castleables(descent).includes(name) ? castleChoices(descent, name) : [];
    if (!choices.length) return { error: 'item' };
    dropItem(descent, name);
    passed({ name });
    // the 3 are the pick, like the Dealer's swap
    descent.offer = { kind: 'items', choices, enhanced: [], room: spec.room, roll: 0, castling: name };
    return { ok: true, action, name, choices };
  }
  return { error: 'none' };
}
// Violet copies `name` (an exact replica: the same state), giving up `replace` for it on a full build; a fail
// ruins the original.
function replicate(descent, spec, name, replace) {
  delete descent.replicaPick;
  const success = dice(descent.seed, spec.room, 'replica')() < replicaChance(name);
  if (success) {
    if (replace) giveUp(descent, replace);
    const corruption = corruptedOf(descent).find((entry) => entry.name === name);
    descent.items[SLOT_OF[itemByName(name).Slot]].push(name);
    // her copy is painted on the Hero card (paintSplash.js); a copy that leaves is the first one (dropItem)
    (descent.replicas ??= []).push(name);
    if (corruption) descent.corrupted = [...corruptedOf(descent), { ...corruption }];
  } else dropItem(descent, name);
  // reveal: her result gets a screen of its own before the pick, cleared by its Continue button (`seen`)
  passEvent(
    descent,
    {
      action: 'replica',
      hero: spec.hero,
      deal: spec.deal,
      name,
      success,
      ...(success && replace ? { replaced: plain(replace) } : {}),
      mood: success ? 'gloat' : 'critical',
      reveal: true,
    },
  );
  return { ok: true, action: 'replica', name, success, replaced: success ? plain(replace) : null };
}
function walkAway(descent) {
  descent.health = Math.max(0.05, descent.health - rules(descent).walkCost);
  descent.room += 1;
}
// The Broker's stall: the held items he can corrupt (tier 3 or 4 with a corrupted card; the legendary slot
// never), and corrupting one for BROKER_COST of
// max health (it must leave the hero standing). Returns { ok, name, drawback, amount, lost } or { error:
// 'none' | 'item' | 'health' }.
// a Fragile Item is mended, never corrupted
const corruptibles = (descent) =>
  [...new Set(SLOTS.flatMap((slot) => descent.items[slot]))].filter((itemName) => corruptible(itemByName(itemName))
    && !corruptedOf(descent).some((corruption) => corruption.name === itemName)
    && !fragileOf(descent).includes(itemName));
function corrupt(descent, name) {
  if (descent.phase !== 'ready' || specOf(descent).kind !== 'broker') return { error: 'none' };
  if (!corruptibles(descent).includes(name)) return { error: 'item' };
  if (descent.health <= BROKER_COST) return { error: 'health' };
  const roll = rollDrawback(itemByName(name), dice(descent.seed, descent.room, 'broker-roll'));
  descent.health -= BROKER_COST;
  descent.corrupted = [...corruptedOf(descent), { name, ...roll }];
  descent.room += 1;
  return { ok: true, name, ...roll, lost: BROKER_COST };
}
// Fragile Items: at a stall, a hero holding no tier 3 or 4 item (and no Fragile Item yet) is forced to take a
// random one (room left for it
// always: stalls start at room 6). A later stall mends it into an Enhanced item for free, and the hero stays
// to deal again (corrupt something, or Leave).
const fragileDue = (descent) =>
  specOf(descent).kind === 'broker'
    && !fragileOf(descent).length
    && !SLOTS.some((slot) => descent.items[slot].some((itemName) => itemByName(itemName).Tier >= 3))
    && slotsUsed(descent) < rules(descent).maxItems;
// The item this stall's Broker will hand over (fixed by the seed, so the stall screen can show it before it is taken).
// Only tier 3 or 4 (so it is worth taking), any kind, nothing the hero holds or holds part of.
function fragileGift(descent) {
  const rng = dice(descent.seed, descent.room, 'fragile');
  const owned = SLOTS.flatMap((slot) => descent.items[slot]);
  const pool = SLOTS
    .flatMap((slot) => POOL[slot])
    .filter((itemName) => itemByName(itemName).Tier >= 3
      && canBuy(descent.hero, itemName)
      && !NO_RUN_ITEMS.has(itemName)
      && !owned.includes(itemName)
      && !heldIn(itemName, descent.items));
  return pool.length ? pick(pool, rng) : null;
}
function takeFragile(descent) {
  if (descent.phase !== 'ready' || !fragileDue(descent)) return { error: 'none' };
  const name = fragileGift(descent);
  if (!name) return { error: 'none' };
  const added = addItem(descent, name);
  if (added.error) return added;
  (descent.fragile ??= []).push(name);
  descent.room += 1;
  beginImbues(descent, [name]);
  return { ok: true, name, used: added.used };
}
function mendFragile(descent) {
  const name = fragileOf(descent)[0];
  if (descent.phase !== 'ready' || specOf(descent).kind !== 'broker' || !name) return { error: 'none' };
  descent.fragile = fragileOf(descent).filter((itemName) => itemName !== name);
  if (!(descent.enhanced ??= []).includes(name)) descent.enhanced.push(name);
  return { ok: true, name };
}
function newRun(hero, seed, ascension = 0) {
  const runRules = rules({ ascension });
  // (DESCEND_V=7: a run on the fixed rooms from before Two Doors, for the tests of those rooms and for the
  // sims to compare)
  return {
    v: Number(process.env.DESCEND_V) || VERSION,
    hero,
    seed,
    ascension,
    room: 1,
    level: 0,
    tiers: {},
    items: { weapon: [], vitality: [], spirit: [] },
    legendary: null,
    enhanced: [],
    fragile: [],
    enhancedChance: runRules.enhanced,
    rerolls: runRules.rerolls,
    buffs: {},
    bridge: [],
    find: null,
    rejuvs: 0,
    health: runRules.startHealth,
    kept: {},
    imbues: {},
    offer: null,
    phase: 'ready',
  };
}
// The run log (descentLog.js): `d` is the run, `event` and `data` what happened.
const log = (descent, event, details) =>
  descentLog.record({ TUNE, ASC, BOSS, RIVAL, TIER_WEIGHTS }, descent, event, details);

module.exports = {
  replicaChance, replicables, fuseables, lessonKinds, gradeOf, kindName, helperOf, helperAura, feedOffer,
  travelKinds, hasCooldown, capsulables, upgradesOf, upgradeables, stokeables, workables, mcginnisChance,
  parts, castleChoices, castleables, visitAct, walkAway, corruptibles, corrupt, fragileDue, fragileGift,
  takeFragile, mendFragile, newRun, log,
};
