const TAIPEI_OFFSET_HOURS = 8; // Taiwan has no daylight saving time

/**
 * The time text of the older log rows (the `online` column) as a real instant.
 *
 * The bot wrote it in Taipei time, and Google Sheets may have re-formatted it (a space after
 * 下午, 24-hour clock). It is read as Taipei time explicitly, so the answer does not depend on the
 * time zone of the computer that runs the check.
 *
 * @param {string} text  e.g. `2026/11/29 下午6:36:11`
 * @returns {Date|null} null when it cannot be read: the caller counts those, nothing is guessed
 */
function parseTaipeiTime(text) {
  if (typeof text !== 'string') return null;
  const match = text.trim().match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(上午|下午)?\s*(\d{1,2}):(\d{2}):(\d{2})$/);
  if (!match) return null;

  const [year, month, day, hour, minute, second] = [match[1], match[2], match[3], match[5], match[6], match[7]].map(Number);
  let h = hour;
  if (match[4] === '下午' && h < 12) h += 12;
  if (match[4] === '上午' && h === 12) h = 0;

  const date = new Date(Date.UTC(year, month - 1, day, h - TAIPEI_OFFSET_HOURS, minute, second));
  // Date.UTC rolls 2026/13/45 over into a later date instead of failing: refuse those
  const local = new Date(date.getTime() + TAIPEI_OFFSET_HOURS * 3600000);
  if (local.getUTCMonth() !== month - 1 || local.getUTCDate() !== day || h > 23 || minute > 59 || second > 59) return null;
  return date;
}

module.exports = { parseTaipeiTime };
