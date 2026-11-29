const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000; // Taiwan has no daylight saving time
const DAY_MS = 24 * 60 * 60 * 1000;

/** 'YYYY-MM-DD' of a point in time, as the date it is in Taipei */
function taipeiDate(instant) {
  return new Date(instant.getTime() + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

/** Midnight (UTC "wall clock" of the shifted date) of the Taipei day of an instant, as a Date */
function taipeiMidnight(instant) {
  return new Date(`${taipeiDate(instant)}T00:00:00.000Z`);
}

function addDays(date, days) {
  return new Date(date.getTime() + days * DAY_MS);
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * The dates a period covers, as Taipei dates ('YYYY-MM-DD', both ends included).
 * Weeks run from Monday to Sunday. `date` in the sessions tab is the Taipei date a stay started on,
 * so comparing these strings is enough.
 *
 * @param {string} [period]  'this_week' | 'last_week' | 'last_30_days' | 'all'
 * @param {Date} [now]
 * @returns {{from: string|null, to: string|null, label: string}}
 */
function periodRange(period, now = new Date()) {
  const today = taipeiMidnight(now);

  if (period === 'all') return { from: null, to: null, label: '全部' };

  if (period === 'last_30_days') {
    return { from: isoDate(addDays(today, -29)), to: isoDate(today), label: '近 30 天' };
  }

  const daysSinceMonday = (today.getUTCDay() + 6) % 7;
  const monday = addDays(today, -daysSinceMonday);

  if (period === 'last_week') {
    return { from: isoDate(addDays(monday, -7)), to: isoDate(addDays(monday, -1)), label: '上週' };
  }

  return { from: isoDate(monday), to: isoDate(addDays(monday, 6)), label: '本週' };
}

/** Round to 4 decimals, the precision the sessions tab keeps, so sums have no floating point noise */
function round4(value) {
  return Math.round(value * 10000) / 10000;
}

function isTrue(value) {
  return value === true || String(value).trim().toUpperCase() === 'TRUE';
}

/**
 * Add up the hours per person from rows of the sessions tab.
 * Values come back from the sheet as text ("1.5", "TRUE"). Rows that cannot be read (no person, no
 * date, hours that are not a number) are skipped rather than counted as zero.
 *
 * @param {Array<{user_id?: string, date?: string, hours?: string|number, approx?: string|boolean}>} rows
 * @param {object} options
 * @param {{from: string|null, to: string|null}} options.range  Taipei dates, both ends included
 * @param {string} [options.userId]  only this person
 * @returns {Array<{userId: string, hours: number, stays: number, approx: boolean}>} most hours first
 */
function summarize(rows, { range, userId }) {
  const perPerson = new Map();

  for (const row of rows) {
    const id = row.user_id;
    const date = row.date;
    const hours = Number(String(row.hours ?? '').trim() === '' ? NaN : row.hours);
    if (!id || !date || Number.isNaN(hours)) continue;
    if (userId && id !== userId) continue;
    if (range.from && date < range.from) continue;
    if (range.to && date > range.to) continue;

    const entry = perPerson.get(id) || { userId: id, hours: 0, stays: 0, approx: false };
    entry.hours += hours;
    entry.stays += 1;
    entry.approx = entry.approx || isTrue(row.approx);
    perPerson.set(id, entry);
  }

  return [...perPerson.values()]
    .map((entry) => ({ ...entry, hours: round4(entry.hours) }))
    .sort((a, b) => b.hours - a.hours || a.userId.localeCompare(b.userId));
}

const MAX_PEOPLE_SHOWN = 20; // 20 lines stay far below the 2000 characters a Discord message may have
const BAR_WIDTH = 10;

/** 2.5 -> "2 小時 30 分", 0.25 -> "15 分", 12 -> "12 小時" */
function formatHours(hours) {
  const minutes = Math.round(hours * 60);
  if (minutes < 1) return '不到 1 分';

  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} 分`;
  if (m === 0) return `${h} 小時`;
  return `${h} 小時 ${m} 分`;
}

/**
 * The text of the reply: a header, one line per person (most hours first, with a bar), and a note
 * that explains "approximate" only when it is needed.
 *
 * @param {object} report
 * @param {{from: string|null, to: string|null, label: string}} report.range
 * @param {Array<{userId: string, hours: number, approx: boolean}>} report.entries  from summarize
 * @param {string} [report.userId]  set when the report was limited to one person
 */
function formatReport({ range, entries, userId }) {
  if (entries.length === 0) {
    const when = range.from ? range.label : '全部期間';
    return userId ? `${when}沒有 <@${userId}> 的語音紀錄。` : `${when}沒有語音紀錄。`;
  }

  const total = entries.reduce((sum, entry) => sum + entry.hours, 0);
  const dates = range.from ? `（${range.from} 到 ${range.to}）` : '';
  const header = `**${range.label}語音時數排行**${dates}，共 ${entries.length} 人、${formatHours(total)}`;

  const shown = entries.slice(0, MAX_PEOPLE_SHOWN);
  const longest = shown[0].hours;
  const lines = shown.map((entry, index) => {
    const bar = '█'.repeat(Math.max(1, Math.round((entry.hours / longest) * BAR_WIDTH)));
    const note = entry.approx ? '（含近似）' : '';
    return `${index + 1}. <@${entry.userId}> ${bar} ${formatHours(entry.hours)}${note}`;
  });

  const parts = [header, ...lines];
  if (entries.length > shown.length) parts.push(`…另有 ${entries.length - shown.length} 人`);
  if (shown.some((entry) => entry.approx)) {
    parts.push('含近似：包含 bot 重啟後才開始追蹤的停留，實際至少這麼多。');
  }
  return parts.join('\n');
}

module.exports = { periodRange, summarize, formatHours, formatReport };
