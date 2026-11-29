const { logEvent } = require('../lib/event-log/logEvent.js');
const { getCurrentTime } = require('../lib/common/date.js');
const { buildStructuredFields } = require('../lib/event-log/structuredFields.js');

module.exports = async (message) => {
  if (message.author.bot) return;

  console.log('new message...');
  console.log(message.author.id);
  console.log(message.author.username);

  const occurredAt = new Date();
  await logEvent(message.author.id, message.author.username, getCurrentTime(occurredAt), 'message', buildStructuredFields({
    eventType: 'msg_create',
    channelId: message.channelId,
    guildId: message.guild?.id,
    occurredAt,
    payload: { message_id: message.id },
  }));
};
