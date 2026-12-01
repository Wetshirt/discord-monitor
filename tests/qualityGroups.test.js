const { weekOf, detectPeriods, periodOf } = require('../lib/quality/groups');

const d = (iso) => new Date(iso);

describe('weekOf', () => {
  test('a week starts on Monday in Taipei, and is named by that Monday', () => {
    // Sunday 2026-11-29 23:30 in Taipei is still the week of Monday 2026-11-23
    expect(weekOf(d('2026-11-29T15:30:00Z'))).toBe('2026-11-23');
    // one hour later it is Monday 2026-11-30 00:30 in Taipei, a new week (still Sunday in UTC)
    expect(weekOf(d('2026-11-29T16:30:00Z'))).toBe('2026-11-30');
    expect(weekOf(d('2026-12-03T04:00:00Z'))).toBe('2026-11-30');
  });
});

describe('detectPeriods', () => {
  const voiceLeave = (iso, durationText, structured) => ({ type: 'voice_leave', at: d(iso), durationText, structured });

  test('the periods start where the data changed: the first leave with a Duration, the first row with structured fields', () => {
    const events = [
      voiceLeave('2025-08-01T00:00:00Z', null, false),
      voiceLeave('2026-05-09T17:00:00Z', 'N/A', false),
      voiceLeave('2026-06-01T00:00:00Z', '0 小時 5 分鐘 0 秒', false),
      voiceLeave('2026-11-29T14:23:00Z', '0 小時 1 分鐘 0 秒', true),
    ];

    const periods = detectPeriods(events);

    expect(periods.durationFrom).toEqual(d('2026-05-09T17:00:00Z'));
    expect(periods.structuredFrom).toEqual(d('2026-11-29T14:23:00Z'));
    expect(periodOf(events[0], periods)).toBe('1 初版（沒有時長）');
    expect(periodOf(events[2], periods)).toBe('2 有時長、沒有結構化欄位');
    expect(periodOf(events[3], periods)).toBe('3 結構化欄位');
  });

  test('when the data has no such change the periods are not invented', () => {
    const events = [voiceLeave('2025-08-01T00:00:00Z', null, false)];

    const periods = detectPeriods(events);

    expect(periods).toEqual({ durationFrom: null, structuredFrom: null });
    expect(periodOf(events[0], periods)).toBe('1 初版（沒有時長）');
  });
});
