const { analyzeLog } = require('../lib/quality/analyzeLog');

const MAIN = '4400000000000000001';
const TEST_SERVER = '4400000000000000002';

// a row as the sheet gives it: everything is text
const row = (id, action, extra = {}) => ({
  id, username: 'never used', online: '', action, event_type: '', channel_id: '', ts_utc: '', payload: '', ...extra,
});
const newRow = (id, type, iso, guild = MAIN, action = type) => row(id, action, {
  event_type: type, channel_id: 'c1', ts_utc: iso, payload: JSON.stringify({ guild_id: guild }),
});

describe('analyzeLog', () => {
  test('rows of other servers are counted: those are the ones that got in before only one server was recorded', () => {
    const rows = [
      newRow('a', 'voice_join', '2026-11-30T10:00:00.000Z', MAIN),
      newRow('b', 'voice_join', '2026-11-30T10:01:00.000Z', TEST_SERVER),
      newRow('c', 'msg_create', '2026-11-30T10:02:00.000Z', TEST_SERVER),
      row('d', 'enter channel', { online: '2026/5/9 下午6:00:00' }), // an older row says nothing about the server
    ];

    const report = analyzeLog(rows, { guildId: MAIN });

    expect(report.otherServers).toBe(2);
    expect(report.withoutServer).toBe(1);
  });

  test('rows whose time cannot be read are counted and left out of the rest, instead of stopping the check', () => {
    const rows = [
      row('a', 'enter channel', { online: 'not a time' }),
      row('b', 'enter channel', { online: '2026/5/9 下午6:00:00' }),
    ];

    const report = analyzeLog(rows, { guildId: MAIN });

    expect(report.unreadableTime).toBe(1);
    expect(report.voice.all.joins).toBe(1);
  });

  test('rows that are neither about voice nor about messages are counted as such and nothing more', () => {
    const rows = [row('a', '👍', { online: '2026/5/9 下午6:00:00' }), row('b', 'enter channel', { online: '2026/5/9 下午6:00:00' })];

    expect(analyzeLog(rows, { guildId: MAIN })).toEqual(expect.objectContaining({ rows: 2, events: 1 }));
  });

  test('the same events are looked at as a whole, by quality period and by week', () => {
    const rows = [
      row('a', 'enter channel', { online: '2026/5/9 下午6:00:00' }),
      row('a', 'leave channel (Duration: N/A)', { online: '2026/5/20 下午6:00:00' }),
      newRow('b', 'voice_join', '2026-11-30T10:00:00.000Z'),
      newRow('b', 'voice_leave', '2026-12-01T10:00:00.000Z', MAIN, 'leave channel (Duration: 24 小時 0 分鐘 0 秒)'),
    ];

    const report = analyzeLog(rows, { guildId: MAIN });

    expect(report.voice.all).toEqual(expect.objectContaining({ joins: 2, leaves: 2, leavesNA: 1 }));
    expect(Object.keys(report.voiceByPeriod).sort()).toEqual(['1 初版（沒有時長）', '2 有時長、沒有結構化欄位', '3 結構化欄位', 'all']);
    expect(report.voiceByWeek['2026-11-30'].joins).toBe(1);
    expect(report.voiceByWeek['2026-05-04'].joins).toBe(1);
  });

  test('the sessions tab is compared with the events when its rows are given, and left alone otherwise', () => {
    const rows = [
      newRow('b', 'voice_join', '2026-11-30T10:00:00.000Z'),
      newRow('b', 'voice_leave', '2026-11-30T11:00:00.000Z'),
    ];

    expect(analyzeLog(rows, { guildId: MAIN }).sessions).toBeNull();
    expect(analyzeLog(rows, { guildId: MAIN, sessionRows: [] }).sessions).toEqual(expect.objectContaining({ fromEvents: 1, missingInTab: 1 }));
  });

  test('messages are compared with Discord month by month when its messages are given; another server is not counted as ours', () => {
    const rows = [
      newRow('a', 'msg_create', '2026-11-05T10:00:00.000Z', MAIN, 'message'),
      newRow('a', 'msg_create', '2026-11-06T10:00:00.000Z', MAIN, 'message'),
      newRow('a', 'msg_create', '2026-11-07T10:00:00.000Z', TEST_SERVER, 'message'),
      row('a', 'message', { online: '2026/10/3 下午6:00:00' }),
    ];
    const discord = [new Date('2026-10-03T10:00:00Z'), new Date('2026-11-05T10:00:00Z'), new Date('2026-11-06T10:00:00Z'), new Date('2026-11-08T10:00:00Z')];

    const report = analyzeLog(rows, { guildId: MAIN, discordInstants: discord });

    expect(report.messages).toEqual([
      { month: '2026-10', sheet: 1, discord: 1, missed: 0 },
      { month: '2026-11', sheet: 2, discord: 3, missed: 1 },
    ]);
    expect(analyzeLog(rows, { guildId: MAIN }).messages).toBeNull();
  });
});
