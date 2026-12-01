const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMessageStore } = require('../lib/history/messageStore');
const { readDiscordInstants } = require('../lib/quality/readDiscordInstants');

const record = (id, authorId, iso, isBot = false) => ({
  id, channel_id: 'c1', author_id: authorId, author_is_bot: isBot, ts_utc: iso, content: 'text', reply_to_id: null, has_attachments: false,
});

describe('readDiscordInstants', () => {
  let dir;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'instants-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  test('gives when each person sent a message, from every channel, and leaves bots out: the bot never recorded those either', () => {
    const store = createMessageStore(dir);
    store.append('c1', [record('1', 'a', '2026-11-05T10:00:00.000Z'), record('2', 'bot', '2026-11-05T11:00:00.000Z', true)]);
    store.append('c2', [record('3', 'b', '2026-11-06T10:00:00.000Z')]);

    const instants = readDiscordInstants(dir);

    expect(instants.map((d) => d.toISOString()).sort()).toEqual(['2026-11-05T10:00:00.000Z', '2026-11-06T10:00:00.000Z']);
  });

  test('without a pulled history the answer is null, so the comparison is left out instead of showing zeros', () => {
    expect(readDiscordInstants(path.join(dir, 'nothing-here'))).toBeNull();
    fs.mkdirSync(path.join(dir, 'empty'));
    expect(readDiscordInstants(path.join(dir, 'empty'))).toBeNull();
  });
});
