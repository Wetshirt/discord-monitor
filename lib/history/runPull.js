const fs = require('fs');
const path = require('path');
const { monitoredGuildId } = require('../common/monitoredGuild');
const { createMessageStore } = require('./messageStore');
const { pullHistory } = require('./pullHistory');

/** One ID per line; blank lines and lines starting with # are ignored. A missing file means nobody. */
function readExcludeList(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

/**
 * Pull the history of the chosen server (MONITOR_GUILD_ID) onto this computer.
 *
 * @param {object} options
 * @param {{get: Function}} options.rest  discord.js `REST`
 * @param {string} options.dataDir  a folder that is in .gitignore; holds `messages/` and `exclude-ids.txt`
 * @param {boolean} [options.apply]  without it, only count
 */
async function runPull({ rest, dataDir, apply = false }) {
  const guildId = monitoredGuildId();
  if (!guildId) {
    throw new Error('MONITOR_GUILD_ID is not set: refusing to pull, so that no other server is read by mistake.');
  }

  const store = createMessageStore(path.join(dataDir, 'messages'));
  const exclude = readExcludeList(path.join(dataDir, 'exclude-ids.txt'));

  const summary = await pullHistory({ rest, guildId, store, apply, exclude });

  // somebody who asked to be left out later also loses what was kept before
  summary.purged = apply ? exclude.reduce((sum, id) => sum + store.removeAuthor(id), 0) : 0;
  return summary;
}

module.exports = { runPull, readExcludeList };
