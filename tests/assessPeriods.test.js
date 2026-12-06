const { assessPeriods } = require('../lib/analytics/assessPeriods');

const metrics = (joins, leaves, duplicateJoins) => ({ joins, leaves, duplicateJoins });

describe('assessPeriods', () => {
  // what the quality check measured on the real log (docs/assessments/voice-quality-findings-2026-12-01.md)
  const measured = {
    all: metrics(2871, 2488, 398),
    '1 初版（沒有時長）': metrics(1923, 1926, 11),
    '2 有時長、沒有結構化欄位': metrics(935, 548, 387),
    '3 結構化欄位': metrics(13, 14, 0),
  };

  test('the period where a third of the leaves went missing is the one judged unreliable, found from the numbers alone', () => {
    const verdict = assessPeriods(measured);

    expect(verdict['1 初版（沒有時長）'].leavesReliable).toBe(true);
    expect(verdict['2 有時長、沒有結構化欄位'].leavesReliable).toBe(false);
    expect(verdict['3 結構化欄位'].leavesReliable).toBe(true);
  });

  test('it says why, in numbers, so the verdict can be checked', () => {
    const { reasons } = assessPeriods(measured)['2 有時長、沒有結構化欄位'];

    expect(reasons.join(' ')).toMatch(/離開 548.*加入 935/);
    expect(reasons.join(' ')).toMatch(/重複加入.*41/);
  });

  test('a period with only a few events is judged, but marked as too small to be sure', () => {
    const verdict = assessPeriods(measured);

    expect(verdict['3 結構化欄位'].enoughData).toBe(false);
    expect(verdict['1 初版（沒有時長）'].enoughData).toBe(true);
  });

  test('the whole is not a period, and a period with no joins at all cannot be judged', () => {
    const verdict = assessPeriods({ all: metrics(5, 5, 0), 'empty': metrics(0, 0, 0) });

    expect(Object.keys(verdict)).toEqual(['empty']);
    expect(verdict.empty).toEqual(expect.objectContaining({ leavesReliable: false, enoughData: false }));
  });
});
