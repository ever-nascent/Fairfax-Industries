// Reads every file in src/commands/<category>/ and puts it in client.commands by its name.
// A new command is just a new file there: no list to update.
const fs = require('node:fs');
const path = require('node:path');

const COMMANDS_DIR = path.join(__dirname, '..', 'commands');

// Returns a Map of command name to command module, from every .js file one folder down in
// src/commands. A file without `data` or `execute` is skipped with a warning.
function loadCommands() {
  const commands = new Map();

  for (const category of fs.readdirSync(COMMANDS_DIR)) {
    const categoryPath = path.join(COMMANDS_DIR, category);
    if (!fs.statSync(categoryPath).isDirectory()) continue;

    const fileNames = fs.readdirSync(categoryPath).filter((fileName) => fileName.endsWith('.js'));
    for (const fileName of fileNames) {
      const command = require(path.join(categoryPath, fileName));
      if (!command?.data || !command?.execute) {
        console.warn(`[commands] Skipping ${fileName}: missing "data" or "execute"`);
        continue;
      }
      commands.set(command.data.name, command);
    }
  }

  return commands;
}

module.exports = { loadCommands };
