// The /help message: the page shown, its dropdowns and its buttons.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const { replyEmbed } = require('../embeds');
const { emojiNamed } = require('../guild');
const { CATEGORY_ID, GROUP_ID, PAGE_ID, TURN_ID, usageFields } = require('./format');
const { book } = require('./book');

// ---- the message ----
const POOL = ['haze', 'abrams', 'mina', 'celeste', 'paige', 'apollo', 'billy', 'calico', 'the_doorman', 'drifter', 'dynamo', 'graves', 'grey_talon', 'holliday', 'infernus', 'ivy', 'kelvin', 'lady_geist', 'lash', 'mcginnis', 'mirage', 'mo_krill', 'paradox', 'pocket', 'rem', 'seven', 'shiv', 'silver', 'sinclair', 'venator', 'victor', 'vindicta', 'viscous', 'vyper', 'warden', 'wraith', 'yamato', 'baba', 'rat_king', 'solomon', 'deadman_danny', 'nurse_harrow', 'violet'];
function emojiOf(ctx, name) {
  const e = name && emojiNamed(ctx.guild, name);
  return e ? { id: e.id, name: e.name } : undefined;
}
// The help message for `userId` at category `key`, page `index` (clamped), and on a page with `groups`, group
// `g`. Returns { embeds, components }.
function helpView(ctx, userId, key = 'start', index = 0, g = 0) {
  const categories = book(ctx);
  const cat = categories.find((c) => c.key === key) ?? categories[0];
  const i = Math.max(0, Math.min(cat.pages.length - 1, Number(index) || 0));
  const page = cat.pages[i];
  // `subs`: a page that lists only part of its command
  const group = page.groups ? page.groups[Math.max(0, Math.min(page.groups.length - 1, Number(g) || 0))] : page.subs ? { subs: page.subs } : null;
  const embed = replyEmbed(page.text).setTitle(page.title).setFooter({ text: `${cat.label}  |  Page ${i + 1} of ${cat.pages.length}` });
  const command = page.command && ctx.commands.get(page.command);
  if (command) embed.addFields(usageFields(command, ctx, group));

  const cats = new StringSelectMenuBuilder().setCustomId(`${CATEGORY_ID}:${userId}`).setPlaceholder('Pick A Category').addOptions(
    categories.map((c) => ({ label: c.label, value: c.key, description: c.about, emoji: emojiOf(ctx, c.emoji), default: c.key === cat.key })),
  );
  const pages = new StringSelectMenuBuilder().setCustomId(`${PAGE_ID}:${userId}:${cat.key}`).setPlaceholder('Pick A Page').addOptions(
    // Every page gets a coloured hero emoji (never a plain white one); a page's own `emoji` wins, else one is
    // dealt in order from POOL.
    cat.pages.map((p, n) => ({ label: p.title.slice(0, 100), value: String(n), default: n === i, emoji: emojiOf(ctx, p.emoji ?? POOL[(n + categories.indexOf(cat) * 5) % POOL.length]) })),
  );
  const turn = (to, tag, label, style) => new ButtonBuilder().setCustomId(`${TURN_ID}:${userId}:${cat.key}:${to}:${tag}`).setLabel(label).setStyle(style);
  const nav = new ActionRowBuilder().addComponents(
    turn(i - 1, 'b', 'Back', ButtonStyle.Secondary).setDisabled(i === 0),
    turn(i + 1, 'n', 'Next', ButtonStyle.Primary).setDisabled(i === cat.pages.length - 1),
  );
  const rows = [new ActionRowBuilder().addComponents(cats), new ActionRowBuilder().addComponents(pages)];
  if (page.groups) {
    rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`${GROUP_ID}:${userId}:${cat.key}:${i}`).setPlaceholder('Pick a Section').addOptions(
      page.groups.map((x, n) => ({ label: x.label, value: String(n), description: x.subs.join(', ').slice(0, 100), default: x === group })),
    )));
  }
  return { embeds: [embed], components: [...rows, nav] };
}

module.exports = { helpView };
