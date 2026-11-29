/**
 * After a (re)start the in-memory sessions are empty, so people already sitting in a voice
 * channel would have no session and always leave with "Duration: N/A".
 * Register a session for each of them, starting at the bot start time.
 *
 * @param {object} client  discord.js client with a `voiceManager`
 * @param {string} startTime  bot start time in the same text format as getCurrentTime()
 */
function restoreVoiceSessions(client, startTime) {
  for (const guild of client.guilds.cache.values()) {
    for (const voiceState of guild.voiceStates.cache.values()) {
      if (voiceState.channelId) {
        client.voiceManager.restore(voiceState.id, startTime);
      }
    }
  }
}

module.exports = restoreVoiceSessions;
