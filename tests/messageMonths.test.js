const { monthOf, monthlyCounts, compareMonthly } = require('../lib/quality/messageMonths');

const d = (iso) => new Date(iso);

describe('monthOf', () => {
  test('a month is a Taipei month: late on the 30th in UTC is already next month in Taipei', () => {
    expect(monthOf(d('2026-11-30T15:59:59Z'))).toBe('2026-11');
    expect(monthOf(d('2026-11-30T16:00:00Z'))).toBe('2026-12');
  });
});

describe('monthlyCounts', () => {
  test('counts instants per month', () => {
    const counts = monthlyCounts([d('2026-11-02T00:00:00Z'), d('2026-11-03T00:00:00Z'), d('2026-12-01T00:00:00Z')]);

    expect(counts).toEqual({ '2026-11': 2, '2026-12': 1 });
  });
});

describe('compareMonthly', () => {
  test('puts the sheet next to Discord for every month either has, oldest first, and says how far apart they are', () => {
    const rows = compareMonthly({ '2026-10': 90, '2026-11': 100 }, { '2026-11': 120, '2026-12': 7 });

    expect(rows).toEqual([
      { month: '2026-10', sheet: 90, discord: 0, missed: -90 },
      { month: '2026-11', sheet: 100, discord: 120, missed: 20 },
      { month: '2026-12', sheet: 0, discord: 7, missed: 7 },
    ]);
  });
});
