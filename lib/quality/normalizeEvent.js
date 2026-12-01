const { parseTaipeiTime } = require('./legacyTime');

function readPayload(text) {
  try {
    const payload = JSON.parse(text);
    return payload && typeof payload === 'object' ? payload : {};
  } catch (err) {
    return {};
  }
}

/** `leave channel (Duration: N/A)` -> `N/A`; no Duration in the text -> null */
function durationOf(action) {
  const match = /\(Duration: (.*)\)$/.exec(action || '');
  return match ? match[1] : null;
}

/** What an older row's `action` text says it was. Anything else was not about voice or messages. */
function legacyType(action) {
  const text = action || '';
  if (text === 'enter channel') return 'voice_join';
  if (text === 'leave channel' || text.startsWith('leave channel (Duration:')) return 'voice_leave';
  if (text === 'message') return 'msg_create';
  return null;
}

/**
 * One row of the log sheet as a plain event, the same whether it was written before or after the
 * structured fields existed.
 *
 * @param {{id, online, action, event_type, channel_id, ts_utc, payload}} row  values as text
 * @returns {object|null} null for an older row that is not about voice or messages
 */
function normalizeEvent(row) {
  if (row.event_type) {
    const payload = readPayload(row.payload);
    const at = new Date(row.ts_utc);
    return {
      userId: row.id,
      type: row.event_type,
      at: Number.isNaN(at.getTime()) ? null : at,
      structured: true,
      channelId: row.channel_id || null,
      guildId: payload.guild_id ?? null,
      approx: payload.approx === true,
      durationText: durationOf(row.action),
    };
  }

  const type = legacyType(row.action);
  if (!type) return null;
  return {
    userId: row.id,
    type,
    at: parseTaipeiTime(row.online),
    structured: false,
    channelId: null,
    guildId: null,
    approx: false,
    durationText: durationOf(row.action),
  };
}

module.exports = { normalizeEvent };
