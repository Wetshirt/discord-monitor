const fs = require('fs');
const os = require('os');
const path = require('path');
const { runPull } = require('../lib/history/runPull');
const { formatSummary } = require('../lib/history/formatSummary');
const { createMessageStore } = require('../lib/history/messageStore');
const { createFakeRest, manyMessages } = require('./helpers/fakeDiscordRest');

const GUILD = '4400000000000000001';

describe('runPull', () => {
  let dir;

  beforeEach(() => {
    process.env.MONITOR_GUILD_ID = GUILD;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-'));
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    delete process.env.MONITOR_GUILD_ID;
    jest.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('refuses to run when no server is chosen, instead of pulling every server the bot is in', async () => {
    delete process.env.MONITOR_GUILD_ID;
    const rest = createFakeRest([{ id: 'c1', messages: manyMessages('c1', 3) }]);

    await expect(runPull({ rest, dataDir: dir, apply: true })).rejects.toThrow(/MONITOR_GUILD_ID/);

    expect(rest.calls).toHaveLength(0);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  test('apply keeps the messages under the data folder, and leaves out the people on exclude-ids.txt', async () => {
    fs.writeFileSync(path.join(dir, 'exclude-ids.txt'), '# opted out\n\n  opted-out  \n');
    const mine = manyMessages('c1', 2);
    const theirs = manyMessages('c1', 1, { author: { id: 'opted-out', username: 'x', bot: false } });
    const rest = createFakeRest([{ id: 'c1', messages: [...mine, ...theirs] }]);

    const summary = await runPull({ rest, dataDir: dir, apply: true });

    const store = createMessageStore(path.join(dir, 'messages'));
    expect([...store.read('c1')].map((r) => r.id)).toEqual(mine.map((m) => m.id));
    expect(summary.excluded).toBe(1);
  });

  test('somebody added to the list later has what was already kept removed too', async () => {
    const earlier = manyMessages('c1', 2, { author: { id: 'changed-mind', username: 'x', bot: false } });
    const others = manyMessages('c1', 1);
    const store = createMessageStore(path.join(dir, 'messages'));
    await runPull({ rest: createFakeRest([{ id: 'c1', messages: [...earlier, ...others] }]), dataDir: dir, apply: true });
    expect([...store.read('c1')]).toHaveLength(3);

    fs.writeFileSync(path.join(dir, 'exclude-ids.txt'), 'changed-mind\n');
    const summary = await runPull({ rest: createFakeRest([{ id: 'c1', messages: [...earlier, ...others] }]), dataDir: dir, apply: true });

    expect([...store.read('c1')].map((r) => r.author_id)).not.toContain('changed-mind');
    expect(summary.purged).toBe(2);
  });

  test('counting leaves the computer exactly as it was: no files, and nothing already kept is removed', async () => {
    const earlier = manyMessages('c1', 2, { author: { id: 'opted-out', username: 'x', bot: false } });
    const store = createMessageStore(path.join(dir, 'messages'));
    store.append('c1', earlier.map((m) => ({ id: m.id, channel_id: 'c1', author_id: 'opted-out' })));
    fs.writeFileSync(path.join(dir, 'exclude-ids.txt'), 'opted-out\n');
    const before = fs.readdirSync(dir, { recursive: true }).sort();

    const summary = await runPull({ rest: createFakeRest([{ id: 'c1', messages: earlier }]), dataDir: dir, apply: false });

    expect(fs.readdirSync(dir, { recursive: true }).sort()).toEqual(before);
    expect([...store.read('c1')]).toHaveLength(2);
    expect(summary.purged).toBe(0);
  });

  test('what is printed is numbers and channel names: never what anybody wrote, nor who they were', async () => {
    const said = manyMessages('c1', 3, { content: 'SECRET WORDS about the surprise party' });
    const summary = await runPull({
      rest: createFakeRest([{ id: 'c1', name: 'general', messages: said }, { id: 'c2', name: 'staff-only', denied: true, messages: [] }]),
      dataDir: dir,
      apply: false,
    });

    const text = formatSummary(summary, { elapsedMs: 2500, apply: false });

    expect(text).toContain('3');
    expect(text).toContain('general');
    expect(text).toContain('staff-only');
    expect(text).not.toContain('SECRET');
    expect(text).not.toContain('3300000000000000001');
    expect(console.log.mock.calls.flat().join(' ')).not.toContain('SECRET');
  });

  test('the output says how many messages came without text, and warns when it is nearly all of them', async () => {
    const empty = manyMessages('c1', 9, { content: '' });
    const summary = await runPull({ rest: createFakeRest([{ id: 'c1', messages: [...empty, ...manyMessages('c1', 1)] }]), dataDir: dir, apply: false });

    const text = formatSummary(summary, { elapsedMs: 1000, apply: false });

    expect(text).toMatch(/without text: 9/i);
    expect(text).toMatch(/Message Content intent/);

    const fine = await runPull({ rest: createFakeRest([{ id: 'c1', messages: [...manyMessages('c1', 9), ...manyMessages('c1', 1, { content: '' })] }]), dataDir: dir, apply: false });
    expect(formatSummary(fine, { elapsedMs: 1000, apply: false })).not.toMatch(/Message Content intent/);
  });
});
