const voiceStateUpdate = require('../events/voiceStateUpdate');
const VoiceSessionManager = require('../lib/utils/VoiceSessionManager');
const { updateRow, createLoggingInfo, appendToTab } = require('../lib/google-sheet/googleSheet.js');
const { trackMember } = require('../lib/event-log/members.js');

jest.mock('../lib/google-sheet/googleSheet.js');
jest.mock('../lib/event-log/members.js');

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

  test('moving between channels writes a voice_move event pointing at the new channel', async () => {
    const client = makeClient();
    const member = makeMember();
    const guild = { id: 'guild-1' };

    await voiceStateUpdate(
      { channelId: 'channel-A', member, guild, client },
      { channelId: 'channel-B', member, guild, client }
    );

    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick',
      expect.any(String),
      'move channel',
      {
        event_type: 'voice_move',
        channel_id: 'channel-B',
        ts_utc: '2026-05-09T08:00:00.000Z',
        payload: JSON.stringify({ guild_id: 'guild-1', from_channel_id: 'channel-A' }),
      }
    );
    // Moving is not a new connection, so "last connect" stays untouched
    expect(updateRow).not.toHaveBeenCalled();
  });

  test('the duration on leave covers the time before the move, as one session', async () => {
    const client = makeClient();
    const member = makeMember();
    const guild = { id: 'guild-1' };

    jest.setSystemTime(new Date('2026-05-09T10:00:00.000Z')); // 18:00 Taipei
    await voiceStateUpdate(
      { channelId: null, client },
      { channelId: 'channel-A', member, guild, client }
    );
    jest.setSystemTime(new Date('2026-05-09T10:10:00.000Z'));
    await voiceStateUpdate(
      { channelId: 'channel-A', member, guild, client },
      { channelId: 'channel-B', member, guild, client }
    );
    jest.setSystemTime(new Date('2026-05-09T10:30:00.000Z'));
    createLoggingInfo.mockClear();
    await voiceStateUpdate(
      { channelId: 'channel-B', member, guild, client },
      { channelId: null, member, guild, client }
    );

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick',
      expect.any(String),
      'leave channel (Duration: 0 小時 30 分鐘 0 秒)',
      expect.objectContaining({ event_type: 'voice_leave', channel_id: 'channel-B' })
    );
  });

  test.each([
    ['mute / deafen / stream inside the same channel', 'channel-A', 'channel-A'],
    ['a state change while not in any channel', null, null],
  ])('writes nothing for %s', async (_label, from, to) => {
    const client = makeClient();
    const member = makeMember();
    const guild = { id: 'guild-1' };

    await voiceStateUpdate(
      { channelId: from, member, guild, client },
      { channelId: to, member, guild, client }
    );

    expect(createLoggingInfo).not.toHaveBeenCalled();
    expect(updateRow).not.toHaveBeenCalled();
  });

  describe('the sessions tab', () => {
    const guild = { id: 'guild-1' };

    test('a finished stay becomes one row with where and when it started and ended', async () => {
      const client = makeClient();
      const member = makeMember();

      await voiceStateUpdate({ channelId: null, client }, { channelId: 'channel-A', member, guild, client });
      jest.setSystemTime(new Date('2026-05-09T09:00:00.000Z'));
      await voiceStateUpdate({ channelId: 'channel-A', member, guild, client }, { channelId: null, member, guild, client });

      expect(appendToTab).toHaveBeenCalledTimes(1);
      expect(appendToTab).toHaveBeenCalledWith('sessions', expect.any(Array), {
        user_id: 'user1',
        name: 'Nick',
        start_utc: '2026-05-09T08:00:00.000Z',
        end_utc: '2026-05-09T09:00:00.000Z',
        start_channel_id: 'channel-A',
        end_channel_id: 'channel-A',
        moves: 0,
        hours: 1,
        approx: false,
        ended_by: 'leave',
        date: '2026-05-09',
        weekday: '週六',
        hour: 16,
      });
    });

    test('moving to another channel does not start a new row: it is counted and the row says where it ended', async () => {
      const client = makeClient();
      const member = makeMember();

      await voiceStateUpdate({ channelId: null, client }, { channelId: 'channel-A', member, guild, client });
      jest.setSystemTime(new Date('2026-05-09T08:30:00.000Z'));
      await voiceStateUpdate({ channelId: 'channel-A', member, guild, client }, { channelId: 'channel-B', member, guild, client });
      jest.setSystemTime(new Date('2026-05-09T09:00:00.000Z'));
      await voiceStateUpdate({ channelId: 'channel-B', member, guild, client }, { channelId: null, member, guild, client });

      expect(appendToTab).toHaveBeenCalledTimes(1);
      expect(appendToTab).toHaveBeenCalledWith('sessions', expect.any(Array), expect.objectContaining({
        start_channel_id: 'channel-A',
        end_channel_id: 'channel-B',
        moves: 1,
        hours: 1,
      }));
    });

    test('someone the bot never saw join leaves without a row: there is no start to record', async () => {
      const client = makeClient();
      const member = makeMember();

      await voiceStateUpdate({ channelId: 'channel-A', member, guild, client }, { channelId: null, member, guild, client });

      expect(appendToTab).not.toHaveBeenCalled();
    });
  });

  describe('the members tab', () => {
    const guild = { id: 'guild-1' };

    test.each([
      ['joins', { channelId: null }, { channelId: 'channel-A' }],
      ['leaves', { channelId: 'channel-A' }, { channelId: null }],
      ['moves', { channelId: 'channel-A' }, { channelId: 'channel-B' }],
    ])('is told the latest name of a person who %s', async (_what, before, after) => {
      const client = makeClient();
      const member = makeMember('user1', 'Nick');

      await voiceStateUpdate({ ...before, member, guild, client }, { ...after, member, guild, client });

      expect(trackMember).toHaveBeenCalledWith('user1', 'Nick');
    });

    test('is not bothered by changes inside the same channel', async () => {
      const client = makeClient();
      const member = makeMember();

      await voiceStateUpdate({ channelId: 'channel-A', member, guild, client }, { channelId: 'channel-A', member, guild, client });

      expect(trackMember).not.toHaveBeenCalled();
    });
  });
});
