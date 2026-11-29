const { getCurrentTime } = require('../lib/common/date.js');

/**
 * @param {{duration: string, approx: boolean}|null} stay  null when the bot never saw them join
 */
function describeStay(stay) {
  if (!stay) return '停留時間不明（bot 沒有看到他加入）';
  if (stay.approx) return `約 ${stay.duration}（bot 重啟後估算，實際至少這麼久）`;
  return `已 ${stay.duration}`;
}

module.exports = {
  name: 'who-is-online',
  description: '查看現在誰在語音頻道（只有你看得到）',
  async execute(interaction) {
    // Only the maintainer may use this, same rule as /mnick. The reply is private too.
    if (interaction.user.id.trim() !== (process.env.USER_ID || '').trim()) {
      return interaction.reply({ content: '你沒有權限使用這個指令。', ephemeral: true });
    }

    if (!interaction.guild) {
      return interaction.reply({ content: '這個指令只能在伺服器裡使用。', ephemeral: true });
    }

    const now = getCurrentTime();
    const lines = [];

    for (const voiceState of interaction.guild.voiceStates.cache.values()) {
      if (!voiceState.channelId) continue;
      lines.push(`<@${voiceState.id}> 在 <#${voiceState.channelId}>，${describeStay(interaction.client.voiceManager.peek(voiceState.id, now))}`);
    }

    if (lines.length === 0) {
      return interaction.reply({ content: '現在沒有人在語音頻道。', ephemeral: true });
    }

    await interaction.reply({ content: lines.join('\n'), ephemeral: true });
  },
};
