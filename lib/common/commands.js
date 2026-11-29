const fs = require('fs');
const path = require('path');

/**
 * Load every slash command module from a directory.
 * A file counts as a command when it has a name and an execute function.
 * @param {string} dir
 * @returns {Array<{name: string, description: string, options?: object[], execute: Function}>}
 */
function loadCommands(dir) {
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.js'))
    .map((file) => require(path.resolve(dir, file)))
    .filter((command) => 'name' in command && 'execute' in command);
}

/**
 * The plain data Discord needs to register the commands (no code).
 * Built from the same modules that run the commands, so the two can never drift apart.
 * @param {Array} commands
 */
function toApiDefinitions(commands) {
  return commands.map(({ name, description, options }) => ({
    name,
    description,
    ...(options ? { options } : {}),
  }));
}

module.exports = { loadCommands, toApiDefinitions };
