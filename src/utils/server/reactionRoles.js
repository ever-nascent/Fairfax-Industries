// Reaction role menus: drafts (saved, so they survive a restart), the posted menus, and which emoji gives which role.
// Two styles: 'emoji' (members react; roles keyed by emoji) and 'dropdown' (members pick from dropdowns; roles keyed by
// role id, each one's optional emoji in `emojis`). Used by /reaction-roles, the reaction events (events/reactionRole*.js)
// and the dropdown picks (components/reactionRoles.js).
const { ActionRowBuilder, EmbedBuilder, StringSelectMenuBuilder, resolvePartialEmoji } = require('discord.js');
const { getStore } = require('../../storage');
const { BRAND_COLOR } = require('../../config');

// Discord allows 20 unique reactions per message, and 5 dropdowns of 25 options.
const MAX_OPTIONS = 20;
const PER_DROPDOWN = 25;
const DROPDOWN_MAX = 5 * PER_DROPDOWN;
const isDropdown = (menuOrDraft) => menuOrDraft.style === 'dropdown'; // menus from before styles existed are Emoji menus
const PICK_ID = 'rr_pick'; // a posted Dropdown menu's dropdowns: rr_pick:<index>

// Reason on role changes from a menu; the audit log shows these as picked by the member (see auditLog.js).
const SELF_PICKED = 'Self-picked from a #roles menu';

// Posted menus. key: message id
const store = () => getStore('reactionRoleMenus');

// Unposted drafts, one per (server, member). Saved to data/ so a restart doesn't lose them.
const drafts = () => getStore('reactionRoleDrafts');
const draftKey = (guildId, userId) => `${guildId}_${userId}`;

function parseEmoji(raw) {
  const text = raw.trim();
  const match = text.match(/^<a?:\w{2,32}:(\d{17,19})>$/);
  return match ? { key: match[1], display: text } : { key: text, display: text };
}

// Key used to look up a reaction's role: custom emoji id, or the unicode char
// itself. Must line up with what parseEmoji stores when the menu is built.
function emojiKey(emoji) {
  return emoji.id ?? emoji.name;
}

async function startDraft(guildId, userId, { title, description, channelId, mode, style, color, unlockRoleId }) {
  return drafts().set(draftKey(guildId, userId), { title, description, channelId, mode, style, color, unlockRoleId, pairs: [] });
}

const getDraft = (guildId, userId) => drafts().get(draftKey(guildId, userId));
const saveDraft = (guildId, userId, draft) => drafts().set(draftKey(guildId, userId), draft);
const clearDraft = (guildId, userId) => drafts().delete(draftKey(guildId, userId));

// Why the bot can't hand out this role, or null if it can.
function roleProblem(role, guild) {
  if (role.id === guild.id) return "@everyone can't be a reaction role.";
  if (role.managed) return `${role} belongs to a Bot or integration, so it can't be given out.`;
  if (role.comparePositionTo(guild.members.me.roles.highest) >= 0) {
    return `I can't give ${role}: it's at or above my highest role. Drag my role above it in Server Settings → Roles, then try again.`;
  }
  return null;
}

// A draft option. Its key is the emoji on an Emoji menu (re-adding an emoji replaces its role) and the role on a
// Dropdown menu (re-adding a role replaces its emoji). `raw` (the emoji) may be null on a Dropdown menu.
function pairOf(draft, raw, role) {
  if (!isDropdown(draft)) return { ...parseEmoji(raw), roleId: role?.id };
  return { key: role.id, display: raw ? parseEmoji(raw).display : null, roleId: role.id };
}

// True if the draft is full and this option isn't already in it.
function draftIsFull(draft, raw, role) {
  const { key } = pairOf(draft, raw, role);
  return draft.pairs.length >= (isDropdown(draft) ? DROPDOWN_MAX : MAX_OPTIONS) && !draft.pairs.some((pair) => pair.key === key);
}

function addPair(draft, raw, role) {
  const pair = pairOf(draft, raw, role);
  draft.pairs = draft.pairs.filter((p) => p.key !== pair.key);
  draft.pairs.push(pair);
}

function removePair(draft, role) {
  const before = draft.pairs.length;
  draft.pairs = draft.pairs.filter((pair) => pair.roleId !== role.id);
  return draft.pairs.length < before;
}

// An Emoji menu's embed lists its options; a Dropdown menu's has only the title and text (the dropdowns list the roles).
function buildEmbed(draft) {
  const lines = isDropdown(draft) ? '' : draft.pairs.map((pair) => `> ${pair.display} \`-\` <@&${pair.roleId}>`).join('\n');
  return new EmbedBuilder()
    .setTitle(draft.title || null)
    .setDescription([draft.description, lines].filter(Boolean).join('\n\n') || null)
    .setColor(draft.color ?? BRAND_COLOR);
}

// A message's embeds: none when the embed has no title and no text (a Dropdown menu may have neither; Discord refuses an empty embed).
const embedsOf = (embed) => (embed.data.title || embed.data.description ? [embed] : []);

// A Dropdown menu's dropdowns: `options` ([roleId, emoji or null]) in order, 25 to a dropdown, labelled with each
// role's name. Members toggle roles by picking them; Single mode picks one at a time. `disabled` for the draft preview.
function dropdownRows(guild, mode, options, disabled = false) {
  const name = (id) => (guild.roles.cache.get(id)?.name ?? 'Deleted Role').slice(0, 100);
  const chunks = [];
  for (let i = 0; i < options.length; i += PER_DROPDOWN) chunks.push(options.slice(i, i + PER_DROPDOWN));
  return chunks.map((chunk, i) => new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`${PICK_ID}:${i}`)
      .setPlaceholder(chunks.length > 1 ? `Roles: ${name(chunk[0][0])} – ${name(chunk.at(-1)[0])}`.slice(0, 150) : mode === 'single' ? 'Pick a Role' : 'Pick Your Roles')
      .setMinValues(1)
      .setMaxValues(mode === 'single' ? 1 : chunk.length)
      .setDisabled(disabled)
      .addOptions(chunk.map(([id, emoji]) => ({ label: name(id), value: id, ...(emoji ? { emoji: resolvePartialEmoji(emoji) } : {}) }))),
  ));
}
// A Dropdown menu's options as [roleId, emoji or null], in order.
const menuOptions = (menu) => Object.values(menu.roles).map((id) => [id, menu.emojis?.[id] ?? null]);
// Save a Dropdown menu's options (as menuOptions gives them).
const saveMenuOptions = (messageId, menu, options) =>
  store().set(messageId, { ...menu, roles: Object.fromEntries(options.map(([id]) => [id, id])), emojis: Object.fromEntries(options.filter(([, e]) => e)) });

async function saveMenu(messageId, guildId, channelId, draft) {
  await store().set(messageId, {
    guildId,
    channelId,
    mode: draft.mode,
    ...(isDropdown(draft) ? { style: 'dropdown', emojis: Object.fromEntries(draft.pairs.filter((p) => p.display).map((p) => [p.roleId, p.display])) } : {}),
    ...(draft.unlockRoleId ? { unlockRoleId: draft.unlockRoleId } : {}), // picking anything on this menu also gives this role (the server's own gate, if staff built one)
    roles: Object.fromEntries(draft.pairs.map((pair) => [pair.key, pair.roleId])),
  });
}

async function getMenu(messageId) {
  return store().get(messageId);
}

async function deleteMenu(messageId) {
  await store().delete(messageId);
}

// A reaction on a posted menu: { menu, roleId, member }, or null if it's nothing to act on
// (a bot, a message that isn't a menu of this server, an emoji that isn't on the menu).
async function menuReaction(reaction, user) {
  if (user.bot) return null;
  if (reaction.partial) reaction = await reaction.fetch().catch(() => reaction);
  const { guild } = reaction.message;
  if (!guild) return null;
  const menu = await getMenu(reaction.message.id);
  if (!menu || isDropdown(menu) || (menu.guildId && menu.guildId !== guild.id)) return null;
  const roleId = menu?.roles[emojiKey(reaction.emoji)];
  if (!roleId) return null;
  const member = await guild.members.fetch(user.id).catch(() => null);
  return member && { menu, roleId, member, message: reaction.message };
}

async function listMenus(guildId) {
  const all = await store().all();
  return Object.entries(all).filter(([, menu]) => menu.guildId === guildId);
}

// ---- Repair after a server emoji was replaced (tools/startup-check.js deletes the old one and uploads a new one under the same name) ----
// The menu's keys that are custom emoji ids no longer in the server.
// (A Dropdown menu is keyed by role ids, so it has none.)
const staleKeys = (menu, liveIds) => (isDropdown(menu) ? [] : Object.keys(menu.roles)).filter((key) => /^\d{17,20}$/.test(key) && !liveIds.has(key));
// Emoji id -> name, as written in a menu's text (the saved menu keeps ids only).
const emojiNames = (text) => new Map([...text.matchAll(/<a?:(\w+):(\d+)>/g)].map((m) => [m[2], m[1]]));
// `swaps`: old id -> new id. Returns the menu's roles and text with those ids replaced, key order kept.
function swapEmojis(menu, text, swaps) {
  let out = text;
  for (const [from, to] of swaps) out = out.replaceAll(`:${from}>`, `:${to}>`);
  return { roles: Object.fromEntries(Object.entries(menu.roles).map(([key, role]) => [swaps.get(key) ?? key, role])), text: out };
}
const saveMenuRoles = (messageId, menu, roles) => store().set(messageId, { ...menu, roles });
const saveMenuMode = (messageId, menu, mode) => store().set(messageId, { ...menu, mode });
// roleId null takes the extra role off the menu.
const saveMenuUnlock = (messageId, menu, roleId) => store().set(messageId, { ...menu, unlockRoleId: roleId ?? undefined });

// ---- Editing a posted menu ----
// The menu's message, or null if it (or its channel) is gone.
const fetchMenuMessage = (guild, messageId, menu) =>
  guild.channels.fetch(menu.channelId).then((channel) => channel.messages.fetch(messageId)).catch(() => null);

// A menu's text is the intro the staff wrote, then the option lines (`> emoji - @role`). Split the two apart.
const OPTION_LINE = /^> .*<@&\d+>\s*$/;
function splitMenuText(text = '') {
  const lines = text.split('\n');
  return {
    intro: lines.filter((line) => !OPTION_LINE.test(line)).join('\n').trim(),
    options: lines.filter((line) => OPTION_LINE.test(line)),
  };
}
// The same menu text with a new intro (empty = none); the option lines stay as they are.
const withIntro = (text, intro) => [intro, splitMenuText(text).options.join('\n')].filter(Boolean).join('\n\n') || null;

// Take `roleId`'s option off a posted menu: its line, its reaction and its saved role (a Dropdown menu: its dropdown option).
async function dropOption(message, messageId, menu, roleId) {
  const key = Object.keys(menu.roles).find((k) => menu.roles[k] === roleId);
  if (!key) return false;
  if (isDropdown(menu)) {
    const options = menuOptions(menu).filter(([id]) => id !== roleId);
    await message.edit({ components: dropdownRows(message.guild, menu.mode, options) });
    await saveMenuOptions(messageId, menu, options);
    return true;
  }
  const embed = EmbedBuilder.from(message.embeds[0]);
  const kept = (embed.data.description ?? '').split('\n').filter((line) => !line.includes(`<@&${roleId}>`)).join('\n');
  await message.edit({ embeds: [embed.setDescription(kept || null)] });
  const { [key]: _gone, ...roles } = menu.roles;
  await saveMenuRoles(messageId, menu, roles);
  await message.reactions.cache.get(key)?.remove().catch(() => {});
  return true;
}

// The posted menus that give `roleId`, as [messageId, menu] (for a role that is about to be deleted).
async function menusWithRole(guildId, roleId) {
  return (await listMenus(guildId)).filter(([, menu]) => Object.values(menu.roles).includes(roleId));
}

module.exports = {
  parseEmoji,
  staleKeys,
  emojiNames,
  swapEmojis,
  saveMenuRoles,
  saveMenuMode,
  saveMenuUnlock,
  fetchMenuMessage,
  splitMenuText,
  withIntro,
  dropOption,
  menusWithRole,
  MAX_OPTIONS,
  DROPDOWN_MAX,
  PICK_ID,
  isDropdown,
  embedsOf,
  dropdownRows,
  menuOptions,
  saveMenuOptions,
  SELF_PICKED,
  startDraft,
  getDraft,
  saveDraft,
  clearDraft,
  roleProblem,
  draftIsFull,
  addPair,
  removePair,
  buildEmbed,
  saveMenu,
  getMenu,
  deleteMenu,
  listMenus,
  menuReaction,
  emojiKey,
};
