const changeNickName = require('../lib/user-name/nameMonitor');
const { logEvent } = require('../lib/event-log/logEvent.js');
const { trackMember } = require('../lib/event-log/members.js');
const { getCurrentTime } = require('../lib/common/date.js');
const { buildStructuredFields } = require('../lib/event-log/structuredFields.js');

module.exports = async (oldMember, newMember) => {
  // We only care if the nickname changed
  if (oldMember.nickname === newMember.nickname) return;

  // Record every nickname change, for every member (including changes we trigger ourselves).
  // old_nick is omitted when the previous state was not cached, null when there was no nickname.
  const occurredAt = new Date();
  await logEvent(
    newMember.id,
    newMember.user?.username,
    getCurrentTime(occurredAt),
    `nickname change: ${oldMember.nickname ?? '(none)'} -> ${newMember.nickname ?? '(none)'}`,
    buildStructuredFields({
      eventType: 'nick_change',
      guildId: newMember.guild?.id,
      occurredAt,
      payload: { old_nick: oldMember.nickname, new_nick: newMember.nickname ?? null },
    })
  );
  await trackMember(newMember.id, newMember.nickname || newMember.user?.username);

  const nickName = newMember.client.config?.NICKNAME || process.env.NICKNAME;

  // Check if this is a change we triggered ourselves
  if (newMember.client.pendingNickChange === newMember.nickname) {
    console.log(`[Nickname Monitor] Ignoring self-triggered change to "${newMember.nickname}"`);
    newMember.client.pendingNickChange = null;
    return;
  }
  
  // If the new nickname is already what we want, do nothing
  if (newMember.nickname === nickName) return;

  // We need to identify if this is the user we are monitoring.
  // For now, let's assume we monitor the user whose ID matches a specific env var,
  // or if USER_TOKEN belongs to the bot itself, we check newMember.id === newMember.client.user.id
  
  // Since nameMonitor.js uses @me with USER_TOKEN, it's likely a specific user account.
  // We'll check if the member ID matches the one we want to protect.
  const monitoredId = process.env.USER_ID;

  if (newMember.id === monitoredId) {
    console.log('[Nickname Monitor] Detected nickname change for ' + newMember.user.tag + ': ' + oldMember.nickname + ' -> ' + newMember.nickname);
    try {
      await changeNickName(newMember.guild.id, nickName);
      console.log('[Nickname Monitor] Successfully changed nickname back to', nickName);
    } catch (error) {
      console.error('[Nickname Monitor] Failed to change nickname:', error.response?.data || error.message);
    }
  }
};
