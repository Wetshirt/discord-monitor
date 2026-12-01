const { runActivityTrend } = require('../lib/analytics/runActivityTrend');

const MAIN = '4400000000000000001';
const OTHER = '4400000000000000002';
const GENERATED_AT = new Date('2026-12-02T00:00:00Z');

const row = (id, action, extra = {}) => ({ id, username: 'Some Real Name', online: '', action, event_type: '', channel_id: '', ts_utc: '', payload: '', ...extra });
const newRow = (id, type, iso, guild = MAIN, action = type) => row(id, action, { event_type: type, channel_id: 'c1', ts_utc: iso, payload: JSON.stringify({ guild_id: guild }) });
const run = (rows) => runActivityTrend(rows, { guildId: MAIN, generatedAt: GENERATED_AT });

describe('runActivityTrend', () => {
  const rows = [
    newRow('3300000000000000001', 'voice_join', '2026-11-30T10:00:00.000Z'),
    newRow('3300000000000000001', 'voice_leave', '2026-11-30T11:00:00.000Z'),
    newRow('3300000000000000002', 'msg_create', '2026-12-01T10:00:00.000Z', MAIN, 'message'),
  ];

  test('gives a complete result: the series, where the data came from and over what time', () => {
    const result = run(rows);

    expect(result.research_id).toMatch(/^activity-trend-v1-[0-9a-f]{12}$/);
    expect(result.dataset_version).toMatch(/^[0-9a-f]{12}$/);
    expect(result.period).toEqual({ from_utc: '2026-11-30T10:00:00.000Z', to_utc: '2026-12-01T10:00:00.000Z' });
    expect(result.sample_size).toEqual(expect.objectContaining({ events: 3 }));
    expect(result.result.days.map((d) => d.date)).toEqual(['2026-11-30', '2026-12-01']);
    expect(result.tier).toBe('private');
  });

  test('events of another server are not counted', () => {
    const result = run([...rows, newRow('3300000000000000009', 'voice_join', '2026-11-30T12:00:00.000Z', OTHER)]);

    expect(result.result.days.find((d) => d.date === '2026-11-30').voiceJoins).toBe(1);
    expect(result.sample_size.otherServersLeftOut).toBe(1);
  });

  test('running it again, or with the rows in another order, gives exactly the same result', () => {
    expect(JSON.stringify(run(rows))).toBe(JSON.stringify(run([...rows].reverse())));
  });

  test('it names nobody: no user name appears, and the people are told apart by ID only', () => {
    const text = JSON.stringify(run(rows));

    expect(text).not.toContain('Some Real Name');
    expect(text).toContain('3300000000000000001');
  });

  test('with no usable rows it says so instead of inventing a period', () => {
    expect(() => run([])).toThrow(/沒有可用的事件/);
  });

  describe('when a stretch of the log lost its leave events', () => {
    // 2026-05-01..: joins and leaves in step. 2026-05-10 on: the first Duration shows up, and from then on most leaves are gone
    const legacy = (id, action, online) => row(id, action, { online });
    const healthy = Array.from({ length: 10 }, (_, i) => [
      legacy('u1', 'enter channel', `2026/5/${1 + i} 下午6:00:00`), legacy('u1', 'leave channel', `2026/5/${1 + i} 下午7:00:00`),
    ]).flat();
    const lostLeaves = [
      ...healthy,
      legacy('u1', 'enter channel', '2026/5/12 下午6:00:00'), legacy('u1', 'leave channel (Duration: N/A)', '2026/5/12 下午7:00:00'),
      ...Array.from({ length: 8 }, (_, i) => legacy('u2', 'enter channel', `2026/5/${13 + i} 下午6:00:00`)), // no leave for any of these
    ];

    test('the verdict is in the quality part, and it is the numbers that say so', () => {
      const result = run(lostLeaves);
      const broken = Object.entries(result.quality.periods).filter(([, v]) => !v.leavesReliable);

      expect(broken).toHaveLength(1);
      expect(broken[0][0]).toMatch(/^2 /);
      expect(broken[0][1].reasons.join(' ')).toMatch(/離開 1 次，加入 8 次/);
    });

    test('the limits say which stretch cannot be used for anything that depends on leaving, and why', () => {
      const text = run(lostLeaves).limitations.join('\n');

      expect(text).toMatch(/離開事件不可信/);
      expect(text).toMatch(/時長類分析都不能用這段資料/);
      expect(text).toMatch(/只用加入與訊息事件/);
    });

    test('the counts of joins are still given for that stretch: joins do not depend on leaves', () => {
      const result = run(lostLeaves);

      expect(result.sample_size.voiceJoins).toBe(19);
      expect(result.result.days.some((d) => d.date === '2026-05-15' && d.voiceJoins === 1)).toBe(true);
    });
  });
});
