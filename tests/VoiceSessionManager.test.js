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

    expect(result).toEqual({ duration: '1 小時 0 分鐘 0 秒', approx: false });
    expect(manager.onLeave(userId, '2024/5/9 下午 3:00:00')).toBeNull();
  });

  test('should return null if user leaves without join record', () => {
    const result = manager.onLeave('unknown', '2024/5/9 下午 1:00:00');
    expect(result).toBeNull();
  });

  test('should flag a restored session as approximate, once', () => {
    manager.restore('user123', '2024/5/9 下午 1:00:00');

    expect(manager.onLeave('user123', '2024/5/9 下午 1:30:00')).toEqual({
      duration: '0 小時 30 分鐘 0 秒',
      approx: true,
    });

    manager.onJoin('user123', '2024/5/9 下午 2:00:00');
    expect(manager.onLeave('user123', '2024/5/9 下午 2:10:00').approx).toBe(false);
  });

  test('should not let a restore replace a session that is already tracked', () => {
    manager.onJoin('user123', '2024/5/9 下午 1:00:00');
    manager.restore('user123', '2024/5/9 下午 1:50:00');

    expect(manager.onLeave('user123', '2024/5/9 下午 2:00:00')).toEqual({
      duration: '1 小時 0 分鐘 0 秒',
      approx: false,
    });
  });
});
