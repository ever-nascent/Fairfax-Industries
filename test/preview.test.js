// utils/preview.js: the private preview with Edit, Post It and Cancel that /giveaway start, /ticket-config panel-create,
// /welcome-config preview and /stream-config preview share. Run: node --test
const test = require('./group')(__filename);
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { preview } = require('../src/utils/preview');

test('edits redraw it, a refused edit or a failed post says why and stays, Post It finishes', async () => {
  const shown = [];
  const collector = new EventEmitter();
  collector.stop = (reason) => collector.emit('end', null, reason);
  const interaction = {
    user: { id: 'u' },
    reply: async (p) => { shown.push(p); return { resource: { message: { createMessageComponentCollector: () => collector } } }; },
    editReply: async (p) => shown.push(p),
  };
  const draft = { prize: 'A Key' };
  let tries = 0;
  await preview(interaction, {
    view: () => ({ embeds: [new EmbedBuilder().setTitle(draft.prize)], components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('enter').setLabel('Enter').setStyle(ButtonStyle.Success))] }),
    edits: [{
      label: 'Edit Giveaway', title: 'Giveaway',
      inputs: () => [new TextInputBuilder().setCustomId('prize').setLabel('Prize').setStyle(TextInputStyle.Short)],
      apply: (f) => (f.prize === 'nope' ? 'Not that one.' : void Object.assign(draft, f)),
    }],
    post: async () => (++tries === 1 ? { retry: 'I can\'t post there.' } : { done: 'Posted.' }),
  });

  const rows = shown[0].components.map((r) => r.toJSON());
  assert.strictEqual(rows[0].components[0].disabled, true, "the giveaway's own button is shown but off");
  assert.deepStrictEqual(rows[1].components.map((c) => c.label), ['Edit Giveaway', 'Post It', 'Cancel']);
  const run = rows[1].components[0].custom_id.split(':')[1];
  const handle = collector.listeners('collect')[0];
  const click = (key, typed) => ({
    customId: `preview:${run}:${key}`, user: { id: 'u' },
    update: async (p) => shown.push(p), deferUpdate: async () => {}, editReply: async (p) => shown.push(p), showModal: async () => {},
    awaitModalSubmit: async () => ({ fields: { getTextInputValue: () => typed }, update: async (p) => shown.push(p) }),
  });

  await handle(click('edit0', '  Two Keys '));
  assert.strictEqual(shown.at(-1).embeds[0].data.title, 'Two Keys');
  await handle(click('edit0', 'nope'));
  assert.strictEqual(shown.at(-1).embeds[0].data.description, 'Not that one.');
  assert.strictEqual(shown.at(-1).embeds[1].data.title, 'Two Keys', 'a refused edit changes nothing');
  await handle(click('post'));
  assert.ok(shown.at(-1).embeds[0].data.description.includes("can't post") && shown.at(-1).components.length === 2, 'still on the preview');
  await handle(click('post'));
  assert.deepStrictEqual([shown.at(-1).embeds[0].data.description, shown.at(-1).components], ['Posted.', []]);
});
