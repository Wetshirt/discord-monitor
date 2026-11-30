const { getCurrentTime } = require('../common/date.js');
const { monitoredGuilds } = require('../common/monitoredGuild.js');
const { logEvent } = require('../event-log/logEvent.js');
const { trackMember } = require('../event-log/members.js');
const { buildStructuredFields } = require('../event-log/structuredFields.js');

/**
 * After a (re)start the in-memory sessions are empty, so people already sitting in a voice
 * channel would have no session and always leave with "Duration: N/A".
 * Register a session for each of them, starting at the bot start time, and write a
 * `session_restored` row for each so that "who is where" can still be worked out from the events:
 * otherwise their latest event would be the `session_interrupted` from before the restart.
 *
 * The sessions are registered first, synchronously; only then are the rows written, so a slow
 * Sheet cannot make someone who leaves in the meantime go unnoticed.
 *
 * @param {object} client  discord.js client with a `voiceManager`
 * @param {Date} [startedAt]  bot start time
 */
async function restoreVoiceSessions(client, startedAt = new Date()) {
  const startTime = getCurrentTime(startedAt);
  const writes = [];

  for (const guild of monitoredGuilds(client)) {
    for (const voiceState of guild.voiceStates.cache.values()) {
      if (!voiceState.channelId) continue;
      if (!client.voiceManager.restore(voiceState.id, startTime, { startedAt, channelId: voiceState.channelId })) continue;

      const member = voiceState.member;
      const name = member?.nickname || member?.user?.username || 'Unknown';
      writes.push(logEvent(voiceState.id, name, startTime, 'session restored: bot restarted', buildStructuredFields({
        eventType: 'session_restored',
        channelId: voiceState.channelId,
        guildId: guild.id,
        occurredAt: startedAt,
      })));
      writes.push(trackMember(voiceState.id, name));
    }
  }

  await Promise.all(writes);
}

module.exports = restoreVoiceSessions;
