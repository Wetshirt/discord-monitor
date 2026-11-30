const { Routes } = require('discord.js');
const { toRecord } = require('./toRecord');

const PAGE_SIZE = 100;
// text, voice (its own chat) and announcement channels. Categories, threads and forums are left out
const CHAT_CHANNEL_TYPES = new Set([0, 2, 5]);
// 0 is a normal message and 19 a reply; the rest are notices (joins, pins...) and command results
const WRITTEN_BY_PEOPLE = new Set([0, 19]);
const byId = (a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1);

/**
 * Pull the message history of a server, oldest first, one page of 100 at a time.
 *
 * @param {object} options
 * @param {{get: Function}} options.rest  discord.js `REST` (it waits and retries on 429 by itself)
 * @param {string} options.guildId
 * @param {object} [options.store]  where to keep the messages (see messageStore)
 * @param {string[]} [options.exclude]  author IDs whose messages are neither counted nor kept
 * @param {boolean} [options.apply]  without it the messages are only counted, nothing is written
 */
async function pullHistory({ rest, guildId, store, apply = false, exclude = [] }) {
  const leftOut = new Set(exclude);
  const channels = (await rest.get(Routes.guildChannels(guildId))).filter((c) => CHAT_CHANNEL_TYPES.has(c.type));
  const summary = { total: 0, excluded: 0, skipped: 0, withoutText: 0, withoutAnything: 0, noAccess: [], channels: [] };

  for (const channel of channels) {
    try {
      // counting always counts everything; writing carries on after the newest message already kept
      let after = (apply && store.lastMessageId(channel.id)) || '0';
      let messages = 0;

      for (;;) {
        const page = await rest.get(Routes.channelMessages(channel.id), {
          query: new URLSearchParams({ limit: String(PAGE_SIZE), after }),
        });
        if (page.length === 0) break;
        // the cursor follows the whole page: people left out must not make the pull stop or repeat
        after = page.map((m) => m.id).reduce((newest, id) => (BigInt(id) > BigInt(newest) ? id : newest));

        const chat = page.filter((m) => WRITTEN_BY_PEOPLE.has(m.type));
        summary.skipped += page.length - chat.length;
        const wanted = chat.filter((m) => !leftOut.has(m.author.id));
        summary.excluded += chat.length - wanted.length;
        messages += wanted.length;
        // Discord sends an empty text when the Message Content intent is off, so a pull that is mostly
        // empty means it is: counted here so it shows, without printing anything people wrote
        for (const m of wanted) {
          if (m.content !== '') continue;
          summary.withoutText += 1;
          if (!m.attachments?.length && !m.embeds?.length && !m.sticker_items?.length) summary.withoutAnything += 1;
        }
        // written page by page, so an interruption loses at most the page being read
        if (apply) store.append(channel.id, wanted.sort(byId).map(toRecord));
      }

      summary.total += messages;
      summary.channels.push({ id: channel.id, name: channel.name, messages });
    } catch (error) {
      // Discord answers 403 for a channel the bot cannot read; anything else must not pass for "empty"
      if (error.status !== 403) throw error;
      summary.noAccess.push({ id: channel.id, name: channel.name });
    }
  }

  return summary;
}

module.exports = { pullHistory };
