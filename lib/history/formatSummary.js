/**
 * The text printed after a pull. It is made of numbers and channel names only: what people wrote, and
 * who they are, never reach the terminal.
 *
 * @param {object} summary  from `runPull`
 * @param {{elapsedMs: number, apply: boolean}} run
 */
function formatSummary(summary, { elapsedMs, apply }) {
  const seconds = elapsedMs / 1000;
  const rate = seconds > 0 ? Math.round(summary.total / seconds) : summary.total;
  const lines = [
    apply ? 'Pulled and kept on this computer.' : 'Counted only: nothing was written. Run again with --apply to keep the messages.',
    '',
    `Messages: ${summary.total} in ${summary.channels.length} channels`,
    ...summary.channels.map((c) => `  ${c.name}: ${c.messages}`),
    '',
    `Left out (exclude-ids.txt): ${summary.excluded}`,
    `Skipped (notices, not written by people): ${summary.skipped}`,
    `Removed from what was kept earlier (exclude-ids.txt): ${summary.purged}`,
    `Time: ${seconds.toFixed(1)} s (${rate} messages/s)`,
  ];
  if (summary.noAccess.length > 0) {
    lines.push('', `No access to ${summary.noAccess.length} channels (give the bot "Read Message History" there):`);
    lines.push(...summary.noAccess.map((c) => `  ${c.name}`));
  }
  return lines.join('\n');
}

module.exports = { formatSummary };
