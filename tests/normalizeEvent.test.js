const { normalizeEvent } = require('../lib/quality/normalizeEvent');

describe('normalizeEvent', () => {
  test('a row with structured fields is read from them: type, instant, channel, server, approximate', () => {
    const event = normalizeEvent({
      id: '3300000000000000001',
      username: 'a name that is never used',
      online: '2026/11/29 下午6:36:11',
      action: 'leave channel (Duration: 0 小時 12 分鐘 0 秒 (approx, bot restarted))',
      event_type: 'voice_leave',
      channel_id: '2200000000000000001',
      ts_utc: '2026-11-29T10:36:11.123Z',
      payload: JSON.stringify({ guild_id: '4400000000000000001', approx: true }),
    });

    expect(event).toEqual({
      userId: '3300000000000000001',
      type: 'voice_leave',
      at: new Date('2026-11-29T10:36:11.123Z'),
      structured: true,
      channelId: '2200000000000000001',
      guildId: '4400000000000000001',
      approx: true,
      durationText: '0 小時 12 分鐘 0 秒 (approx, bot restarted)',
    });
  });

  describe('a row from before the structured fields', () => {
    const legacy = (action, online = '2026/5/9 下午6:00:00') => normalizeEvent({ id: 'u1', username: 'x', online, action });

    test.each([
      ['enter channel', 'voice_join'],
      ['leave channel', 'voice_leave'],
      ['leave channel (Duration: 1 小時 2 分鐘 3 秒)', 'voice_leave'],
      ['leave channel (Duration: N/A)', 'voice_leave'],
      ['message', 'msg_create'],
    ])('"%s" is a %s, read from the text', (action, type) => {
      expect(legacy(action).type).toBe(type);
    });

    test('its instant comes from the Taipei time text, and it knows it has no structured fields', () => {
      const event = legacy('enter channel', '2026/5/9 下午6:00:00');

      expect(event.at).toEqual(new Date('2026-05-09T10:00:00.000Z'));
      expect(event.structured).toBe(false);
      expect(event.channelId).toBeNull();
      expect(event.guildId).toBeNull();
    });

    test('the Duration written in the text is kept, so N/A can be told from no duration at all', () => {
      expect(legacy('leave channel (Duration: N/A)').durationText).toBe('N/A');
      expect(legacy('leave channel').durationText).toBeNull();
    });

    test('a reaction (its action is the emoji) and anything else that is not about voice or messages is not an event we need', () => {
      expect(legacy('👍')).toBeNull();
      expect(legacy('Message deleted')).toBeNull();
    });
  });

  test('a row that cannot be read does not stop anything: its instant is null so it can be counted', () => {
    expect(normalizeEvent({ id: 'u1', online: 'not a time', action: 'enter channel' }).at).toBeNull();
    expect(normalizeEvent({ id: 'u1', online: '', action: 'enter channel' }).at).toBeNull();

    const brokenStructured = normalizeEvent({ id: 'u1', event_type: 'voice_join', ts_utc: 'garbage', payload: '{not json' });
    expect(brokenStructured.at).toBeNull();
    expect(brokenStructured.guildId).toBeNull();
  });
});
