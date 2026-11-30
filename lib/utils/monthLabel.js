const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000; // Taiwan has no daylight saving time

/**
 * The text the dashboard's month dropdown uses: "2026 年 11 月".
 * It is written like this on purpose: Google Sheets turns a plain "2026-11" into a date, which
 * would break the dropdown, but leaves this alone. The formulas in the dashboard read it back
 * with the same two numbers.
 *
 * @param {Date} instant
 * @returns {string} the month the instant falls in, in Taipei time
 */
function monthLabel(instant) {
  const local = new Date(instant.getTime() + TAIPEI_OFFSET_MS);
  return `${local.getUTCFullYear()} 年 ${local.getUTCMonth() + 1} 月`;
}

/**
 * @param {string} [label]
 * @returns {{year: number, month: number}|null} null when it is not a month label
 */
function parseMonthLabel(label) {
  const match = /^(\d{4}) 年 (\d{1,2}) 月$/.exec(String(label ?? ''));
  if (!match) return null;
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? { year: Number(match[1]), month } : null;
}

/**
 * Every date of a month as 'YYYY-MM-DD'.
 * @param {string} label  see monthLabel
 * @returns {string[]} empty when the label is not a month
 */
function monthDates(label) {
  const parsed = parseMonthLabel(label);
  if (!parsed) return [];

  const days = new Date(Date.UTC(parsed.year, parsed.month, 0)).getUTCDate();
  const prefix = `${parsed.year}-${String(parsed.month).padStart(2, '0')}`;
  return Array.from({ length: days }, (_, i) => `${prefix}-${String(i + 1).padStart(2, '0')}`);
}

module.exports = { monthLabel, parseMonthLabel, monthDates };
