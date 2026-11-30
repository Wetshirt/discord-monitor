const fs = require('fs');
const path = require('path');

/**
 * The messages pulled from Discord, kept on this computer: one JSONL file per channel, one message
 * per line. Everything else only talks to this small interface, so it can be swapped for SQLite
 * later without touching the other steps (ADR 0004).
 *
 * @param {string} dir  a folder that is in .gitignore
 */
function createMessageStore(dir) {
  const fileOf = (channelId) => path.join(dir, `${channelId}.jsonl`);

  return {
    append(channelId, records) {
      if (records.length === 0) return;
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(fileOf(channelId), records.map((r) => `${JSON.stringify(r)}\n`).join(''));
    },

    *read(channelId) {
      if (!fs.existsSync(fileOf(channelId))) return;
      for (const line of fs.readFileSync(fileOf(channelId), 'utf8').split('\n')) {
        if (line) yield JSON.parse(line);
      }
    },

    lastMessageId(channelId) {
      let newest = null;
      for (const { id } of this.read(channelId)) {
        if (newest === null || BigInt(id) > BigInt(newest)) newest = id;
      }
      return newest;
    },

    /** Remove everything one person said, from every channel. Returns how many messages went. */
    removeAuthor(authorId) {
      let removed = 0;
      for (const channelId of this.channelIds()) {
        const all = [...this.read(channelId)];
        const kept = all.filter((r) => r.author_id !== authorId);
        if (kept.length === all.length) continue;
        removed += all.length - kept.length;
        if (kept.length === 0) fs.rmSync(fileOf(channelId));
        else fs.writeFileSync(fileOf(channelId), kept.map((r) => `${JSON.stringify(r)}
`).join(''));
      }
      return removed;
    },

    channelIds() {
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => f.slice(0, -'.jsonl'.length)).sort();
    },
  };
}

module.exports = { createMessageStore };
