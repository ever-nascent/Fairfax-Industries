// Discord's own audit log entries, which say who changed what and why, become posts in the audit log channel.
// Message deletes and AutoMod actions are logged from their gateway events instead, in the auditLog events file.
const { AuditLogEvent, ChannelType, PermissionsBitField, OverwriteType } = require('discord.js');
const { COLOR, log, clip, when, duration, whoId, entryEmbed, reasonText, addHistory } = require('./auditLog');
const rememberedMessages = require('./auditMessages');

// Entry type → [event key in /audit-log-config, title].
const TYPES = {
  [AuditLogEvent.GuildUpdate]:                        ['server-update',       'Server Settings Updated'],
  [AuditLogEvent.ChannelCreate]:                      ['channel-create',      'Channel Created'],
  [AuditLogEvent.ChannelUpdate]:                      ['channel-update',      'Channel Updated'],
  [AuditLogEvent.ChannelDelete]:                      ['channel-delete',      'Channel Deleted'],
  [AuditLogEvent.ChannelOverwriteCreate]:             ['channel-permissions', 'Channel Permissions Added'],
  [AuditLogEvent.ChannelOverwriteUpdate]:             ['channel-permissions', 'Channel Permissions Updated'],
  [AuditLogEvent.ChannelOverwriteDelete]:             ['channel-permissions', 'Channel Permissions Removed'],
  [AuditLogEvent.MemberKick]:                         ['member-kick',         'Member Kicked'],
  [AuditLogEvent.MemberPrune]:                        ['member-kick',         'Members Pruned'],
  [AuditLogEvent.MemberBanAdd]:                       ['member-ban',          'Member Banned'],
  [AuditLogEvent.MemberBanRemove]:                    ['member-unban',        'Member Unbanned'],
  [AuditLogEvent.MemberRoleUpdate]:                   ['member-roles',        'Member Roles Updated'],
  [AuditLogEvent.MemberMove]:                         ['voice-mod',           'Members Moved'],
  [AuditLogEvent.MemberDisconnect]:                   ['voice-mod',           'Members Disconnected from Voice'],
  [AuditLogEvent.BotAdd]:                             ['integration',         'Bot Added'],
  [AuditLogEvent.RoleCreate]:                         ['role-create',         'Role Created'],
  [AuditLogEvent.RoleUpdate]:                         ['role-update',         'Role Updated'],
  [AuditLogEvent.RoleDelete]:                         ['role-delete',         'Role Deleted'],
  [AuditLogEvent.InviteCreate]:                       ['invite-create',       'Invite Created'],
  [AuditLogEvent.InviteUpdate]:                       ['invite-create',       'Invite Updated'],
  [AuditLogEvent.InviteDelete]:                       ['invite-delete',       'Invite Deleted'],
  [AuditLogEvent.WebhookCreate]:                      ['webhook',             'Webhook Created'],
  [AuditLogEvent.WebhookUpdate]:                      ['webhook',             'Webhook Updated'],
  [AuditLogEvent.WebhookDelete]:                      ['webhook',             'Webhook Deleted'],
  [AuditLogEvent.EmojiCreate]:                        ['emoji',               'Emoji Added'],
  [AuditLogEvent.EmojiUpdate]:                        ['emoji',               'Emoji Updated'],
  [AuditLogEvent.EmojiDelete]:                        ['emoji',               'Emoji Removed'],
  [AuditLogEvent.MessagePin]:                         ['message-pin',         'Message Pinned'],
  [AuditLogEvent.MessageUnpin]:                       ['message-pin',         'Message Unpinned'],
  [AuditLogEvent.IntegrationCreate]:                  ['integration',         'Integration Added'],
  [AuditLogEvent.IntegrationUpdate]:                  ['integration',         'Integration Updated'],
  [AuditLogEvent.IntegrationDelete]:                  ['integration',         'Integration Removed'],
  [AuditLogEvent.StageInstanceCreate]:                ['stage',               'Stage Started'],
  [AuditLogEvent.StageInstanceUpdate]:                ['stage',               'Stage Updated'],
  [AuditLogEvent.StageInstanceDelete]:                ['stage',               'Stage Ended'],
  [AuditLogEvent.StickerCreate]:                      ['sticker',             'Sticker Added'],
  [AuditLogEvent.StickerUpdate]:                      ['sticker',             'Sticker Updated'],
  [AuditLogEvent.StickerDelete]:                      ['sticker',             'Sticker Removed'],
  [AuditLogEvent.GuildScheduledEventCreate]:          ['scheduled-event',     'Event Created'],
  [AuditLogEvent.GuildScheduledEventUpdate]:          ['scheduled-event',     'Event Updated'],
  [AuditLogEvent.GuildScheduledEventDelete]:          ['scheduled-event',     'Event Cancelled'],
  [AuditLogEvent.ThreadCreate]:                       ['thread-create',       'Thread Created'],
  [AuditLogEvent.ThreadUpdate]:                       ['thread-update',       'Thread Updated'],
  [AuditLogEvent.ThreadDelete]:                       ['thread-delete',       'Thread Deleted'],
  [AuditLogEvent.ApplicationCommandPermissionUpdate]: ['integration',         'Command Permissions Updated'],
  [AuditLogEvent.SoundboardSoundCreate]:              ['soundboard',          'Soundboard Sound Added'],
  [AuditLogEvent.SoundboardSoundUpdate]:              ['soundboard',          'Soundboard Sound Updated'],
  [AuditLogEvent.SoundboardSoundDelete]:              ['soundboard',          'Soundboard Sound Removed'],
  [AuditLogEvent.AutoModerationRuleCreate]:           ['automod-rule',        'AutoMod Rule Created'],
  [AuditLogEvent.AutoModerationRuleUpdate]:           ['automod-rule',        'AutoMod Rule Updated'],
  [AuditLogEvent.AutoModerationRuleDelete]:           ['automod-rule',        'AutoMod Rule Deleted'],
  [AuditLogEvent.OnboardingPromptCreate]:             ['server-update',       'Onboarding Question Added'],
  [AuditLogEvent.OnboardingPromptUpdate]:             ['server-update',       'Onboarding Question Updated'],
  [AuditLogEvent.OnboardingPromptDelete]:             ['server-update',       'Onboarding Question Removed'],
  [AuditLogEvent.OnboardingCreate]:                   ['server-update',       'Onboarding Set Up'],
  [AuditLogEvent.OnboardingUpdate]:                   ['server-update',       'Onboarding Updated'],
  [AuditLogEvent.HomeSettingsCreate]:                 ['server-update',       'Server Guide Set Up'],
  [AuditLogEvent.HomeSettingsUpdate]:                 ['server-update',       'Server Guide Updated'],
  [AuditLogEvent.VoiceChannelStatusCreate]:           ['channel-update',      'Voice Channel Status Set'],
  [AuditLogEvent.VoiceChannelStatusDelete]:           ['channel-update',      'Voice Channel Status Cleared'],
  [AuditLogEvent.CreatorMonetizationRequestCreated]:  ['server-update',       'Monetization Requested'],
  [AuditLogEvent.CreatorMonetizationTermsAccepted]:   ['server-update',       'Monetization Terms Accepted'],
};

// Mod actions that show "No reason given" in red when there's no reason.
const NEEDS_REASON = new Set([
  AuditLogEvent.MemberKick,
  AuditLogEvent.MemberBanAdd,
  AuditLogEvent.MemberPrune,
]);

// Mod actions that also go in the member's history, and the word their history line starts with.
const HISTORY_WORDS = {
  [AuditLogEvent.MemberKick]:      'Kicked',
  [AuditLogEvent.MemberBanAdd]:    'Banned',
  [AuditLogEvent.MemberBanRemove]: 'Unbanned',
};

// The name staff see for each setting key in an entry's changes.
const LABELS = {
  name:                          'Name',
  topic:                         'Topic',
  nsfw:                          'Age-Restricted',
  rate_limit_per_user:           'Slowmode',
  bitrate:                       'Bitrate',
  user_limit:                    'User Limit',
  position:                      'Position',
  parent_id:                     'Category',
  type:                          'Type',
  color:                         'Color',
  hoist:                         'Shown Separately',
  mentionable:                   'Mentionable',
  permissions:                   'Permissions',
  allow:                         'Allowed',
  deny:                          'Denied',
  icon_hash:                     'Icon',
  unicode_emoji:                 'Role Icon Emoji',
  nick:                          'Nickname',
  deaf:                          'Server Deafened',
  mute:                          'Server Muted',
  communication_disabled_until:  'Timed Out Until',
  code:                          'Code',
  channel_id:                    'Channel',
  inviter_id:                    'Created By',
  max_uses:                      'Max Uses',
  max_age:                       'Expires After',
  temporary:                     'Temporary Membership',
  uses:                          'Uses',
  archived:                      'Archived',
  locked:                        'Locked',
  auto_archive_duration:         'Hide After Inactivity',
  default_auto_archive_duration: 'Default Hide After Inactivity',
  afk_channel_id:                'AFK Channel',
  afk_timeout:                   'AFK Timeout',
  system_channel_id:             'System Messages Channel',
  rules_channel_id:              'Rules Channel',
  public_updates_channel_id:     'Community Updates Channel',
  safety_alerts_channel_id:      'Safety Alerts Channel',
  verification_level:            'Verification Level',
  explicit_content_filter:       'Explicit Media Filter',
  default_message_notifications: 'Default Notifications',
  mfa_level:                     '2FA for Moderation',
  owner_id:                      'Owner',
  vanity_url_code:               'Vanity URL',
  splash_hash:                   'Invite Background',
  banner_hash:                   'Banner',
  discovery_splash_hash:         'Discovery Background',
  description:                   'Description',
  preferred_locale:              'Language',
  premium_progress_bar_enabled:  'Boost Progress Bar',
  widget_enabled:                'Widget',
  widget_channel_id:             'Widget Channel',
  system_channel_flags:          'System Message Settings',
  avatar_hash:                   'Avatar',
  status:                        'Status',
  location:                      'Location',
  scheduled_start_time:          'Starts',
  scheduled_end_time:            'Ends',
  video_quality_mode:            'Video Quality',
  rtc_region:                    'Voice Region',
  available_tags:                'Forum Tags',
  applied_tags:                  'Tags',
  trigger_metadata:              'Trigger Settings',
  actions:                       'Actions',
  exempt_roles:                  'Exempt Roles',
  exempt_channels:               'Exempt Channels',
  enabled:                       'Enabled',
  volume:                        'Volume',
  emoji_name:                    'Emoji',
  invitable:                     'Members Can Invite',
  tags:                          'Related Emoji',
  permission_overwrites:         'Permission Overwrites',
  $add:                          'Roles Added',
  $remove:                       'Roles Removed',
};
// A setting key's name for staff: its label, else the key with spaces and capitals, so "new_key" reads "New Key".
const labelOf = (key) => LABELS[key] ?? key.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

// "SendMessages" → "Send Messages"
const spaceOut = (flag) => flag.replace(/([a-z])([A-Z])/g, '$1 $2');
// A permission bitfield as a BigInt. A missing one counts as no permissions.
const toBitfield = (bits) => new PermissionsBitField(BigInt(bits ?? 0)).bitfield;
// The spaced-out names of the permissions in a bitfield, like "Send Messages".
const permissionNames = (bitfield) => new PermissionsBitField(bitfield).toArray().map(spaceOut);

// Permission names gained and lost between two permission bitfields.
const permDiff = (oldBits, newBits) => ({
  granted: permissionNames(toBitfield(newBits) & ~toBitfield(oldBits)),
  revoked: permissionNames(toBitfield(oldBits) & ~toBitfield(newBits)),
});

// How one setting's raw value from Discord reads in an embed: a mention, a time or length, Yes or No, or the
// value itself in code style. The entry tells a channel's type apart from other kinds of type.
function formatSettingValue(key, rawValue, entry) {
  if (rawValue === undefined || rawValue === null || rawValue === '') return '*none*';
  if (typeof rawValue === 'boolean') return rawValue ? 'Yes' : 'No';
  if (key.endsWith('channel_id') || key === 'parent_id') return `<#${rawValue}>`;
  if (key === 'owner_id' || key === 'inviter_id') return `<@${rawValue}> (\`${rawValue}\`)`;
  if (key === 'color') return `\`#${Number(rawValue).toString(16).padStart(6, '0')}\``;
  if (key === 'rate_limit_per_user' || key === 'afk_timeout') return rawValue ? duration(rawValue * 1000) : 'Off';
  if (key === 'bitrate') return `${rawValue / 1000} kbps`;
  if (key === 'user_limit' || key === 'max_uses') return rawValue ? String(rawValue) : 'Unlimited';
  if (key === 'max_age') return rawValue ? duration(rawValue * 1000) : 'Never';
  if (key.endsWith('archive_duration')) return duration(rawValue * 60_000);
  if (key === 'communication_disabled_until' || key.startsWith('scheduled_')) return when(Date.parse(rawValue));
  if (key === 'type' && ['Channel', 'Thread'].includes(entry.targetType)) return ChannelType[rawValue] ?? rawValue;
  if (key.endsWith('_hash')) return 'Changed';
  if (key === 'exempt_roles') return rawValue.map((roleId) => `<@&${roleId}>`).join(', ') || '*none*';
  if (key === 'exempt_channels') return rawValue.map((channelId) => `<#${channelId}>`).join(', ') || '*none*';
  if (typeof rawValue === 'object') return `\`${clip(JSON.stringify(rawValue), 300)}\``;
  return `\`${clip(String(rawValue), 300)}\``;
}

const isMemberOverwrite = (overwrite) => String(overwrite.type) === String(OverwriteType.Member);
// Who a permission overwrite is for, as a member or role mention.
const overwriteTarget = (overwrite) => (isMemberOverwrite(overwrite) ? `<@${overwrite.id}>` : `<@&${overwrite.id}>`);
// One overwrite in a channel's list: who it is for, then what it allows and denies.
function overwriteLine(overwrite) {
  const allowedNames = permissionNames(toBitfield(overwrite.allow)).join(', ');
  const deniedNames = permissionNames(toBitfield(overwrite.deny)).join(', ');
  const permissionText = [allowedNames && `allow ${allowedNames}`, deniedNames && `deny ${deniedNames}`]
    .filter(Boolean)
    .join('; ');
  return `${overwriteTarget(overwrite)}: ${permissionText || 'nothing set'}`;
}

// Channel permission overwrite edits: what is now allowed, now denied, and back to default.
function overwriteFields(entry) {
  const allowChange = entry.changes.find((change) => change.key === 'allow');
  const denyChange = entry.changes.find((change) => change.key === 'deny');
  if (!allowChange && !denyChange) return [];
  const [oldAllowed, newAllowed, oldDenied, newDenied] = [
    allowChange?.old,
    allowChange?.new,
    denyChange?.old,
    denyChange?.new,
  ].map(toBitfield);
  const resetToDefault = (oldAllowed | oldDenied) & ~(newAllowed | newDenied);
  return [
    { name: 'Now Allowed', value: permissionNames(newAllowed & ~oldAllowed).join(', ') },
    { name: 'Now Denied', value: permissionNames(newDenied & ~oldDenied).join(', ') },
    { name: 'Reset to Default', value: permissionNames(resetToDefault).join(', ') },
  ];
}

// The fields for one changed setting: none, one, or two for a role's permissions.
function fieldsForChange(change, entry) {
  const { key } = change;
  const hasOld = 'old' in change;
  const hasNew = 'new' in change;
  if (key === 'allow' || key === 'deny') return []; // overwriteFields
  if (key === '$add' || key === '$remove') {
    const roleMentions = change.new.map((role) => `<@&${role.id}>`).join(', ');
    return [{ name: key === '$add' ? 'Added' : 'Removed', value: roleMentions, inline: true }];
  }
  if (key === 'permissions' && hasOld && hasNew) {
    const { granted, revoked } = permDiff(change.old, change.new);
    return [
      { name: 'Permissions Granted', value: granted.join(', ') },
      { name: 'Permissions Revoked', value: revoked.join(', ') },
    ];
  }
  if (key === 'permissions') {
    const permissionBits = hasNew ? change.new : change.old;
    return [{ name: 'Permissions', value: permissionNames(toBitfield(permissionBits)).join(', ') || 'None' }];
  }
  if (key === 'permission_overwrites') {
    const overwrites = change.new ?? change.old ?? [];
    return [{ name: 'Permission Overwrites', value: overwrites.map(overwriteLine).join('\n') || 'None' }];
  }
  const changeText = hasOld && hasNew
    ? `${formatSettingValue(key, change.old, entry)} → ${formatSettingValue(key, change.new, entry)}`
    : formatSettingValue(key, hasNew ? change.new : change.old, entry);
  return [{ name: labelOf(key), value: changeText, inline: changeText.length <= 40 }];
}

// One field per changed setting, "before → after", or just the value for something created or deleted.
const changeFields = (entry) => [
  ...entry.changes.flatMap((change) => fieldsForChange(change, entry)),
  ...overwriteFields(entry),
];

// The field an entry's target goes in. The footer's ID label is the same, except "User" for members.
const TARGET_FIELD = {
  User:                  'Member',
  Channel:               'Channel',
  Thread:                'Thread',
  Role:                  'Role',
  Guild:                 'Server',
  Invite:                'Invite',
  Webhook:               'Webhook',
  Emoji:                 'Emoji',
  Integration:           'Integration',
  StageInstance:         'Stage',
  Sticker:               'Sticker',
  GuildScheduledEvent:   'Event',
  ApplicationCommand:    'Command',
  AutoModeration:        'Rule',
  SoundboardSound:       'Sound',
  GuildOnboardingPrompt: 'Question',
};
const idLabelOf = (entry) => (entry.targetType === 'User' ? 'User' : (TARGET_FIELD[entry.targetType] ?? 'Target'));

// A setting from the entry's changes: its old value for a delete, else its new one.
const changedValue = (entry, key) =>
  entry.changes.find((change) => change.key === key)?.[entry.actionType === 'Delete' ? 'old' : 'new'];
// The name of a thing, even once it's deleted, since the name is in the entry's changes.
const nameOf = (entry) => entry.target?.name ?? changedValue(entry, 'name');

// "mention `name` (`id`)", or "`name` (`id`)" for something already deleted. Null when there's nothing to show.
async function targetText(entry, guild) {
  const { targetId } = entry;
  const name = nameOf(entry);
  const nameAndId = `${name ? `\`${name}\` ` : ''}(\`${targetId}\`)`;
  switch (entry.targetType) {
    case 'User':
      return whoId(guild.client, targetId);
    case 'Channel':
    case 'Thread':
      return guild.channels.cache.has(targetId) ? `<#${targetId}> ${nameAndId}` : nameAndId;
    case 'Role':
      return guild.roles.cache.has(targetId) ? `<@&${targetId}> ${nameAndId}` : nameAndId;
    case 'Guild':
      return `\`${guild.name}\``;
    case 'Invite':
      return `discord.gg/${entry.target?.code ?? changedValue(entry, 'code') ?? '?'}`;
    case 'Emoji':
      return guild.emojis.cache.has(targetId) ? `${guild.emojis.cache.get(targetId)} ${nameAndId}` : nameAndId;
    default:
      if (targetId) return nameAndId;
      return name ? `\`${name}\`` : null;
  }
}

// The channel an entry happened in, for the ignored-channels filter.
function channelIdOf(entry) {
  if (['Channel', 'Thread'].includes(entry.targetType)) return entry.targetId;
  return entry.extra?.channel?.id ?? null;
}

// Who a permission overwrite is for: the member with their username and ID, or the role mention, name and ID.
async function overwriteSubject(extra, guild) {
  if (extra.user || isMemberOverwrite(extra)) return whoId(guild.client, extra.id);
  return `<@&${extra.id}>${extra.name ? ` \`${extra.name}\`` : ''} (\`${extra.id}\`)`;
}

// The pinned or unpinned message: its channel, a link to it, and its text when the bot has seen it.
function pinnedMessageFields(extra, guild) {
  const rememberedText = rememberedMessages.get(extra.messageId)?.content;
  const messageText = rememberedText ?? extra.channel.messages?.cache.get(extra.messageId)?.content;
  return [
    { name: 'Channel', value: `<#${extra.channel.id}>`, inline: true },
    {
      name: 'Jump',
      value: `[Go to message](https://discord.com/channels/${guild.id}/${extra.channel.id}/${extra.messageId})`,
      inline: true,
    },
    { name: 'Message', value: messageText || '*Text unknown or empty*' },
  ];
}

// Fields some entry types carry on top of their changes, like who an overwrite is for or how many were moved.
async function extraFields(entry, guild) {
  const { extra } = entry;
  switch (entry.action) {
    case AuditLogEvent.ChannelOverwriteCreate:
    case AuditLogEvent.ChannelOverwriteUpdate:
    case AuditLogEvent.ChannelOverwriteDelete:
      if (!extra) return [];
      return [{ name: 'For', value: await overwriteSubject(extra, guild), inline: true }];
    case AuditLogEvent.MemberKick:
    case AuditLogEvent.MemberBanAdd:
    case AuditLogEvent.MemberBanRemove:
    case AuditLogEvent.BotAdd: {
      const user = await guild.client.users.fetch(entry.targetId).catch(() => null);
      if (!user?.createdTimestamp) return [];
      return [{ name: 'Account Created', value: when(user.createdTimestamp), inline: true }];
    }
    case AuditLogEvent.MemberPrune:
      return [
        { name: 'Removed', value: `${extra.removed} Members`, inline: true },
        { name: 'Inactive For', value: `${extra.days} days`, inline: true },
      ];
    case AuditLogEvent.MemberMove:
      return [
        { name: 'Moved', value: `${extra.count} Members`, inline: true },
        { name: 'To', value: `<#${extra.channel.id}>`, inline: true },
      ];
    case AuditLogEvent.MemberDisconnect:
      return [{ name: 'Disconnected', value: `${extra.count} Members`, inline: true }];
    case AuditLogEvent.StageInstanceCreate:
    case AuditLogEvent.StageInstanceUpdate:
    case AuditLogEvent.StageInstanceDelete:
      return [{ name: 'Stage Channel', value: `<#${extra.channel.id}>`, inline: true }];
    case AuditLogEvent.MessagePin:
    case AuditLogEvent.MessageUnpin:
      return pinnedMessageFields(extra, guild);
    default:
      return [];
  }
}

// The embed color: green for something created and for an unban, red for deleted, yellow for edited, else blue.
function colorOf(entry) {
  if (entry.action === AuditLogEvent.MemberBanRemove) return COLOR.add;
  return { Create: COLOR.add, Delete: COLOR.remove, Update: COLOR.edit }[entry.actionType] ?? COLOR.info;
}

// The footer carries the ID of what the entry is about: the message for a pin, else the target.
function footerOf(entry, isPin) {
  if (isPin) return `Message ID: ${entry.extra.messageId}`;
  return entry.targetId ? `${idLabelOf(entry)} ID: ${entry.targetId}` : null;
}

// Target, extra facts, the changes, then By and Reason; the footer carries the target's ID.
async function postEntry(
  entry,
  guild,
  event,
  title,
  { by, fields = changeFields(entry), color = colorOf(entry), required = false, reason } = {},
) {
  const isPin = entry.action === AuditLogEvent.MessagePin || entry.action === AuditLogEvent.MessageUnpin;
  const targetFieldName = isPin ? 'Author' : (TARGET_FIELD[entry.targetType] ?? 'Target');
  const targetDescription = await targetText(entry, guild);
  const extraFactFields = await extraFields(entry, guild);
  const executorText = by ?? (entry.executorId ? await whoId(guild.client, entry.executorId) : null);
  const isServerIconChange = entry.targetType === 'Guild'
    && entry.changes.some((change) => change.key === 'icon_hash');
  const embed = entryEmbed({
    color,
    title,
    fields: [
      { name: targetFieldName, value: targetDescription, inline: true },
      ...extraFactFields,
      ...fields,
      { name: 'By', value: executorText, inline: true },
      { name: 'Reason', value: reason === undefined ? reasonText(entry.reason, required) : reason },
    ],
    footer: footerOf(entry, isPin),
    thumbnail: isServerIconChange ? guild.iconURL() : null,
  });
  await log(guild, event, embed, {
    channelId: channelIdOf(entry),
    userIds: [entry.executorId, entry.targetType === 'User' ? entry.targetId : null],
  });
}

// ", reason: ..." to end a member's history line, or `whenMissing` when the entry has no reason.
const historyReason = (entry, whenMissing) => (entry.reason ? `, reason: ${entry.reason}` : whenMissing);

// Roles the bot hands out from the #roles menus are logged as picked by the member; the bot's other role
// changes aren't.
async function logRoleUpdate(entry, guild, isByBot) {
  const isSelfPicked = isByBot && entry.reason?.startsWith('Self-picked');
  if (isByBot && !isSelfPicked) return;
  const color = entry.changes.every((change) => change.key === '$remove') ? COLOR.remove : COLOR.add;
  if (!isSelfPicked) return postEntry(entry, guild, 'member-roles', 'Member Roles Updated', { color });
  await postEntry(entry, guild, 'member-roles', 'Member Roles Updated: Self-Picked', {
    color,
    by: 'Themselves',
    reason: null,
    fields: [...changeFields(entry), { name: 'How', value: entry.reason.replace(/^Self-picked from/, 'Picked from') }],
  });
}

// Logs a nickname change and adds it to the member's history.
async function logNicknameChange(entry, guild, change, by) {
  await postEntry(entry, guild, 'member-nickname', 'Nickname Changed', {
    by,
    fields: [
      { name: 'Before', value: change.old ?? '*none*', inline: true },
      { name: 'After', value: change.new ?? '*none*', inline: true },
    ],
  });
  const changedBy = entry.executorId === entry.targetId ? 'themselves' : by;
  await addHistory(
    guild.id,
    entry.targetId,
    'nickname',
    `Nickname: ${change.old ?? '(none)'} → ${change.new ?? '(none)'}, by ${changedBy}`,
  );
}

// Logs a timeout given or removed and adds it to the member's history. Its length is measured from now.
async function logTimeoutChange(entry, guild, change, by) {
  const timeoutEndsAt = change.new ? Date.parse(change.new) : null;
  const fields = timeoutEndsAt
    ? [
        { name: 'Until', value: when(timeoutEndsAt), inline: true },
        { name: 'Length', value: duration(timeoutEndsAt - Date.now()), inline: true },
      ]
    : [];
  await postEntry(entry, guild, 'member-timeout', timeoutEndsAt ? 'Member Timed Out' : 'Timeout Removed', {
    by, fields, color: timeoutEndsAt ? COLOR.remove : COLOR.add, required: Boolean(timeoutEndsAt),
  });
  const historyText = timeoutEndsAt
    ? `Timed out for ${duration(timeoutEndsAt - Date.now())} by ${by}`
    : `Timeout removed by ${by}`;
  await addHistory(guild.id, entry.targetId, 'timeout', `${historyText}${historyReason(entry, '')}`);
}

// Logs a server mute or deafen, or its removal, and adds it to the member's history.
async function logServerMuteOrDeafen(entry, guild, change, by) {
  const actionWord = change.key === 'mute' ? 'Muted' : 'Deafened';
  const title = change.new ? `Server ${actionWord}` : `Server Un${actionWord.toLowerCase()}`;
  await postEntry(entry, guild, 'voice-mod', title, {
    by, fields: [], color: change.new ? COLOR.remove : COLOR.add,
  });
  await addHistory(
    guild.id,
    entry.targetId,
    'voice',
    `Server ${change.new ? '' : 'un'}${actionWord.toLowerCase()} by ${by}`,
  );
}

// Logs one change from a member edit under its own event: nickname, timeout, server mute or deafen, or the rest.
function logMemberChange(entry, guild, change, by) {
  if (change.key === 'nick') return logNicknameChange(entry, guild, change, by);
  if (change.key === 'communication_disabled_until') return logTimeoutChange(entry, guild, change, by);
  if (change.key === 'mute' || change.key === 'deaf') return logServerMuteOrDeafen(entry, guild, change, by);
  return postEntry(entry, guild, 'member-profile', 'Member Updated', {
    by,
    fields: changeFields({ ...entry, changes: [change] }),
  });
}

// A member edit can hold a nickname, a timeout, and a server mute/deafen at once: each is logged under its own event.
async function logMemberUpdate(entry, guild) {
  const by = await whoId(guild.client, entry.executorId);
  for (const change of entry.changes) await logMemberChange(entry, guild, change, by);
}

// Posts one audit log entry in the log channel under its /audit-log-config event, and adds kicks, bans and unbans
// to the member's history. The bot's own actions are skipped, except roles members pick from the #roles menus.
async function handleEntry(entry, guild) {
  const isByBot = entry.executorId === guild.client.user.id;
  if (entry.action === AuditLogEvent.MemberRoleUpdate) return logRoleUpdate(entry, guild, isByBot);
  if (isByBot) return; // the bot's own work, like LFG lobbies and emoji uploads, isn't logged
  if (entry.action === AuditLogEvent.MemberUpdate) return logMemberUpdate(entry, guild);
  const eventAndTitle = TYPES[entry.action];
  if (!eventAndTitle) return;
  const [event, title] = eventAndTitle;
  await postEntry(entry, guild, event, title, { required: NEEDS_REASON.has(entry.action) });

  const historyWord = HISTORY_WORDS[entry.action];
  if (!historyWord) return;
  const by = await whoId(guild.client, entry.executorId);
  await addHistory(
    guild.id,
    entry.targetId,
    historyWord.toLowerCase(),
    `${historyWord} by ${by}${historyReason(entry, ', no reason given')}`,
  );
}

module.exports = { handleEntry, TYPES, permDiff };
