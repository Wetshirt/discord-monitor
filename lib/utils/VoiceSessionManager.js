const { calculateDuration } = require('./timeUtils');

class VoiceSessionManager {
  constructor() {
    this.sessions = new Map();
    // Users whose current session started at a bot restart, not at their real join time
    this.approximate = new Set();
  }

  /**
   * Record when a user joins
   * @param {string} userId 
   * @param {string} joinTime 
   */
  onJoin(userId, joinTime) {
    this.sessions.set(userId, joinTime);
    this.approximate.delete(userId);
  }

  /**
   * Register a session for someone who was already in voice when the bot started.
   * The start time is the bot start, so the resulting duration is only approximate.
   * A session that is already being tracked is never overwritten.
   * @param {string} userId
   * @param {string} startTime
   * @returns {boolean} true if a session was created, false if one was already being tracked
   */
  restore(userId, startTime) {
    if (this.sessions.has(userId)) return false;
    this.sessions.set(userId, startTime);
    this.approximate.add(userId);
    return true;
  }

  /**
   * How long a running session has lasted so far. Unlike onLeave this does not end the session.
   * @param {string} userId
   * @param {string} now  current time in the same text format as getCurrentTime()
   * @returns {{duration: string, approx: boolean}|null} null if there is no session
   */
  peek(userId, now) {
    const joinTime = this.sessions.get(userId);
    if (!joinTime) return null;
    return { duration: calculateDuration(joinTime, now), approx: this.approximate.has(userId) };
  }

  /**
   * Calculate duration when a user leaves
   * @param {string} userId 
   * @param {string} leaveTime 
   * @returns {{duration: string, approx: boolean}|null} null if there is no session
   */
  onLeave(userId, leaveTime) {
    const joinTime = this.sessions.get(userId);
    if (!joinTime) return null;

    const duration = calculateDuration(joinTime, leaveTime);
    const approx = this.approximate.delete(userId);
    this.sessions.delete(userId);
    return { duration, approx };
  }
}

module.exports = VoiceSessionManager;
