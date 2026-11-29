const { monthLabel, parseMonthLabel, monthDates } = require('../lib/utils/monthLabel');

describe('monthLabel', () => {
  test('writes the month a moment falls in, in Taipei time', () => {
    expect(monthLabel(new Date('2026-11-29T10:00:00.000Z'))).toBe('2026 年 11 月');
    expect(monthLabel(new Date('2025-06-19T12:34:37.000Z'))).toBe('2025 年 6 月');
  });

  test('the month changes at midnight in Taipei, not at midnight UTC', () => {
    // 00:30 on 1 December in Taipei is still 30 November in UTC
    expect(monthLabel(new Date('2026-11-30T16:30:00.000Z'))).toBe('2026 年 12 月');
    expect(monthLabel(new Date('2026-11-30T15:59:00.000Z'))).toBe('2026 年 11 月');
  });
});

describe('parseMonthLabel', () => {
  test('reads back what monthLabel wrote', () => {
    expect(parseMonthLabel('2026 年 11 月')).toEqual({ year: 2026, month: 11 });
    expect(parseMonthLabel('2025 年 6 月')).toEqual({ year: 2025, month: 6 });
  });

  test('anything else is not a month', () => {
    expect(parseMonthLabel('全部')).toBeNull();
    expect(parseMonthLabel('')).toBeNull();
    expect(parseMonthLabel(undefined)).toBeNull();
    expect(parseMonthLabel('2026 年 13 月')).toBeNull();
  });
});

describe('monthDates', () => {
  test('lists every date of the month as Taipei dates', () => {
    const november = monthDates('2026 年 11 月');

    expect(november).toHaveLength(30);
    expect(november[0]).toBe('2026-11-01');
    expect(november[29]).toBe('2026-11-30');
  });

  test.each([
    ['2026 年 10 月', 31],
    ['2026 年 2 月', 28],
    ['2028 年 2 月', 29], // a leap year
    ['2025 年 6 月', 30],
  ])('%s has %i days', (label, days) => {
    expect(monthDates(label)).toHaveLength(days);
  });

  test('a label that is not a month has no dates', () => {
    expect(monthDates('全部')).toEqual([]);
  });
});
