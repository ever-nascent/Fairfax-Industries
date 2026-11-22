// /urn's Use Rejuv / Start Over buttons. Button / dropdown / pop-up routes: each route has `matches`, which says
// whether a click is its own, usually by the customId prefix, and `execute`.
// components/index.js lists every route file.
const { MessageFlags } = require('discord.js');
const { claimUrn } = require('../utils/economy/xp');
const { track } = require('../utils/economy/quests');
const { REJUV_ID, claimedMessage } = require('../commands/xp/urn');

// /urn's Use Rejuv / Start Over buttons: only the member whose streak it is can pick, then the urn is claimed.
async function claimUrnWithPick(interaction) {
  const [, userId, choice] = interaction.customId.split(':');
  if (userId !== interaction.user.id) {
    return interaction.reply({ content: "That's not your Urn. Claim yours with `/urn`.", flags: MessageFlags.Ephemeral });
  }
  const urnClaim = await claimUrn(userId, new Date(), { rejuv: choice === 'use' });
  if (!urnClaim.claimed) return interaction.update({ components: [] }); // already claimed by a double click
  await track(userId, 'urn'); // quests
  return interaction.update({ ...claimedMessage(interaction.member, urnClaim), attachments: [] });
}

module.exports = [
  {
    name: 'urn',
    label: 'Rejuv button',
    matches: (interaction) => interaction.isButton() && interaction.customId.startsWith(`${REJUV_ID}:`),
    execute: claimUrnWithPick,
  },
];
