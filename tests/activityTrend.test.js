const { activityTrend } = require('../lib/analytics/activityTrend');

const ev = (userId, type, iso, extra = {}) => ({ userId, type, at: new Date(iso), structured: true, channelId: 'c1', guildId: 'g1', approx: false, durationText: null, ...extra });
const dayOf = (result, date) => result.days.find((d) => d.date === date);

describe('activityTrend', () => {
  test('voice joins are counted per day in Taipei time, with how many different people joined that day', () => {
    const result = activityTrend([
      ev('a', 'voice_join', '2026-11-30T10:00:00Z'), // 18:00 on the 30th in Taipei
      ev('a', 'voice_join', '2026-11-30T12:00:00Z'), // the same person again the same day
      ev('b', 'voice_join', '2026-11-30T13:00:00Z'),
      ev('a', 'voice_join', '2026-11-30T16:30:00Z'), // 00:30 on 12-01 in Taipei: the next day
    ]);

    expect(dayOf(result, '2026-11-30')).toEqual(expect.objectContaining({ voiceJoins: 3, voiceMembers: 2 }));
    expect(dayOf(result, '2026-12-01')).toEqual(expect.objectContaining({ voiceJoins: 1, voiceMembers: 1 }));
  });

  test('messages are counted per day too, with how many different people wrote', () => {
    const result = activityTrend([
      ev('a', 'msg_create', '2026-11-30T10:00:00Z'),
      ev('a', 'msg_create', '2026-11-30T10:05:00Z'),
      ev('b', 'msg_create', '2026-11-30T10:06:00Z'),
      ev('a', 'voice_join', '2026-11-30T11:00:00Z'),
    ]);

    expect(dayOf(result, '2026-11-30')).toEqual({ date: '2026-11-30', voiceJoins: 1, voiceMembers: 1, messages: 3, messageAuthors: 2 });
  });

  test('a day with nothing in it is still in the series as zeros, so a quiet stretch shows as quiet', () => {
    const result = activityTrend([ev('a', 'voice_join', '2026-11-27T10:00:00Z'), ev('a', 'voice_join', '2026-11-30T10:00:00Z')]);

    expect(result.days.map((d) => d.date)).toEqual(['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30']);
    expect(dayOf(result, '2026-11-28')).toEqual({ date: '2026-11-28', voiceJoins: 0, voiceMembers: 0, messages: 0, messageAuthors: 0 });
  });

  test('no events at all is an empty series, not an error', () => {
    expect(activityTrend([])).toEqual({ days: [], members: [] });
  });

  test('each person gets the number of different days they joined voice and the number they wrote, most voice days first', () => {
    const result = activityTrend([
      ev('a', 'voice_join', '2026-11-27T10:00:00Z'), ev('a', 'voice_join', '2026-11-27T12:00:00Z'), // one day, twice
      ev('a', 'voice_join', '2026-11-28T10:00:00Z'),
      ev('b', 'voice_join', '2026-11-28T10:00:00Z'),
      ev('b', 'msg_create', '2026-11-28T10:00:00Z'), ev('b', 'msg_create', '2026-11-29T10:00:00Z'), ev('b', 'msg_create', '2026-11-29T11:00:00Z'),
      ev('c', 'msg_create', '2026-11-29T10:00:00Z'),
    ]);

    expect(result.members).toEqual([
      { userId: 'a', voiceDays: 2, messageDays: 0 },
      { userId: 'b', voiceDays: 1, messageDays: 2 },
      { userId: 'c', voiceDays: 0, messageDays: 1 },
    ]);
  });

  test('people with the same number of days come in a fixed order, so running it twice gives the same answer', () => {
    const events = [ev('z', 'voice_join', '2026-11-27T10:00:00Z'), ev('m', 'voice_join', '2026-11-27T10:00:00Z')];

    expect(activityTrend(events).members.map((m) => m.userId)).toEqual(['m', 'z']);
    expect(activityTrend([...events].reverse()).members.map((m) => m.userId)).toEqual(['m', 'z']);
  });

  test('leaves, interruptions and everything else about how long people stayed change nothing: those are not used', () => {
    const joins = [
      ev('a', 'voice_join', '2026-11-27T10:00:00Z'), ev('b', 'voice_join', '2026-11-28T10:00:00Z'),
      ev('a', 'msg_create', '2026-11-28T10:00:00Z'),
    ];
    const withLeaves = [
      ...joins,
      ev('a', 'voice_leave', '2026-11-27T11:00:00Z', { durationText: 'N/A' }),
      ev('b', 'session_interrupted', '2026-11-28T11:00:00Z'), ev('b', 'session_restored', '2026-11-28T11:01:00Z'),
      ev('b', 'voice_move', '2026-11-28T11:30:00Z'), ev('a', 'reaction_add', '2026-11-28T12:00:00Z'),
    ];

    expect(activityTrend(withLeaves)).toEqual(activityTrend(joins));
  });
});
