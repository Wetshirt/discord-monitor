const { syncServerRoster, toRosterMember } = require('../lib/event-log/roster');
const guildMemberAdd = require('../events/guildMemberAdd');
const guildMemberRemove = require('../events/guildMemberRemove');
const { syncRoster, upsertMember, markMemberLeft } = require('../lib/event-log/members.js');

jest.mock('../lib/event-log/members.js');

const JOINED = new Date('2025-01-05T08:00:00.000Z');

function discordMember(id, { nickname = null, username = `user-${id}`, bot = false, joinedAt = JOINED } = {}) {
  return { id, nickname, user: { username, bot }, joinedAt };
}

function makeGuild(id, members, { failWith } = {}) {
  return {
    id,
    members: {
      fetch: jest.fn(async () => {
        if (failWith) throw new Error(failWith);
        return new Map(members.map((m) => [m.id, m]));
      }),
    },
  };
}

const clientOf = (...guilds) => ({ guilds: { cache: new Map(guilds.map((g) => [g.id, g])) } });

describe('toRosterMember', () => {
  test('uses the same name as everywhere else: the server nickname first, then the account name', () => {
    expect(toRosterMember(discordMember('a', { nickname: 'Nick', username: 'acct' }))).toEqual({
      id: 'a', name: 'Nick', isBot: false, joinedAt: JOINED,
    });
    expect(toRosterMember(discordMember('b', { username: 'acct' })).name).toBe('acct');
  });

  test('flags machines and copes with a join date Discord did not give', () => {
    const bot = toRosterMember(discordMember('c', { bot: true, joinedAt: null }));

    expect(bot).toMatchObject({ isBot: true, joinedAt: null });
  });
});

describe('syncServerRoster', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    syncRoster.mockResolvedValue({ added: 0, updated: 0, left: 0 });
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('asks Discord for everybody on the server and hands the whole list over', async () => {
    const guild = makeGuild('guild-1', [discordMember('a', { nickname: 'Ann' }), discordMember('b'), discordMember('bot1', { bot: true })]);

    await syncServerRoster(clientOf(guild));

    expect(guild.members.fetch).toHaveBeenCalledTimes(1);
    expect(syncRoster).toHaveBeenCalledTimes(1);
    expect(syncRoster.mock.calls[0][0]).toEqual([
      { id: 'a', name: 'Ann', isBot: false, joinedAt: JOINED },
      { id: 'b', name: 'user-b', isBot: false, joinedAt: JOINED },
      { id: 'bot1', name: 'user-bot1', isBot: true, joinedAt: JOINED },
    ]);
  });

  test('somebody who is in two servers is listed once', async () => {
    const one = makeGuild('guild-1', [discordMember('a'), discordMember('b')]);
    const two = makeGuild('guild-2', [discordMember('a'), discordMember('c')]);

    await syncServerRoster(clientOf(one, two));

    expect(syncRoster.mock.calls[0][0].map((m) => m.id)).toEqual(['a', 'b', 'c']);
  });

  test('if even one server cannot be listed, nobody is synced, so nobody is wrongly marked as gone', async () => {
    const fine = makeGuild('guild-1', [discordMember('a')]);
    const broken = makeGuild('guild-2', [], { failWith: 'timed out' });

    await expect(syncServerRoster(clientOf(fine, broken))).resolves.toBeUndefined();

    expect(syncRoster).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('timed out'));
  });

  test('an empty answer is not believed: a server always has at least the bot in it', async () => {
    await syncServerRoster(clientOf(makeGuild('guild-1', [])));

    expect(syncRoster).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('no members'));
  });

  test('says in the log what changed, so a start can be checked afterwards', async () => {
    syncRoster.mockResolvedValue({ added: 12, updated: 1, left: 2 });

    await syncServerRoster(clientOf(makeGuild('guild-1', [discordMember('a')])));

    expect(console.log).toHaveBeenCalledWith(expect.stringMatching(/12.*1.*2/));
  });
});

describe('members joining and leaving', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('a new member is added as soon as they join', async () => {
    await guildMemberAdd(discordMember('new', { nickname: 'Newcomer' }));

    expect(upsertMember).toHaveBeenCalledWith({ id: 'new', name: 'Newcomer', isBot: false, joinedAt: JOINED });
  });

  test('somebody who leaves is marked as gone, and kept', async () => {
    await guildMemberRemove(discordMember('old'));

    expect(markMemberLeft).toHaveBeenCalledWith('old');
  });

  test('a member Discord only partly knows about can still leave: the id is all it needs', async () => {
    await guildMemberRemove({ id: 'old', partial: true });

    expect(markMemberLeft).toHaveBeenCalledWith('old');
  });
});

describe('syncServerRoster when one server is chosen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    syncRoster.mockResolvedValue({ added: 0, updated: 0, left: 0 });
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    process.env.MONITOR_GUILD_ID = 'guild-1';
  });

  afterEach(() => {
    delete process.env.MONITOR_GUILD_ID;
    jest.restoreAllMocks();
  });

  test('lists only that server, so the test server is not even asked and its members do not come in', async () => {
    const main = makeGuild('guild-1', [discordMember('a'), discordMember('b')]);
    const test = makeGuild('guild-2', [discordMember('test-account')]);

    await syncServerRoster(clientOf(main, test));

    expect(test.members.fetch).not.toHaveBeenCalled();
    expect(syncRoster.mock.calls[0][0].map((m) => m.id)).toEqual(['a', 'b']);
  });

  test('a test server that cannot be listed no longer stops the sync of the real one', async () => {
    const main = makeGuild('guild-1', [discordMember('a')]);
    const test = makeGuild('guild-2', [], { failWith: 'timed out' });

    await syncServerRoster(clientOf(main, test));

    expect(syncRoster).toHaveBeenCalledTimes(1);
  });

  test('if the chosen server is not one the bot is in, nothing is synced, so nobody is marked as gone', async () => {
    await syncServerRoster(clientOf(makeGuild('guild-2', [discordMember('x')])));

    expect(syncRoster).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });
});
