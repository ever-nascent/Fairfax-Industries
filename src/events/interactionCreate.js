// Every slash command, button, dropdown and pop-up arrives here first, through Discord's interactionCreate event.
// Buttons, dropdowns and pop-ups go to the first route in components/ that `matches`; slash commands go to
// client.commands by name.
// If you wonder "where does clicking X go?", find the button's customId and search components/ for it.
const { MessageFlags } = require('discord.js');
const { findComponentRoute } = require('../components');
// withQuests tells a member privately when a quest they just finished paid.
const { withQuests } = require('../utils/economy/quests');
const { runInGuild } = require('../utils/guildContext');
// permissionProblem says "my role is missing X" instead of "something went wrong".
const { permissionProblem } = require('../utils/permissions');
// whereNot knows where staff allowed each command, set with /command-channels.
const { whereNot } = require('../utils/server/commandChannels');

const ACK_AFTER_MS = 2000; // how long a handler gets to answer before it is acknowledged here

// Commands are server-only, see deploy-commands.js. The one thing that happens in a DM: the star buttons and pop-up
// of a ticket's feedback request.
function handleDirectMessage(interaction) {
  if (!interaction.customId?.startsWith('ticket_fb')) return;
  return findComponentRoute(interaction)
    ?.execute(interaction)
    .catch((error) => console.error('[tickets] Feedback failed:', error));
}

// Discord drops an interaction that hasn't been answered within 3 seconds, with error 10062 "Unknown interaction".
// Any handler that does slow work before its first reply, like saving, creating channels or a busy disk, would hit
// that. So: if nothing has answered after 2 seconds, acknowledge it here, and turn the handler's later reply/update
// into an edit of that acknowledgement.
// A reply that was meant to be public comes out private when this fires; the warning names the handler to speed up.
function acknowledgeIfSlow(interaction) {
  if (interaction.isAutocomplete()) return;
  // discord.js marks replied/deferred only once Discord has answered, so a first response still on its way at 2 s
  // looked unanswered and got acknowledged twice, with "already acknowledged". Note it the moment the handler starts
  // one instead.
  let isAnswering = false;
  for (const methodName of ['reply', 'deferReply', 'deferUpdate', 'update', 'showModal']) {
    const original = interaction[methodName]?.bind(interaction);
    if (!original) continue;
    interaction[methodName] = (...args) => {
      isAnswering = true;
      return original(...args);
    };
  }
  setTimeout(() => {
    if (isAnswering || interaction.replied || interaction.deferred) return;
    acknowledgeNow(interaction);
  }, ACK_AFTER_MS).unref();
}

// Acknowledges a slow interaction for its handler, then turns the handler's later reply or update into an edit of
// that acknowledgement, and its later defer into the acknowledgement itself.
function acknowledgeNow(interaction) {
  const cameFromMessage = interaction.isMessageComponent()
    || (interaction.isModalSubmit() && interaction.isFromMessage());
  const acknowledgement = cameFromMessage
    ? interaction.deferUpdate()
    : interaction.deferReply({ flags: MessageFlags.Ephemeral });
  console.warn(`[interaction] ${interaction.commandName ?? interaction.customId} took over ${ACK_AFTER_MS / 1000}s to answer; acknowledged it so it does not expire`);
  const editAcknowledgement = async (options) => {
    await acknowledgement;
    return interaction.editReply(typeof options === 'string' ? { content: options } : options);
  };
  interaction.reply = editAcknowledgement;
  interaction.update = editAcknowledgement;
  interaction.deferReply = interaction.deferUpdate = () => acknowledgement;
  acknowledgement.catch(
    (error) => console.error('[interaction] Could not acknowledge a slow interaction:', error.message),
  );
}

// Tells the member, privately, that their command or click failed: what the bot's role is missing when that was the
// cause, else `fallbackText`. The error itself is in the console.
async function tellFailed(interaction, error, fallbackText) {
  const content = permissionProblem(interaction, error) ?? fallbackText;
  const payload = { content, flags: MessageFlags.Ephemeral };
  try {
    await (interaction.replied || interaction.deferred ? interaction.followUp(payload) : interaction.reply(payload));
  } catch (replyError) {
    console.error('[interaction] Could not report the error:', replyError.message);
  }
}

// Runs the handler of a button, dropdown or pop-up. A failure is logged and the member is told.
async function runComponentRoute(interaction, route) {
  await withQuests(interaction, () => route.execute(interaction)).catch((error) => {
    console.error(`[${route.name}] ${route.label} failed:`, error);
    // without this Discord only shows "This interaction failed"
    return tellFailed(interaction, error, 'Something went wrong. Try that again.');
  });
}

// Autocomplete arrives as its own interaction type and must be answered
// within 3 seconds, so it's routed to the command's own `autocomplete`
// handler and never falls through to `execute`.
async function runAutocomplete(interaction, client) {
  const command = client.commands.get(interaction.commandName);
  if (!command?.autocomplete) return;
  try {
    await command.autocomplete(interaction, client);
  } catch (error) {
    console.error(`[command] Autocomplete failed for /${interaction.commandName}:`, error);
  }
}

// Runs a slash command or message menu command, unless /command-channels keeps it out of this channel. A failure is
// logged and the member is told.
async function runCommand(interaction, client) {
  const command = client.commands.get(interaction.commandName);
  if (!command) return;
  try {
    const channel = interaction.channel ?? { id: interaction.channelId };
    // /command-channels rules
    const refusal = await whereNot(interaction.guildId, interaction.commandName, channel);
    if (refusal) return await interaction.reply({ content: refusal, flags: MessageFlags.Ephemeral });
    await withQuests(interaction, () => command.execute(interaction, client));
  } catch (error) {
    console.error(`[command] Error running /${interaction.commandName}:`, error);
    await tellFailed(interaction, error, 'Something went wrong running that command.');
  }
}

// Sends a server interaction to what answers it: a component route, a command's autocomplete, or the command.
async function handleInteraction(interaction, client) {
  acknowledgeIfSlow(interaction);
  // Buttons and modals are routed through the component registry so each
  // feature owns its own handlers.
  const route = findComponentRoute(interaction);
  if (route) return runComponentRoute(interaction, route);
  if (interaction.isAutocomplete()) return runAutocomplete(interaction, client);
  if (!interaction.isChatInputCommand() && !interaction.isMessageContextMenuCommand()) return;
  return runCommand(interaction, client);
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.guildId) return handleDirectMessage(interaction);
    // player data is per server: everything below runs for this interaction's server
    return runInGuild(interaction.guildId, () => handleInteraction(interaction, client));
  },
};
