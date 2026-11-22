// The entry point: `npm start` / Start Bot.bat runs this file. In order: back up the souls files,
// run the one-time economy migrations, load every command from src/commands and every event from
// src/events, register the slash commands with Discord, then log in.
// Nothing feature-specific lives here. To add a feature, add a command, event or component file
// and it is picked up on its own.
// Loads .env first. A missing file is fine: the DISCORD_TOKEN check below says so.
try { process.loadEnvFile(); } catch {}
const net = require('node:net');
const { Client, GatewayIntentBits, Partials, REST } = require('discord.js');
const { loadCommands } = require('./handlers/loadCommands');
const { loadEvents } = require('./handlers/loadEvents');
const { getStore } = require('./storage');
const { deployCommands } = require('./deploy-commands');
const { backupToday } = require('./utils/economy/backup');
const { migrate, moveToHeroes } = require('./utils/economy/economy');
const { migratePerServer } = require('./utils/economy/perServer');
const { runInGuild } = require('./utils/guildContext');
const { syncAppEmojis } = require('./utils/appEmojis');
const { GUILD_ID } = require('./config');

const BACKUP_INTERVAL_MS = 60 * 60 * 1000;

// One bot at a time. Two copies both answer every click, so one always fails with
// "Unknown interaction", and both write data/, each over the other's changes, so souls get lost.
// This port is the lock: the system frees it when the process ends, even on a crash.
const LOCK_PORT = 47613;

// Resolves once this process holds the lock port, or when it can't tell. Exits the process when
// another copy of the bot already holds it.
function claimSingleInstance() {
  return new Promise((resolve) => {
    const lock = net.createServer();
    lock.once('error', (error) => {
      if (error.code !== 'EADDRINUSE') return resolve(); // can't tell: start anyway
      console.error('[fatal] The bot is already running in another window. Close that one first (or use it).');
      process.exit(1);
    });
    lock.listen(LOCK_PORT, '127.0.0.1', () => { lock.unref(); resolve(); });
  });
}

// Saves today's backup through utils/economy/backup.js and logs the folder it made.
// A failure is logged, never thrown.
function saveTodaysBackup() {
  try {
    const backupFolder = backupToday();
    if (backupFolder) console.log(`[backup] Saved ${backupFolder}`);
  } catch (error) {
    console.error('[backup] Failed:', error.message);
  }
}

// Member data is saved per server, and utils/economy/perServer.js moves what was saved before.
// If that move fails the process exits: the bot would see every member as new.
// Then the souls scale migration from utils/economy/economy.js, which does nothing unless SCALE
// was raised, and the one-time move of farm souls to heroes. Their failures are logged and the bot
// starts.
async function runDataMigrations() {
  await migratePerServer().catch((error) => {
    console.error(
      '[per-server] Migration failed, not starting (nothing was lost, see data/pre-per-server-backup):',
      error,
    );
    process.exit(1);
  });
  await migrate().catch((error) => console.error('[economy] Migration failed:', error));
  // Runs once. Since Oct 11 farm souls are each hero's own, and Fairfax was the only server then.
  await runInGuild(GUILD_ID, () => moveToHeroes())
    .catch((error) => console.error('[economy] Moving souls to heroes failed:', error));
}

// A new Discord client with the mentions, intents and partials the features need.
// It isn't logged in yet.
function createClient() {
  return new Client({
    // Never @everyone or @here, from anything: a message only pings members and roles.
    // Owner's rule, Nov 18.
    allowedMentions: { parse: ['users', 'roles'] },
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers, // needed to give/remove roles
      // emojis added while the bot runs, since they are looked up by name
      GatewayIntentBits.GuildExpressions,
      GatewayIntentBits.GuildMessageReactions, // needed to see reactions
      GatewayIntentBits.GuildVoiceStates, // needed to see who is in LFG lobbies / voice XP
      GatewayIntentBits.GuildMessages, // chat XP, audit log
      // Audit log: message text, Discord's own audit log entries, invite uses, AutoMod actions,
      // poll votes.
      // Message text is privileged and switched on in the Developer Portal.
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildInvites,
      GatewayIntentBits.AutoModerationExecution,
      GatewayIntentBits.GuildMessagePolls,
    ],
    // Partials let the bot react to reactions on messages posted before it started.
    partials: [
      Partials.Message,
      Partials.Channel,
      Partials.Reaction,
      Partials.User,
      Partials.GuildMember,
    ],
  });
}

// Logs the client's own errors, warnings and dropped connections instead of letting them crash
// the bot.
function logClientProblems(client) {
  client.on(
    'error',
    (error) => console.error('[client] Unhandled error from an event handler:', error),
  );
  client.on('shardError', (error) => console.error('[client] Connection error:', error.message));
  client.on('warn', (warning) => console.warn('[client] Warning:', warning));
  client.on('shardDisconnect', (closeEvent, shardId) => console.warn(
    `[client] Shard ${shardId} disconnected (code ${closeEvent.code}); discord.js will reconnect`,
  ));
}

// Registers the slash commands with Discord, only when one changed.
// A failure is logged, never thrown: the old ones keep working.
function registerSlashCommands(client) {
  return deployCommands(
    client.commands,
    new REST().setToken(process.env.DISCORD_TOKEN),
    getStore('commands'),
  ).catch((error) => console.error(
    '[deploy] Could not register slash commands (run `npm run deploy` later):',
    error.message,
  ));
}

// Logs the signal, logs out of Discord, then exits.
async function shutDown(client, signal) {
  console.log(`[shutdown] Received ${signal}`);
  await client.destroy();
  process.exit(0);
}

// Starts the bot: checks the token, claims the single-instance lock, backs up and migrates the saved
// data, loads the commands and events, then logs in. Exits the process when the token is missing.
async function main() {
  if (!process.env.DISCORD_TOKEN) {
    console.error('[fatal] DISCORD_TOKEN is not set. Run setup.py once so it saves your token to .env.');
    process.exit(1);
  }
  await claimSingleInstance();

  // Data work that needs no Discord runs before the bot logs in, so nothing can touch souls
  // half-way through. Today's backup comes first, then hourly in case the bot runs past midnight
  // UTC.
  saveTodaysBackup();
  setInterval(saveTodaysBackup, BACKUP_INTERVAL_MS).unref();
  await runDataMigrations();

  const client = createClient();
  client.commands = loadCommands();
  logClientProblems(client);
  loadEvents(client);
  // Slash commands are registered here, so a host only needs `npm start`.
  client.once('clientReady', () => registerSlashCommands(client));

  // The bot's own emojis from assets/emojis sync before logging in, so every startup lookup finds
  // them. Not fatal: the server's emojis stand in.
  await syncAppEmojis()
    .catch((error) => console.error('[emojis] App emoji sync failed:', error.message));
  await client.login(process.env.DISCORD_TOKEN);

  process.on('SIGINT', () => shutDown(client, 'SIGINT'));
  process.on('SIGTERM', () => shutDown(client, 'SIGTERM'));
}

process.on(
  'unhandledRejection',
  (error) => console.error('[fatal] Unhandled promise rejection:', error),
);
// Everything is saved to files as it happens, so a stray error in a timer or callback is logged
// and the bot keeps running.
process.on('uncaughtException', (error) => console.error('[fatal] Uncaught exception:', error));

main().catch((error) => {
  console.error('[fatal] Failed to start bot:', error);
  process.exit(1);
});
