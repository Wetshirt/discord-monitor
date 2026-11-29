const { getRowsOfTab } = require('../lib/google-sheet/googleSheet.js');
const { SESSION_COLUMNS } = require('../lib/event-log/sessionRow.js');
const { periodRange, summarize, formatReport } = require('../lib/utils/voiceHours.js');

module.exports = {
  name: 'voice-hours',
  description: '查看語音時數排行（只有你看得到）',
  options: [
    {
      name: 'period',
      description: '要看哪個期間（預設本週）',
      type: 3, // STRING
      required: false,
      choices: [
        { name: '本週', value: 'this_week' },
        { name: '上週', value: 'last_week' },
        { name: '近 30 天', value: 'last_30_days' },
        { name: '全部', value: 'all' },
      ],
    },
    {
      name: 'member',
      description: '只看某一位成員',
      type: 6, // USER
      required: false,
    },
  ],
  async execute(interaction) {
    // Only the maintainer may use this, same rule as /mnick. The reply is private too.
    if (interaction.user.id.trim() !== (process.env.USER_ID || '').trim()) {
      return interaction.reply({ content: '你沒有權限使用這個指令。', ephemeral: true });
    }

    // Reading the sheet takes a moment and Discord wants an answer within 3 seconds
    await interaction.deferReply({ ephemeral: true });

    try {
      const range = periodRange(interaction.options.getString('period'));
      const userId = interaction.options.getUser('member')?.id;

      const rows = await getRowsOfTab('sessions', SESSION_COLUMNS);
      const records = rows.map((row) => ({
        user_id: row.get('user_id'),
        date: row.get('date'),
        hours: row.get('hours'),
        approx: row.get('approx'),
      }));

      const entries = summarize(records, { range, userId });
      await interaction.editReply({ content: formatReport({ range, entries, userId }) });
    } catch (error) {
      console.error(`[Command: voice-hours] Error: ${error.message}`);
      await interaction.editReply({ content: '讀取資料失敗，請稍後再試。' });
    }
  },
};
