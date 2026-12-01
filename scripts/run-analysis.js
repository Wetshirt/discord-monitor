/**
 * Runs an analysis on the event log and prints a summary. The result is private (ADR 0005).
 *
 *   node scripts/run-analysis.js activity-trend           print the summary only
 *   node scripts/run-analysis.js activity-trend --save    also keep the result in data/analytics/ (not in git)
 *
 * It only reads the sheet. What it prints is counts and dates; the people (by ID) are in the saved file.
 */
require('dotenv').config({ path: process.env.NODE_ENV === 'test' ? '.env.test' : '.env' });
const path = require('path');
const { monitoredGuildId } = require('../lib/common/monitoredGuild');
const { readLogRows } = require('../lib/quality/readLog');
const { runActivityTrend } = require('../lib/analytics/runActivityTrend');
const { describeResult } = require('../lib/analytics/describeResult');
const { saveResult } = require('../lib/analytics/saveResult');

const ANALYSES = { 'activity-trend': runActivityTrend };
const OUTPUT_DIR = path.join(__dirname, '..', 'data', 'analytics');

async function main() {
  const name = process.argv[2];
  if (!ANALYSES[name]) throw new Error(`Which analysis? One of: ${Object.keys(ANALYSES).join(', ')}`);

  const guildId = monitoredGuildId();
  if (!guildId) throw new Error('MONITOR_GUILD_ID is not set: it says which server the rows should belong to.');

  const result = ANALYSES[name](await readLogRows(), { guildId, generatedAt: new Date() });
  console.log(describeResult(result));

  if (process.argv.includes('--save')) {
    console.log(`\n已存到 ${path.relative(process.cwd(), saveResult(OUTPUT_DIR, result))}（不進 git）`);
  } else {
    console.log('\n只預覽，沒有存檔。加上 --save 才會存到 data/analytics/。');
  }
}

main().catch((error) => {
  // the message only: an error object from the Google library can carry the request
  console.error(`Analysis failed: ${error.message}`);
  process.exit(1);
});
