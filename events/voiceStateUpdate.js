const { updateRow } = require('../lib/google-sheet/googleSheet.js');
const { logEvent } = require('../lib/event-log/logEvent.js');
const { logSession } = require('../lib/event-log/logSession.js');
const { trackMember } = require('../lib/event-log/members.js');
const { getCurrentTime } = require('../lib/common/date.js');
const { buildStructuredFields } = require('../lib/event-log/structuredFields.js');

/**
 * Get a user's display name:
 * - Prefer guild nickname
 * - Fallback to global username
 * - Fallback to "Unknown" if missing
 */
function getDisplayName(member) {
  if (!member) return 'Unknown';
  return member.nickname || member.user?.username || 'Unknown';
}

module.exports = async (oldState, newState) => {
  const occurredAt = new Date();
  const now = getCurrentTime(occurredAt);
  const client = newState.client || oldState.client;
  const voiceManager = client.voiceManager;

  // User joined a voice channel
  if (newState.channelId && !oldState.channelId) {
    const member = newState.member;
    const name = getDisplayName(member);

    console.log(`[${now}] 🔊 Join: ${name}`);
    
    // Record join time
    if (voiceManager) {
      voiceManager.onJoin(member.id, now, { startedAt: occurredAt, channelId: newState.channelId });
    }

    await updateRow(member.id, name, now);
    await logEvent(member.id, name, now, 'enter channel', buildStructuredFields({
      eventType: 'voice_join',
      channelId: newState.channelId,
      guildId: newState.guild?.id,
      occurredAt,
    }));
    await trackMember(member.id, name);
    return;
  }

  // User left a voice channel
  if (oldState.channelId && !newState.channelId) {
    const member = oldState.member;
    const name = getDisplayName(member);

    console.log(`[${now}] 🔇 Leave: ${name}`);

    // Calculate duration
    let duration = 'N/A';
    let approx = false;
    let session = null;
    if (voiceManager) {
      session = voiceManager.onLeave(member.id, now);
      if (session) {
        duration = session.duration;
        approx = session.approx;
      }
      console.log(`[${now}] 🕒 Duration for ${name}: ${duration}${approx ? ' (approx)' : ''}`);
    }
    // The session started at a bot restart, not at the real join time
    const durationText = approx ? `${duration} (approx, bot restarted)` : duration;

    await updateRow(member.id, name, now);
    await logEvent(member.id, name, now, `leave channel (Duration: ${durationText})`, buildStructuredFields({
      eventType: 'voice_leave',
      channelId: oldState.channelId,
      guildId: oldState.guild?.id,
      occurredAt,
      approx,
    }));
    // A stay the bot saw from the start is also one row in the sessions tab
    if (session) {
      await logSession({
        userId: member.id,
        name,
        session,
        endedAt: occurredAt,
        endChannelId: oldState.channelId,
        endedBy: 'leave',
      });
    }
    await trackMember(member.id, name);
    return;
  }

  // User moved from one voice channel to another. The session is keyed by user, so it keeps running.
  if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
    const member = newState.member;
    const name = getDisplayName(member);

    console.log(`[${now}] ↔️ Move: ${name}`);

    if (voiceManager) voiceManager.onMove(member.id);

    await logEvent(member.id, name, now, 'move channel', buildStructuredFields({
      eventType: 'voice_move',
      channelId: newState.channelId,
      guildId: newState.guild?.id,
      occurredAt,
      payload: { from_channel_id: oldState.channelId },
    }));
    await trackMember(member.id, name);
    return;
  }

  // Another state change inside the same channel (mute, deafen, stream, camera, ...)
  console.log(`[${now}] ⏩ Voice state changed, not join/leave.`);
};
