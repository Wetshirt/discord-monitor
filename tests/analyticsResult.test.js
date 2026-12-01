const { buildResult } = require('../lib/analytics/result');

const base = {
  name: 'activity-trend',
  analysisVersion: 1,
  datasetVersion: 'abc123def456',
  period: { from: new Date('2025-06-18T02:00:00Z'), to: new Date('2026-12-01T13:00:00Z') },
  metricDefinition: { voiceJoins: 'a voice_join event' },
  sampleSize: { events: 100 },
  result: { days: [] },
  quality: { periods: {} },
  limitations: ['離開事件不使用'],
  generatedAt: new Date('2026-12-02T00:00:00Z'),
};

describe('buildResult', () => {
  test('has everything a result must say: what, on which data, over what time, how big, how much to trust it', () => {
    const result = buildResult(base);

    expect(result).toEqual({
      research_id: 'activity-trend-v1-abc123def456',
      dataset_version: 'abc123def456',
      analysis_version: 1,
      period: { from_utc: '2025-06-18T02:00:00.000Z', to_utc: '2026-12-01T13:00:00.000Z' },
      metric_definition: { voiceJoins: 'a voice_join event' },
      sample_size: { events: 100 },
      result: { days: [] },
      quality: { periods: {} },
      limitations: ['離開事件不使用'],
      hypotheses: [],
      tier: 'private',
      generated_at_utc: '2026-12-02T00:00:00.000Z',
    });
  });

  test('the same inputs give exactly the same result, so running it again changes nothing', () => {
    expect(JSON.stringify(buildResult(base))).toBe(JSON.stringify(buildResult({ ...base })));
  });

  test('the research id follows the analysis, its version and the data, so another version or other data is another id', () => {
    expect(buildResult({ ...base, analysisVersion: 2 }).research_id).toBe('activity-trend-v2-abc123def456');
    expect(buildResult({ ...base, datasetVersion: '000000000000' }).research_id).toBe('activity-trend-v1-000000000000');
  });

  test('an inference about people is kept as a hypothesis, and it has to say where it comes from and how sure it is', () => {
    const hypothesis = { statement: 'A tends to start the evening sessions', source: 'voice_join order, 2026-06 to 2026-11', confidence: 'low' };

    expect(buildResult({ ...base, hypotheses: [hypothesis] }).hypotheses).toEqual([{ ...hypothesis, status: 'hypothesis' }]);
    expect(() => buildResult({ ...base, hypotheses: [{ statement: 'x', confidence: 'low' }] })).toThrow(/source/);
    expect(() => buildResult({ ...base, hypotheses: [{ statement: 'x', source: 'y' }] })).toThrow(/confidence/);
  });

  test('the result is private: only the maintainer sees it (ADR 0005)', () => {
    expect(buildResult(base).tier).toBe('private');
  });
});
