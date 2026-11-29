/**
 * One row of the `sessions` tab: a single stay in voice, ready to be summed and filtered.
 * It is derived data (see docs/specs/derived-tabs.md): it can always be rebuilt from the events.
 */
const SESSION_COLUMNS = [
  'user_id',
  'name',
  'start_utc',
  'end_utc',
  'start_channel_id',
  'end_channel_id',
  'moves',
  'hours',
  'approx',
  'ended_by',
  'date',
  'weekday',
  'hour',
];

const WEEKDAYS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000; // Taiwan has no daylight saving time

/**
 * @param {object} stay
 * @param {string} stay.userId
 * @param {string} stay.name
 * @param {{startedAt?: Date, startChannelId?: string, moves: number, approx: boolean}} stay.session
 * @param {Date} stay.endedAt
 * @param {string} [stay.endChannelId]
 * @param {'leave'|'bot_shutdown'} stay.endedBy
 * @returns {object|null} null when the start instant is unknown
 */
function buildSessionRow({ userId, name, session, endedAt, endChannelId, endedBy }) {
  const { startedAt } = session;
  if (!startedAt) return null;

  // Shift to Taipei, then read the "UTC" fields of the shifted date as the local ones
  const local = new Date(startedAt.getTime() + TAIPEI_OFFSET_MS);
  const hours = (endedAt.getTime() - startedAt.getTime()) / 3600000;

  return {
    user_id: userId,
    name,
    start_utc: startedAt.toISOString(),
    end_utc: endedAt.toISOString(),
    start_channel_id: session.startChannelId,
    end_channel_id: endChannelId,
    moves: session.moves,
    hours: Math.round(hours * 10000) / 10000,
    approx: session.approx,
    ended_by: endedBy,
    date: local.toISOString().slice(0, 10),
    weekday: WEEKDAYS[local.getUTCDay()],
    hour: local.getUTCHours(),
  };
}

module.exports = { buildSessionRow, SESSION_COLUMNS };
