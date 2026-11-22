// Tournament player verification: what the bot can look up about a Steam account, what is wrong with it, and the review staff see.
// Sources: the Steam Web API (the profile, is it public, Deadlock hours; needs STEAM_API_KEY in .env and public game details),
// deadlock-api.com (rank, most played heroes, win rates; unofficial, the data Statlocker and the other trackers build on).
// The team side (who is pending, approving, denying): utils/server/tournaments.js. Buttons: components/tournament.js.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { BRAND_COLOR } = require('../../config');
const { HEROES } = require('../heroes');
const { emojiNamed } = require('../guild');
const { fmt } = require('../format');
const { RANKS } = require('./lfg');
const { setTimeout: wait } = require('node:timers/promises');

const DEADLOCK_APP = 1422450;
const STEAM64_BASE = 76561197960265728n; // a Steam64 id minus this is the account id Deadlock uses
const API = 'https://api.deadlock-api.com';
const TOP_HEROES = 5;
const DIVISIONS_PER_RANK = 6; // every rank has divisions 1 to 6
const UNRANKED = 'Obscurus'; // what Deadlock calls a player who has no rank yet
const STEAM_API = 'https://api.steampowered.com';
const STEAM_HOST = 'api.steampowered.com';
// Once a site answers 429 we leave it alone for this long. Every request sent while limited can extend the
// block, so no retries are made.
const RATE_LIMIT_PAUSE_MS = 10 * 60_000;
const MAX_RETRY_AFTER_MS = 60 * 60_000; // the longest a Retry-After header is trusted
// All members together may start this many lookups per minute, so a flood of Steam links cannot get us limited.
const LOOKUPS_PER_MINUTE = 10;
const MINUTE_MS = 60_000;
const RED = 0xed4245;
const GREEN = 0x57f287;
const YELLOW = 0xfee75c;

const VERIFY_ID = 'tournament_verify'; // button: tournament_verify:<tournament id>
const STEAM_MODAL_ID = 'tournament_steam'; // pop-up: tournament_steam:<tournament id>
const REVIEW_ID = 'tournament_review'; // buttons: tournament_review:<tournament id>:<team id>:<user id>:<a|d|i|r>
const DENY_MODAL_ID = 'tournament_deny'; // pop-up: tournament_deny:<tournament id>:<team id>:<user id>
const RENAME_ID = 'tournament_rename'; // buttons: tournament_rename:<tournament id>:<team id>:<a|d>
const RENAME_DENY_ID = 'tournament_rename_deny'; // pop-up: tournament_rename_deny:<tournament id>:<team id>

// What a member pasted, as { id } (a 17-digit Steam64 id) or { vanity } (a custom profile name). Null if it is not a Steam profile.
function parseSteam(text) {
  const t = (text ?? '').trim();
  const id = /^(\d{17})$/.exec(t) ?? /steamcommunity\.com\/profiles\/(\d{17})/i.exec(t);
  if (id) return { id: id[1] };
  const vanity = /steamcommunity\.com\/id\/([\w-]{2,64})/i.exec(t);
  return vanity ? { vanity: vanity[1] } : null;
}

const accountIdOf = (steamId) => String(BigInt(steamId) - STEAM64_BASE);

// How long a 429 answer asks us to wait, in milliseconds, or 0 when it names no time.
const retryAfterMs = (response) => Math.min(
  (Number(response.headers?.get?.('retry-after')) || 0) * 1000,
  MAX_RETRY_AFTER_MS,
);

// When each site may be called again, by hostname, after it answered 429. Resets when the bot restarts.
const pausedUntil = new Map();
// Milliseconds before this site may be called again, 0 when it may be now.
const pauseMsFor = (hostname, now = Date.now()) => Math.max(0, (pausedUntil.get(hostname) ?? 0) - now);

// Milliseconds before Steam may be asked anything again, 0 when it may be now. Set by a 429 from Steam.
const steamPauseMs = (now = Date.now()) => pauseMsFor(STEAM_HOST, now);

// Fetches a page as JSON. A 429 (the site says slow down) pauses that whole site for at least
// RATE_LIMIT_PAUSE_MS. While paused this throws without sending anything, so we never pile onto a limit.
async function get(url, fetcher) {
  const { hostname } = new URL(url);
  if (pauseMsFor(hostname)) throw new Error(`${hostname} is paused after a 429`);
  const response = await fetcher(url, { signal: AbortSignal.timeout(15000) });
  if (response.status === 429) {
    pausedUntil.set(hostname, Date.now() + Math.max(RATE_LIMIT_PAUSE_MS, retryAfterMs(response)));
  }
  if (!response.ok) throw new Error(`${response.status} from ${hostname}`);
  return response.json();
}

// When each lookup started in the last minute, oldest first.
const recentLookupTimes = [];

// Counts one lookup against the per-minute cap. Returns 0 when it may go ahead, otherwise the milliseconds
// until the oldest counted lookup leaves the minute and a slot opens.
function reserveLookup(now = Date.now()) {
  while (recentLookupTimes.length && recentLookupTimes[0] <= now - MINUTE_MS) recentLookupTimes.shift();
  if (recentLookupTimes.length >= LOOKUPS_PER_MINUTE) return recentLookupTimes[0] + MINUTE_MS - now;
  recentLookupTimes.push(now);
  return 0;
}

const minutesText = (waitMs) => {
  const minutes = Math.ceil(waitMs / MINUTE_MS);
  return `**${minutes}** minute${minutes === 1 ? '' : 's'}`;
};

// Call this before every lookup that reaches Steam. Returns null when the lookup may go ahead, and counts it.
// Otherwise returns what to tell the member, and nothing was sent to Steam.
function steamBusyMessage(now = Date.now()) {
  const pauseMs = steamPauseMs(now);
  if (pauseMs) return `Steam is limiting the bot right now. Try again in ${minutesText(pauseMs)}.`;
  const waitMs = reserveLookup(now);
  if (waitMs) return `A lot of players are verifying right now. Try again in ${minutesText(waitMs)}.`;
  return null;
}

// Forgets every pause and counted lookup. For tests.
function resetRateLimits() {
  pausedUntil.clear();
  recentLookupTimes.length = 0;
}
// deadlock-api.com has brief outages, so a failed call is tried once more after a second.
const api = (path, fetcher) => get(`${API}${path}`, fetcher).catch(() => wait(1000).then(() => get(`${API}${path}`, fetcher)));

// Hero id -> name from deadlock-api.com, kept for a day.
let heroNames = { day: null, map: new Map() };
async function heroMap(fetcher) {
  const day = new Date().toISOString().slice(0, 10);
  if (heroNames.day !== day) heroNames = { day, map: new Map((await api('/v1/assets/heroes', fetcher)).map((h) => [h.id, h.name])) };
  return heroNames.map;
}

// The rank part of a report from deadlock-api.com's answer for one account. No entry at all means there is no
// account data, so no rank is known. An entry with no rank means the player is Unranked, which is Obscurus.
function rankFields(rankEntry) {
  if (!rankEntry) return {};
  if (!rankEntry.rank) return { rank: UNRANKED };
  return { rank: RANKS[rankEntry.rank - 1] ?? null, subrank: rankEntry.subrank ?? 0, badge: rankEntry.badge ?? 0 };
}

// The Steam64 id behind what a member pasted, or null when a custom profile name belongs to nobody.
// Uses the key-based Web API, which has a far higher limit than the community pages.
async function resolveSteamId(steam, fetcher, key) {
  if (steam.id) return steam.id;
  const vanityName = encodeURIComponent(steam.vanity);
  const answer = (await get(`${STEAM_API}/ISteamUser/ResolveVanityURL/v1/?key=${key}&vanityurl=${vanityName}`, fetcher)).response;
  return answer?.success === 1 ? answer.steamid : null;
}

const PUBLIC_PROFILE_STATE = 3; // communityvisibilitystate: 1 is private, 3 is public

// { steamId, name, isPublic } for what a member pasted, or null when there is no such profile.
// Throws when Steam cannot be reached.
async function fetchSteamProfile(steam, fetcher, key) {
  const steamId = await resolveSteamId(steam, fetcher, key);
  if (!steamId) return null;
  const summaries = await get(`${STEAM_API}/ISteamUser/GetPlayerSummaries/v2/?key=${key}&steamids=${steamId}`, fetcher);
  const [player] = summaries.response?.players ?? [];
  if (!player) return null;
  return {
    steamId: player.steamid,
    name: player.personaname ?? 'Unknown',
    isPublic: player.communityvisibilitystate === PUBLIC_PROFILE_STATE,
  };
}

// Everything the review shows about a Steam account. Returns null when there is no such profile; otherwise
// { steamId, accountId, name, url, public, hours, hoursWhy, rank, subrank, badge, matches, wins, heroes: [{ name, matches, wins }], failed: [what could not be read] }.
// hours: a number, or null with hoursWhy 'noKey' | 'private' | 'hidden' | 'failed'. rank: a RANKS name, 'Obscurus' for an Unranked player, or null when there is no account data.
async function lookup(steam, { fetcher = fetch, key = process.env.STEAM_API_KEY } = {}) {
  if (!key) throw new Error('STEAM_API_KEY is not set in .env');
  const profile = await fetchSteamProfile(steam, fetcher, key);
  if (!profile) return null;
  const { steamId } = profile;
  const report = {
    steamId, accountId: accountIdOf(steamId), name: profile.name, url: `https://steamcommunity.com/profiles/${steamId}`,
    public: profile.isPublic, hours: null, hoursWhy: null, rank: null, subrank: 0, badge: 0, matches: 0, wins: 0, heroes: [], failed: [],
  };

  try {
    const owned = (await get(`${STEAM_API}/IPlayerService/GetOwnedGames/v1/?key=${key}&steamid=${steamId}&include_played_free_games=1&appids_filter[0]=${DEADLOCK_APP}`, fetcher)).response ?? {};
    if (!('game_count' in owned)) report.hoursWhy = 'private'; // Steam answers with nothing when game details are hidden
    else report.hours = Math.round(((owned.games ?? [])[0]?.playtime_forever ?? 0) / 60);
  } catch (error) {
    console.error('[verification] Steam hours failed:', error.message.replace(key, 'KEY')); // never log the key
    report.hoursWhy = 'failed';
    report.failed.push('Steam Hours');
  }

  try {
    const [rankEntry] = await api(`/v1/players/rank?account_ids=${report.accountId}`, fetcher);
    Object.assign(report, rankFields(rankEntry));
  } catch (error) {
    console.error('[verification] Rank failed:', error.message);
    report.failed.push('rank');
  }
  try {
    const [stats, names] = await Promise.all([api(`/v1/players/hero-stats?account_ids=${report.accountId}`, fetcher), heroMap(fetcher)]);
    report.matches = stats.reduce((n, h) => n + h.matches_played, 0);
    report.wins = stats.reduce((n, h) => n + h.wins, 0);
    report.heroes = stats.sort((a, b) => b.matches_played - a.matches_played).slice(0, TOP_HEROES).map((h) => ({ name: names.get(h.hero_id) ?? `Hero ${h.hero_id}`, matches: h.matches_played, wins: h.wins }));
  } catch (error) {
    console.error('[verification] Hero stats failed:', error.message);
    report.failed.push('hero stats');
  }
  // Steam answers 0 hours when only the playtime is hidden, or Deadlock is marked private. Matches prove they played.
  if (report.hours === 0 && report.matches > 0) Object.assign(report, { hours: null, hoursWhy: 'hidden' });
  return report;
}

// What staff should look at, as lines. `usedBy`: another member of this tournament already verified with this Steam account.
function flagsOf(t, report, usedBy = null) {
  const flags = [];
  if (!report.public) flags.push('The Steam Profile Is Private.');
  if (report.hoursWhy === 'private') flags.push('Deadlock Hours Are Hidden. Their Game Details Are Private.');
  if (report.hoursWhy === 'hidden') flags.push('Deadlock Hours Are Hidden. Their Playtime Is Private On Steam.');
  if (!report.rank && !report.failed.includes('rank')) flags.push('No Rank Found For This Account.');
  const at = RANKS.indexOf(report.rank);
  if (report.rank && t.maxRank && at > RANKS.indexOf(t.maxRank)) flags.push(`Rank Is Above The Limit: ${t.maxRank}.`);
  if (report.rank && t.minRank && at < RANKS.indexOf(t.minRank)) flags.push(`Rank Is Below The Limit: ${t.minRank}.`);
  if (usedBy) flags.push(`<@${usedBy}> Already Verified With This Steam Account In This Tournament.`);
  for (const unreadPart of report.failed) flags.push(`I could not read ${unreadPart}. Please try again.`);
  return flags;
}

const percent = (wins, matches) => (matches ? `**${Math.round((wins / matches) * 100)}%**` : '**0%**');
// "<emoji> Oracle 4" (the emoji only if one exists), or None. The rank_<name> emojis come from assets/emojis.
const rankText = (guild, report) => {
  if (!report.rank) return 'None';
  const emoji = emojiNamed(guild, `rank_${report.rank.toLowerCase()}`);
  return `${emoji ? `${emoji} ` : ''}${report.rank} ${report.subrank || ''}`.trim();
};
// A division number held to 1-6.
const clampDivision = (division) => Math.min(Math.max(division, 1), DIVISIONS_PER_RANK);
// A badge number (rank * 10 + division, so Oracle 4 is 84) as the same text. The division is held to 1-6 and the
// rank to the top one, so an out-of-range number still reads as a real rank.
const badgeText = (guild, badge) => {
  const rankNumber = Math.min(Math.floor(badge / 10), RANKS.length);
  const rank = RANKS[rankNumber - 1];
  return rank ? rankText(guild, { rank, subrank: clampDivision(badge % 10) }) : 'None';
};

// A badge as a place on one line of divisions, so averaging works: Initiate 1 is 1, Initiate 6 is 6, Seeker 1 is 7.
const badgeToPlace = (badge) => (Math.floor(badge / 10) - 1) * DIVISIONS_PER_RANK + clampDivision(badge % 10);
const placeToBadge = (place) => (Math.floor((place - 1) / DIVISIONS_PER_RANK) + 1) * 10
  + ((place - 1) % DIVISIONS_PER_RANK) + 1;
// The average of some badges as a real badge: the mean place rounded up (CEIL), never past the last division
// of the top rank (MAX). Null when there are no badges.
function averageBadge(badges) {
  if (!badges.length) return null;
  const meanPlace = badges.reduce((total, badge) => total + badgeToPlace(badge), 0) / badges.length;
  const topPlace = RANKS.length * DIVISIONS_PER_RANK;
  return placeToBadge(Math.min(Math.ceil(meanPlace), topPlace));
}
function heroLine(guild, hero) {
  const slug = HEROES.find((h) => h.name === hero.name)?.slug;
  const emoji = slug && emojiNamed(guild, slug);
  return `${emoji ? `${emoji} ` : ''}${hero.name}`;
}

// The review posted for staff. `decision`: { kind: 'approved' | 'denied' | 'investigating', by, reason } once a button was pressed.
function reviewView(guild, t, team, userId, report, flags, decision = null) {
  const role = team.captainId === userId ? 'Captain' : team.members[userId]?.sub ? 'Substitute' : 'Player';
  const hours = report.hours == null ? (['private', 'hidden'].includes(report.hoursWhy) ? 'Hidden' : 'Not Checked') : `**${fmt(report.hours)}**`;
  const [main] = report.heroes;
  const embed = new EmbedBuilder()
    .setColor(decision?.kind === 'approved' ? GREEN : decision?.kind === 'denied' ? RED : decision?.kind === 'investigating' ? YELLOW : flags.length ? RED : BRAND_COLOR)
    .setTitle(`Verification: ${team.name}`)
    .setDescription(`<@${userId}>, ${role} of **${team.name}** in **${t.name}**.`)
    .addFields(
      { name: 'Steam', value: `[${report.name.replace(/[[\]]/g, '')}](${report.url})`, inline: true },
      { name: 'Deadlock Hours', value: hours, inline: true },
      { name: 'Rank', value: rankText(guild, report), inline: true },
      { name: 'Matches', value: `**${fmt(report.matches)}**`, inline: true },
      { name: 'Win Rate', value: percent(report.wins, report.matches), inline: true },
      { name: 'Main', value: main ? heroLine(guild, main) : 'None', inline: true },
    );
  if (report.heroes.length) {
    embed.addFields({ name: 'Most Played Heroes', value: report.heroes.map((h) => `${heroLine(guild, h)}: **${fmt(h.matches)}** Matches, ${percent(h.wins, h.matches)} Win Rate`).join('\n') });
  }
  if (flags.length) embed.addFields({ name: 'Flags', value: flags.map((f) => `- ${f}`).join('\n').slice(0, 1024) });
  if (decision) {
    const what = { approved: 'Approved', denied: 'Denied', investigating: 'Needs Investigation' }[decision.kind];
    embed.addFields({ name: what, value: `By <@${decision.by}>${decision.reason ? `\nReason: ${decision.reason}` : ''}` });
  }
  const done = decision?.kind === 'approved' || decision?.kind === 'denied';
  const id = (answer) => `${REVIEW_ID}:${t.id}:${team.id}:${userId}:${answer}`;
  const buttons = [
    new ButtonBuilder().setCustomId(id('a')).setLabel('Approve').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(id('d')).setLabel('Deny').setStyle(ButtonStyle.Danger),
  ];
  if (!decision) buttons.push(new ButtonBuilder().setCustomId(id('i')).setLabel('Needs Investigation').setStyle(ButtonStyle.Secondary));
  if (report.failed?.length) buttons.push(new ButtonBuilder().setCustomId(id('r')).setLabel('Retry').setStyle(ButtonStyle.Secondary)); // part of the lookup failed: look it up again
  return { embeds: [embed], components: done ? [] : [new ActionRowBuilder().addComponents(buttons)], allowedMentions: { parse: [] } };
}

const verifyButton = (tournamentId) => new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`${VERIFY_ID}:${tournamentId}`).setLabel('Verify').setStyle(ButtonStyle.Primary));

function steamModal(tournamentId) {
  return new ModalBuilder().setCustomId(`${STEAM_MODAL_ID}:${tournamentId}`).setTitle('Verify Your Steam Account').addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('steam').setLabel('Your Steam Profile Link').setPlaceholder('https://steamcommunity.com/id/yourname').setStyle(TextInputStyle.Short).setMaxLength(200).setRequired(true),
    ),
  );
}

function denyModal(tournamentId, teamId, userId) {
  return new ModalBuilder().setCustomId(`${DENY_MODAL_ID}:${tournamentId}:${teamId}:${userId}`).setTitle('Deny This Player').addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('reason').setLabel('Reason: The Team Sees It').setStyle(TextInputStyle.Paragraph).setMaxLength(400).setRequired(true),
    ),
  );
}

// A Captain's rename request in the review channel. `decision` ({ approved, by, reason }) once an organizer answered it.
function renameView(t, team, from, to, decision = null) {
  const embed = new EmbedBuilder()
    .setColor(decision ? (decision.approved ? GREEN : RED) : BRAND_COLOR)
    .setTitle(`Team Rename: ${from}`)
    .setDescription(`<@${team.captainId}>, Captain of **${from}** in **${t.name}**, asked for a new team name.`)
    .addFields({ name: 'From', value: from, inline: true }, { name: 'To', value: to, inline: true });
  if (decision) embed.addFields({ name: decision.approved ? 'Approved' : 'Denied', value: `By <@${decision.by}>${decision.reason ? `\nReason: ${decision.reason}` : ''}` });
  const id = (answer) => `${RENAME_ID}:${t.id}:${team.id}:${answer}`;
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(id('a')).setLabel('Approve').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(id('d')).setLabel('Deny').setStyle(ButtonStyle.Danger),
  );
  return { embeds: [embed], components: decision ? [] : [buttons], allowedMentions: { parse: [] } };
}

function renameDenyModal(tournamentId, teamId) {
  return new ModalBuilder().setCustomId(`${RENAME_DENY_ID}:${tournamentId}:${teamId}`).setTitle('Deny This Name').addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('reason').setLabel('Reason: The Team Sees It').setStyle(TextInputStyle.Paragraph).setMaxLength(400).setRequired(false),
    ),
  );
}

module.exports = { VERIFY_ID, STEAM_MODAL_ID, REVIEW_ID, DENY_MODAL_ID, RENAME_ID, RENAME_DENY_ID, renameView, renameDenyModal, TOP_HEROES, parseSteam, accountIdOf, lookup, steamBusyMessage, steamPauseMs, resetRateLimits, flagsOf, rankText, badgeText, averageBadge, heroLine, reviewView, verifyButton, steamModal, denyModal };
