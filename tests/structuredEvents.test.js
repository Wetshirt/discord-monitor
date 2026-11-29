const messageCreate = require('../events/messageCreate');
const messageReactionAdd = require('../events/messageReactionAdd');
const messageDelete = require('../events/messageDelete');
const guildMemberUpdate = require('../events/guildMemberUpdate');
const changeNickName = require('../lib/user-name/nameMonitor');
const { trackMember } = require('../lib/event-log/members.js');
const { createLoggingInfo } = require('../lib/google-sheet/googleSheet.js');

jest.mock('../lib/google-sheet/googleSheet.js');
jest.mock('../lib/user-name/nameMonitor');
jest.mock('../lib/event-log/members.js');

const NOW = new Date('2026-05-09T08:00:00.000Z');

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(NOW);
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('messageCreate', () => {
  test('logs a msg_create event with the channel and message id, and never the message text', () => {
    const message = {
      id: 'msg-1',
      channelId: 'channel-A',
      guild: { id: 'guild-1' },
      content: 'a private sentence',
      author: { id: 'user1', username: 'name1', bot: false },
    };

    messageCreate(message);

    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'name1',
      expect.any(String),
      'message',
      {
        event_type: 'msg_create',
        channel_id: 'channel-A',
        ts_utc: '2026-05-09T08:00:00.000Z',
        payload: JSON.stringify({ guild_id: 'guild-1', message_id: 'msg-1' }),
      }
    );
    expect(JSON.stringify(createLoggingInfo.mock.calls)).not.toContain('a private sentence');
  });
});

describe('messageReactionAdd', () => {
  const makeReaction = (emoji) => ({
    partial: false,
    emoji,
    message: { id: 'msg-1', channelId: 'channel-A', guild: { id: 'guild-1' } },
  });
  const user = { id: 'user1', username: 'name1', bot: false };

  test('logs a reaction_add event with the channel, message and unicode emoji', async () => {
    await messageReactionAdd(makeReaction({ name: '👍', id: null }), user);

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'name1',
      expect.any(String),
      '👍',
      {
        event_type: 'reaction_add',
        channel_id: 'channel-A',
        ts_utc: '2026-05-09T08:00:00.000Z',
        payload: JSON.stringify({ guild_id: 'guild-1', message_id: 'msg-1', emoji: '👍' }),
      }
    );
  });

  test('a custom emoji also records its emoji_id', async () => {
    await messageReactionAdd(makeReaction({ name: 'party', id: '999' }), user);

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'name1',
      expect.any(String),
      'party',
      expect.objectContaining({
        payload: JSON.stringify({ guild_id: 'guild-1', message_id: 'msg-1', emoji: 'party', emoji_id: '999' }),
      })
    );
  });
});

describe('messageDelete', () => {
  const makeDeletedMessage = (attachments = []) => ({
    partial: false,
    id: 'msg-1',
    channelId: 'channel-A',
    guild: { id: 'guild-1' },
    content: 'a private sentence',
    author: { id: 'user1', username: 'name1' },
    attachments: new Map(attachments.map((a, i) => [String(i), a])),
    channel: { send: jest.fn() },
  });

  test('logs a msg_delete event listing the attachments but never the message text', async () => {
    const message = makeDeletedMessage([
      { url: 'https://cdn.example/report.pdf', contentType: 'application/pdf' },
    ]);

    await messageDelete(message);

    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'name1',
      expect.any(String),
      'Message deleted',
      {
        event_type: 'msg_delete',
        channel_id: 'channel-A',
        ts_utc: '2026-05-09T08:00:00.000Z',
        payload: JSON.stringify({
          guild_id: 'guild-1',
          message_id: 'msg-1',
          attachments: [{ url: 'https://cdn.example/report.pdf', content_type: 'application/pdf' }],
        }),
      }
    );
    expect(JSON.stringify(createLoggingInfo.mock.calls)).not.toContain('a private sentence');
  });

  test('each deleted image gets its own msg_delete_image row, so msg_delete is still counted once per message', async () => {
    const message = makeDeletedMessage([
      { url: 'https://cdn.example/a.png', contentType: 'image/png' },
      { url: 'https://cdn.example/b.jpg', contentType: 'image/jpeg' },
    ]);

    await messageDelete(message);

    const eventTypes = createLoggingInfo.mock.calls.map((call) => call[4].event_type);
    expect(eventTypes.filter((t) => t === 'msg_delete')).toHaveLength(1);
    expect(eventTypes.filter((t) => t === 'msg_delete_image')).toHaveLength(2);

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'name1',
      expect.any(String),
      'deleted image: https://cdn.example/a.png',
      {
        event_type: 'msg_delete_image',
        channel_id: 'channel-A',
        ts_utc: '2026-05-09T08:00:00.000Z',
        payload: JSON.stringify({
          guild_id: 'guild-1',
          message_id: 'msg-1',
          url: 'https://cdn.example/a.png',
        }),
      }
    );
  });
});

describe('guildMemberUpdate nickname logging', () => {
  const makeMembers = (oldNick, newNick, id = 'user1') => {
    const client = { config: { NICKNAME: 'Desired' }, pendingNickChange: null };
    const user = { username: 'name1', tag: 'name1#0001' };
    const guild = { id: 'guild-1' };
    return {
      oldMember: { id, nickname: oldNick, user, guild, client },
      newMember: { id, nickname: newNick, user, guild, client },
    };
  };

  beforeEach(() => {
    process.env.USER_ID = 'someone-else';
  });

  test('logs a nick_change event with the old and new nickname for any member', async () => {
    const { oldMember, newMember } = makeMembers('Old', 'New');

    await guildMemberUpdate(oldMember, newMember);

    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'name1',
      expect.any(String),
      'nickname change: Old -> New',
      expect.objectContaining({
        event_type: 'nick_change',
        ts_utc: '2026-05-09T08:00:00.000Z',
        payload: JSON.stringify({ guild_id: 'guild-1', old_nick: 'Old', new_nick: 'New' }),
      })
    );
  });

  test('the members tab gets the new nickname, or the account name when the nickname was removed', async () => {
    const renamed = makeMembers('Old', 'New');
    await guildMemberUpdate(renamed.oldMember, renamed.newMember);
    expect(trackMember).toHaveBeenLastCalledWith('user1', 'New');

    const removed = makeMembers('Old', null);
    await guildMemberUpdate(removed.oldMember, removed.newMember);
    expect(trackMember).toHaveBeenLastCalledWith('user1', 'name1');
  });

  test('logs nothing when the nickname did not change', async () => {
    const { oldMember, newMember } = makeMembers('Same', 'Same');

    await guildMemberUpdate(oldMember, newMember);

    expect(createLoggingInfo).not.toHaveBeenCalled();
  });

  test('removing a nickname is logged with a null new_nick', async () => {
    const { oldMember, newMember } = makeMembers('Old', null);

    await guildMemberUpdate(oldMember, newMember);

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'name1',
      expect.any(String),
      'nickname change: Old -> (none)',
      expect.objectContaining({
        payload: JSON.stringify({ guild_id: 'guild-1', old_nick: 'Old', new_nick: null }),
      })
    );
  });

  test('the monitored user is still changed back, and the change is logged too', async () => {
    process.env.USER_ID = 'user1';
    const { oldMember, newMember } = makeMembers('Desired', 'Hijacked');

    await guildMemberUpdate(oldMember, newMember);

    expect(changeNickName).toHaveBeenCalledWith('guild-1', 'Desired');
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'name1',
      expect.any(String),
      'nickname change: Desired -> Hijacked',
      expect.objectContaining({ event_type: 'nick_change' })
    );
  });

  test('a change triggered by the bot itself is logged but not changed back again', async () => {
    process.env.USER_ID = 'user1';
    const { oldMember, newMember } = makeMembers('Hijacked', 'Desired');
    newMember.client.pendingNickChange = 'Desired';

    await guildMemberUpdate(oldMember, newMember);

    expect(changeNickName).not.toHaveBeenCalled();
    expect(newMember.client.pendingNickChange).toBeNull();
    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
  });
});

describe('messageDelete for a message the bot never had in its cache (partial)', () => {
  // Discord only sends the ids for these: no author, no text, no attachments.
  const makePartialDeletedMessage = () => ({
    partial: true,
    id: 'msg-9',
    channelId: 'channel-A',
    guild: { id: 'guild-1' },
    author: null,
    attachments: new Map(),
    channel: { send: jest.fn() },
    // a deleted message cannot be fetched any more
    fetch: jest.fn().mockRejectedValue(new Error('Unknown Message')),
  });

  test('still writes one msg_delete row with what Discord does tell us, and does not try to fetch it', async () => {
    const message = makePartialDeletedMessage();

    await messageDelete(message);

    expect(message.fetch).not.toHaveBeenCalled();
    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'Unknown',
      'Unknown',
      expect.any(String),
      'Message deleted',
      {
        event_type: 'msg_delete',
        channel_id: 'channel-A',
        ts_utc: '2026-05-09T08:00:00.000Z',
        payload: JSON.stringify({
          guild_id: 'guild-1',
          message_id: 'msg-9',
          attachments: [],
          partial: true,
        }),
      }
    );
  });
  test('copes with a partial that carries no attachments information at all', async () => {
    const message = { partial: true, id: 'msg-9', channelId: 'channel-A', guild: { id: 'guild-1' } };

    await expect(messageDelete(message)).resolves.toBeUndefined();

    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'Unknown',
      'Unknown',
      expect.any(String),
      'Message deleted',
      expect.objectContaining({
        payload: JSON.stringify({ guild_id: 'guild-1', message_id: 'msg-9', attachments: [], partial: true }),
      })
    );
  });

  test('a message that was cached keeps its exact old payload, with no partial flag', async () => {
    const message = {
      partial: false,
      id: 'msg-1',
      channelId: 'channel-A',
      guild: { id: 'guild-1' },
      author: { id: 'user1', username: 'name1' },
      attachments: new Map(),
      channel: { send: jest.fn() },
    };

    await messageDelete(message);

    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'name1',
      expect.any(String),
      'Message deleted',
      expect.objectContaining({
        payload: JSON.stringify({ guild_id: 'guild-1', message_id: 'msg-1', attachments: [] }),
      })
    );
  });
});

describe('a failing Sheets write is reported, not thrown', () => {
  let errorSpy;

  beforeEach(() => {
    createLoggingInfo.mockRejectedValue(new Error('quota exceeded'));
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  const expectReported = () => {
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('quota exceeded'));
  };

  test('messageCreate', async () => {
    const message = { id: 'm', channelId: 'c', guild: { id: 'g' }, author: { id: 'u', username: 'n', bot: false } };

    await expect(messageCreate(message)).resolves.toBeUndefined();

    expectReported();
  });

  test('messageReactionAdd', async () => {
    const reaction = {
      partial: false,
      emoji: { name: '👍', id: null },
      message: { id: 'm', channelId: 'c', guild: { id: 'g' } },
    };

    await expect(messageReactionAdd(reaction, { id: 'u', username: 'n', bot: false })).resolves.toBeUndefined();

    expectReported();
  });

  test('messageDelete still posts its notice in the channel when the log write fails', async () => {
    const message = {
      partial: false,
      id: 'm',
      channelId: 'c',
      guild: { id: 'g' },
      author: { id: 'u', username: 'n' },
      attachments: new Map([['0', { url: 'https://cdn.example/a.png', contentType: 'image/png' }]]),
      channel: { send: jest.fn() },
    };

    await expect(messageDelete(message)).resolves.toBeUndefined();

    expectReported();
    expect(message.channel.send).toHaveBeenCalledTimes(1);
  });

  test('guildMemberUpdate still changes the monitored nickname back when the log write fails', async () => {
    process.env.USER_ID = 'user1';
    const client = { config: { NICKNAME: 'Desired' }, pendingNickChange: null };
    const user = { username: 'name1', tag: 'name1#0001' };
    const guild = { id: 'guild-1' };

    await guildMemberUpdate(
      { id: 'user1', nickname: 'Desired', user, guild, client },
      { id: 'user1', nickname: 'Hijacked', user, guild, client }
    );

    expectReported();
    expect(changeNickName).toHaveBeenCalledWith('guild-1', 'Desired');
  });
});
