// a sheet date-time is a number of days since 1899-12-30: the part before the point is the date
// (25569 is the serial number of 1970-01-01). The sheet keeps these in its own time zone (Taipei).
const dateOfSerial = (serial) => new Date((Math.floor(serial) - 25569) * 86400000).toISOString().slice(0, 10);

/**
 * The days somebody came into voice, from the rows of the event log (A: id, B: name, C: online, D: action).
 *
 * Only coming IN counts, on the day it happened. A leave after midnight is a row on the next day too,
 * and must not make that day count: somebody who came in at 23:00 and left at 00:30 was there on one
 * day. A restart's "restored" row is not coming in either.
 *
 * This works the same way as the formulas of the dashboard, but separately, so one can check the other.
 *
 * @param {Array<Array>} rows  read as unformatted values
 * @returns {Array<{id: string, date: string}>}
 */
function joinDays(rows) {
  return rows
    .filter((r) => r[0] && typeof r[2] === 'number' && r[3] === 'enter channel')
    .map((r) => ({ id: String(r[0]), date: dateOfSerial(r[2]) }));
}

module.exports = { joinDays, dateOfSerial };
