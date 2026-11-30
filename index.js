require('dotenv').config({ path: process.env.NODE_ENV === 'test' ? '.env.test' : '.env' });

const { Client, GatewayIntentBits, Partials } = require('discord.js');

const voiceStateUpdateHandler = require('./events/voiceStateUpdate');
const messageCreateHandler = require('./events/messageCreate');
const messageReactionAddHandler = require('./events/messageReactionAdd');
const messageDeleteHandler = require('./events/messageDelete');
const interactionCreateHandler = require('./events/interactionCreate');
const guildMemberUpdateHandler = require('./events/guildMemberUpdate');
const guildMemberAddHandler = require('./events/guildMemberAdd');
const guildMemberRemoveHandler = require('./events/guildMemberRemove');
const { getConfig } = require('./lib/google-sheet/googleSheet.js');
const path = require('path');
const { Collection } = require('discord.js');
const VoiceSessionManager = require('./lib/utils/VoiceSessionManager');
const restoreVoiceSessions = require('./lib/utils/restoreVoiceSessions');
const { syncServerRoster } = require('./lib/event-log/roster');
const createShutdownHandler = require('./lib/common/shutdown');
const { loadCommands } = require('./lib/common/commands');
const { runHealthCheck } = require('./lib/common/healthCheck');
const { onlyMonitored, guildOf, describeMonitoring } = require('./lib/common/monitoredGuild');

// Run startup health checks
(async () => {
  await runHealthCheck();
})();

const TOKEN = process.env.DISCORD_TOKEN;

const client = new Client({
  intents: [
    // GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildMessageTyping,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.DirectMessageReactions,
    GatewayIntentBits.DirectMessageTyping,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

// Initialize config early to avoid reference issues
client.config = {};
client.pendingNickChange = null;
client.commands = new Collection();
client.voiceManager = new VoiceSessionManager();

// Load command files
for (const command of loadCommands(path.join(__dirname, 'commands'))) {
  client.commands.set(command.name, command);
}

client.on('ready', async () => {
  console.log(`Logged in as ${client.user.tag}!`);
  console.log(describeMonitoring());

  // People already in voice have no session after a restart; start theirs now (approximate)
  try {
    await restoreVoiceSessions(client);
  } catch (error) {
    // never let this take the bot down: an unhandled rejection would end the process
    console.error('[Restore] Failed to restore voice sessions:', error);
  }

  // Load initial config from Google Sheets
  try {
    const config = await getConfig();
    Object.assign(client.config, config);
    console.log('[Config] Initial configuration loaded from Google Sheets:', client.config);
  } catch (error) {
    console.error('[Config] Failed to load initial configuration:', error);
  }

  // Everybody on the server goes into the members tab, also the people who never connect to voice
  try {
    await syncServerRoster(client);
  } catch (error) {
    console.error('[Roster] Failed to sync the members of the server:', error);
  }
});

// Only the chosen server (MONITOR_GUILD_ID) is recorded: each handler below is wrapped in `onlyMonitored`.
// Triggered whenever a user’s voice state changes in any guild channel.
// This includes joining, leaving, or moving between voice channels.
client.on('voiceStateUpdate', onlyMonitored(guildOf.voiceState, voiceStateUpdateHandler));

// Triggered whenever a new message is created and sent in a text channel
// (including DMs, if the bot has access).
client.on('messageCreate', onlyMonitored(guildOf.message, messageCreateHandler));

// Triggered whenever a reaction is added to a message that the bot can access.
// Handles both cached and partially cached messages.
client.on('messageReactionAdd', onlyMonitored(guildOf.reaction, messageReactionAddHandler));

// Triggered whenever a message is deleted in any channel the bot can access.
// Used to detect and store deleted images from previously cached messages.
client.on('messageDelete', onlyMonitored(guildOf.message, messageDeleteHandler));

// Triggered whenever an interaction is created (slash commands, buttons, etc.)
client.on('interactionCreate', (interaction) => {
  console.log(`[Index] Received interaction: ${interaction.commandName || 'Unknown'} from ${interaction.user.tag}`);
  interactionCreateHandler(interaction);
});

// Triggered whenever a guild member is updated (nickname changes, role changes, etc.)
client.on('guildMemberUpdate', onlyMonitored(guildOf.memberUpdate, guildMemberUpdateHandler));

// Triggered when somebody joins or leaves the server: the members tab follows
client.on('guildMemberAdd', onlyMonitored(guildOf.member, guildMemberAddHandler));
client.on('guildMemberRemove', onlyMonitored(guildOf.member, guildMemberRemoveHandler));

// `docker stop` sends SIGTERM: leave a trace of the running voice sessions before the process ends
const shutdown = createShutdownHandler({ client });
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

client.login(TOKEN);
