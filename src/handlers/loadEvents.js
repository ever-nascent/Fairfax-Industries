// Reads every file in src/events/ and hooks it up: `name` is the Discord event, `once` runs it a
// single time, `execute` is the handler. A file may export an array of events.
// A handler that throws is logged with its event name and never crashes the bot.
const fs = require('node:fs');
const path = require('node:path');

const EVENTS_DIR = path.join(__dirname, '..', 'events');

// The listener for one event: it runs the event's handler with `client` as the last argument.
// One failing handler is logged with its event's name and never reaches the others.
const toSafeListener = (event, client) => async (...eventArguments) => {
  try {
    await event.execute(...eventArguments, client);
  } catch (error) {
    console.error(`[event] ${event.name} handler failed:`, error);
  }
};

// Hooks every event in src/events up to `client`.
// Each handler also gets `client` as its last argument.
function loadEvents(client) {
  // Every feature owns its own startup clientReady handler, so there can be more than Node's default
  // 10 listeners on purpose. Work that needs no Discord runs in index.js instead.
  client.setMaxListeners(30);
  // A file exports one event, or an array of them. auditLog.js listens to many.
  const events = fs.readdirSync(EVENTS_DIR)
    .filter((fileName) => fileName.endsWith('.js'))
    .flatMap((fileName) => require(path.join(EVENTS_DIR, fileName)));
  for (const event of events) {
    const listener = toSafeListener(event, client);
    if (event.once) {
      client.once(event.name, listener);
    } else {
      client.on(event.name, listener);
    }
  }
}

module.exports = { loadEvents };
