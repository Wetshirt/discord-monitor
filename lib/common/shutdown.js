const closeVoiceSessions = require('../utils/closeVoiceSessions');

// The container is started with `--stop-timeout 30` (see the CD workflow): Docker waits that long
// before it sends SIGKILL, so give up a little earlier than that. A single Sheets request can take
// several seconds from the server, so closing the sessions needs more than the default 10 seconds.
const DEFAULT_TIMEOUT_MS = 25000;

/**
 * Build the handler for SIGTERM / SIGINT.
 *
 * @param {object} options
 * @param {object} options.client  discord.js client
 * @param {Function} [options.exit]  injected for tests, defaults to process.exit
 * @param {number} [options.timeoutMs]  how long closing the sessions may take
 * @returns {(signal: string) => Promise<void>}
 */
function createShutdownHandler({ client, exit = process.exit, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  let shuttingDown = false;

  return async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;

    console.log(`[Shutdown] Received ${signal}, closing voice sessions...`);

    let timer;
    const timedOut = new Promise((resolve) => {
      timer = setTimeout(() => resolve('timeout'), timeoutMs);
    });

    const outcome = await Promise.race([
      closeVoiceSessions(client, new Date()).then(() => 'done'),
      timedOut,
    ]);
    clearTimeout(timer);

    client.destroy();

    if (outcome === 'timeout') {
      console.error(`[Shutdown] Closing voice sessions took longer than ${timeoutMs} ms, exiting anyway.`);
      exit(1);
      return;
    }

    console.log('[Shutdown] Done.');
    exit(0);
  };
}

module.exports = createShutdownHandler;
