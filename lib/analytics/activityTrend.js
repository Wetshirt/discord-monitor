const TAIPEI_OFFSET_MS = 8 * 3600000; // Taiwan has no daylight saving time
const DAY_MS = 86400000;

/** the Taipei calendar date of an instant, `2026-12-01` */
const dateOf = (at) => new Date(at.getTime() + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);

/**
 * How active the community was, day by day.
 *
 * Only joins and messages are used. Leaves, durations and "who was in voice together" are never
 * touched, because the leave events of some periods are missing (see assessPeriods).
 *
 * @param {object[]} events  from normalizeEvent, already limited to the recorded server
 */
function activityTrend(events) {
  const days = new Map();
  const memberDays = new Map(); // userId -> { voice: Set of dates, message: Set of dates }
  const member = (userId) => {
    if (!memberDays.has(userId)) memberDays.set(userId, { voice: new Set(), message: new Set() });
    return memberDays.get(userId);
  };
  const day = (date) => {
    if (!days.has(date)) days.set(date, { voiceJoins: 0, voiceMembers: new Set(), messages: 0, messageAuthors: new Set() });
    return days.get(date);
  };

  for (const event of events) {
    if (event.type === 'voice_join') {
      const d = day(dateOf(event.at));
      d.voiceJoins += 1;
      d.voiceMembers.add(event.userId);
      member(event.userId).voice.add(dateOf(event.at));
    } else if (event.type === 'msg_create') {
      const d = day(dateOf(event.at));
      d.messages += 1;
      d.messageAuthors.add(event.userId);
      member(event.userId).message.add(dateOf(event.at));
    }
  }

  const dates = [...days.keys()].sort();
  const series = [];
  if (dates.length > 0) {
    // every date from the first to the last, so a quiet stretch is zeros and not a gap
    for (let t = Date.parse(dates[0]); t <= Date.parse(dates[dates.length - 1]); t += DAY_MS) {
      const date = new Date(t).toISOString().slice(0, 10);
      const d = days.get(date);
      series.push({
        date,
        voiceJoins: d ? d.voiceJoins : 0,
        voiceMembers: d ? d.voiceMembers.size : 0,
        messages: d ? d.messages : 0,
        messageAuthors: d ? d.messageAuthors.size : 0,
      });
    }
  }
  const members = [...memberDays.entries()]
    .map(([userId, m]) => ({ userId, voiceDays: m.voice.size, messageDays: m.message.size }))
    .sort((a, b) => b.voiceDays - a.voiceDays || b.messageDays - a.messageDays || (a.userId < b.userId ? -1 : 1));
  return { days: series, members };
}

module.exports = { activityTrend, dateOf };
