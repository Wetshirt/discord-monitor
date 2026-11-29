const { calculateDuration } = require('./timeUtils');

/**
 * Where voice sessions live while the bot runs (in memory only).
 *
 * A session remembers the start twice: as the zh-TW text the durations are calculated from, and
 * as a real `Date` (plus the channel) so that, when it ends, it can be written to the sessions tab
 * with a proper UTC time.
 */
class VoiceSessionManager {
  constructor() {
    // userId -> { startTime: string, startedAt?: Date, startChannelId?: string, moves: number }
    this.sessions = new Map();
    // Users whose current session started at a bot restart, not at their real join time
    this.approximate = new Set();
  }

  /**
   * Record when a user joins
   * @param {string} userId
   * @param {string} joinTime  text, same format as getCurrentTime()
   * @param {{startedAt?: Date, channelId?: string}} [details]
   */
  onJoin(userId, joinTime, { startedAt, channelId } = {}) {
    this.sessions.set(userId, { startTime: joinTime, startedAt, startChannelId: channelId, moves: 0 });
    this.approximate.delete(userId);
  }

  /**
   * Register a session for someone who was already in voice when the bot started.
   * The start time is the bot start, so the resulting duration is only approximate.
   * A session that is already being tracked is never overwritten.
   * @param {string} userId
   * @param {string} startTime
   * @param {{startedAt?: Date, channelId?: string}} [details]
   * @returns {boolean} true if a session was created, false if one was already being tracked
   */
  restore(userId, startTime, { startedAt, channelId } = {}) {
    if (this.sessions.has(userId)) return false;
    this.sessions.set(userId, { startTime, startedAt, startChannelId: channelId, moves: 0 });
    this.approximate.add(userId);
    return true;
  }

  /**
   * Count a move to another channel. The session itself keeps running.
   * @param {string} userId
   */
  onMove(userId) {
    const session = this.sessions.get(userId);
    if (session) session.moves += 1;
  }

  /**
   * How long a running session has lasted so far. Unlike onLeave this does not end the session.
   * @param {string} userId
   * @param {string} now  current time in the same text format as getCurrentTime()
   * @returns {{duration: string, approx: boolean}|null} null if there is no session
   */
  peek(userId, now) {
    const session = this.sessions.get(userId);
    if (!session) return null;
    return { duration: calculateDuration(session.startTime, now), approx: this.approximate.has(userId) };
  }

  /**
   * End a session and say how long it lasted.
   * @param {string} userId
   * @param {string} leaveTime  text, same format as getCurrentTime()
   * @returns {{duration: string, approx: boolean, startedAt?: Date, startChannelId?: string, moves: number}|null}
   *   null if there is no session
   */
  onLeave(userId, leaveTime) {
    const session = this.sessions.get(userId);
    if (!session) return null;

    const duration = calculateDuration(session.startTime, leaveTime);
    const approx = this.approximate.delete(userId);
    this.sessions.delete(userId);
    return {
      duration,
      approx,
      startedAt: session.startedAt,
      startChannelId: session.startChannelId,
      moves: session.moves,
    };
  }
}

module.exports = VoiceSessionManager;
