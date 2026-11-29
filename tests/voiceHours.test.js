const { periodRange, summarize, formatHours, formatReport } = require('../lib/utils/voiceHours');

// 2026-11-29 is a Sunday; the week of 2026-11-23 (Monday) to 2026-11-29 (Sunday)
const SUNDAY_EVENING = new Date('2026-11-29T10:00:00.000Z'); // 18:00 in Taipei

describe('periodRange', () => {
  test('this week runs from Monday to Sunday, in Taipei dates', () => {
    expect(periodRange('this_week', SUNDAY_EVENING)).toEqual({ from: '2026-11-23', to: '2026-11-29', label: '本週' });
  });

  test('a new week starts at midnight in Taipei, not at midnight UTC', () => {
    // 00:30 on Monday 30 November in Taipei is still Sunday 29 November in UTC
    const justAfterMidnight = new Date('2026-11-29T16:30:00.000Z');

    expect(periodRange('this_week', justAfterMidnight)).toMatchObject({ from: '2026-11-30', to: '2026-12-06' });
    // and one minute before that, it is still the old week
    expect(periodRange('this_week', new Date('2026-11-29T15:59:00.000Z'))).toMatchObject({ from: '2026-11-23', to: '2026-11-29' });
  });

  test('last week is the whole week before this one', () => {
    expect(periodRange('last_week', SUNDAY_EVENING)).toEqual({ from: '2026-11-16', to: '2026-11-22', label: '上週' });
  });

  test('the last 30 days include today and the 29 days before it', () => {
    expect(periodRange('last_30_days', SUNDAY_EVENING)).toEqual({ from: '2026-10-31', to: '2026-11-29', label: '近 30 天' });
  });

  test('all has no limits', () => {
    expect(periodRange('all', SUNDAY_EVENING)).toEqual({ from: null, to: null, label: '全部' });
  });

  test('a missing or unknown period falls back to this week instead of failing', () => {
    expect(periodRange(undefined, SUNDAY_EVENING)).toMatchObject({ label: '本週', from: '2026-11-23' });
    expect(periodRange('nonsense', SUNDAY_EVENING)).toMatchObject({ label: '本週' });
  });
});

// What the sessions tab gives back: every value is text, e.g. "1.5" and "TRUE"
const stay = (userId, date, hours, approx = 'FALSE') => ({ user_id: userId, date, hours: String(hours), approx });
const THIS_WEEK = { from: '2026-11-23', to: '2026-11-29' };

describe('summarize', () => {
  test('adds up the hours of each person within the period, the most hours first', () => {
    const rows = [
      stay('a', '2026-11-23', 1),
      stay('b', '2026-11-24', 3),
      stay('a', '2026-11-29', 1.5),
      stay('c', '2026-11-25', 0.25),
    ];

    expect(summarize(rows, { range: THIS_WEEK })).toEqual([
      { userId: 'b', hours: 3, stays: 1, approx: false },
      { userId: 'a', hours: 2.5, stays: 2, approx: false },
      { userId: 'c', hours: 0.25, stays: 1, approx: false },
    ]);
  });

  test('leaves out stays outside the period, both ends of it being included', () => {
    const rows = [
      stay('a', '2026-11-22', 9), // the day before
      stay('a', '2026-11-23', 1), // first day
      stay('a', '2026-11-29', 1), // last day
      stay('a', '2026-11-30', 9), // the day after
    ];

    expect(summarize(rows, { range: THIS_WEEK })).toEqual([{ userId: 'a', hours: 2, stays: 2, approx: false }]);
  });

  test('"all" takes everything', () => {
    const rows = [stay('a', '2020-01-01', 1), stay('a', '2026-11-29', 1)];

    expect(summarize(rows, { range: { from: null, to: null } })).toEqual([{ userId: 'a', hours: 2, stays: 2, approx: false }]);
  });

  test('can be limited to one member', () => {
    const rows = [stay('a', '2026-11-23', 1), stay('b', '2026-11-23', 2)];

    expect(summarize(rows, { range: THIS_WEEK, userId: 'b' })).toEqual([{ userId: 'b', hours: 2, stays: 1, approx: false }]);
  });

  test('flags a person who has any approximate stay, whether the sheet says TRUE as text or as a boolean', () => {
    const asText = [stay('a', '2026-11-23', 1, 'TRUE'), stay('a', '2026-11-24', 1, 'FALSE')];
    const asBoolean = [stay('a', '2026-11-23', 1, true)];

    expect(summarize(asText, { range: THIS_WEEK })[0].approx).toBe(true);
    expect(summarize(asBoolean, { range: THIS_WEEK })[0].approx).toBe(true);
  });

  test('skips rows it cannot make sense of instead of failing or counting them as zero', () => {
    const rows = [
      stay('a', '2026-11-23', 1),
      stay('a', '2026-11-24', ''),
      stay('a', '2026-11-24', 'abc'),
      { user_id: 'a', hours: '2', approx: 'FALSE' }, // no date
      { hours: '2', date: '2026-11-24', approx: 'FALSE' }, // no user
    ];

    expect(summarize(rows, { range: THIS_WEEK })).toEqual([{ userId: 'a', hours: 1, stays: 1, approx: false }]);
  });

  test('people with the same hours keep a steady order', () => {
    const rows = [stay('b', '2026-11-23', 1), stay('a', '2026-11-23', 1)];

    expect(summarize(rows, { range: THIS_WEEK }).map((r) => r.userId)).toEqual(['a', 'b']);
  });

  test('no rows, no result', () => {
    expect(summarize([], { range: THIS_WEEK })).toEqual([]);
  });

  test('hours are summed without floating point noise', () => {
    const rows = [stay('a', '2026-11-23', 0.1), stay('a', '2026-11-24', 0.2)];

    expect(summarize(rows, { range: THIS_WEEK })[0].hours).toBe(0.3);
  });
});

describe('formatHours', () => {
  test.each([
    [2.5, '2 小時 30 分'],
    [0.25, '15 分'],
    [12, '12 小時'],
    [1.0167, '1 小時 1 分'],
    [0.001, '不到 1 分'],
    [0, '不到 1 分'],
  ])('%s hours reads as "%s"', (hours, text) => {
    expect(formatHours(hours)).toBe(text);
  });
});

describe('formatReport', () => {
  const range = { from: '2026-11-23', to: '2026-11-29', label: '本週' };
  const entry = (userId, hours, approx = false) => ({ userId, hours, stays: 1, approx });

  test('shows a header, then one line per person with a bar, the most hours first', () => {
    const lines = formatReport({ range, entries: [entry('a', 5), entry('b', 2.5)] }).split('\n');

    expect(lines[0]).toBe('**本週語音時數排行**（2026-11-23 到 2026-11-29），共 2 人、7 小時 30 分');
    expect(lines[1]).toBe('1. <@a> ██████████ 5 小時');
    expect(lines[2]).toBe('2. <@b> █████ 2 小時 30 分');
  });

  test('every person gets at least a sliver of bar, however small their share', () => {
    const lines = formatReport({ range, entries: [entry('a', 100), entry('b', 0.1)] }).split('\n');

    expect(lines[2]).toMatch(/<@b> █ /);
  });

  test('says "all" for the whole history instead of printing empty dates', () => {
    const text = formatReport({ range: { from: null, to: null, label: '全部' }, entries: [entry('a', 1)] });

    expect(text.split('\n')[0]).toBe('**全部語音時數排行**，共 1 人、1 小時');
  });

  test('marks who has approximate time, and explains it once', () => {
    const text = formatReport({ range, entries: [entry('a', 5, true), entry('b', 2, true), entry('c', 1)] });
    const lines = text.split('\n');

    expect(lines[1]).toBe('1. <@a> ██████████ 5 小時（含近似）');
    expect(lines[3]).toBe('3. <@c> ██ 1 小時');
    expect(text.match(/含近似：/g)).toHaveLength(1);
    expect(text).toContain('實際至少這麼多');
  });

  test('does not explain approximations when there are none', () => {
    expect(formatReport({ range, entries: [entry('a', 5)] })).not.toContain('含近似');
  });

  test('says plainly when there is nothing to show', () => {
    expect(formatReport({ range, entries: [] })).toBe('本週沒有語音紀錄。');
    expect(formatReport({ range, entries: [], userId: 'a' })).toBe('本週沒有 <@a> 的語音紀錄。');
  });

  test('stays within the length Discord allows, saying how many people are left out', () => {
    const many = Array.from({ length: 60 }, (_, i) => entry(`user-${String(i).padStart(2, '0')}`, 100 - i));

    const text = formatReport({ range, entries: many });

    expect(text.length).toBeLessThanOrEqual(2000);
    expect(text).toContain('另有 40 人');
    expect(text).toContain('共 60 人');
  });
});
