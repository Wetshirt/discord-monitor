const closeVoiceSessions = require('../lib/utils/closeVoiceSessions');
const VoiceSessionManager = require('../lib/utils/VoiceSessionManager');
const { createLoggingInfo, appendToTab } = require('../lib/google-sheet/googleSheet.js');

jest.mock('../lib/google-sheet/googleSheet.js');

// 2026-05-09 18:12:00 in Asia/Taipei
const SHUTDOWN_AT = new Date('2026-05-09T10:12:00.000Z');

function makeVoiceState(id, channelId) {
  return { id, channelId, member: { id, nickname: `Nick-${id}`, user: { username: id } } };
}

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

describe('closeVoiceSessions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('writes one session_interrupted row for everyone who is in voice with a session', async () => {
    const client = makeClient({
      'guild-1': [makeVoiceState('user1', 'channel-A')],
      'guild-2': [makeVoiceState('user2', 'channel-Z')],
    });
    client.voiceManager.onJoin('user1', '2026/5/9 下午6:00:00');
    client.voiceManager.onJoin('user2', '2026/5/9 下午6:10:00');

    await closeVoiceSessions(client, SHUTDOWN_AT);

    expect(createLoggingInfo).toHaveBeenCalledTimes(2);
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick-user1',
      expect.any(String),
      'session interrupted: bot shutdown (Duration: 0 小時 12 分鐘 0 秒)',
      {
        event_type: 'session_interrupted',
        channel_id: 'channel-A',
        ts_utc: '2026-05-09T10:12:00.000Z',
        payload: JSON.stringify({ guild_id: 'guild-1', reason: 'bot_shutdown' }),
      }
    );
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user2',
      'Nick-user2',
      expect.any(String),
      'session interrupted: bot shutdown (Duration: 0 小時 2 分鐘 0 秒)',
      expect.objectContaining({ channel_id: 'channel-Z' })
    );
  });

  test('writes nothing when nobody is in voice, or when someone in voice has no tracked session', async () => {
    const client = makeClient({
      'guild-1': [makeVoiceState('user1', null), makeVoiceState('user2', 'channel-A')],
      'guild-2': [],
    });
    // user2 is connected but the bot never saw them join: no session to close

    await closeVoiceSessions(client, SHUTDOWN_AT);

    expect(createLoggingInfo).not.toHaveBeenCalled();
  });

  test('ends the sessions it closes, so closing twice never logs the same session twice', async () => {
    const client = makeClient({ 'guild-1': [makeVoiceState('user1', 'channel-A')] });
    client.voiceManager.onJoin('user1', '2026/5/9 下午6:00:00');

    await closeVoiceSessions(client, SHUTDOWN_AT);
    await closeVoiceSessions(client, SHUTDOWN_AT);

    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
  });

  test('flags a session that was already approximate before the shutdown', async () => {
    const client = makeClient({ 'guild-1': [makeVoiceState('user1', 'channel-A')] });
    client.voiceManager.restore('user1', '2026/5/9 下午6:00:00');

    await closeVoiceSessions(client, SHUTDOWN_AT);

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick-user1',
      expect.any(String),
      'session interrupted: bot shutdown (Duration: 0 小時 12 分鐘 0 秒 (approx, bot restarted))',
      expect.objectContaining({
        payload: JSON.stringify({ guild_id: 'guild-1', reason: 'bot_shutdown', approx: true }),
      })
    );
  });

  test('each session cut short by the shutdown also gets its row in the sessions tab', async () => {
    const client = makeClient({ 'guild-1': [makeVoiceState('user1', 'channel-B')] });
    client.voiceManager.onJoin('user1', '2026/5/9 下午6:00:00', {
      startedAt: new Date('2026-05-09T10:00:00.000Z'),
      channelId: 'channel-A',
    });
    client.voiceManager.onMove('user1');

    await closeVoiceSessions(client, SHUTDOWN_AT);

    expect(appendToTab).toHaveBeenCalledTimes(1);
    expect(appendToTab).toHaveBeenCalledWith('sessions', expect.any(Array), expect.objectContaining({
      user_id: 'user1',
      name: 'Nick-user1',
      start_utc: '2026-05-09T10:00:00.000Z',
      end_utc: '2026-05-09T10:12:00.000Z',
      start_channel_id: 'channel-A',
      end_channel_id: 'channel-B',
      moves: 1,
      hours: 0.2,
      ended_by: 'bot_shutdown',
    }));
  });
});

describe('closeVoiceSessions when one server is chosen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.MONITOR_GUILD_ID = 'guild-1';
  });

  afterEach(() => {
    delete process.env.MONITOR_GUILD_ID;
  });

  test('only that server is wrapped up: the other one writes no row, and its session is not ended', async () => {
    const client = makeClient({
      'guild-1': [makeVoiceState('user1', 'channel-A')],
      'guild-2': [makeVoiceState('user2', 'channel-Z')],
    });
    const joined = { startedAt: new Date('2026-05-09T10:00:00.000Z') };
    client.voiceManager.onJoin('user1', '2026/5/9 下午6:00:00', { ...joined, channelId: 'channel-A' });
    client.voiceManager.onJoin('user2', '2026/5/9 下午6:00:00', { ...joined, channelId: 'channel-Z' });

    await closeVoiceSessions(client, SHUTDOWN_AT);

    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
    expect(createLoggingInfo.mock.calls[0][0]).toBe('user1');
    expect(appendToTab).toHaveBeenCalledTimes(1);
    expect(client.voiceManager.peek('user1', '2026/5/9 下午6:05:00')).toBeNull(); // ended
    expect(client.voiceManager.peek('user2', '2026/5/9 下午6:05:00')).not.toBeNull(); // untouched
  });
});
