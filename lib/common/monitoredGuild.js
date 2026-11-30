/**
 * Which Discord server the bot records (the "monitored" one).
 *
 * The bot may be in more than one server, for instance a test server next to the real one. The
 * tabs it writes do not say which server a row came from, so without a choice everything from the
 * test server ends up in the attendance calendar and the voice-hours ranking.
 *
 * MONITOR_GUILD_ID names the server. Without it every server is watched, as before: forgetting the
 * setting must never mean that nothing is recorded.
 *
 * It is not called GUILD_ID on purpose: that name already tells deploy-commands.js to register the
 * slash commands for one server only.
 */

/** @returns {string|null} the chosen server's id, or null when none is chosen */
function monitoredGuildId() {
  const id = (process.env.MONITOR_GUILD_ID || '').trim();
  return id || null;
}

/**
 * @param {string|null|undefined} guildId  undefined or null when it belongs to no server (a private message)
 */
function isMonitored(guildId) {
  const chosen = monitoredGuildId();
  return !chosen || guildId === chosen;
}

/** @param {import('discord.js').Client} client */
function monitoredGuilds(client) {
  return [...client.guilds.cache.values()].filter((guild) => isMonitored(guild.id));
}

/** One line for the log at start-up */
function describeMonitoring() {
  const chosen = monitoredGuildId();
  return chosen ? `[Monitor] Only the server ${chosen} is recorded.` : '[Monitor] Every server the bot is in is recorded (MONITOR_GUILD_ID is not set).';
}

/**
 * Wrap an event handler so that it only hears about the monitored server. One guard around every
 * event, instead of an `if` inside each handler that somebody forgets to write for the next one.
 * When the server of an event cannot be worked out and a server is chosen, the event is dropped:
 * guessing could put a test server's rows into the real statistics.
 *
 * @param {(...args: any[]) => string|undefined} getGuildId  finds the server in the event's arguments
 * @param {(...args: any[]) => any} handler
 */
function onlyMonitored(getGuildId, handler) {
  return (...args) => {
    let guildId;
    try {
      guildId = getGuildId(...args);
    } catch (err) {
      guildId = undefined;
    }
    return isMonitored(guildId) ? handler(...args) : Promise.resolve();
  };
}

/** Where each kind of event keeps the id of its server */
const guildOf = {
  voiceState: (oldState, newState) => newState?.guild?.id ?? oldState?.guild?.id,
  message: (message) => message?.guildId ?? message?.guild?.id,
  reaction: (reaction) => reaction?.message?.guildId ?? reaction?.message?.guild?.id,
  member: (member) => member?.guild?.id,
  memberUpdate: (oldMember, newMember) => newMember?.guild?.id ?? oldMember?.guild?.id,
};

module.exports = { monitoredGuildId, isMonitored, monitoredGuilds, describeMonitoring, onlyMonitored, guildOf };
