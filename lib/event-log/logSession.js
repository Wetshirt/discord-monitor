const { appendToTab } = require('../google-sheet/googleSheet.js');
const { buildSessionRow, SESSION_COLUMNS } = require('./sessionRow.js');

/**
 * Add one finished stay to the `sessions` tab without ever throwing.
 * Same rule as logEvent: a failed write is reported on the console only, because an unhandled
 * rejection would take the whole bot down together with every running session.
 *
 * @param {object} stay  see buildSessionRow
 */
async function logSession(stay) {
  const row = buildSessionRow(stay);
  if (!row) return;

  try {
    await appendToTab('sessions', SESSION_COLUMNS, row);
  } catch (err) {
    console.error(`[Sessions] Failed to write a session row: ${err.message}`);
  }
}

module.exports = { logSession };
