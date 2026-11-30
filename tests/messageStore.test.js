const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMessageStore } = require('../lib/history/messageStore');

const record = (id, channelId, authorId = 'a1', content = `text ${id}`) => ({
  id, channel_id: channelId, author_id: authorId, author_is_bot: false,
  ts_utc: '2026-11-29T10:00:00.000Z', content, reply_to_id: null, has_attachments: false,
});

describe('messageStore', () => {
  let dir;
  let store;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'history-'));
    store = createMessageStore(path.join(dir, 'messages'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('what was appended can be read back, in order, and survives opening the store again', () => {
    store.append('c1', [record('10', 'c1'), record('11', 'c1')]);
    store.append('c1', [record('12', 'c1')]);

    const again = createMessageStore(path.join(dir, 'messages'));
    expect([...again.read('c1')].map((r) => r.id)).toEqual(['10', '11', '12']);
    expect(again.channelIds()).toEqual(['c1']);
  });

  test('it knows the newest message it holds for each channel, so a pull can carry on from there', () => {
    expect(store.lastMessageId('c1')).toBeNull();

    store.append('c1', [record('9', 'c1'), record('100', 'c1'), record('20', 'c1')]);
    store.append('c2', [record('5', 'c2')]);

    // compared as numbers, not as text: '100' is newer than '20'
    expect(store.lastMessageId('c1')).toBe('100');
    expect(store.lastMessageId('c2')).toBe('5');
  });

  test('everything one person said can be removed from every channel, and nothing anybody else said', () => {
    store.append('c1', [record('1', 'c1', 'leaver'), record('2', 'c1', 'stays')]);
    store.append('c2', [record('3', 'c2', 'leaver')]);

    const removed = store.removeAuthor('leaver');

    expect(removed).toBe(2);
    expect([...store.read('c1')].map((r) => r.id)).toEqual(['2']);
    expect([...store.read('c2')]).toEqual([]);
    expect(store.lastMessageId('c2')).toBeNull();
  });
});
