// A period whose leaves are fewer than this share of its joins has lost leave events
const MIN_LEAVES_PER_JOIN = 0.9;
// A join while the person is still in voice means the leave in between never arrived
const MAX_DUPLICATE_JOIN_RATE = 0.05;
// Fewer joins than this and the rates mean little
const ENOUGH_JOINS = 30;

const pct = (n, of) => `${((n / of) * 100).toFixed(1)}%`;

/**
 * Whether the leave events of each quality period can be believed, judged from the numbers of the
 * period itself rather than from dates: durations, who was in voice together and how long a stay
 * lasted all depend on leaves, and must not be worked out from a period that lost them.
 *
 * Joins and messages do not depend on this.
 *
 * @param {Object<string, {joins: number, leaves: number, duplicateJoins: number}>} byPeriod  from analyzeVoice
 * @returns {Object<string, {leavesReliable: boolean, enoughData: boolean, reasons: string[]}>}
 */
function assessPeriods(byPeriod) {
  const verdict = {};
  for (const [name, m] of Object.entries(byPeriod)) {
    if (name === 'all') continue;

    const reasons = [];
    let leavesReliable = m.joins > 0;
    if (m.joins === 0) {
      reasons.push('這個時期沒有加入事件，無法判斷');
    } else {
      if (m.leaves / m.joins < MIN_LEAVES_PER_JOIN) {
        leavesReliable = false;
        reasons.push(`離開 ${m.leaves} 次，加入 ${m.joins} 次（離開只有加入的 ${pct(m.leaves, m.joins)}，低於 ${MIN_LEAVES_PER_JOIN * 100}%）`);
      }
      if (m.duplicateJoins / m.joins > MAX_DUPLICATE_JOIN_RATE) {
        leavesReliable = false;
        reasons.push(`重複加入 ${m.duplicateJoins} 次（${pct(m.duplicateJoins, m.joins)}，高於 ${MAX_DUPLICATE_JOIN_RATE * 100}%）`);
      }
    }
    verdict[name] = { leavesReliable, enoughData: m.joins >= ENOUGH_JOINS, reasons };
  }
  return verdict;
}

module.exports = { assessPeriods, MIN_LEAVES_PER_JOIN, MAX_DUPLICATE_JOIN_RATE, ENOUGH_JOINS };
