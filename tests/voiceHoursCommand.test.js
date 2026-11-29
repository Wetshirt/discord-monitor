const voiceHours = require('../commands/voice-hours');
const { SESSION_COLUMNS } = require('../lib/event-log/sessionRow');
const { getRowsOfTab } = require('../lib/google-sheet/googleSheet.js');

jest.mock('../lib/google-sheet/googleSheet.js');

const MAINTAINER = '405282298360233995';

// What the sheet hands back: rows that give their values, as text, through get()
const row = (userId, date, hours, approx = 'FALSE') => {
  const values = { user_id: userId, date, hours: String(hours), approx };
  return { get: (key) => values[key] };
};

function makeInteraction({ userId = MAINTAINER, period = null, member = null } = {}) {
  return {
    user: { id: userId },
    options: {
      getString: jest.fn((name) => (name === 'period' ? period : null)),
      getUser: jest.fn((name) => (name === 'member' ? member : null)),
    },
    deferReply: jest.fn(),
    editReply: jest.fn(),
    reply: jest.fn(),
  };
}

const replyText = (interaction) => interaction.editReply.mock.calls[0][0].content;

describe('/voice-hours', () => {
  beforeEach(() => {
    process.env.USER_ID = MAINTAINER;
    getRowsOfTab.mockReset();
    jest.useFakeTimers().setSystemTime(new Date('2026-11-29T10:00:00.000Z')); // Sunday evening in Taipei
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('ranks this week by default, in a reply only the maintainer sees', async () => {
    getRowsOfTab.mockResolvedValue([
      row('a', '2026-11-23', 1),
      row('b', '2026-11-24', 3),
      row('a', '2026-11-29', 1.5),
      row('c', '2026-11-16', 9), // last week, not counted
    ]);
    const interaction = makeInteraction();

    await voiceHours.execute(interaction);

    expect(getRowsOfTab).toHaveBeenCalledWith('sessions', SESSION_COLUMNS);
    // reading the sheet takes a moment: Discord is answered first, privately
    expect(interaction.deferReply).toHaveBeenCalledWith({ ephemeral: true });
    const text = replyText(interaction);
    expect(text).toContain('**本週語音時數排行**');
    expect(text.split('\n')[1]).toBe('1. <@b> ██████████ 3 小時');
    expect(text.split('\n')[2]).toBe('2. <@a> ████████ 2 小時 30 分');
    expect(text).not.toContain('<@c>');
  });

  test('takes the period the maintainer picked', async () => {
    getRowsOfTab.mockResolvedValue([row('a', '2026-11-23', 1), row('b', '2026-11-18', 2)]);
    const interaction = makeInteraction({ period: 'last_week' });

    await voiceHours.execute(interaction);

    const text = replyText(interaction);
    expect(text).toContain('**上週語音時數排行**');
    expect(text).toContain('<@b>');
    expect(text).not.toContain('<@a>');
  });

  test('can be limited to one member', async () => {
    getRowsOfTab.mockResolvedValue([row('a', '2026-11-23', 1), row('b', '2026-11-23', 2)]);
    const interaction = makeInteraction({ member: { id: 'b' } });

    await voiceHours.execute(interaction);

    const text = replyText(interaction);
    expect(text).toContain('<@b>');
    expect(text).not.toContain('<@a>');
  });

  test('says plainly when the period has no sessions, or the tab is empty', async () => {
    getRowsOfTab.mockResolvedValue([row('a', '2026-10-01', 1)]);
    const interaction = makeInteraction();

    await voiceHours.execute(interaction);

    expect(replyText(interaction)).toBe('本週沒有語音紀錄。');
  });

  test('marks approximate time', async () => {
    getRowsOfTab.mockResolvedValue([row('a', '2026-11-23', 1, 'TRUE')]);
    const interaction = makeInteraction();

    await voiceHours.execute(interaction);

    expect(replyText(interaction)).toContain('（含近似）');
  });

  test('anyone else gets a private "no permission", and the sheet is not even read', async () => {
    getRowsOfTab.mockResolvedValue([row('a', '2026-11-23', 1)]);
    const interaction = makeInteraction({ userId: 'someone-else' });

    await voiceHours.execute(interaction);

    expect(getRowsOfTab).not.toHaveBeenCalled();
    expect(interaction.deferReply).not.toHaveBeenCalled();
    expect(interaction.reply).toHaveBeenCalledWith({ content: '你沒有權限使用這個指令。', ephemeral: true });
  });

  test('when USER_ID is not configured nobody is allowed', async () => {
    delete process.env.USER_ID;
    const interaction = makeInteraction({ userId: MAINTAINER });

    await voiceHours.execute(interaction);

    expect(getRowsOfTab).not.toHaveBeenCalled();
    expect(interaction.reply).toHaveBeenCalledWith({ content: '你沒有權限使用這個指令。', ephemeral: true });
  });

  test('a sheet that cannot be read is reported to the maintainer, not thrown', async () => {
    getRowsOfTab.mockRejectedValue(new Error('network down'));
    const interaction = makeInteraction();

    await expect(voiceHours.execute(interaction)).resolves.toBeUndefined();

    expect(replyText(interaction)).toBe('讀取資料失敗，請稍後再試。');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('network down'));
  });
});
