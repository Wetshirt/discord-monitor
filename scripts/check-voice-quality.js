/**
 * Checks how well the event log holds together, and prints numbers: it never writes to the sheet.
 *
 *   node scripts/check-voice-quality.js
 *
 * It reads the event log and the `sessions` tab (a missing tab is not created), and, when the
 * history was pulled onto this computer (scripts/pull-history.js --apply), compares the messages of
 * each month with Discord's. What it prints is counts and rates, never an ID or a name.
 * See docs/specs/voice-quality.md for what every number means.
 */
require('dotenv').config({ path: process.env.NODE_ENV === 'test' ? '.env.test' : '.env' });
const path = require('path');
const { monitoredGuildId } = require('../lib/common/monitoredGuild');
const { readLogRows, readSessionRows } = require('../lib/quality/readLog');
const { readDiscordInstants } = require('../lib/quality/readDiscordInstants');
const { analyzeLog } = require('../lib/quality/analyzeLog');
const { formatReport } = require('../lib/quality/formatReport');

const HISTORY_DIR = path.join(__dirname, '..', 'data', 'history', 'messages');

async function main() {
  const guildId = monitoredGuildId();
  if (!guildId) throw new Error('MONITOR_GUILD_ID is not set: it says which server the rows should belong to.');

  const [rows, sessionRows] = [await readLogRows(), await readSessionRows()];
  const report = analyzeLog(rows, { guildId, sessionRows: sessionRows ?? undefined, discordInstants: readDiscordInstants(HISTORY_DIR) ?? undefined });
  console.log(formatReport(report));
}

main().catch((error) => {
  // the message only: an error object from the Google library can carry the request
  console.error(`Check failed: ${error.message}`);
  process.exit(1);
});
