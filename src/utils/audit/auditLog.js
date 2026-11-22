// Audit log: settings, the event list, filters, member history, and posting to the log channel.
//
const { AuditLogEvent, EmbedBuilder } = require('discord.js');
const { setTimeout: sleep } = require('node:timers/promises');
const { getStore } = require('../../storage');

const { isHomeGuild } = require('../guild');

// Fairfax's own #audit-log. Every other server starts with none and picks one with /audit-log-config channel.
const DEFAULT_CHANNEL_ID = '1554246639760318524';
// green = added/joined, red = deleted/removed/left, yellow = edited, blue = other.
const COLOR = { add: 0x6aa98a, remove: 0xe2574c, edit: 0xe8b640, info: 0x5865f2 };

// Every event /audit-log-config can switch on or off, by key, with its label. All start on.
const EVENTS = {
  'message-delete':      'Message Deleted',
  'message-edit':        'Message Edited',
  'message-bulk-delete': 'Bulk Delete',
  'message-pin':         'Message Pinned / Unpinned',
  'reaction-add':        'Reaction Added',
  'reaction-remove':     'Reaction Removed / Cleared',
  'poll-vote':           'Poll Vote Added / Removed',
  'member-join':         'Member Joined',
  'member-leave':        'Member Left',
  'member-kick':         'Member Kicked / Pruned',
  'member-ban':          'Member Banned',
  'member-unban':        'Member Unbanned',
  'member-timeout':      'Timeout Given / Removed',
  'member-roles':        'Member Roles Changed',
  'member-nickname':     'Nickname Changed',
  'member-profile':      'Username / Display Name / Avatar Changed',
  'voice-join':          'Voice: Joined a Channel',
  'voice-leave':         'Voice: Left a Channel',
  'voice-switch':        'Voice: Switched Channel',
  'voice-mod':           'Voice: Server Mute / Deafen, Disconnect, Move',
  'voice-stream':        'Voice: Streaming / Camera',
  'channel-create':      'Channel Created',
  'channel-update':      'Channel Updated: Name, Topic, Slowmode, Status',
  'channel-delete':      'Channel Deleted',
  'channel-permissions': 'Channel Permissions Changed',
  'role-create':         'Role Created',
  'role-update':         'Role Updated',
  'role-delete':         'Role Deleted',
  'server-update':       'Server Settings / Onboarding Changed',
  emoji:                 'Emoji Added / Edited / Removed',
  sticker:               'Sticker Added / Edited / Removed',
  soundboard:            'Soundboard Sound Added / Edited / Removed',
  'invite-create':       'Invite Created / Updated',
  'invite-delete':       'Invite Deleted',
  'thread-create':       'Thread / Forum Post Created',
  'thread-update':       'Thread or Forum Post Updated',
  'thread-delete':       'Thread / Forum Post Deleted',
  'scheduled-event':     'Scheduled Event Created / Edited / Cancelled',
  stage:                 'Stage Started / Updated / Ended',
  webhook:               'Webhook Created / Edited / Deleted',
  integration:           'Bot Added, Integrations, Command Permissions',
  'staff-edit':          "Staff Changed a Member's XP, Level or Souls",
  automod:               'AutoMod Action',
  'automod-rule':        'AutoMod Rule Created / Edited / Deleted',
};

// One set of settings per server. Fairfax's were saved under the plain key 'settings' before the bot went public,
// so it still reads that one.
const defaultSettings = (guildId) => ({
  channelId: isHomeGuild(guildId) ? DEFAULT_CHANNEL_ID : null,
  off: [],
  ignoredChannels: [],
  ignoredMembers: [],
  newAccountDays: 7,
});
const settingsStore = () => getStore('auditLog');
const settingsKey = (guildId) => (isHomeGuild(guildId) ? 'settings' : `settings:${guildId}`);
const settingsCache = new Map(); // guild id -> settings, read once, then kept in step by updateSettings

// A server's audit log settings with defaults filled in. Read from storage once, then served from memory.
async function getSettings(guildId) {
  if (!settingsCache.has(guildId)) {
    const savedSettings = await settingsStore().get(settingsKey(guildId));
    settingsCache.set(guildId, { ...defaultSettings(guildId), ...savedSettings });
  }
  return settingsCache.get(guildId);
}

// Saves a change to a server's settings. changeSettings gets the stored settings with defaults filled in and edits
// them in place. Keeps the cache in step and returns the saved settings.
async function updateSettings(guildId, changeSettings) {
  const savedSettings = await settingsStore().update(settingsKey(guildId), (storedSettings) => {
    const merged = { ...defaultSettings(guildId), ...storedSettings };
    changeSettings(merged);
    return merged;
  });
  settingsCache.set(guildId, savedSettings);
  return savedSettings;
}

const lastPostErrors = new Map(); // server id -> the last posting error, so it is logged once

// A channel the bot can't post in fails on every event: say so once per server and reason, until a post works again.
function warnPostFailedOnce(guild, logChannel, error) {
  if (lastPostErrors.get(guild.id) === error.message) return;
  lastPostErrors.set(guild.id, error.message);
  console.error(`[auditLog] "${guild.name}": posting in #${logChannel.name} failed (${error.message}). Fix my role there or pick another channel with /audit-log-config channel.`);
}

// Posts `embed` in the log channel, unless the event is off, it happened in the log channel or an ignored channel,
// or one of `userIds` is an ignored member. A channel also counts as ignored when its category, or a thread's
// parent, is. A failed post is logged once, never thrown.
async function log(guild, event, embed, { channel = null, channelId = null, userIds = [], files = [] } = {}) {
  const settings = await getSettings(guild.id);
  if (settings.off.includes(event)) return;
  if (userIds.some((userId) => userId && settings.ignoredMembers.includes(userId))) return;
  const eventChannel = channel ?? guild.channels.cache.get(channelId) ?? null;
  const channelChain = [
    channelId,
    eventChannel?.id,
    eventChannel?.parentId,
    eventChannel?.parent?.parentId,
  ].filter(Boolean);
  if (channelChain.some((id) => id === settings.channelId || settings.ignoredChannels.includes(id))) return;
  const logChannel = settings.channelId && guild.channels.cache.get(settings.channelId);
  if (!logChannel) return; // a server that hasn't set a log channel logs nothing
  embed.setTimestamp();
  try {
    await logChannel.send({ embeds: [embed], files, allowedMentions: { parse: [] } });
  } catch (error) {
    warnPostFailedOnce(guild, logChannel, error);
    return;
  }
  lastPostErrors.delete(guild.id);
}

// ---- Text helpers ----

// The text cut to maxLength characters, ending in … when it was cut.
const clip = (text, maxLength) => (text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text);
// Discord timestamps show in each viewer's own time zone.
const ts = (timeMs, style = 'f') => `<t:${Math.floor(timeMs / 1000)}:${style}>`;
// A time as its full date, then how long ago or from now it is.
const when = (timeMs) => `${ts(timeMs)}, ${ts(timeMs, 'R')}`;

// A length of time like "2d 5h": its two largest units that aren't zero, or "0s".
function duration(lengthMs) {
  const totalSeconds = Math.max(0, Math.round(lengthMs / 1000));
  const unitCounts = [
    [Math.floor(totalSeconds / 86400), 'd'],
    [Math.floor(totalSeconds / 3600) % 24, 'h'],
    [Math.floor(totalSeconds / 60) % 60, 'm'],
    [totalSeconds % 60, 's'],
  ];
  return unitCounts
    .filter(([count]) => count)
    .slice(0, 2)
    .map(([count, unit]) => `${count}${unit}`)
    .join(' ') || '0s';
}

// "@mention `username` (`id`)": the mention alone shows "unknown user" once they leave or rename.
// Takes a user, or just their ID when the user couldn't be fetched.
function who(user) {
  const userId = user?.id ?? user;
  return user?.username ? `<@${userId}> \`${user.username}\` (\`${userId}\`)` : `<@${userId}> (\`${userId}\`)`;
}
// who() for a user ID, fetching the user so their username shows. "Unknown" when there's no ID.
async function whoId(client, userId) {
  if (!userId) return 'Unknown';
  const user = await client.users.fetch(userId).catch(() => null);
  return who(user ?? userId);
}

// A log embed: one labelled field per fact, every value clipped to Discord's limits of 25 fields and 6000 characters.
// Fields without a value are left out, so callers can list optional ones inline.
function entryEmbed({ color, title, description, fields = [], footer, thumbnail, image }) {
  const embed = new EmbedBuilder().setColor(color).setTitle(clip(title, 256));
  let roomLeft = 5800 - title.length - (footer?.length ?? 0);
  if (description) {
    const clippedDescription = clip(description, Math.min(4096, roomLeft));
    embed.setDescription(clippedDescription);
    roomLeft -= clippedDescription.length;
  }
  const filledFields = fields.filter((field) => field?.value).slice(0, 25);
  for (const field of filledFields) {
    const valueRoom = Math.min(1024, roomLeft - field.name.length);
    if (valueRoom < 20) break; // out of room
    const clippedValue = clip(String(field.value), valueRoom);
    embed.addFields({ name: clip(field.name, 256), value: clippedValue, inline: field.inline ?? false });
    roomLeft -= field.name.length + clippedValue.length;
  }
  if (footer) embed.setFooter({ text: clip(footer, 2048) });
  if (thumbnail) embed.setThumbnail(thumbnail);
  if (image) embed.setImage(image);
  return embed;
}

// A code block Discord draws in red on desktop: "No reason given" on mod actions.
const NO_REASON = '```ansi\n\u001b[31mNo reason given\u001b[0m\n```';
// The reason as given. With none, the red "No reason given" block when the action needs a reason, else null.
const reasonText = (reason, required = false) => reason || (required ? NO_REASON : null);

// ---- Member history, kept forever and shown by /audit-log-config history ----

const historyStore = () => getStore('auditHistory');
// Fairfax's records are keyed by the plain user id, from before the bot went public. Every other server's are keyed
// by "<server id>:<user id>".
const historyKey = (guildId, userId) => (isHomeGuild(guildId) ? userId : `${guildId}:${userId}`);
// Adds a line to a member's history, with `extra` fields saved beside it. A failed save is logged, never thrown.
async function addHistory(guildId, userId, type, text, extra = {}) {
  await historyStore()
    .update(historyKey(guildId, userId), (savedHistory) => [
      ...(savedHistory ?? []),
      { at: Date.now(), type, text, ...extra },
    ])
    .catch((error) => console.error('[auditLog] History save failed:', error.message));
}
// A member's history lines, oldest first. Empty when there are none.
const getHistory = async (guildId, userId) => (await historyStore().get(historyKey(guildId, userId))) ?? [];

// ---- Invite tracking: which invite a new member used ----

const inviteUses = new Map(); // guild id → (code → uses)
const vanityUses = new Map(); // guild id → uses
// A server's map of invite code → uses, made empty the first time.
const inviteUsesIn = (guildId) => inviteUses.get(guildId) ?? inviteUses.set(guildId, new Map()).get(guildId);

// Fetches the server's invites and remembers how many times each was used. Returns the invites, or null when the
// bot can't see them.
async function snapshotInvites(guild) {
  const invites = await guild.invites.fetch().catch(() => null);
  if (!invites) return null;
  const usesByCode = inviteUsesIn(guild.id);
  usesByCode.clear();
  for (const invite of invites.values()) usesByCode.set(invite.code, invite.uses ?? 0);
  return invites;
}

// Keep the remembered use counts in step as invites are made and deleted.
const rememberInvite = (invite) => invite.guild && inviteUsesIn(invite.guild.id).set(invite.code, invite.uses ?? 0);
const forgetInvite = (invite) => invite.guild && inviteUsesIn(invite.guild.id).delete(invite.code);

// The invite a member joined with: its link, who made it, and its uses.
function inviteJoinText(invite) {
  const madeBy = invite.inviterId ? ` made by <@${invite.inviterId}>` : '';
  const maxUses = invite.maxUses ? `/${invite.maxUses}` : '';
  return `discord.gg/${invite.code}${madeBy}, uses: ${invite.uses}${maxUses}`;
}

// The vanity URL line when its uses grew since the last check, else null. Remembers the new count.
async function vanityJoinText(guild) {
  if (!guild.vanityURLCode) return null;
  const vanity = await guild.fetchVanityData().catch(() => null);
  const usesGrew = vanity && vanityUses.has(guild.id) && vanity.uses > vanityUses.get(guild.id);
  if (vanity) vanityUses.set(guild.id, vanity.uses);
  return usesGrew ? `Vanity URL discord.gg/${vanity.code}` : null;
}

// A line saying which invite a member just joined with.
async function usedInvite(guild) {
  const usesBefore = new Map(inviteUsesIn(guild.id));
  const invites = await snapshotInvites(guild);
  if (!invites) return 'Unknown. The Bot needs Manage Server to see invites.';
  const joinedWith = invites.find((invite) => invite.uses > (usesBefore.get(invite.code) ?? 0));
  if (joinedWith) return inviteJoinText(joinedWith);
  const vanityText = await vanityJoinText(guild);
  if (vanityText) return vanityText;
  const vanishedCodes = [...usesBefore.keys()].filter((code) => !invites.has(code));
  if (vanishedCodes.length) {
    return `discord.gg/${vanishedCodes.join(', discord.gg/')}, used up or expired as they joined`;
  }
  return 'Unknown. Server Discovery, a Bot, or an invite made while the Bot was offline.';
}

// ---- Who deleted a message. Discord only records deletes of someone else's message ----

const seenDeletes = new Map(); // audit entry id → its count, so an old entry isn't blamed for a new delete
const deletesPrimed = new Set(); // guild ids whose existing delete entries have been remembered

// The ID of whoever deleted authorId's message in channelId, or null when no new audit entry matches.
// The first call per server only remembers the entries already there. Later calls wait 1.5 s first.
async function findDeleter(guild, authorId, channelId) {
  if (deletesPrimed.has(guild.id)) await sleep(1500); // the audit entry lands just after the delete
  const auditLogs = await guild
    .fetchAuditLogs({ type: AuditLogEvent.MessageDelete, limit: 10 })
    .catch(() => null);
  let deleterId = null;
  for (const entry of auditLogs?.entries.values() ?? []) {
    const countBefore = seenDeletes.get(entry.id);
    seenDeletes.set(entry.id, entry.extra.count);
    const isNew = countBefore === undefined ? deletesPrimed.has(guild.id) : entry.extra.count > countBefore;
    if (deleterId || !isNew) continue;
    if (entry.targetId === authorId && entry.extra.channel.id === channelId) deleterId = entry.executorId;
  }
  deletesPrimed.add(guild.id);
  return deleterId;
}

// The ID of whoever bulk deleted in channelId, when the newest bulk delete entry is that channel's and under a
// minute old, else null. Waits 1.5 s first for the entry to land.
async function findBulkDeleter(guild, channelId) {
  await sleep(1500);
  const auditLogs = await guild
    .fetchAuditLogs({ type: AuditLogEvent.MessageBulkDelete, limit: 1 })
    .catch(() => null);
  const entry = auditLogs?.entries.first();
  const isRecentForChannel = entry && entry.targetId === channelId && Date.now() - entry.createdTimestamp < 60_000;
  return isRecentForChannel ? entry.executorId : null;
}

module.exports = {
  COLOR,
  EVENTS,
  getSettings,
  updateSettings,
  log,
  clip,
  ts,
  when,
  duration,
  who,
  whoId,
  entryEmbed,
  reasonText,
  addHistory,
  getHistory,
  snapshotInvites,
  rememberInvite,
  forgetInvite,
  usedInvite,
  findDeleter,
  findBulkDeleter,
};
