const { createMessageStore } = require('../history/messageStore');

/**
 * When each message was sent on Discord, from the history pulled onto this computer (#59).
 * Bots are left out: the bot never recorded their messages, so counting them would make it look as
 * if it had missed them.
 *
 * @param {string} dir  the folder the history was pulled into (`data/history/messages`)
 * @returns {Date[]|null} null when nothing was pulled
 */
function readDiscordInstants(dir) {
  const store = createMessageStore(dir);
  const channels = store.channelIds();
  if (channels.length === 0) return null;

  const instants = [];
  for (const channelId of channels) {
    for (const record of store.read(channelId)) {
      if (!record.author_is_bot) instants.push(new Date(record.ts_utc));
    }
  }
  return instants;
}

module.exports = { readDiscordInstants };
