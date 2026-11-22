// Registers the bot's slash commands with Discord. The bot does this itself on startup, only when
// a command changed, so `npm start` is all a host needs; `npm run deploy` does it by hand.
// Every command is registered for every server the bot is in, and only works inside a server, not
// in DMs. A command whose file sets `homeOnly: true` is built for the Fairfax server alone, like
// stream alerts, the audit log and Hideouts: it is registered in Fairfax only, so other servers
// never see it.
// A host may set the variables itself and have no .env file.
try { process.loadEnvFile(); } catch {}
const crypto = require('node:crypto');
const { REST, Routes, InteractionContextType, ApplicationIntegrationType } = require('discord.js');
const { loadCommands } = require('./handlers/loadCommands');
const { GUILD_ID } = require('./config');

// The body Discord registers for one command: it works only inside a server, as a server install.
const toRegisteredBody = (command) => ({
  ...command.data.toJSON(),
  contexts: [InteractionContextType.Guild],
  integration_types: [ApplicationIntegrationType.GuildInstall],
});

// The registered commands' names as /name, joined with commas, for the log.
const listSlashNames = (registeredCommands) => registeredCommands
  .map((command) => '/' + command.name)
  .join(', ');

// Splits `commands`, the Map of loaded commands, into the bodies that go to every server and the
// ones that go to Fairfax only.
function commandBodies(commands) {
  const loadedCommands = [...commands.values()];
  return {
    everywhere: loadedCommands.filter((command) => !command.homeOnly).map(toRegisteredBody),
    home: loadedCommands.filter((command) => command.homeOnly).map(toRegisteredBody),
  };
}

// Registers `commands` and returns the global list Discord sent back. With `store`, skips the
// request and returns null when they're the same as last time, and saves the new hash after
// registering.
async function deployCommands(commands, rest, store) {
  const { everywhere, home } = commandBodies(commands);
  const commandsHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ everywhere, home }))
    .digest('hex');
  if (store && (await store.get('hash')) === commandsHash) return null;
  const application = await rest.get(Routes.currentApplication()); // no need to store the client ID
  const globalCommands = await rest.put(
    Routes.applicationCommands(application.id),
    { body: everywhere },
  );
  // Fairfax's own list replaces what was there. Before Oct 30 it held every command, which would
  // show twice next to the global ones.
  const homeCommands = await rest.put(
    Routes.applicationGuildCommands(application.id, GUILD_ID),
    { body: home },
  );
  await store?.set('hash', commandsHash);
  console.log(`[deploy] Registered ${globalCommands.length} command(s) everywhere: ${listSlashNames(globalCommands)}; ${homeCommands.length} in Fairfax only: ${listSlashNames(homeCommands)}`);
  return globalCommands;
}

if (require.main === module) {
  const commands = loadCommands();
  const rest = new REST().setToken(process.env.DISCORD_TOKEN);
  deployCommands(commands, rest).catch((error) => {
    console.error('[deploy] Failed to deploy commands:', error);
    process.exit(1);
  });
}

module.exports = { deployCommands, commandBodies };
