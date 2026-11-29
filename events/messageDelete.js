const { logEvent } = require('../lib/event-log/logEvent.js');
const { getCurrentTime } = require('../lib/common/date.js');
const { buildStructuredFields } = require('../lib/event-log/structuredFields.js');

module.exports = async function messageDeleteHandler(message) {
  console.log('Message deleted:');

  // A message that was not in the cache (for example sent before the bot restarted) arrives as a
  // partial: only the ids are known. It cannot be fetched either, because it no longer exists.
  // Record the deletion with what we do know instead of dropping it.
  const isPartial = Boolean(message.partial);

  const userId = message.author?.id || 'Unknown';
  const username = message.author?.username || 'Unknown';
  const occurredAt = new Date();
  const timestamp = getCurrentTime(occurredAt);

  // Log message deletion event
  await logEvent(userId, username, timestamp, 'Message deleted', buildStructuredFields({
    eventType: 'msg_delete',
    channelId: message.channelId,
    guildId: message.guild?.id,
    occurredAt,
    payload: {
      message_id: message.id,
      attachments: [...(message.attachments?.values() ?? [])].map((a) => ({ url: a.url, content_type: a.contentType })),
      ...(isPartial ? { partial: true } : {}),
    },
  }));

  // Loop through all attachments in the message
  for (const attachment of message.attachments?.values() ?? []) {
    if (attachment.contentType?.startsWith('image')) {
      await logEvent(userId, username, timestamp, `deleted image: ${attachment.url}`, buildStructuredFields({
        eventType: 'msg_delete_image',
        channelId: message.channelId,
        guildId: message.guild?.id,
        occurredAt,
        payload: { message_id: message.id, url: attachment.url },
      }));

      // Log to the same channel where the message was deleted
      const replyContent = `An Image by <@${userId}> was deleted. Check this out: ${attachment.url}`;
      try {
        await message.channel.send(replyContent);
      } catch (error) {
        console.error('Failed to send message in delete channel:', error);
      }
    }
  }
};
