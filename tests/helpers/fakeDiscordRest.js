const { Routes } = require('discord.js');

/**
 * A stand-in for discord.js's `REST`, the outside boundary of the history pull.
 * It behaves the way Discord does: a page is at most `limit` messages, `after` is exclusive,
 * and the messages of a page come newest first. A channel marked `denied` answers 403.
 *
 * @param {Array<{id, name?, type?, denied?, messages: object[]}>} channels  messages in any order
 * @returns {{get: Function, calls: Array}}
 */
function createFakeRest(channels) {
  const calls = [];

  async function get(route, { query } = {}) {
    calls.push({ route, query: query ? Object.fromEntries(query) : {} });

    const guildMatch = route.match(/^\/guilds\/[^/]+\/channels$/);
    if (guildMatch) {
      return channels.map((c) => ({ id: c.id, name: c.name || `channel-${c.id}`, type: c.type ?? 0 }));
    }

    const channel = channels.find((c) => route === Routes.channelMessages(c.id));
    if (!channel) throw Object.assign(new Error('Unknown Channel'), { status: 404 });
    if (channel.denied) throw Object.assign(new Error('Missing Access'), { status: 403, code: 50001 });

    const limit = Math.min(Number(query?.get('limit') || 50), 100);
    const after = query?.get('after');
    const byId = (a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1);
    // with `after`, Discord gives the messages right after it (the oldest ones first picked), newest first
    return channel.messages
      .filter((m) => !after || BigInt(m.id) > BigInt(after))
      .sort(byId)
      .slice(0, limit)
      .reverse();
  }

  return { get, calls };
}

let nextId = 1000000000000000000n;

/** a message in the shape of Discord's REST API */
function apiMessage(channelId, overrides = {}) {
  nextId += 1n;
  return {
    id: String(nextId),
    channel_id: channelId,
    type: 0,
    content: `message ${nextId}`,
    timestamp: '2026-11-29T10:05:03.123000+00:00',
    author: { id: '3300000000000000001', username: 'real_account_name', global_name: 'Real Display Name', bot: false },
    attachments: [],
    ...overrides,
  };
}

const manyMessages = (channelId, count, overrides) => Array.from({ length: count }, () => apiMessage(channelId, overrides));

module.exports = { createFakeRest, apiMessage, manyMessages };
