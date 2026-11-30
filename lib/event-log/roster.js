const { syncRoster } = require('./members.js');
const { monitoredGuilds } = require('../common/monitoredGuild.js');

/**
 * What the members tab needs to know about somebody on the server.
 * The name follows the rule used everywhere else (server nickname, then account name), so the roster
 * and the voice events never take turns rewriting each other's name.
 *
 * @param {import('discord.js').GuildMember} member
 */
function toRosterMember(member) {
  return {
    id: member.id,
    name: member.nickname || member.user?.username || 'Unknown',
    isBot: Boolean(member.user?.bot),
    joinedAt: member.joinedAt || null,
  };
}

/**
 * List everybody on the server (or servers) and bring the members tab in line with it, so that
 * people who never connected to voice are in it too.
 *
 * The list has to be complete: syncing marks everybody who is not in it as gone. So if even one
 * server cannot be listed, or the answer is empty, nothing is synced at all. It never throws.
 *
 * @param {import('discord.js').Client} client
 */
async function syncServerRoster(client) {
  const everyone = new Map();

  try {
    for (const guild of monitoredGuilds(client)) {
      const members = await guild.members.fetch();
      for (const member of members.values()) {
        if (!everyone.has(member.id)) everyone.set(member.id, toRosterMember(member));
      }
    }
  } catch (err) {
    console.error(`[Roster] Could not list the members, so the members tab was left as it is: ${err.message}`);
    return;
  }

  if (everyone.size === 0) {
    console.error('[Roster] Discord returned no members, which cannot be right, so the members tab was left as it is.');
    return;
  }

  const result = await syncRoster([...everyone.values()]);
  if (result) {
    console.log(`[Roster] ${everyone.size} members on the server: ${result.added} added, ${result.updated} updated, ${result.left} marked as gone.`);
  }
}

module.exports = { syncServerRoster, toRosterMember };
