// A private preview of what members will see, with buttons that edit it in a pop-up. Two kinds:
//   with `post`: something not posted yet (/giveaway start, /ticket-config panel-create). Nothing is saved until Post It.
//   without:     a saved setting (/welcome-config preview, /stream-config preview). Each edit saves at once and the preview redraws.
// The buttons of the previewed message are shown but switched off: they work once it is posted.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, ModalBuilder } = require('discord.js');
const { replyEmbed } = require('./embeds');
const { shortId } = require('./random');

const IDLE_MS = 15 * 60_000;
const POPUP_WAIT_MS = 10 * 60_000;
const row = (...components) => new ActionRowBuilder().addComponents(components);
const button = (customId, label, style) => new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style);
// A pop-up field with `value` filled in. Discord refuses an empty pre-fill, so nothing is filled in then.
const filled = (input, value) => (value ? input.setValue(String(value)) : input);
const switchedOff = (actionRow) => {
  const copy = ActionRowBuilder.from(actionRow.toJSON?.() ?? actionRow);
  for (const component of copy.components) component.setDisabled?.(true);
  return copy;
};

// The preview's own row: one button per edit, then Post It and Cancel, or Done for a saved setting.
function buildButtonRow(edits, canPost, customIdFor) {
  const editButtons = edits.map(
    (edit, editIndex) => button(customIdFor(`edit${editIndex}`), edit.label, ButtonStyle.Secondary),
  );
  const closingButtons = canPost
    ? [button(customIdFor('post'), 'Post It', ButtonStyle.Success), button(customIdFor('cancel'), 'Cancel', ButtonStyle.Danger)]
    : [button(customIdFor('done'), 'Done', ButtonStyle.Primary)];
  return row(...editButtons, ...closingButtons);
}

// Opens the pop-up for the edit button that was clicked, applies what was typed and redraws the preview.
async function openEditPopup(click, key, { edits, customIdFor, page, ownerId }) {
  const edit = edits[Number(key.slice(4))];
  const inputs = await edit.inputs();
  // the click's own id: a pop-up closed earlier keeps waiting, and must not also take this one's submit
  const modalId = customIdFor(`modal-${key}-${click.id}`);
  const modal = new ModalBuilder()
    .setCustomId(modalId)
    .setTitle(edit.title)
    .addComponents(inputs.map((input) => row(input)));
  await click.showModal(modal);

  const submission = await click
    .awaitModalSubmit({
      filter: (submit) => submit.customId === modalId && submit.user.id === ownerId,
      time: POPUP_WAIT_MS,
    })
    .catch(() => null);
  if (!submission) return; // closed the pop-up

  const typedText = (input) => submission.fields.getTextInputValue(input.data.custom_id).trim();
  const fields = Object.fromEntries(inputs.map((input) => [input.data.custom_id, typedText(input)]));
  await submission.update(await page(await edit.apply(fields)));
}

// view(): { embeds, components? } of what members see (async is fine).
// edits: [{ label, title, inputs: () => [TextInputBuilder], apply: (fields) => note }].
// fields: input id -> trimmed text. note: a line shown above the preview.
// post(click): { done: text } when posted, { retry: text } to stay on the preview.
async function preview(interaction, { view, edits = [], post }) {
  const runId = shortId();
  const customIdFor = (key) => `preview:${runId}:${key}`;
  const buttons = buildButtonRow(edits, Boolean(post), customIdFor);
  const page = async (note) => {
    const shown = await view();
    return {
      embeds: note ? [replyEmbed(note), ...shown.embeds] : shown.embeds,
      components: [...(shown.components ?? []).map(switchedOff), buttons],
      allowedMentions: { parse: [] },
    };
  };

  const response = await interaction.reply({ ...(await page()), flags: MessageFlags.Ephemeral, withResponse: true });
  const ownerId = interaction.user.id;
  const collector = response.resource.message.createMessageComponentCollector({
    filter: (click) => click.user.id === ownerId && click.customId.startsWith(`preview:${runId}:`),
    idle: IDLE_MS,
  });

  const closePreview = (click) => {
    collector.stop('finished');
    return click.update({ components: [] });
  };
  const cancelPreview = (click) => {
    collector.stop('finished');
    return click.update({ embeds: [replyEmbed('Cancelled.')], components: [] });
  };
  const postPreview = async (click) => {
    await click.deferUpdate();
    const outcome = await post(click);
    if (outcome.retry) return click.editReply(await page(outcome.retry));
    collector.stop('finished');
    return click.editReply({ embeds: [replyEmbed(outcome.done)], components: [] });
  };
  const editPreview = (click, key) => openEditPopup(click, key, { edits, customIdFor, page, ownerId });
  const actionForKey = { done: closePreview, cancel: cancelPreview, post: postPreview };

  collector.on('collect', async (click) => {
    const key = click.customId.split(':')[2];
    try {
      await (actionForKey[key] ?? editPreview)(click, key);
    } catch (error) {
      console.error('[preview] A button failed:', error);
    }
  });
  collector.on('end', (_collected, reason) => {
    if (reason !== 'finished') interaction.editReply({ components: [] }).catch(() => {});
  });
}

module.exports = { preview, filled };
