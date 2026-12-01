const emptyMetrics = () => ({
  joins: 0,
  leaves: 0,
  orphanLeaves: 0,
  duplicateJoins: 0,
  moves: 0,
  orphanMoves: 0,
  interrupted: 0,
  interruptedThenRestored: 0,
  interruptedThenRejoined: 0,
  interruptedThenBroken: 0,
  interruptedNoReturn: 0,
  interruptedWhileOut: 0,
  restoredWhileIn: 0,
  leavesWithDuration: 0,
  leavesNA: 0,
  leavesApprox: 0,
});

/**
 * How well the voice events hang together, per group (for example per week).
 *
 * Each person is followed on their own: a join puts them in a channel, a leave takes them out.
 * Whatever does not fit is counted, never fixed.
 *
 * @param {object[]} events  from normalizeEvent, voice events only matter here
 * @param {(event: object) => string} [groupBy]  names the group an event is counted in
 * @returns {Object<string, object>} metrics by group name; `all` is every event together
 */
function analyzeVoice(events, groupBy = () => 'all') {
  const result = { all: emptyMetrics() };
  const bump = (event, key) => {
    const group = groupBy(event);
    result[group] ||= emptyMetrics();
    result[group][key] += 1;
    if (group !== 'all') result.all[key] += 1;
  };

  // the sheet's row order is not the order things happened: follow the instants (stable for ties)
  const inOrder = events
    .map((event, index) => ({ event, index }))
    .filter(({ event }) => event.at)
    .sort((a, b) => a.event.at - b.event.at || a.index - b.index)
    .map(({ event }) => event);

  const inVoice = new Set();
  // userId -> the interruption that has not been answered yet
  const waiting = new Map();

  // what the person's next voice event says about the interruption they had
  const answer = (event, how) => {
    const interruption = waiting.get(event.userId);
    if (!interruption) return;
    waiting.delete(event.userId);
    bump(interruption, how);
  };

  for (const event of inOrder) {
    switch (event.type) {
      case 'voice_join':
        bump(event, 'joins');
        if (inVoice.has(event.userId)) bump(event, 'duplicateJoins');
        answer(event, 'interruptedThenRejoined');
        inVoice.add(event.userId);
        break;
      case 'voice_move':
        bump(event, 'moves');
        if (!inVoice.has(event.userId)) bump(event, 'orphanMoves');
        answer(event, 'interruptedThenBroken');
        inVoice.add(event.userId);
        break;
      case 'voice_leave':
        bump(event, 'leaves');
        if (!inVoice.has(event.userId)) bump(event, 'orphanLeaves');
        answer(event, 'interruptedThenBroken');
        inVoice.delete(event.userId);
        if (event.durationText !== null) bump(event, 'leavesWithDuration');
        if (event.durationText === 'N/A') bump(event, 'leavesNA');
        if (event.approx) bump(event, 'leavesApprox');
        break;
      case 'session_interrupted':
        bump(event, 'interrupted');
        if (!inVoice.has(event.userId)) bump(event, 'interruptedWhileOut');
        inVoice.delete(event.userId);
        // interrupted again before the first one was answered: the person never came back in between
        if (waiting.has(event.userId)) bump(waiting.get(event.userId), 'interruptedNoReturn');
        waiting.set(event.userId, event);
        break;
      case 'session_restored':
        if (inVoice.has(event.userId)) bump(event, 'restoredWhileIn');
        answer(event, 'interruptedThenRestored');
        inVoice.add(event.userId);
        break;
      default:
        break;
    }
  }

  // nobody came back for these: that is how a stay normally ends when the bot stops
  for (const interruption of waiting.values()) bump(interruption, 'interruptedNoReturn');

  return result;
}

module.exports = { analyzeVoice };
