const { logEvent } = require('../lib/event-log/logEvent.js');
const { getCurrentTime } = require('../lib/common/date.js');
const { buildStructuredFields } = require('../lib/event-log/structuredFields.js');

module.exports = async (reaction, user) => {
  if (reaction.partial) {
    try {
      await reaction.fetch();
    } catch (error) {
      console.error('Something went wrong when fetching the message:', error);
      return;
    }
  }

  if (user.bot) return;

  console.log('new reaction...');
  console.log(user.id);
  console.log(user.username);

  const occurredAt = new Date();
  const { message, emoji } = reaction;
  await logEvent(user.id, user.username, getCurrentTime(occurredAt), emoji.name, buildStructuredFields({
    eventType: 'reaction_add',
    channelId: message.channelId,
    guildId: message.guild?.id,
    occurredAt,
    payload: {
      message_id: message.id,
      emoji: emoji.name,
      ...(emoji.id ? { emoji_id: emoji.id } : {}),
    },
  }));
};
