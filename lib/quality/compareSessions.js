const { parseTaipeiTime } = require('./legacyTime');

const seconds = (date) => Math.floor(date.getTime() / 1000);
/**
 * A time as the tab shows it: as written (ISO 8601), or as Google Sheets turned it into a date-time
 * (Taipei time text). null when it is neither.
 */
function readInstant(text) {
  if (typeof text !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return parseTaipeiTime(text);
}

const keyOf = (userId, start, end) => `${userId}|${seconds(start)}|${seconds(end)}`;

/**
 * Work out the stays from the events, the way the bot does when it writes the sessions tab, and
 * compare with what the tab holds. A difference means a row was lost or never should have been.
 *
 * @param {object[]} events  from normalizeEvent
 * @param {Array<{user_id, start_utc, end_utc}>} tabRows
 */
function compareSessions(events, tabRows) {
  const expected = new Map();
  const add = (map, key) => map.set(key, (map.get(key) || 0) + 1);

  const started = new Map(); // userId -> instant the open stay began
  const inOrder = events.filter((e) => e.structured && e.at).sort((a, b) => a.at - b.at);
  for (const event of inOrder) {
    if (event.type === 'voice_join' || event.type === 'session_restored') {
      started.set(event.userId, event.at);
    } else if ((event.type === 'voice_leave' || event.type === 'session_interrupted') && started.has(event.userId)) {
      add(expected, keyOf(event.userId, started.get(event.userId), event.at));
      started.delete(event.userId);
    }
  }

  const held = new Map();
  let unreadableRows = 0;
  let firstStart = null;
  for (const tabRow of tabRows) {
    const start = readInstant(tabRow.start_utc);
    const end = readInstant(tabRow.end_utc);
    if (!start || !end) {
      unreadableRows += 1;
      continue;
    }
    add(held, keyOf(tabRow.user_id, start, end));
    if (firstStart === null || seconds(start) < firstStart) firstStart = seconds(start);
  }

  // The tab only has rows from the day the bot started writing it. A stay that ended before its first
  // row cannot have been lost: there was nowhere to write it. (Without any row there is no way to tell.)
  let beforeTab = 0;
  if (firstStart !== null) {
    for (const [key, count] of [...expected]) {
      if (Number(key.split('|')[2]) < firstStart) {
        beforeTab += count;
        expected.delete(key);
      }
    }
  }

  let matched = 0;
  let missingInTab = 0;
  for (const [key, count] of expected) {
    const have = held.get(key) || 0;
    matched += Math.min(count, have);
    missingInTab += Math.max(count - have, 0);
  }
  let extraInTab = 0;
  for (const [key, count] of held) extraInTab += Math.max(count - (expected.get(key) || 0), 0);

  const fromEvents = [...expected.values()].reduce((a, b) => a + b, 0);
  return { fromEvents, beforeTab, inTab: tabRows.length, matched, missingInTab, extraInTab, unreadableRows };
}

module.exports = { compareSessions };
