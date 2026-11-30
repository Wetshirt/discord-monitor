const {
  monitoredGuildId,
  isMonitored,
  monitoredGuilds,
  onlyMonitored,
  describeMonitoring,
  guildOf,
} = require('../lib/common/monitoredGuild');

const MAIN = '1137609526233809058';
const TEST = '999999999999999999';

describe('when no server is chosen', () => {
  beforeEach(() => {
    delete process.env.MONITOR_GUILD_ID;
  });

  test('every server is watched, exactly like before the setting existed', () => {
    expect(monitoredGuildId()).toBeNull();
    expect(isMonitored(MAIN)).toBe(true);
    expect(isMonitored(TEST)).toBe(true);
  });

  test('even a missing server (a private message) is let through, so nothing changes', () => {
    expect(isMonitored(undefined)).toBe(true);
    expect(isMonitored(null)).toBe(true);
  });

  test('an empty or blank setting counts as not set, as a secret that was never filled in will be', () => {
    process.env.MONITOR_GUILD_ID = '';
    expect(monitoredGuildId()).toBeNull();
    process.env.MONITOR_GUILD_ID = '   ';
    expect(isMonitored(TEST)).toBe(true);
  });

  test('the start-up line says every server is watched', () => {
    expect(describeMonitoring()).toMatch(/every server/i);
  });
});

describe('when a server is chosen', () => {
  beforeEach(() => {
    process.env.MONITOR_GUILD_ID = MAIN;
  });

  afterEach(() => {
    delete process.env.MONITOR_GUILD_ID;
  });

  test('only that server is watched', () => {
    expect(monitoredGuildId()).toBe(MAIN);
    expect(isMonitored(MAIN)).toBe(true);
    expect(isMonitored(TEST)).toBe(false);
  });

  test('a pasted secret with a newline or spaces around it still works', () => {
    process.env.MONITOR_GUILD_ID = ` ${MAIN}\n`;
    expect(monitoredGuildId()).toBe(MAIN);
    expect(isMonitored(MAIN)).toBe(true);
  });

  test('something that belongs to no server, like a private message, is not watched', () => {
    expect(isMonitored(undefined)).toBe(false);
    expect(isMonitored(null)).toBe(false);
  });

  test('the start-up line says which server, so a start can be checked afterwards', () => {
    expect(describeMonitoring()).toContain(MAIN);
  });

  test('from the servers the bot is in, only the chosen one is kept', () => {
    const client = { guilds: { cache: new Map([[MAIN, { id: MAIN }], [TEST, { id: TEST }]]) } };

    expect(monitoredGuilds(client).map((g) => g.id)).toEqual([MAIN]);
  });
});

describe('monitoredGuilds without a choice', () => {
  test('keeps every server', () => {
    delete process.env.MONITOR_GUILD_ID;
    const client = { guilds: { cache: new Map([[MAIN, { id: MAIN }], [TEST, { id: TEST }]]) } };

    expect(monitoredGuilds(client).map((g) => g.id)).toEqual([MAIN, TEST]);
  });
});

describe('onlyMonitored', () => {
  afterEach(() => {
    delete process.env.MONITOR_GUILD_ID;
  });

  test('lets an event of the chosen server through, with all its arguments, and gives back what the handler gives', async () => {
    process.env.MONITOR_GUILD_ID = MAIN;
    const handler = jest.fn(async () => 'done');
    const guarded = onlyMonitored((a) => a.guildId, handler);

    await expect(guarded({ guildId: MAIN }, 'second')).resolves.toBe('done');

    expect(handler).toHaveBeenCalledWith({ guildId: MAIN }, 'second');
  });

  test('drops an event of any other server without calling the handler at all', async () => {
    process.env.MONITOR_GUILD_ID = MAIN;
    const handler = jest.fn();
    const guarded = onlyMonitored((a) => a.guildId, handler);

    await guarded({ guildId: TEST });
    await guarded({ guildId: undefined }); // a private message

    expect(handler).not.toHaveBeenCalled();
  });

  test('with no server chosen, nothing is dropped', async () => {
    const handler = jest.fn();
    const guarded = onlyMonitored((a) => a.guildId, handler);

    await guarded({ guildId: TEST });
    await guarded({});

    expect(handler).toHaveBeenCalledTimes(2);
  });

  test('an event whose server cannot be worked out is dropped when a server is chosen, never guessed', async () => {
    process.env.MONITOR_GUILD_ID = MAIN;
    const handler = jest.fn();
    const guarded = onlyMonitored(() => { throw new Error('odd object'); }, handler);

    await expect(guarded({})).resolves.toBeUndefined();

    expect(handler).not.toHaveBeenCalled();
  });

  test('the check is made again for every event, so changing the setting needs no new wrapper', async () => {
    const handler = jest.fn();
    const guarded = onlyMonitored((a) => a.guildId, handler);

    process.env.MONITOR_GUILD_ID = MAIN;
    await guarded({ guildId: TEST });
    delete process.env.MONITOR_GUILD_ID;
    await guarded({ guildId: TEST });

    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe('guildOf: which server an event belongs to', () => {
  test('a voice change: the server of the new state, or of the old one when the new one has none', () => {
    expect(guildOf.voiceState({ guild: { id: TEST } }, { guild: { id: MAIN } })).toBe(MAIN);
    expect(guildOf.voiceState({ guild: { id: MAIN } }, {})).toBe(MAIN);
    expect(guildOf.voiceState({}, {})).toBeUndefined();
  });

  test('a message, also one Discord only partly knows about: its guildId is always there', () => {
    expect(guildOf.message({ guildId: MAIN })).toBe(MAIN);
    expect(guildOf.message({ guild: { id: MAIN } })).toBe(MAIN);
    expect(guildOf.message({ id: 'private message' })).toBeUndefined();
  });

  test('a reaction: the server of the message it was put on', () => {
    expect(guildOf.reaction({ message: { guildId: MAIN } })).toBe(MAIN);
    expect(guildOf.reaction({ message: { guild: { id: MAIN } } })).toBe(MAIN);
    expect(guildOf.reaction({})).toBeUndefined();
  });

  test('a member joining or leaving, also a partial one', () => {
    expect(guildOf.member({ guild: { id: MAIN } })).toBe(MAIN);
    expect(guildOf.member({ id: 'partial' })).toBeUndefined();
  });

  test('a member being updated: the new state, or the old one', () => {
    expect(guildOf.memberUpdate({ guild: { id: TEST } }, { guild: { id: MAIN } })).toBe(MAIN);
    expect(guildOf.memberUpdate({ guild: { id: MAIN } }, {})).toBe(MAIN);
  });
});
