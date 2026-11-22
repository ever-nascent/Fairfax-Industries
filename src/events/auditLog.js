// Audit log: everything Discord reports through gateway events. Discord's own audit log entries go through
// utils/audit/auditEntries.js. The bot's own messages, reactions and actions are never logged.
const { AttachmentBuilder, AutoModerationActionType, AutoModerationRuleTriggerType } = require('discord.js');
const audit = require('../utils/audit/auditLog');
const messageMemory = require('../utils/audit/auditMessages');
const { handleEntry } = require('../utils/audit/auditEntries');

const { COLOR, log, when, duration, who, whoId, entryEmbed } = audit;

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;
const EMBED_FIELD_MAX = 1024; // the most characters Discord shows in one embed field

// Every server is logged once it has a log channel, set with /audit-log-config channel. Fairfax's is set already.
const isLogOn = async (guildId) => !!guildId && !!(await audit.getSettings(guildId)).channelId;
const jumpLink = (guildId, channelId, messageId) =>
  `[Go to message](https://discord.com/channels/${guildId}/${channelId}/${messageId})`;
const channelLine = (channelId) => `<#${channelId}> (\`${channelId}\`)`;
const channelField = (channelId) => ({ name: 'Channel', value: channelLine(channelId), inline: true });

// A .catch handler that logs which audit log task failed and the error's message.
const logFailure = (taskName) => (error) => console.error(`[auditLog] ${taskName} failed:`, error.message);
// Wraps an event handler so a failure is logged with `taskName` instead of reaching the loader.
const withFailureLog = (taskName, handler) => (...args) => handler(...args).catch(logFailure(taskName));

// What is still known about a message, from Discord's copy and the copy saved when it was sent. A partial message
// is only an id, so everything comes from the saved copy. Saved files and mentions are used first whenever there
// are any. Undefined text means the bot never saw it.
const recoveredAuthorId = (message, saved) => message.author?.id ?? saved?.author;
const recoveredText = (message, saved) => (message.partial ? saved?.content : message.content);
const recoveredFiles = (message, saved) =>
  saved?.files ?? (message.partial ? [] : message.attachments.map(messageMemory.fileInfo));
const recoveredMentions = (message, saved) =>
  saved?.mentions ?? (message.partial ? null : messageMemory.mentionsOf(message));

// The "Ghost Ping" value: the mentions that vanished with a delete or edit, joined by commas. Null when none did.
function formatGhostPing(mentions) {
  if (!mentions) return null;
  const pinged = [
    ...mentions.users.map((userId) => `<@${userId}>`),
    ...mentions.roles.map((roleId) => `<@&${roleId}>`),
    mentions.everyone ? '@everyone/@here' : null,
  ];
  return pinged.filter(Boolean).join(', ') || null;
}

// The mentions in `mentionsBefore` that are gone from `mentionsAfter`. Null when none were dropped.
function findDroppedMentions(mentionsBefore, mentionsAfter) {
  if (!mentionsBefore) return null;
  const users = mentionsBefore.users.filter((userId) => !mentionsAfter?.users.includes(userId));
  const roles = mentionsBefore.roles.filter((roleId) => !mentionsAfter?.roles.includes(roleId));
  const everyone = mentionsBefore.everyone && !mentionsAfter?.everyone;
  return users.length || roles.length || everyone ? { users, roles, everyone } : null;
}

// A file size as text, like "120.4 KB". Null when the size is unknown.
function formatFileSize(bytes) {
  if (bytes == null) return null;
  if (bytes < BYTES_PER_KB) return `${bytes} B`;
  if (bytes < BYTES_PER_MB) return `${(bytes / BYTES_PER_KB).toFixed(1)} KB`;
  return `${(bytes / BYTES_PER_MB).toFixed(2)} MB`;
}

// One line of the attachment list, like
// "• `clip.png` - image/png · 120.4 KB · 800×600 [spoiler] · id `123`, copy below".
function formatFileLine(file) {
  const facts = [
    file.type,
    formatFileSize(file.size),
    file.width && file.height ? `${file.width}×${file.height}` : null,
    file.seconds ? `${file.seconds.toFixed(1)}s audio` : null,
  ];
  const flags = [file.spoiler ? 'spoiler' : null, file.alt ? `alt: "${file.alt}"` : null].filter(Boolean);
  return [
    `• \`${file.name ?? '(unnamed)'}\``,
    facts.some(Boolean) ? ` - ${facts.filter(Boolean).join(' · ')}` : '',
    flags.length ? ` [${flags.join(', ')}]` : '',
    file.id ? ` · id \`${file.id}\`` : '',
    file.copy ? ', copy below' : '',
  ].join('');
}

// The attachment list of a deleted message: one line per file, then one per sticker. Null when there are none.
const listAttachments = (files, stickers) => [
  ...(files ?? []).map(formatFileLine),
  ...(stickers ?? []).map((stickerName) => `• Sticker \`${stickerName}\``),
].join('\n') || null;

// ---- Messages ----

// The deleted message's text, then its attachment list. The text has three cases: the text itself, a message known
// to have no text, or one sent before the log started.
function describeDeletedMessage(message, saved, files, stickers) {
  const isKnown = !message.partial || Boolean(saved);
  const missingText = isKnown
    ? '*No text content*'
    : '*Content could not be recovered. It was sent before the audit log started or over 7 days ago.*';
  let description = recoveredText(message, saved) || missingText;
  const attachmentLines = listAttachments(files, stickers);
  if (attachmentLines) description += `\n\n**Attachments: ${files.length + stickers.length}**\n${attachmentLines}`;
  return description;
}

// The Details value of a deleted message: its id, its channel's id and when it was posted, when that is known.
const deletedMessageDetails = (message, sentAt) => [
  `**Message ID:** \`${message.id}\``,
  `**Channel ID:** \`${message.channelId}\``,
  sentAt ? `**Posted:** ${when(sentAt)}` : null,
].filter(Boolean).join('\n');

// Logs a deleted message with its text, attachments and any ghost ping, filled in from the saved copy when Discord
// no longer has them. Forgets the saved copy and deletes its attachment copies once logged.
async function logMessageDelete(message, client) {
  if (!(await isLogOn(message.guildId))) return;
  const saved = messageMemory.take(message.id);
  const authorId = recoveredAuthorId(message, saved);
  if (saved?.own || authorId === client.user.id) return;
  const { guild } = message;
  const files = recoveredFiles(message, saved);
  const stickers = saved?.stickers
    ?? (message.partial ? [] : message.stickers.map((sticker) => sticker.name));
  const deleterId = authorId ? await audit.findDeleter(guild, authorId, message.channelId) : null;
  const author = message.author
    ?? (authorId ? await client.users.fetch(authorId).catch(() => null) : null);
  const copies = files.filter((file) => file.copy);
  const ghostPing = formatGhostPing(recoveredMentions(message, saved));
  const sentAt = saved?.at ?? message.createdTimestamp;

  const embed = entryEmbed({
    color: COLOR.remove,
    title: ghostPing ? 'Message Deleted: Ghost Ping' : 'Message Deleted',
    description: describeDeletedMessage(message, saved, files, stickers),
    fields: [
      { name: 'Author', value: author ? who(author) : 'Unknown', inline: true },
      channelField(message.channelId),
      {
        name: 'Deleted By',
        value: deleterId && deleterId !== authorId
          ? await whoId(client, deleterId)
          : "The author, or unknown. Discord doesn't record who deletes their own message.",
        inline: true,
      },
      { name: 'Ghost Ping', value: ghostPing },
      { name: 'Details', value: deletedMessageDetails(message, sentAt) },
    ],
    footer: `User ID: ${authorId ?? 'unknown'}`,
    thumbnail: author?.displayAvatarURL?.(),
    image: copies[0] ? `attachment://${copies[0].copy}` : null,
  });
  const attachments = copies.map(
    (file) => new AttachmentBuilder(messageMemory.copyPath(file), { name: file.copy }),
  );
  await log(guild, 'message-delete', embed, {
    channelId: message.channelId,
    userIds: [authorId, deleterId],
    files: attachments,
  });
  messageMemory.deleteCopies(saved);
}

// The Before value of an edit: the old text, or why it is missing.
function describeOldText(oldText) {
  if (oldText !== undefined) return oldText || '*No text content*';
  return '*Could not be recovered. It was sent before the audit log started or over 7 days ago.*';
}

// The text before and after an edit as a .txt file, for an edit too long for the embed.
const editTextFile = (messageId, oldText, newText) => new AttachmentBuilder(
  Buffer.from(`BEFORE\n${oldText ?? '(unknown)'}\n\nAFTER\n${newText}\n`),
  { name: `edit-${messageId}.txt` },
);

// Logs an edited message: its text before and after, and any mentions the edit removed.
async function logMessageEdit(oldMessage, message, client) {
  if (!(await isLogOn(message.guildId)) || message.author?.id === client.user.id) return;
  if (message.partial) message = await message.fetch().catch(() => message);
  if (!message.author) return;
  const saved = messageMemory.get(message.id);
  const oldText = recoveredText(oldMessage, saved);
  const newText = message.content;
  if (oldText === newText) return; // link previews loading, pins, embeds: not an edit
  // Without the old text, only count it as an edit if Discord marked it edited just now.
  if (oldText === undefined && !(message.editedTimestamp > Date.now() - 10_000)) return;
  const oldMentions = recoveredMentions(oldMessage, saved);
  messageMemory.update(message);
  const droppedMentions = findDroppedMentions(oldMentions, messageMemory.mentionsOf(message));
  const ghostPing = formatGhostPing(droppedMentions);

  const shownOldText = describeOldText(oldText);
  const isTooLong = shownOldText.length > EMBED_FIELD_MAX || newText.length > EMBED_FIELD_MAX;
  const embed = entryEmbed({
    color: COLOR.edit,
    title: ghostPing ? 'Message Edited: Ghost Ping' : 'Message Edited',
    fields: [
      { name: 'Author', value: who(message.author), inline: true },
      channelField(message.channelId),
      { name: 'Jump', value: `[Go to message](${message.url})`, inline: true },
      { name: 'Before', value: shownOldText },
      { name: 'After', value: newText || '*No text content*' },
      { name: 'Ghost Ping: Mentions Removed by the Edit', value: ghostPing },
      { name: 'Full Text', value: isTooLong ? 'Too long for the embed: see the attached file.' : null },
      { name: 'Posted', value: when(message.createdTimestamp), inline: true },
      { name: 'Edited', value: message.editedTimestamp ? when(message.editedTimestamp) : null, inline: true },
    ],
    footer: `Message ID: ${message.id} | User ID: ${message.author.id}`,
  });
  const files = isTooLong ? [editTextFile(message.id, oldText, newText)] : [];
  await log(message.guild, 'message-edit', embed, {
    channel: message.channel,
    userIds: [message.author.id],
    files,
  });
}

// One line of the bulk delete file, like "[2025-01-31 18:04:05 UTC] name (id): text [files: clip.png]".
function formatBulkDeleteLine(message, saved, client) {
  const authorId = recoveredAuthorId(message, saved);
  const isOwn = saved?.own || authorId === client.user.id;
  const name = message.author?.username ?? saved?.username ?? (isOwn ? client.user.username : 'unknown');
  const sentAt = saved?.at ?? message.createdTimestamp;
  const sentAtText = sentAt ? new Date(sentAt).toISOString().replace('T', ' ').slice(0, 19) : '?';
  const text = recoveredText(message, saved);
  const fileNames = recoveredFiles(message, saved).map((file) => file.name).join(', ');
  const filesNote = fileNames ? ` [files: ${fileNames}]` : '';
  return `[${sentAtText} UTC] ${name} (${authorId ?? '?'}): ${text ?? '(text unknown)'}${filesNote}`;
}

// Logs a bulk delete, with every deleted message the bot had saved listed oldest first in an attached .txt file.
// Forgets the saved copies and deletes their attachment copies once logged.
async function logBulkDelete(messages, channel, client) {
  if (!(await isLogOn(channel.guildId))) return;
  const { guild } = channel;
  const deleterId = await audit.findBulkDeleter(guild, channel.id);
  // Taking a message's saved copy forgets it, so each one is taken once, here.
  const deleted = [...messages.values()]
    .sort((left, right) => (BigInt(left.id) < BigInt(right.id) ? -1 : 1))
    .map((message) => ({ message, saved: messageMemory.take(message.id) }));
  const lines = deleted.map(({ message, saved }) => formatBulkDeleteLine(message, saved, client));
  const authorIds = deleted
    .map(({ message, saved }) => recoveredAuthorId(message, saved))
    .filter(Boolean);
  const uniqueAuthorIds = new Set(authorIds);
  const recoveredCount = deleted
    .filter(({ message, saved }) => recoveredText(message, saved) !== undefined)
    .length;
  const embed = entryEmbed({
    color: COLOR.remove,
    title: 'Bulk Delete',
    fields: [
      channelField(channel.id),
      { name: 'Messages', value: `${messages.size}, text recovered for ${recoveredCount}`, inline: true },
      { name: 'Deleted By', value: deleterId ? await whoId(client, deleterId) : 'Unknown', inline: true },
      {
        name: `Authors: ${uniqueAuthorIds.size}`,
        value: [...uniqueAuthorIds].map((authorId) => `<@${authorId}>`).join(' '),
      },
      { name: 'Full List', value: 'Every deleted message the Bot had saved is in the attached file.' },
    ],
    footer: `Channel ID: ${channel.id}`,
  });
  const listFile = new AttachmentBuilder(Buffer.from(`${lines.join('\n')}\n`), {
    name: `bulk-delete-${channel.name}-${Date.now()}.txt`,
  });
  await log(guild, 'message-bulk-delete', embed, { channel, userIds: [deleterId], files: [listFile] });
  for (const { saved } of deleted) messageMemory.deleteCopies(saved);
}

// ---- Reactions and polls ----

// Logs a reaction added or removed. `eventName` is 'reaction-add' or 'reaction-remove'.
async function logReaction(eventName, reaction, user, client) {
  if (user.id === client.user.id) return;
  const message = reaction.message;
  if (!(await isLogOn(message.guildId))) return;
  const isAdded = eventName === 'reaction-add';
  const authorId = message.author?.id ?? messageMemory.get(message.id)?.author;
  const { emoji } = reaction;
  if (user.partial) user = await user.fetch().catch(() => user);
  const embed = entryEmbed({
    color: isAdded ? COLOR.add : COLOR.remove,
    title: isAdded ? 'Reaction Added' : 'Reaction Removed',
    fields: [
      { name: 'Member', value: who(user), inline: true },
      {
        name: 'Emoji',
        value: `${emoji} \`${emoji.name ?? '?'}\`${emoji.id ? ` (\`${emoji.id}\`)` : ''}`,
        inline: true,
      },
      channelField(message.channelId),
      { name: 'Message', value: jumpLink(message.guildId, message.channelId, message.id), inline: true },
      { name: 'Message Author', value: authorId ? who(authorId) : null, inline: true },
    ],
    footer: `User ID: ${user.id} | Message ID: ${message.id}`,
  });
  await log(message.guild, eventName, embed, { channelId: message.channelId, userIds: [user.id] });
}

// Logs one emoji's reactions, or every reaction, cleared from a message. `emoji` is null when all were cleared.
async function logReactionsCleared(message, emoji) {
  if (!(await isLogOn(message.guildId))) return;
  const embed = entryEmbed({
    color: COLOR.remove,
    title: emoji ? 'Reaction Cleared' : 'All Reactions Cleared',
    fields: [
      {
        name: 'Emoji',
        value: emoji ? `${emoji} \`${emoji.name ?? '?'}\`` : 'All of Them',
        inline: true,
      },
      channelField(message.channelId),
      { name: 'Message', value: jumpLink(message.guildId, message.channelId, message.id), inline: true },
    ],
    footer: `Message ID: ${message.id}`,
  });
  await log(message.guild, 'reaction-remove', embed, { channelId: message.channelId });
}

// Logs a vote cast on a poll, or taken back.
async function logPollVote(isAdded, answer, userId, client) {
  const message = answer.poll?.message;
  if (!(await isLogOn(message.guildId)) || userId === client.user.id) return;
  const embed = entryEmbed({
    color: isAdded ? COLOR.add : COLOR.remove,
    title: isAdded ? 'Poll Vote Added' : 'Poll Vote Removed',
    fields: [
      { name: 'Member', value: await whoId(client, userId), inline: true },
      { name: isAdded ? 'Voted For' : 'Took Back Vote For', value: answer.text ?? '?', inline: true },
      channelField(message.channelId),
      { name: 'Poll', value: answer.poll.question?.text },
      { name: 'Message', value: jumpLink(message.guildId, message.channelId, message.id), inline: true },
    ],
    footer: `User ID: ${userId} | Message ID: ${message.id}`,
  });
  await log(message.guild, 'poll-vote', embed, { channelId: message.channelId, userIds: [userId] });
}

// ---- Members ----

// The Rejoined value: when the member last left and how many times they joined before. Null when they never left.
function describeRejoin(lastLeave, earlierJoinCount) {
  if (!lastLeave) return null;
  const joinsNote = earlierJoinCount ? `. Joined ${earlierJoinCount} times before` : '';
  return `Last left ${when(lastLeave.at)}${joinsNote}`;
}

// Logs a member joining. Flags an account newer than the server's newAccountDays setting and says when a returning
// member last left. Adds the join to the member's history.
async function logMemberJoin(member) {
  if (!(await isLogOn(member.guild.id)) || member.id === member.client.user.id) return;
  const { guild, user } = member;
  const settings = await audit.getSettings(guild.id);
  const accountAgeMs = Date.now() - user.createdTimestamp;
  const isNewAccount = accountAgeMs < settings.newAccountDays * 86_400_000;
  const history = await audit.getHistory(guild.id, member.id);
  const lastLeave = history.findLast((historyEntry) => historyEntry.type === 'leave');
  const invite = await audit.usedInvite(guild);
  const earlierJoinCount = history.filter((historyEntry) => historyEntry.type === 'join').length;

  const embed = entryEmbed({
    color: isNewAccount ? COLOR.edit : COLOR.add,
    title: isNewAccount ? 'Member Joined: New Account' : 'Member Joined',
    description: `${who(user)}${user.bot ? ', Bot' : ''}`,
    fields: [
      { name: 'Account Created', value: when(user.createdTimestamp), inline: true },
      { name: 'Member Number', value: `#${guild.memberCount}`, inline: true },
      { name: 'Invite Used', value: invite, inline: true },
      {
        name: 'New Account',
        value: isNewAccount ? `Created ${duration(accountAgeMs)} ago, under ${settings.newAccountDays} days` : null,
      },
      { name: 'Rejoined', value: describeRejoin(lastLeave, earlierJoinCount) },
      { name: 'Roles Before Leaving', value: lastLeave ? lastLeave.roles?.join(', ') || 'None' : null },
    ],
    footer: `User ID: ${user.id}`,
    thumbnail: user.displayAvatarURL(),
  });
  await log(guild, 'member-join', embed, { userIds: [user.id] });
  await audit.addHistory(
    guild.id,
    user.id,
    'join',
    `Joined. Account ${duration(accountAgeMs)} old, invite: ${invite}`,
  );
}

// How long the member has been in the server, as text. Null when Discord doesn't say when they joined.
const timeInServer = (member) =>
  (member.joinedTimestamp ? duration(Date.now() - member.joinedTimestamp) : null);

// Logs a member leaving with the roles they had, and adds the leave and those roles to their history.
async function logMemberLeave(member) {
  if (!(await isLogOn(member.guild.id)) || member.id === member.client.user.id) return;
  const { guild, user } = member;
  const roles = member.roles.cache
    .filter((role) => role.id !== guild.id)
    .sort((left, right) => right.position - left.position);
  const embed = entryEmbed({
    color: COLOR.remove,
    title: 'Member Left',
    description: `${who(user)}${user.bot ? ', Bot' : ''}`,
    fields: [
      { name: 'Account Created', value: when(user.createdTimestamp), inline: true },
      {
        name: 'Joined',
        value: member.joinedTimestamp ? when(member.joinedTimestamp) : 'Unknown',
        inline: true,
      },
      { name: 'Time Here', value: timeInServer(member), inline: true },
      { name: `Roles: ${roles.size}`, value: roles.map((role) => `${role}`).join(', ') || 'None' },
      { name: 'Members Now', value: `${guild.memberCount}`, inline: true },
    ],
    footer: `User ID: ${user.id}`,
    thumbnail: user.displayAvatarURL(),
  });
  await log(guild, 'member-leave', embed, { userIds: [user.id] });
  await audit.addHistory(
    guild.id,
    user.id,
    'leave',
    `Left after ${timeInServer(member) ?? '?'}`,
    { roles: roles.map((role) => role.name) },
  );
}

// Username, display name and avatar are account-wide, so Discord sends them as a user update.
// Logs the change in every logged server the member is in.
async function logProfileChanges(oldUser, user, client) {
  if (user.id === client.user.id || oldUser.partial) return;
  for (const guild of client.guilds.cache.values()) {
    if (!guild.members.cache.has(user.id) || !(await isLogOn(guild.id))) continue;
    await logProfileUpdate(guild, oldUser, user);
  }
}

// Logs a username, display name or avatar change in one server, and adds the name changes to the member's history.
// Does nothing when none of those changed.
async function logProfileUpdate(guild, oldUser, user) {
  const nameFields = [
    oldUser.username !== user.username && {
      name: 'Username',
      value: `\`${oldUser.username}\` → \`${user.username}\``,
    },
    oldUser.globalName !== user.globalName && {
      name: 'Display Name',
      value: `${oldUser.globalName ?? '*none*'} → ${user.globalName ?? '*none*'}`,
    },
  ].filter(Boolean);
  const avatarChanged = oldUser.avatar !== user.avatar;
  if (!nameFields.length && !avatarChanged) return;
  const fields = [...nameFields];
  if (avatarChanged) {
    fields.push({
      name: 'Avatar',
      value: `[Old](${oldUser.displayAvatarURL({ size: 512 })}) → [New](${user.displayAvatarURL({ size: 512 })})`,
    });
  }
  const embed = entryEmbed({
    color: COLOR.edit,
    title: avatarChanged && fields.length === 1 ? 'Avatar Changed' : 'Profile Updated',
    description: who(user),
    fields,
    footer: `User ID: ${user.id}`,
    thumbnail: avatarChanged ? user.displayAvatarURL({ size: 256 }) : null,
  });
  await log(guild, 'member-profile', embed, { userIds: [user.id] });
  for (const field of nameFields) {
    await audit.addHistory(guild.id, user.id, 'name', `${field.name}: ${field.value.replace(/`/g, '')}`);
  }
}

// Logs a change to a member's per-server avatar. The rest of a member edit comes from Discord's audit log, with who
// did it.
async function logServerAvatarChange(oldMember, member) {
  if (!(await isLogOn(member.guild.id))) return;
  if (oldMember.partial || oldMember.avatar === member.avatar) return;
  if (member.id === member.client.user.id) return;
  const oldAvatar = oldMember.avatar ? `[Old](${oldMember.displayAvatarURL({ size: 512 })})` : 'None';
  const newAvatar = member.avatar ? `[New](${member.displayAvatarURL({ size: 512 })})` : 'Main Avatar';
  const embed = entryEmbed({
    color: COLOR.edit,
    title: 'Server Avatar Changed',
    description: who(member.user),
    fields: [{ name: 'Server Avatar', value: `${oldAvatar} → ${newAvatar}` }],
    footer: `User ID: ${member.id}`,
    thumbnail: member.displayAvatarURL({ size: 256 }),
  });
  await log(member.guild, 'member-profile', embed, { userIds: [member.id] });
}

// ---- Voice ----

const joinedVoiceAt = new Map(); // member id → when they joined their current channel

// Logs a voice channel join, leave or switch through `postVoiceEntry`. Keeps joinedVoiceAt in step, so a leave or
// switch can say how long the member stayed.
function logChannelMove(oldState, newState, postVoiceEntry) {
  const timeThereField = {
    name: 'Time There',
    value: joinedVoiceAt.has(newState.id) ? duration(Date.now() - joinedVoiceAt.get(newState.id)) : null,
    inline: true,
  };
  if (!oldState.channelId) {
    joinedVoiceAt.set(newState.id, Date.now());
    const joinFields = [channelField(newState.channelId)];
    return postVoiceEntry('voice-join', COLOR.add, 'Voice Channel Joined', joinFields, newState.channelId);
  }
  if (!newState.channelId) {
    joinedVoiceAt.delete(newState.id);
    const leaveFields = [channelField(oldState.channelId), timeThereField];
    return postVoiceEntry('voice-leave', COLOR.remove, 'Voice Channel Left', leaveFields, oldState.channelId);
  }
  joinedVoiceAt.set(newState.id, Date.now());
  const switchFields = [
    { name: 'From', value: channelLine(oldState.channelId), inline: true },
    { name: 'To', value: channelLine(newState.channelId), inline: true },
    timeThereField,
  ];
  return postVoiceEntry('voice-switch', COLOR.edit, 'Voice Channel Switched', switchFields, newState.channelId);
}

// Logs a member joining, leaving or switching voice channels, or a screen share or camera turning on or off.
async function logVoiceChange(oldState, newState, client) {
  if (!(await isLogOn(newState.guild.id)) || newState.id === client.user.id) return;
  const user = newState.member?.user ?? (await client.users.fetch(newState.id).catch(() => null));
  const memberField = { name: 'Member', value: who(user ?? newState.id), inline: true };
  const postVoiceEntry = (eventName, color, title, fields, channelId) => log(
    newState.guild,
    eventName,
    entryEmbed({ color, title, fields: [memberField, ...fields], footer: `User ID: ${newState.id}` }),
    { userIds: [newState.id], channelId },
  );

  if (oldState.channelId !== newState.channelId) return logChannelMove(oldState, newState, postVoiceEntry);

  if (!newState.channelId) return;
  const { channelId } = newState;
  if (oldState.streaming !== newState.streaming) {
    const color = newState.streaming ? COLOR.add : COLOR.remove;
    const title = newState.streaming ? 'Screen Share Started' : 'Screen Share Stopped';
    await postVoiceEntry('voice-stream', color, title, [channelField(channelId)], channelId);
  }
  if (oldState.selfVideo !== newState.selfVideo) {
    const color = newState.selfVideo ? COLOR.add : COLOR.remove;
    const title = newState.selfVideo ? 'Camera On' : 'Camera Off';
    await postVoiceEntry('voice-stream', color, title, [channelField(channelId)], channelId);
  }
}

// ---- AutoMod ----

const AUTOMOD_ACTIONS = {
  [AutoModerationActionType.BlockMessage]:           'Blocked the message',
  [AutoModerationActionType.SendAlertMessage]:       'Sent an alert',
  [AutoModerationActionType.Timeout]:                'Timed out the member',
  [AutoModerationActionType.BlockMemberInteraction]: 'Blocked the member from interacting',
};

// Logs what AutoMod did to a member, with the rule, its trigger and the text it matched.
async function logAutoModAction(execution, client) {
  const { guild, action } = execution;
  if (!(await isLogOn(guild.id))) return;
  const rule = execution.autoModerationRule
    ?? (await guild.autoModerationRules.fetch(execution.ruleId).catch(() => null));
  const timeoutSeconds = action.metadata?.durationSeconds;
  const embed = entryEmbed({
    color: COLOR.remove,
    title: 'AutoMod Action',
    fields: [
      { name: 'Member', value: await whoId(client, execution.userId), inline: true },
      { name: 'Action', value: AUTOMOD_ACTIONS[action.type] ?? 'Took an action', inline: true },
      {
        name: 'Channel',
        value: execution.channelId ? channelLine(execution.channelId) : null,
        inline: true,
      },
      { name: 'Rule', value: `\`${rule?.name ?? '?'}\` (\`${execution.ruleId}\`)`, inline: true },
      {
        name: 'Trigger',
        value: AutoModerationRuleTriggerType[execution.ruleTriggerType] ?? 'Unknown',
        inline: true,
      },
      { name: 'Timeout', value: timeoutSeconds ? duration(timeoutSeconds * 1000) : null, inline: true },
      { name: 'Message', value: execution.content },
      { name: 'Matched Keyword', value: execution.matchedKeyword, inline: true },
      { name: 'Matched Text', value: execution.matchedContent, inline: true },
    ],
    footer: `User ID: ${execution.userId} | Rule ID: ${execution.ruleId}`,
  });
  await log(guild, 'automod', embed, { channelId: execution.channelId, userIds: [execution.userId] });
}

// ---- Startup ----

// Per server, at startup and when the bot joins one: remember its invites and existing deletes, load its AutoMod rules.
async function prepareGuild(guild) {
  const settings = await audit.getSettings(guild.id);
  if (!settings.channelId) return; // not set up: nothing is logged here
  await audit.snapshotInvites(guild);
  await audit.findDeleter(guild); // remembers existing delete entries so they aren't blamed for new deletes
  await guild.autoModerationRules.fetch().catch(() => null);
  if (!guild.channels.cache.has(settings.channelId)) {
    console.warn(`[auditLog] "${guild.name}": log channel ${settings.channelId} not found: set one with /audit-log-config channel.`);
    return;
  }
  const logChannel = guild.channels.cache.get(settings.channelId);
  console.log(`[auditLog] "${guild.name}": logging to #${logChannel.name}`);
}

// Prepares every server the bot is in, one at a time. A server that fails is logged and the rest go on.
async function prepareAllGuilds(client) {
  for (const guild of client.guilds.cache.values()) {
    await prepareGuild(guild).catch(logFailure(`Startup in "${guild.name}"`));
  }
}

// ---- Events ----

// Saves each message sent in a logged server, so a later delete or edit can show what it said.
async function rememberMessage(message) {
  if (!(await isLogOn(message.guildId))) return null;
  return messageMemory.remember(message).catch(logFailure('Saving a message'));
}

// Hands each new entry in Discord's own audit log to auditEntries.js, in a logged server.
async function handleAuditEntry(entry, guild) {
  if (!(await isLogOn(guild.id))) return null;
  return handleEntry(entry, guild).catch(logFailure('Audit log entry'));
}

// discord.js passes (reaction, user, details); the loader adds the client last.
const logReactionAdd = (reaction, user, ...detailsAndClient) =>
  logReaction('reaction-add', reaction, user, detailsAndClient.at(-1));
const logReactionRemove = (reaction, user, ...detailsAndClient) =>
  logReaction('reaction-remove', reaction, user, detailsAndClient.at(-1));
const logAllReactionsCleared = (message) => logReactionsCleared(message, null);
const logEmojiReactionsCleared = (reaction) => logReactionsCleared(reaction.message, reaction.emoji);
const logPollVoteAdd = (answer, userId, client) => logPollVote(true, answer, userId, client);
const logPollVoteRemove = (answer, userId, client) => logPollVote(false, answer, userId, client);

module.exports = [
  { name: 'clientReady', once: true, execute: withFailureLog('Startup', prepareAllGuilds) },
  { name: 'messageCreate', execute: rememberMessage },
  { name: 'messageDelete', execute: withFailureLog('Message delete', logMessageDelete) },
  { name: 'messageUpdate', execute: withFailureLog('Message edit', logMessageEdit) },
  { name: 'messageDeleteBulk', execute: withFailureLog('Bulk delete', logBulkDelete) },
  { name: 'messageReactionAdd', execute: withFailureLog('Reaction add', logReactionAdd) },
  { name: 'messageReactionRemove', execute: withFailureLog('Reaction remove', logReactionRemove) },
  { name: 'messageReactionRemoveAll', execute: withFailureLog('Reactions cleared', logAllReactionsCleared) },
  { name: 'messageReactionRemoveEmoji', execute: withFailureLog('Reaction cleared', logEmojiReactionsCleared) },
  { name: 'messagePollVoteAdd', execute: withFailureLog('Poll vote', logPollVoteAdd) },
  { name: 'messagePollVoteRemove', execute: withFailureLog('Poll vote', logPollVoteRemove) },
  { name: 'guildMemberAdd', execute: withFailureLog('Member join', logMemberJoin) },
  { name: 'guildMemberRemove', execute: withFailureLog('Member leave', logMemberLeave) },
  { name: 'guildMemberUpdate', execute: withFailureLog('Member update', logServerAvatarChange) },
  { name: 'userUpdate', execute: withFailureLog('Profile update', logProfileChanges) },
  { name: 'voiceStateUpdate', execute: withFailureLog('Voice update', logVoiceChange) },
  { name: 'autoModerationActionExecution', execute: withFailureLog('AutoMod action', logAutoModAction) },
  { name: 'inviteCreate', execute: (invite) => audit.rememberInvite(invite) },
  { name: 'inviteDelete', execute: (invite) => audit.forgetInvite(invite) },
  { name: 'guildAuditLogEntryCreate', execute: handleAuditEntry },
];
