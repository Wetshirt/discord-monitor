const fs = require('fs');
const os = require('os');
const path = require('path');
const { pullHistory } = require('../lib/history/pullHistory');
const { createMessageStore } = require('../lib/history/messageStore');
const { createFakeRest, manyMessages } = require('./helpers/fakeDiscordRest');

const GUILD = '4400000000000000001';

describe('pullHistory', () => {
  let dir;
  let store;

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-'));
    store = createMessageStore(path.join(dir, 'messages'));
  });
  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('counts every message of a channel, however many pages it takes', async () => {
    const rest = createFakeRest([{ id: 'c1', name: 'general', messages: manyMessages('c1', 250) }]);

    const summary = await pullHistory({ rest, guildId: GUILD });

    expect(summary.total).toBe(250);
    expect(summary.channels).toEqual([expect.objectContaining({ id: 'c1', name: 'general', messages: 250 })]);
  });

  test('without apply it only counts: nothing is written, not even the folder', async () => {
    const rest = createFakeRest([{ id: 'c1', messages: manyMessages('c1', 5) }]);

    await pullHistory({ rest, guildId: GUILD, store, apply: false });

    expect(fs.existsSync(path.join(dir, 'messages'))).toBe(false);
  });

  test('with apply every message is kept, as the whitelisted record and not as Discord sent it', async () => {
    const rest = createFakeRest([{ id: 'c1', messages: manyMessages('c1', 150) }]);

    await pullHistory({ rest, guildId: GUILD, store, apply: true });

    const kept = [...store.read('c1')];
    expect(kept).toHaveLength(150);
    expect(Object.keys(kept[0]).sort()).toEqual(
      ['author_id', 'author_is_bot', 'channel_id', 'content', 'has_attachments', 'id', 'reply_to_id', 'ts_utc'],
    );
    expect(JSON.stringify(kept)).not.toContain('real_account_name');
  });

  test('a second pull carries on after the newest message it holds: nothing twice, and it does not start over', async () => {
    const messages = manyMessages('c1', 120);
    const rest = createFakeRest([{ id: 'c1', messages: messages.slice(0, 100) }]);
    await pullHistory({ rest, guildId: GUILD, store, apply: true });

    // 20 more were written in the meantime
    const later = createFakeRest([{ id: 'c1', messages }]);
    const summary = await pullHistory({ rest: later, guildId: GUILD, store, apply: true });

    expect(summary.total).toBe(20);
    expect([...store.read('c1')].map((r) => r.id)).toEqual(messages.map((m) => m.id));
    const firstAsk = later.calls.find((c) => c.query.after !== undefined);
    expect(firstAsk.query.after).toBe(messages[99].id);
  });

  test('people on the exclusion list are not kept and not counted; how many were left out is reported', async () => {
    const mine = manyMessages('c1', 3);
    const theirs = manyMessages('c1', 2, { author: { id: 'opted-out', username: 'x', bot: false } });
    const rest = createFakeRest([{ id: 'c1', messages: [...mine, ...theirs] }]);

    const summary = await pullHistory({ rest, guildId: GUILD, store, apply: true, exclude: ['opted-out'] });

    expect(summary.total).toBe(3);
    expect(summary.excluded).toBe(2);
    expect([...store.read('c1')].map((r) => r.id)).toEqual(mine.map((m) => m.id));
  });

  test('only what people wrote is kept: join notices, pin notices and the like are skipped', async () => {
    const written = manyMessages('c1', 2);
    const reply = manyMessages('c1', 1, { type: 19, message_reference: { message_id: written[0].id } });
    const notices = [
      ...manyMessages('c1', 1, { type: 7, content: '' }), // someone joined
      ...manyMessages('c1', 1, { type: 6, content: '' }), // a message was pinned
    ];
    const rest = createFakeRest([{ id: 'c1', messages: [...written, ...notices, ...reply] }]);

    const summary = await pullHistory({ rest, guildId: GUILD, store, apply: true });

    expect(summary.total).toBe(3);
    expect(summary.skipped).toBe(2);
    expect([...store.read('c1')].map((r) => r.id)).toEqual([...written, ...reply].map((m) => m.id));
  });

  test('a channel the bot may not read is reported and skipped, and the others are still pulled', async () => {
    const rest = createFakeRest([
      { id: 'c1', name: 'general', messages: manyMessages('c1', 4) },
      { id: 'c2', name: 'staff-only', denied: true, messages: [] },
      { id: 'c3', name: 'games', messages: manyMessages('c3', 6) },
    ]);

    const summary = await pullHistory({ rest, guildId: GUILD, store, apply: true });

    expect(summary.total).toBe(10);
    expect(summary.noAccess).toEqual([{ id: 'c2', name: 'staff-only' }]);
    expect(summary.channels.map((c) => c.id)).toEqual(['c1', 'c3']);
  });

  test('any other failure is not hidden: it stops the pull instead of passing for an empty channel', async () => {
    const rest = createFakeRest([{ id: 'c1', messages: [] }]);
    rest.get = jest.fn().mockRejectedValue(Object.assign(new Error('Internal Server Error'), { status: 500 }));

    await expect(pullHistory({ rest, guildId: GUILD, store, apply: true })).rejects.toThrow('Internal Server Error');
  });

  test('only channels with a chat are read: text, announcement and the chat of a voice channel', async () => {
    const rest = createFakeRest([
      { id: 'text', type: 0, messages: manyMessages('text', 1) },
      { id: 'voice', type: 2, messages: manyMessages('voice', 1) },
      { id: 'category', type: 4, messages: [] },
      { id: 'news', type: 5, messages: manyMessages('news', 1) },
      { id: 'forum', type: 15, messages: [] },
    ]);

    const summary = await pullHistory({ rest, guildId: GUILD });

    expect(summary.channels.map((c) => c.id)).toEqual(['text', 'voice', 'news']);
    expect(rest.calls.map((c) => c.route).join(' ')).not.toMatch(/category|forum/);
  });

  test('it counts the messages that came without any text, so a switched-off Message Content intent shows', async () => {
    const withText = manyMessages('c1', 2);
    const onlyImage = manyMessages('c1', 1, { content: '', attachments: [{ id: '1' }] });
    const nothingAtAll = manyMessages('c1', 3, { content: '' });
    const rest = createFakeRest([{ id: 'c1', messages: [...withText, ...onlyImage, ...nothingAtAll] }]);

    const summary = await pullHistory({ rest, guildId: GUILD });

    expect(summary.total).toBe(6);
    expect(summary.withoutText).toBe(4);
    expect(summary.withoutAnything).toBe(3);
  });
});
