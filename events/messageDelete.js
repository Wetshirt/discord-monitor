const { logEvent } = require('../lib/event-log/logEvent.js');
const { getCurrentTime } = require('../lib/common/date.js');
const { buildStructuredFields } = require('../lib/event-log/structuredFields.js');

module.exports = async function messageDeleteHandler(message) {
  console.log('Message deleted:');

  // If the message is partial (not fully cached), try to fetch full data
  if (message.partial) {
    try {
      message = await message.fetch();
    } catch (err) {
      console.error('Failed to fetch partial message:', err);
      return;
    }
  }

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
      attachments: [...message.attachments.values()].map((a) => ({ url: a.url, content_type: a.contentType })),
    },
  }));

   // Loop through all attachments in the message
  for (const attachment of message.attachments.values()) {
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
