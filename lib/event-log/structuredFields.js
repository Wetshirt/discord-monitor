/**
 * Build the structured columns that are written next to the legacy log columns.
 * See docs/specs/event-log.md for the field contract.
 *
 * @param {object} event
 * @param {string} event.eventType  e.g. 'voice_join', 'voice_leave'
 * @param {string} event.channelId
 * @param {string} [event.guildId]
 * @param {object} [event.payload]  event specific details, stored next to guild_id
 * @param {boolean} [event.approx]  true when a duration derived from this event is only approximate
 * @param {Date} event.occurredAt   the single instant the legacy time text is also derived from
 * @returns {{event_type: string, channel_id: string, ts_utc: string, payload: string}}
 */
function buildStructuredFields({ eventType, channelId, guildId, occurredAt, payload, approx }) {
  return {
    event_type: eventType,
    channel_id: channelId,
    ts_utc: occurredAt.toISOString(),
    payload: JSON.stringify({ guild_id: guildId, ...payload, ...(approx ? { approx: true } : {}) }),
  };
}

module.exports = { buildStructuredFields };
