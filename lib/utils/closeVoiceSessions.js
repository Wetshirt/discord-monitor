const { logEvent } = require('../event-log/logEvent.js');
const { logSession } = require('../event-log/logSession.js');
const { buildStructuredFields } = require('../event-log/structuredFields.js');
const { getCurrentTime } = require('../common/date.js');
const { monitoredGuilds } = require('../common/monitoredGuild.js');

/**
 * Before the bot goes down, end every running voice session and leave a trace of it.
 * Sessions only live in memory, so without this the time people already spent in voice
 * would simply vanish with the process.
 *
 * Rows are written in parallel: every write first loads the whole sheet, so writing them one
 * after another would not fit in the short grace period Docker gives us on stop.
 *
 * @param {object} client  discord.js client with a `voiceManager`
 * @param {Date} occurredAt  the shutdown instant
 */
async function closeVoiceSessions(client, occurredAt) {
  const now = getCurrentTime(occurredAt);
  const writes = [];

  for (const guild of monitoredGuilds(client)) {
    for (const voiceState of guild.voiceStates.cache.values()) {
      if (!voiceState.channelId) continue;

      const session = client.voiceManager.onLeave(voiceState.id, now);
      if (!session) continue;

      const { duration, approx } = session;
      const durationText = approx ? `${duration} (approx, bot restarted)` : duration;
      const member = voiceState.member;
      const name = member?.nickname || member?.user?.username || 'Unknown';

      writes.push(logEvent(voiceState.id, name, now, `session interrupted: bot shutdown (Duration: ${durationText})`, buildStructuredFields({
        eventType: 'session_interrupted',
        channelId: voiceState.channelId,
        guildId: guild.id,
        occurredAt,
        payload: { reason: 'bot_shutdown' },
        approx,
      })));
      writes.push(logSession({
        userId: voiceState.id,
        name,
        session,
        endedAt: occurredAt,
        endChannelId: voiceState.channelId,
        endedBy: 'bot_shutdown',
      }));
    }
  }

  await Promise.all(writes);
}

module.exports = closeVoiceSessions;
