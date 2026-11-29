const whoIsOnline = require('../commands/who-is-online');
const VoiceSessionManager = require('../lib/utils/VoiceSessionManager');

const MAINTAINER = '405282298360233995';

function makeInteraction({ userId = MAINTAINER, voiceStates = [], voiceManager = new VoiceSessionManager(), guild } = {}) {
  return {
    user: { id: userId },
    guild: guild === undefined ? { voiceStates: { cache: new Map(voiceStates.map((v) => [v.id, v])) } } : guild,
    client: { voiceManager },
    reply: jest.fn(),
  };
}

describe('/who-is-online', () => {
  beforeEach(() => {
    process.env.USER_ID = MAINTAINER;
    jest.useFakeTimers().setSystemTime(new Date('2026-11-29T10:12:00.000Z')); // 18:12 in Asia/Taipei
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('lists who is in voice, where, and for how long, in a reply only the maintainer sees', async () => {
    const voiceManager = new VoiceSessionManager();
    voiceManager.onJoin('user1', '2026/11/29 下午6:00:00');
    voiceManager.onJoin('user2', '2026/11/29 下午6:10:00');
    const interaction = makeInteraction({
      voiceManager,
      voiceStates: [
        { id: 'user1', channelId: 'channel-A' },
        { id: 'user2', channelId: 'channel-B' },
      ],
    });

    await whoIsOnline.execute(interaction);

    expect(interaction.reply).toHaveBeenCalledTimes(1);
    const reply = interaction.reply.mock.calls[0][0];
    expect(reply.ephemeral).toBe(true);
    expect(reply.content).toContain('<@user1>');
    expect(reply.content).toContain('<#channel-A>');
    expect(reply.content).toContain('0 小時 12 分鐘 0 秒');
    expect(reply.content).toContain('<@user2>');
    expect(reply.content).toContain('<#channel-B>');
    expect(reply.content).toContain('0 小時 2 分鐘 0 秒');
  });

  test('anyone else gets a private "no permission" and learns nothing about who is in voice', async () => {
    const voiceManager = new VoiceSessionManager();
    voiceManager.onJoin('user1', '2026/11/29 下午6:00:00');
    const interaction = makeInteraction({
      userId: 'someone-else',
      voiceManager,
      voiceStates: [{ id: 'user1', channelId: 'channel-A' }],
    });

    await whoIsOnline.execute(interaction);

    expect(interaction.reply).toHaveBeenCalledTimes(1);
    const reply = interaction.reply.mock.calls[0][0];
    expect(reply.ephemeral).toBe(true);
    expect(reply.content).toContain('沒有權限');
    expect(reply.content).not.toContain('user1');
    expect(reply.content).not.toContain('channel-A');
  });

  test('when USER_ID is not configured nobody is allowed, instead of failing open or crashing', async () => {
    delete process.env.USER_ID;
    const interaction = makeInteraction({ userId: MAINTAINER, voiceStates: [{ id: 'user1', channelId: 'channel-A' }] });

    await whoIsOnline.execute(interaction);

    const reply = interaction.reply.mock.calls[0][0];
    expect(reply.ephemeral).toBe(true);
    expect(reply.content).toContain('沒有權限');
  });

  test.each([
    ['nobody is in voice', []],
    ['voice states exist but nobody is connected', [{ id: 'user1', channelId: null }]],
  ])('says so plainly when %s, never sends an empty message', async (_label, voiceStates) => {
    const interaction = makeInteraction({ voiceStates });

    await whoIsOnline.execute(interaction);

    const reply = interaction.reply.mock.calls[0][0];
    expect(reply.ephemeral).toBe(true);
    expect(reply.content).toBe('現在沒有人在語音頻道。');
  });

  test('marks a stay that only started at a bot restart as approximate', async () => {
    const voiceManager = new VoiceSessionManager();
    voiceManager.restore('user1', '2026/11/29 下午6:00:00');
    const interaction = makeInteraction({ voiceManager, voiceStates: [{ id: 'user1', channelId: 'channel-A' }] });

    await whoIsOnline.execute(interaction);

    const { content } = interaction.reply.mock.calls[0][0];
    expect(content).toContain('約 0 小時 12 分鐘 0 秒');
    expect(content).toContain('bot 重啟後估算');
  });

  test('does not fail for someone in voice whom the bot has no session for', async () => {
    const interaction = makeInteraction({ voiceStates: [{ id: 'user1', channelId: 'channel-A' }] });

    await expect(whoIsOnline.execute(interaction)).resolves.not.toThrow();

    const { content } = interaction.reply.mock.calls[0][0];
    expect(content).toContain('<@user1>');
    expect(content).toContain('<#channel-A>');
    expect(content).toContain('停留時間不明');
  });

  test('used outside a server there is nothing to list, so it says so instead of failing', async () => {
    const interaction = makeInteraction({ guild: null });

    await whoIsOnline.execute(interaction);

    const reply = interaction.reply.mock.calls[0][0];
    expect(reply.ephemeral).toBe(true);
    expect(reply.content).toBe('這個指令只能在伺服器裡使用。');
  });
});
