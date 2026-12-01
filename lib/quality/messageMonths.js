const TAIPEI_OFFSET_MS = 8 * 3600000; // Taiwan has no daylight saving time

/** `2026-11` for the Taipei month an instant falls in */
function monthOf(at) {
  return new Date(at.getTime() + TAIPEI_OFFSET_MS).toISOString().slice(0, 7);
}

/** @param {Date[]} instants */
function monthlyCounts(instants) {
  const counts = {};
  for (const at of instants) {
    const month = monthOf(at);
    counts[month] = (counts[month] || 0) + 1;
  }
  return counts;
}

/**
 * The sheet's message count next to Discord's, month by month.
 * `missed` is Discord minus the sheet: how many messages the log did not get that month. A negative
 * number means the sheet has more than Discord (messages since deleted, or another server's).
 */
function compareMonthly(sheet, discord) {
  return [...new Set([...Object.keys(sheet), ...Object.keys(discord)])]
    .sort()
    .map((month) => ({
      month,
      sheet: sheet[month] || 0,
      discord: discord[month] || 0,
      missed: (discord[month] || 0) - (sheet[month] || 0),
    }));
}

module.exports = { monthOf, monthlyCounts, compareMonthly };
