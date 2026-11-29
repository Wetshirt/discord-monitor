module.exports = {
  name: 'ping',
  description: '確認 bot 還活著',
  async execute(interaction) {
    await interaction.reply({ content: 'Pong! Bot is alive and well.', ephemeral: true });
  },
};
