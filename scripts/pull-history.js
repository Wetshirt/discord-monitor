/**
 * Pulls the message history of the chosen server (MONITOR_GUILD_ID) onto THIS computer, for analysis.
 * Read docs/adr/0004-message-content-analysis.md first: it holds what people wrote.
 *
 *   node scripts/pull-history.js            count only: nothing is written
 *   node scripts/pull-history.js --apply    keep the messages in data/history/ (not in git)
 *
 * Leave somebody out: put their user ID on a line of data/history/exclude-ids.txt. With --apply what
 * was already kept of theirs is removed too.
 *
 * It talks to Discord over REST only and never logs in, so the bot running on the server is not
 * disturbed. It prints numbers and channel names, never what anybody wrote.
 */
require('dotenv').config({ path: process.env.NODE_ENV === 'test' ? '.env.test' : '.env' });
const path = require('path');
const { REST } = require('discord.js');
const { runPull } = require('../lib/history/runPull');
const { formatSummary } = require('../lib/history/formatSummary');

const DATA_DIR = path.join(__dirname, '..', 'data', 'history');

async function main() {
  const token = (process.env.DISCORD_TOKEN || '').trim();
  if (!token) throw new Error('DISCORD_TOKEN is not set.');

  const apply = process.argv.includes('--apply');
  const rest = new REST({ version: '10' }).setToken(token);

  const startedAt = Date.now();
  const summary = await runPull({ rest, dataDir: DATA_DIR, apply });
  console.log(formatSummary(summary, { elapsedMs: Date.now() - startedAt, apply }));
}

main().catch((error) => {
  // the message only: an error object can carry the request, which holds the token
  console.error(`Pull failed: ${error.message}`);
  process.exit(1);
});
