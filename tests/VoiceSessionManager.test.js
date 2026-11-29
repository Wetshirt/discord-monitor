const VoiceSessionManager = require('../lib/utils/VoiceSessionManager');

describe('VoiceSessionManager', () => {
  let manager;

  beforeEach(() => {
    manager = new VoiceSessionManager();
  });

  test('should track a session from join so that leaving yields a duration', () => {
    manager.onJoin('user123', '2024/5/9 下午 1:00:00');

    expect(manager.onLeave('user123', '2024/5/9 下午 1:05:00')).not.toBeNull();
  });

  test('should return an exact duration and clear the session on leave', () => {
    const userId = 'user123';

    manager.onJoin(userId, '2024/5/9 下午 1:00:00');
    const result = manager.onLeave(userId, '2024/5/9 下午 2:00:00');

    expect(result).toMatchObject({ duration: '1 小時 0 分鐘 0 秒', approx: false });
    expect(manager.onLeave(userId, '2024/5/9 下午 3:00:00')).toBeNull();
  });

  test('should return null if user leaves without join record', () => {
    const result = manager.onLeave('unknown', '2024/5/9 下午 1:00:00');
    expect(result).toBeNull();
  });

  test('should flag a restored session as approximate, once', () => {
    manager.restore('user123', '2024/5/9 下午 1:00:00');

    expect(manager.onLeave('user123', '2024/5/9 下午 1:30:00')).toMatchObject({
      duration: '0 小時 30 分鐘 0 秒',
      approx: true,
    });

    manager.onJoin('user123', '2024/5/9 下午 2:00:00');
    expect(manager.onLeave('user123', '2024/5/9 下午 2:10:00').approx).toBe(false);
  });

  test('should not let a restore replace a session that is already tracked', () => {
    manager.onJoin('user123', '2024/5/9 下午 1:00:00');
    manager.restore('user123', '2024/5/9 下午 1:50:00');

    expect(manager.onLeave('user123', '2024/5/9 下午 2:00:00')).toMatchObject({
      duration: '1 小時 0 分鐘 0 秒',
      approx: false,
    });
  });

  test('peek shows how long a session has lasted without ending it', () => {
    manager.onJoin('user123', '2024/5/9 下午 1:00:00');

    expect(manager.peek('user123', '2024/5/9 下午 1:20:00')).toEqual({ duration: '0 小時 20 分鐘 0 秒', approx: false });
    expect(manager.peek('user123', '2024/5/9 下午 1:30:00').duration).toBe('0 小時 30 分鐘 0 秒');
    // the session is still running, so leaving later still counts the whole stay
    expect(manager.onLeave('user123', '2024/5/9 下午 2:00:00')).toMatchObject({ duration: '1 小時 0 分鐘 0 秒', approx: false });
  });

  test('peek returns null when there is no session, and flags a restored one as approximate', () => {
    expect(manager.peek('unknown', '2024/5/9 下午 1:00:00')).toBeNull();

    manager.restore('user123', '2024/5/9 下午 1:00:00');
    expect(manager.peek('user123', '2024/5/9 下午 1:10:00').approx).toBe(true);
  });

  test('hands back where and when a session started, and how often the person moved, when it ends', () => {
    const startedAt = new Date('2024-05-09T05:00:00.000Z');
    manager.onJoin('user123', '2024/5/9 下午 1:00:00', { startedAt, channelId: 'channel-A' });
    manager.onMove('user123');
    manager.onMove('user123');

    expect(manager.onLeave('user123', '2024/5/9 下午 2:00:00')).toEqual({
      duration: '1 小時 0 分鐘 0 秒',
      approx: false,
      startedAt,
      startChannelId: 'channel-A',
      moves: 2,
    });
  });

  test('the same details come back for a restored session, which is flagged approximate', () => {
    const startedAt = new Date('2024-05-09T05:00:00.000Z');
    manager.restore('user123', '2024/5/9 下午 1:00:00', { startedAt, channelId: 'channel-B' });

    expect(manager.onLeave('user123', '2024/5/9 下午 1:30:00')).toMatchObject({
      approx: true,
      startedAt,
      startChannelId: 'channel-B',
      moves: 0,
    });
  });

  test('a move for someone who has no session is ignored', () => {
    expect(() => manager.onMove('nobody')).not.toThrow();
    expect(manager.onLeave('nobody', '2024/5/9 下午 1:00:00')).toBeNull();
  });
});
