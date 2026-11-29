const { createLoggingInfo } = require('../google-sheet/googleSheet.js');

/**
 * Write one row to the log sheet without ever throwing.
 * A failed Sheets write (quota, network, ...) is reported on the console only: an unhandled
 * rejection would crash the whole process, and with it every in-memory voice session.
 *
 * Same arguments as createLoggingInfo.
 */
async function logEvent(id, username, online, action, structured) {
  try {
    await createLoggingInfo(id, username, online, action, structured);
  } catch (err) {
    console.error(`[EventLog] Failed to write "${action}" log row: ${err.message}`);
  }
}

module.exports = { logEvent };
