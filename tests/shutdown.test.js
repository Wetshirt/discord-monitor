const createShutdownHandler = require('../lib/common/shutdown');
const VoiceSessionManager = require('../lib/utils/VoiceSessionManager');
const { createLoggingInfo } = require('../lib/google-sheet/googleSheet.js');

jest.mock('../lib/google-sheet/googleSheet.js');

function makeClient({ inVoice = true } = {}) {
  const voiceStates = inVoice
    ? [{ id: 'user1', channelId: 'channel-A', member: { id: 'user1', nickname: 'Nick', user: { username: 'user1' } } }]
    : [];
  const client = {
    voiceManager: new VoiceSessionManager(),
    guilds: {
      cache: new Map([['guild-1', { id: 'guild-1', voiceStates: { cache: new Map(voiceStates.map((v) => [v.id, v])) } }]]),
    },
    destroy: jest.fn(),
  };
  if (inVoice) client.voiceManager.onJoin('user1', '2026/5/9 下午6:00:00');
  return client;
}

describe('graceful shutdown', () => {
  let exit;

  beforeEach(() => {
    jest.clearAllMocks();
    createLoggingInfo.mockReset(); // clearAllMocks keeps implementations such as the never-settling one below
    jest.useFakeTimers().setSystemTime(new Date('2026-05-09T10:12:00.000Z'));
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    exit = jest.fn();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('closes the running sessions first, then disconnects, then exits cleanly', async () => {
    const client = makeClient();
    const shutdown = createShutdownHandler({ client, exit });

    await shutdown('SIGTERM');

    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
    expect(createLoggingInfo).toHaveBeenCalledWith(
      'user1',
      'Nick',
      expect.any(String),
      expect.stringContaining('session interrupted: bot shutdown'),
      expect.objectContaining({ event_type: 'session_interrupted' })
    );
    expect(client.destroy).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
    expect(createLoggingInfo.mock.invocationCallOrder[0]).toBeLessThan(client.destroy.mock.invocationCallOrder[0]);
    expect(client.destroy.mock.invocationCallOrder[0]).toBeLessThan(exit.mock.invocationCallOrder[0]);
  });

  test('with nobody in voice it writes nothing and exits straight away', async () => {
    const client = makeClient({ inVoice: false });
    const shutdown = createShutdownHandler({ client, exit });

    await shutdown('SIGINT');

    expect(createLoggingInfo).not.toHaveBeenCalled();
    expect(client.destroy).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  test('gives up after the timeout when the sheet never answers, and exits with an error code', async () => {
    const client = makeClient();
    createLoggingInfo.mockReturnValue(new Promise(() => {})); // never settles
    const shutdown = createShutdownHandler({ client, exit, timeoutMs: 8000 });

    const done = shutdown('SIGTERM');
    await jest.advanceTimersByTimeAsync(7999);
    expect(exit).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    await done;

    expect(client.destroy).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  test('a second signal while shutting down is ignored, so nothing is logged or exited twice', async () => {
    const client = makeClient();
    const shutdown = createShutdownHandler({ client, exit });

    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')]);

    expect(createLoggingInfo).toHaveBeenCalledTimes(1);
    expect(client.destroy).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });
});
