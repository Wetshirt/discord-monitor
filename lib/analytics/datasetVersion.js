const crypto = require('crypto');

/**
 * A short name for exactly the data an analysis was run on: the same events give the same name, and
 * any event added, removed or moved gives another. A result can then say which data it came from,
 * and two results can be told apart from the data alone.
 *
 * It is a hash, so it says nothing about who is in the data.
 *
 * @param {object[]} events  from normalizeEvent
 * @returns {string} 12 hexadecimal characters
 */
function datasetVersion(events) {
  const lines = events
    .map((e) => `${e.type}|${e.userId}|${e.at ? e.at.toISOString() : ''}|${e.channelId ?? ''}|${e.guildId ?? ''}`)
    .sort();
  return crypto.createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 12);
}

module.exports = { datasetVersion };
