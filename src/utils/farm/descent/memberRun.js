// The member's run in data/farm.json: starting, fighting, picking, walking past, abandoning, and the leaderboard.
const { track } = require('../../economy/quests');
const { getStore } = require('../../../storage');
const descentLog = require('../descentLog');
const { updateFarmUser, getFarmUser, hasHero, tokenUseful, heroOf, noteRebirth } = require('../play');
const { rankOf, FIRST } = require('../rebirth');
const { MAX_ASCENSION, STALE_MS, TOKEN_ROOM, rules } = require('./tuning');
const { BOSSES } = require('./enemies');
const { NO_FIGHT } = require('./rooms');
const {
  bossName, chooseDoor, finalKeys, roomLine, roomPicture, specOf, stepBack, unitsOf,
} = require('./doors');
const { enemiesOf, fightRoom, pointsLeft, runKit } = require('./runHero');
const { canRescue, fleeRift, rescue } = require('./minions');
const { itemOffer, rollFind, rollOffer } = require('./offers');
const {
  addItem, afterWin, recruitDefeated, rerollChoice, setImbue, skipChoice, spendPoint, takeAll, takeBonus,
  takeChoice,
} = require('./runChanges');
const { eventAct, roomPassed } = require('./events');
const { corrupt, feedOffer, log, mendFragile, newRun, takeFragile, walkAway } = require('./deals');

// What the rest of the bot calls a run through. (It once sent runs from before the Oct 29 redesign to
// descentLegacy.js; none were left on Nov 18, so that file is gone.)
const RUN = {
  rules, runKit, fightRoom, itemOffer, rollOffer, rollFind, enemiesOf, addItem, takeChoice, takeBonus,
  skipChoice, rerollChoice, spendPoint, setImbue, afterWin,
  walkAway, pointsLeft, specOf, unitsOf, roomLine, roomPicture, finalKeys, bossName,
};
// ---- the member's run (data/farm.json) ----
// The best so far (inside a record update): the member's (the highest ascension first, then rooms) and this
// hero's rooms.
function noteBest(record, descent) {
  const rooms = descent.room - 1;
  const ascension = descent.ascension ?? 0;
  const best = record.bestDescent;
  if (rooms > 0
    && (!best?.rooms
      || ascension > (best.ascension ?? 0)
      || (ascension === (best.ascension ?? 0) && rooms > best.rooms))) record.bestDescent = {
        rooms,
        hero: descent.hero,
        ...(ascension ? { ascension } : {}),
      };
  record.descentBest = {
    ...record.descentBest,
    [descent.hero]: Math.max(record.descentBest?.[descent.hero] ?? 0, rooms),
  };
}
// The highest ascension the member may pick (per member): one above the highest they cleared.
const ascensionOf = (record) => record?.descentAscension ?? 0;
// The member's run counters for /farm descend stats (counted from then on): descentStats = { runs, deaths,
// abandoned, rooms, bosses,
// rivals, events, killedBy: { <what>: n } }.
function bump(record, key, amount = 1) {
  const stats = (record.descentStats ??= {});
  stats[key] = (stats[key] ?? 0) + amount;
}
// What ended a run, for the counters: the boss, the rival, or the enemy that dealt the fatal room's most
// damage (its group name, no number).
function killerOf(spec, run) {
  if (spec.kind === 'boss' && !spec.final) return BOSSES[spec.boss].name;
  if (spec.kind === 'rival') return spec.rival;
  const top = [...(run.taken ?? [])].sort((left, right) => right.dealt - left.dealt)[0];
  return top ? top.name.replace(/\s+\d+$/, '').replace(/^\[[^\]]+\]\s*/, '') : roomLine(spec);
}
// Starts a run with one of the member's unlocked heroes at an ascension they unlocked (fixed for the run).
// Returns { ok } or { error: 'running' | 'locked' | 'ascension' }.
const startRun = (userId, hero, seed = Math.floor(Math.random()
  * 2 ** 31), ascension = 0) => updateFarmUser(userId, (record) => {
  if (record.descent) return { error: 'running' };
  if (!hasHero(record, hero)) return { error: 'locked' };
  if (!(Number.isInteger(ascension)
    && ascension >= 0
    && ascension <= ascensionOf(record))) return { error: 'ascension' };
  record.descent = newRun(hero, seed, ascension);
  bump(record, 'runs');
  // the hero's Rebirth rank, fixed for the run (a clear that raises it ends the run)
  record.descent.rebirth = rankOf(heroOf(record, hero).rebirth);
  log(record.descent, 'start', {});
  return { ok: true };
});
const getRun = async (userId) => (await getFarmUser(userId)).descent ?? null;
// Fight: the next room is claimed (a double click can't fight it twice), played at once, then settled. A loss
// ends the run.
// Returns { run (simulate's, with `spec`, `over`, `token`, `best`) } or { error: 'none' | 'offer' | 'busy' }.
async function fight(userId, { rng = Math.random, now = Date.now() } = {}) {
  const claim = await updateFarmUser(userId, (record) => {
    const descent = record.descent;
    if (!descent) return { error: 'none' };
    if (descent.phase === 'fighting' && now - (descent.fightingAt ?? 0) < STALE_MS) return { error: 'busy' };
    if (descent.phase !== 'ready' && descent.phase !== 'fighting') return { error: 'offer' };
    // a stall or an event room has no fight
    if (NO_FIGHT.has(RUN.specOf(descent).kind)) return { error: RUN.specOf(descent).kind };
    descent.phase = 'fighting';
    descent.fightingAt = now;
    return { d: structuredClone(descent) };
  });
  if (claim.error) return claim;
  const spec = RUN.specOf(claim.d);
  let run;
  try {
    run = RUN.fightRoom(claim.d, spec, rng);
  } catch (error) {
    await updateFarmUser(userId, (record) => { if (record.descent) record.descent.phase = 'ready'; });
    throw error;
  }
  await updateFarmUser(userId, (record) => {
    const descent = record.descent;
    if (!descent) return;
    delete descent.fightingAt;
    if (!run.won && spec.kind === 'rift') { // the Rift lost: the hero flees and the run goes on
      fleeRift(descent, run);
      run.fled = true;
      noteBest(record, descent);
      run.next = structuredClone(descent);
      return;
    }
    if (!run.won && canRescue(descent, spec)) { // Ivy's Rescue: the run goes on, back at a Rest Stop
      run.rescued = rescue(descent, run);
      run.next = structuredClone(descent);
      return;
    }
    if (!run.won) { // the run is over: what it reached stays as the best
      bump(record, 'deaths');
      const killer = killerOf(spec, run);
      record.descentStats.killedBy = {
        ...record.descentStats.killedBy,
        [killer]: (record.descentStats.killedBy?.[killer] ?? 0) + 1,
      };
      run.over = { ...descent, room: spec.room };
      noteBest(record, run.over);
      run.best = record.bestDescent;
      delete record.descent;
      return;
    }
    RUN.afterWin(descent, run);
    bump(record, 'rooms');
    if (spec.kind === 'boss') bump(record, 'bosses');
    if (spec.kind === 'rival') bump(record, 'rivals');
    noteBest(record, descent);
    run.best = record.bestDescent;
    run.next = structuredClone(descent);
    if (descent.room - 1 >= TOKEN_ROOM && !record.descentToken && tokenUseful(record)) {
      record.descentToken = true;
      record.tokens = (record.tokens ?? 0) + 1;
      run.token = true;
    }
    if (spec.final) { // the descent is cleared: the run ends here
      record.descentClears = (record.descentClears ?? 0) + 1;
      const ascension = descent.ascension ?? 0;
      // each ascension (1-20) cleared for the first time is a Character Unlock Token, while a hero is left to unlock
      if (ascension >= 1 && ascension > (record.descentCleared ?? -1) && tokenUseful(record)) {
        record.tokens = (record.tokens ?? 0) + 1;
        run.ascensionToken = ascension;
      }
      record.descentCleared = Math.max(record.descentCleared ?? -1, ascension); // the highest ascension cleared
      const unlocked = ascension < MAX_ASCENSION && ascension + 1 > ascensionOf(record) ? ascension + 1 : null;
      if (unlocked) record.descentAscension = unlocked;
      const reborn = noteRebirth(record, descent.hero, ascension); // Rebirth: { from, to } | { locked } | null
      run.complete = {
        ...run.next,
        clears: record.descentClears,
        ...(reborn ? { reborn } : {}),
        ...(unlocked ? { unlocked } : {}),
        ...(run.ascensionToken ? { token: true } : {}),
      };
      delete record.descent;
    }
  });
  if (run.won) await track(userId, 'descend'); // quests
  log(claim.d, 'fight', descentLog.fightData(claim.d, spec, run));
  if (!run.won && !run.fled && !run.rescued) log(
    claim.d,
    'end',
    { result: 'died', rooms: spec.room - 1, room: spec.room },
  );
  else if (run.complete) log(claim.d, 'end', { result: 'cleared', rooms: spec.room });
  return { run };
}
// Walk Away from a rival: past the room with nothing gained (from Ascension 3 it costs health). Returns { ok,
// lost (share of max health) } or { error: 'none' }.
const walkPast = (userId) => updateFarmUser(userId, (record) => {
  const descent = record.descent;
  const kind = descent && descent.phase === 'ready' ? RUN.specOf(descent).kind : null;
  if (kind !== 'rival' && kind !== 'broker') return { error: 'none' };
  const before = descent.health;
  roomPassed(descent, descent.room);
  if (kind === 'broker') descent.room += 1; // leaving a stall is free
  else RUN.walkAway(descent);
  noteBest(record, descent);
  log(
    descent,
    'walk',
    { room: descent.room - 1, kind, lost: +(before - descent.health).toFixed(3), hpOut: +descent.health.toFixed(3) },
  );
  return { ok: true, lost: before - descent.health, kind };
});
// Take a door (VERSION 8), for room `room` (an old message's button can't act on a later room). Returns { ok,
// spec } or { error: 'none' }.
const door = (userId, room, index) => updateFarmUser(userId, (record) => {
  const descent = record.descent;
  if (!descent || descent.room !== room) return { error: 'none' };
  const outcome = chooseDoor(descent, index);
  if (outcome.ok) log(
    descent,
    'door',
    { room, index, kind: outcome.spec.kind, ...(outcome.spec.mystery ? { mystery: true } : {}) },
  );
  return outcome;
});
// Step back through the Doorman's Doorway, from the screen of room `room`. Returns { ok, spec } or { error: 'none' }.
const backThrough = (userId, room, index) => updateFarmUser(userId, (record) => {
  const descent = record.descent;
  if (!descent || descent.room !== room) return { error: 'none' };
  const outcome = stepBack(descent, index);
  if (outcome.ok) log(descent, 'door', { room: descent.room, index, kind: outcome.spec.kind, doorway: true });
  return outcome;
});
// An event room's choice, for room `room` (an old message's button can't act on a later room): 'rest' /
// 'tinker' (with `name`) / 'break'.
const eventChoice = (userId, room, action, name) => updateFarmUser(userId, (record) => {
  const descent = record.descent;
  if (!descent || descent.room !== room) return { error: 'none' };
  const outcome = eventAct(descent, action, name);
  if (outcome.ok) {
    log(descent, 'event', { room, action, ...(name && { item: name }), ...outcome, hpOut: +descent.health.toFixed(3) });
    noteBest(record, descent);
    if (action !== 'step') { bump(record, 'events'); bump(record, 'rooms'); }
  }
  return outcome;
});
// The Continue button under an event's result screen (Violet's replica): on to the pick.
const seen = (userId, room) => updateFarmUser(userId, (record) => {
  const ev = record.descent?.event;
  if (ev?.room !== room || !ev.reveal) return { error: 'none' };
  delete ev.reveal;
  return { ok: true };
});
// The Continue button under the Buff window that follows a pick.
const seenFind = (userId) => updateFarmUser(userId, (record) => {
  if (!record.descent?.finding) return { error: 'none' };
  delete record.descent.finding;
  return { ok: true };
});
// Corrupts item `name` at the Broker's stall of room `room` (an old message's button can't corrupt a later stall).
const visitBroker = (userId, room, name) => updateFarmUser(userId, (record) => {
  const descent = record.descent;
  if (!descent || descent.room !== room) return { error: 'none' };
  const outcome = corrupt(descent, name);
  log(descent, 'broker', { room, action: 'corrupt', item: name, ok: !!outcome.ok, hp: +descent.health.toFixed(3) });
  if (outcome.ok) noteBest(record, descent);
  return outcome;
});
// The Broker's other two deals at the stall of room `room`: 'take' the Fragile Item he forces on you, 'mend'
// the one you carry.
const dealBroker = (userId, room, action) => updateFarmUser(userId, (record) => {
  const descent = record.descent;
  if (!descent || descent.room !== room) return { error: 'none' };
  const outcome = action === 'take' ? takeFragile(descent) : mendFragile(descent);
  log(descent, 'broker', { room, action, ok: !!outcome.ok });
  if (outcome.ok) noteBest(record, descent);
  return outcome;
});
// Takes choice `index` of the offer made for room `room` (an old message's buttons can't take a later offer).
// A pick, skip or reroll of the offer made for room `room` (an old message's buttons can't act on a later
// offer); the offer and what was done with it are logged.
const onOffer = (userId, room, how, act, extra = {}) => updateFarmUser(userId, (record) => {
  const descent = record.descent;
  if (descent?.offer?.room !== room) return { error: 'none' };
  const offer = structuredClone(descent.offer);
  const outcome = act(descent);
  if (!outcome?.error) log(descent, 'pick', { room, how, ...extra, offer, hp: +descent.health.toFixed(3) });
  return outcome;
});
const takeEverything = (userId, room, drop = []) =>
  onOffer(userId, room, 'smash', (descent) => takeAll(descent, drop), { drop });
const choose = (userId, room, index, replace = null) =>
  onOffer(
    userId,
    room,
    'take',
    (descent) => RUN.takeChoice(descent, index, replace),
    { index, ...(replace ? { replace } : {}) },
  );
const skip = (userId, room) => onOffer(userId, room, 'skip', (descent) => RUN.skipChoice(descent));
const recruit = (userId, room) => onOffer(userId, room, 'recruit', (descent) => recruitDefeated(descent));
const feed = (userId, room, index) => onOffer(userId, room, 'feed', (descent) => feedOffer(descent, index), { index });
const reroll = (userId, room) => onOffer(userId, room, 'reroll', (descent) => RUN.rerollChoice(descent));
const spend = (userId, slot) =>
  updateFarmUser(userId, (record) => (record.descent ? RUN.spendPoint(record.descent, slot) : { error: 'none' }));
const imbue = (userId, slot) =>
  updateFarmUser(userId, (record) => (record.descent ? RUN.setImbue(record.descent, slot) : { error: 'none' }));
const takeBonusItem = (userId, replace) => updateFarmUser(userId, (record) => {
  if (!record.descent) return { error: 'none' };
  const outcome = RUN.takeBonus(record.descent, replace);
  if (!outcome?.error) log(
    record.descent,
    'pick',
    {
      room: record.descent.room - 1,
      how: 'rival-item',
      ...(replace ? { replace } : {}),
      hp: +record.descent.health.toFixed(3),
    },
  );
  return outcome;
});
// Ends the run where it stands (a run waits as long as the member likes, and Abandon ends it). Returns the run or null.
const abandon = (userId) => updateFarmUser(userId, (record) => {
  const descent = record.descent;
  if (!descent || descent.phase === 'fighting') return null;
  noteBest(record, descent);
  bump(record, 'abandoned');
  log(
    descent,
    'end',
    { result: 'abandoned', rooms: descent.room - 1, room: descent.room, build: descentLog.build(descent) },
  );
  delete record.descent;
  return descent;
});
// The server's best runs, the highest ascension first, then the deepest, then the most clears: [{ id, rooms,
// hero, ascension, clears }].
async function leaderboard() {
  const all = await getStore('farm').all();
  return Object
    .entries(all)
    .filter(([, record]) => record?.bestDescent?.rooms)
    .map(([id, record]) => ({
      id,
      ...record.bestDescent,
      ascension: record.bestDescent.ascension ?? 0,
      clears: record.descentClears ?? 0,
      ...(record.heroes?.[record.bestDescent.hero]?.rebirth >= FIRST
        ? { rebirth: rankOf(record.heroes[record.bestDescent.hero].rebirth) }
        : {}),
    }))
    .sort((left, right) => right.ascension - left.ascension || right.rooms - left.rooms || right.clears - left.clears);
}

module.exports = {
  ascensionOf, startRun, getRun, fight, walkPast, door, backThrough, eventChoice, seen, seenFind, visitBroker,
  dealBroker, takeEverything, choose, skip, recruit, feed, reroll, spend, imbue, takeBonusItem, abandon,
  leaderboard,
};
