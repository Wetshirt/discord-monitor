const { logSession } = require('../lib/event-log/logSession');
const { SESSION_COLUMNS } = require('../lib/event-log/sessionRow');
const { appendToTab } = require('../lib/google-sheet/googleSheet.js');

jest.mock('../lib/google-sheet/googleSheet.js');

const stay = {
  userId: 'user1',
  name: 'Nick',
  session: { startedAt: new Date('2026-11-29T10:00:00.000Z'), startChannelId: 'channel-A', moves: 0, approx: false },
  endedAt: new Date('2026-11-29T10:12:00.000Z'),
  endChannelId: 'channel-A',
  endedBy: 'leave',
};

describe('logSession', () => {
  beforeEach(() => {
    appendToTab.mockReset();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('adds the stay to the sessions tab, with the tab created from the shared column list', async () => {
    await logSession(stay);

    expect(appendToTab).toHaveBeenCalledTimes(1);
    expect(appendToTab).toHaveBeenCalledWith(
      'sessions',
      SESSION_COLUMNS,
      expect.objectContaining({ user_id: 'user1', name: 'Nick', hours: 0.2, ended_by: 'leave' })
    );
  });

  test('writes nothing for a stay whose start instant is unknown', async () => {
    await logSession({ ...stay, session: { ...stay.session, startedAt: undefined } });

    expect(appendToTab).not.toHaveBeenCalled();
  });

  test('a failed write is reported, never thrown: a lost row must not take the bot down', async () => {
    appendToTab.mockRejectedValue(new Error('quota exceeded'));

    await expect(logSession(stay)).resolves.toBeUndefined();

    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('quota exceeded'));
  });
});
