const voiceStateUpdate = require('../events/voiceStateUpdate');
const VoiceSessionManager = require('../lib/utils/VoiceSessionManager');
const { updateRow, createLoggingInfo } = require('../lib/google-sheet/googleSheet.js');

jest.mock('../lib/google-sheet/googleSheet.js');

const NOW = new Date('2026-05-09T08:00:00.000Z');

function makeMember(id = 'user1', nickname = 'Nick') {
  return { id, nickname, user: { username: 'username1' } };
}

function makeClient() {
  return { voiceManager: new VoiceSessionManager() };
}

describe('voiceStateUpdate structured logging', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(NOW);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('join writes a voice_join event with channel_id, UTC ISO time and guild payload', async () => {
    const client = makeClient();
    const member = makeMember();
    const oldState = { channelId: null, client };
    const newState = { channelId: 'channel-A', member, guild: { id: 'guild-1' }, client };

    await voiceStateUpdate(oldState, newState);

    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick',
      expect.any(String),
      'enter channel',
      {
        event_type: 'voice_join',
        channel_id: 'channel-A',
        ts_utc: '2026-05-09T08:00:00.000Z',
        payload: JSON.stringify({ guild_id: 'guild-1' }),
      }
    );
    expect(updateRow).toHaveBeenCalledTimes(1);
  });

  test('leave writes a voice_leave event for the channel that was left, keeping the legacy duration text', async () => {
    const client = makeClient();
    const member = makeMember();
    const guild = { id: 'guild-1' };

    await voiceStateUpdate(
      { channelId: null, client },
      { channelId: 'channel-A', member, guild, client }
    );
    jest.setSystemTime(new Date('2026-05-09T09:00:00.000Z'));
    createLoggingInfo.mockClear();

    await voiceStateUpdate(
      { channelId: 'channel-A', member, guild, client },
      { channelId: null, member, guild, client }
    );

    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick',
      expect.any(String),
      'leave channel (Duration: 1 小時 0 分鐘 0 秒)',
      {
        event_type: 'voice_leave',
        channel_id: 'channel-A',
        ts_utc: '2026-05-09T09:00:00.000Z',
        payload: JSON.stringify({ guild_id: 'guild-1' }),
      }
    );
  });

  test('the legacy online text and ts_utc describe the same instant', async () => {
    const client = makeClient();

    await voiceStateUpdate(
      { channelId: null, client },
      { channelId: 'channel-A', member: makeMember(), guild: { id: 'guild-1' }, client }
    );

    const [, , online, , structured] = createLoggingInfo.mock.calls[0];
    expect(online).toBe(new Date(structured.ts_utc).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' }));
  });
});
