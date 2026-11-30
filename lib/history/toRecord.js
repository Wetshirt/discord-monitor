/**
 * Turn a message from Discord's REST API into the record kept on disk.
 *
 * Only what the analysis needs is kept. In particular the author's account name, display name and
 * server nickname are NOT kept: people are told apart by ID only (ADR 0004).
 *
 * @param {object} message  a message as returned by `GET /channels/{id}/messages`
 */
function toRecord(message) {
  return {
    id: message.id,
    channel_id: message.channel_id,
    author_id: message.author.id,
    author_is_bot: Boolean(message.author.bot),
    ts_utc: new Date(message.timestamp).toISOString(),
    content: message.content,
    reply_to_id: message.message_reference?.message_id ?? null,
    has_attachments: Array.isArray(message.attachments) && message.attachments.length > 0,
  };
}

module.exports = { toRecord };
