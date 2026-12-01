const TAIPEI_OFFSET_MS = 8 * 3600000; // Taiwan has no daylight saving time
const DAY_MS = 86400000;

/**
 * The week an instant falls in, as the date of its Monday in Taipei (`2026-11-23`).
 * @param {Date} at
 */
function weekOf(at) {
  const local = new Date(at.getTime() + TAIPEI_OFFSET_MS);
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  const monday = new Date(local.getTime() - sinceMonday * DAY_MS);
  return monday.toISOString().slice(0, 10);
}

const earliest = (dates) => (dates.length ? new Date(Math.min(...dates.map((d) => d.getTime()))) : null);

/**
 * Where the data changed its shape, found in the data itself rather than from dates in Git: a
 * merge is not a deployment, and the deployment is what changed what was written.
 *
 * @param {object[]} events  from normalizeEvent
 * @returns {{durationFrom: Date|null, structuredFrom: Date|null}}
 */
function detectPeriods(events) {
  const readable = events.filter((e) => e.at);
  return {
    durationFrom: earliest(readable.filter((e) => e.type === 'voice_leave' && e.durationText !== null).map((e) => e.at)),
    structuredFrom: earliest(readable.filter((e) => e.structured).map((e) => e.at)),
  };
}

const PERIOD_NAMES = ['1 初版（沒有時長）', '2 有時長、沒有結構化欄位', '3 結構化欄位'];

/** which period an event belongs to, given what detectPeriods found */
function periodOf(event, { durationFrom, structuredFrom }) {
  if (structuredFrom && event.at >= structuredFrom) return PERIOD_NAMES[2];
  if (durationFrom && event.at >= durationFrom) return PERIOD_NAMES[1];
  return PERIOD_NAMES[0];
}

module.exports = { weekOf, detectPeriods, periodOf };
