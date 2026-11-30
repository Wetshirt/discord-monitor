const restoreVoiceSessions = require('../lib/utils/restoreVoiceSessions');
const voiceStateUpdate = require('../events/voiceStateUpdate');
const VoiceSessionManager = require('../lib/utils/VoiceSessionManager');
const { createLoggingInfo, appendToTab } = require('../lib/google-sheet/googleSheet.js');
const { trackMember } = require('../lib/event-log/members.js');

jest.mock('../lib/google-sheet/googleSheet.js');
jest.mock('../lib/event-log/members.js');

// 2026-11-29 18:00:00 in Asia/Taipei
const BOT_START = new Date('2026-11-29T10:00:00.000Z');

function makeClient(guildVoiceStates) {
  const guilds = new Map();
  Object.entries(guildVoiceStates).forEach(([guildId, voiceStates]) => {
    guilds.set(guildId, {
      id: guildId,
      voiceStates: { cache: new Map(voiceStates.map((vs) => [vs.id, vs])) },
    });
  });
  return { voiceManager: new VoiceSessionManager(), guilds: { cache: guilds } };
}

async function userLeaves(client, userId, channelId, guildId = 'guild-1') {
  const member = { id: userId, nickname: `Nick-${userId}`, user: { username: userId } };
  const guild = { id: guildId };
  await voiceStateUpdate(
    { channelId, member, guild, client },
    { channelId: null, member, guild, client }
  );
}

describe('restoreVoiceSessions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('someone already in voice when the bot starts gets a duration, not N/A, when they leave', async () => {
    const client = makeClient({ 'guild-1': [{ id: 'user1', channelId: 'channel-A' }] });

    restoreVoiceSessions(client, BOT_START);

    jest.setSystemTime(new Date('2026-11-29T10:12:00.000Z')); // 18:12 Taipei
    await userLeaves(client, 'user1', 'channel-A');

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick-user1',
      expect.any(String),
      expect.stringContaining('Duration: 0 小時 12 分鐘 0 秒'),
      expect.any(Object)
    );
  });

  test('when nobody is in voice at startup, leaving later is still N/A (nothing was invented)', async () => {
    const client = makeClient({
      'guild-1': [{ id: 'user1', channelId: null }], // known to the cache but not connected
      'guild-2': [],
    });

    restoreVoiceSessions(client, BOT_START);

    jest.setSystemTime(new Date('2026-11-29T10:12:00.000Z'));
    await userLeaves(client, 'user1', 'channel-A');

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick-user1',
      expect.any(String),
      'leave channel (Duration: N/A)',
      expect.any(Object)
    );
  });

  test('never overwrites a real session that is already being tracked', async () => {
    const client = makeClient({ 'guild-1': [{ id: 'user1', channelId: 'channel-A' }] });
    client.voiceManager.onJoin('user1', '2026/11/29 下午5:50:00'); // joined live, 10 min before the scan

    restoreVoiceSessions(client, BOT_START);

    jest.setSystemTime(new Date('2026-11-29T10:12:00.000Z'));
    await userLeaves(client, 'user1', 'channel-A');

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick-user1',
      expect.any(String),
      expect.stringContaining('Duration: 0 小時 22 分鐘 0 秒'),
      expect.any(Object)
    );
  });

  test('a restored session leaves with an approximate duration, flagged in both the legacy text and the payload', async () => {
    const client = makeClient({ 'guild-1': [{ id: 'user1', channelId: 'channel-A' }] });

    restoreVoiceSessions(client, BOT_START);

    jest.setSystemTime(new Date('2026-11-29T10:12:00.000Z'));
    await userLeaves(client, 'user1', 'channel-A');

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick-user1',
      expect.any(String),
      'leave channel (Duration: 0 小時 12 分鐘 0 秒 (approx, bot restarted))',
      expect.objectContaining({
        event_type: 'voice_leave',
        payload: JSON.stringify({ guild_id: 'guild-1', approx: true }),
      })
    );
  });

  test('the approximation applies to one session only: the next live session is exact', async () => {
    const client = makeClient({ 'guild-1': [{ id: 'user1', channelId: 'channel-A' }] });
    restoreVoiceSessions(client, BOT_START);

    jest.setSystemTime(new Date('2026-11-29T10:12:00.000Z'));
    await userLeaves(client, 'user1', 'channel-A');

    const member = { id: 'user1', nickname: 'Nick-user1', user: { username: 'user1' } };
    const guild = { id: 'guild-1' };
    await voiceStateUpdate({ channelId: null, client }, { channelId: 'channel-A', member, guild, client });
    jest.setSystemTime(new Date('2026-11-29T10:42:00.000Z'));
    createLoggingInfo.mockClear();
    await userLeaves(client, 'user1', 'channel-A');

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick-user1',
      expect.any(String),
      'leave channel (Duration: 0 小時 30 分鐘 0 秒)',
      expect.objectContaining({ payload: JSON.stringify({ guild_id: 'guild-1' }) })
    );
  });

  test('a restored session stays approximate when the person moves to another channel before leaving', async () => {
    const client = makeClient({ 'guild-1': [{ id: 'user1', channelId: 'channel-A' }] });
    restoreVoiceSessions(client, BOT_START);

    const member = { id: 'user1', nickname: 'Nick-user1', user: { username: 'user1' } };
    const guild = { id: 'guild-1' };
    jest.setSystemTime(new Date('2026-11-29T10:05:00.000Z'));
    await voiceStateUpdate(
      { channelId: 'channel-A', member, guild, client },
      { channelId: 'channel-B', member, guild, client }
    );
    jest.setSystemTime(new Date('2026-11-29T10:12:00.000Z'));
    createLoggingInfo.mockClear();
    await userLeaves(client, 'user1', 'channel-B');

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick-user1',
      expect.any(String),
      'leave channel (Duration: 0 小時 12 分鐘 0 秒 (approx, bot restarted))',
      expect.objectContaining({
        payload: JSON.stringify({ guild_id: 'guild-1', approx: true }),
      })
    );
  });

  test('writes one session_restored row for each person it starts tracking, so "who is where" survives a restart', async () => {
    const client = makeClient({
      'guild-1': [{ id: 'user1', channelId: 'channel-A', member: { id: 'user1', nickname: 'Nick-user1', user: { username: 'user1' } } }],
      'guild-2': [{ id: 'user2', channelId: 'channel-Z' }],
    });

    await restoreVoiceSessions(client, BOT_START);

    expect(createLoggingInfo).toHaveBeenCalledTimes(2);
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick-user1',
      expect.any(String),
      'session restored: bot restarted',
      {
        event_type: 'session_restored',
        channel_id: 'channel-A',
        ts_utc: '2026-11-29T10:00:00.000Z',
        payload: JSON.stringify({ guild_id: 'guild-1' }),
      }
    );
    // the member is not always in the cache right after a start: the id is what matters
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user2',
      'Unknown',
      expect.any(String),
      'session restored: bot restarted',
      expect.objectContaining({ event_type: 'session_restored', channel_id: 'channel-Z' })
    );
  });

  test('writes no session_restored row when nobody is in voice, or when the person is already being tracked', async () => {
    const empty = makeClient({ 'guild-1': [{ id: 'user1', channelId: null }], 'guild-2': [] });
    await restoreVoiceSessions(empty, BOT_START);
    expect(createLoggingInfo).not.toHaveBeenCalled();

    const tracked = makeClient({ 'guild-1': [{ id: 'user1', channelId: 'channel-A' }] });
    tracked.voiceManager.onJoin('user1', '2026/11/29 下午5:50:00'); // a real session, joined live
    await restoreVoiceSessions(tracked, BOT_START);
    expect(createLoggingInfo).not.toHaveBeenCalled();
  });

  test('the sessions are already registered while the rows are still being written', () => {
    createLoggingInfo.mockReturnValue(new Promise(() => {})); // the Sheet never answers
    const client = makeClient({ 'guild-1': [{ id: 'user1', channelId: 'channel-A' }] });

    restoreVoiceSessions(client, BOT_START); // deliberately not awaited

    expect(client.voiceManager.peek('user1', '2026/11/29 下午6:05:00')).toEqual({
      duration: '0 小時 5 分鐘 0 秒',
      approx: true,
    });
    createLoggingInfo.mockReset();
  });

  test('a failing write is reported but never stops the restore', async () => {
    createLoggingInfo.mockRejectedValue(new Error('quota exceeded'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const client = makeClient({
      'guild-1': [{ id: 'user1', channelId: 'channel-A' }, { id: 'user2', channelId: 'channel-A' }],
    });

    await expect(restoreVoiceSessions(client, BOT_START)).resolves.toBeUndefined();

    expect(client.voiceManager.peek('user1', '2026/11/29 下午6:05:00')).not.toBeNull();
    expect(client.voiceManager.peek('user2', '2026/11/29 下午6:05:00')).not.toBeNull();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('quota exceeded'));
    createLoggingInfo.mockReset();
    jest.restoreAllMocks();
  });

  test('a stay that started with the restart gets a row that starts at the restart and is flagged approximate', async () => {
    const client = makeClient({ 'guild-1': [{ id: 'user1', channelId: 'channel-A' }] });
    await restoreVoiceSessions(client, BOT_START);

    jest.setSystemTime(new Date('2026-11-29T10:12:00.000Z'));
    await userLeaves(client, 'user1', 'channel-A');

    expect(appendToTab).toHaveBeenCalledWith('sessions', expect.any(Array), expect.objectContaining({
      user_id: 'user1',
      start_utc: '2026-11-29T10:00:00.000Z',
      end_utc: '2026-11-29T10:12:00.000Z',
      start_channel_id: 'channel-A',
      approx: true,
      hours: 0.2,
    }));
  });

  test('tells the members tab who it started tracking, with the name when it is known', async () => {
    const client = makeClient({
      'guild-1': [{ id: 'user1', channelId: 'channel-A', member: { id: 'user1', nickname: 'Nick-user1', user: { username: 'user1' } } }],
    });

    await restoreVoiceSessions(client, BOT_START);

    expect(trackMember).toHaveBeenCalledWith('user1', 'Nick-user1');
  });
});

describe('restoreVoiceSessions when one server is chosen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.MONITOR_GUILD_ID = 'guild-1';
  });

  afterEach(() => {
    delete process.env.MONITOR_GUILD_ID;
  });

  test('only the people in that server get a session and a row; those in the test server are left alone', async () => {
    const client = makeClient({
      'guild-1': [{ id: 'user1', channelId: 'channel-A' }],
      'guild-2': [{ id: 'user2', channelId: 'channel-Z' }],
    });

    await restoreVoiceSessions(client, BOT_START);

    expect(client.voiceManager.peek('user1', '2026/11/29 下午6:05:00')).not.toBeNull();
    expect(client.voiceManager.peek('user2', '2026/11/29 下午6:05:00')).toBeNull();
    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
    expect(createLoggingInfo).toHaveBeenCalledWith('user1', expect.any(String), expect.any(String), expect.any(String), expect.any(Object));
  });
});
