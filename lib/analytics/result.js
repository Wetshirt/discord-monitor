/**
 * The envelope every analysis result comes in.
 *
 * Nothing in it is random or taken from the clock (the time is given), so the same inputs give
 * exactly the same result.
 *
 * Results are private (ADR 0005): the maintainer's own copy. Anything meant for other people goes
 * through a separate step that picks what is shared.
 *
 * An inference about people is only ever a hypothesis. It must say where it comes from and how sure
 * it is; one that does not is refused, not quietly kept.
 *
 * @param {object} input
 * @param {string} input.name  the analysis, e.g. `activity-trend`
 * @param {number} input.analysisVersion  raise it when the way of working it out changes
 * @param {string} input.datasetVersion  from datasetVersion()
 * @param {{from: Date, to: Date}} input.period  the time the data covers
 * @param {object} input.metricDefinition  what each number in the result means
 * @param {object} input.sampleSize
 * @param {object} input.result
 * @param {object} input.quality  how far the data can be trusted, per quality period
 * @param {string[]} input.limitations
 * @param {Array<{statement: string, source: string, confidence: string}>} [input.hypotheses]
 * @param {Date} input.generatedAt
 */
function buildResult({
  name, analysisVersion, datasetVersion, period, metricDefinition, sampleSize, result, quality, limitations, hypotheses = [], generatedAt,
}) {
  for (const h of hypotheses) {
    if (!h.source) throw new Error(`a hypothesis must say its source: "${h.statement}"`);
    if (!h.confidence) throw new Error(`a hypothesis must say its confidence: "${h.statement}"`);
  }

  return {
    research_id: `${name}-v${analysisVersion}-${datasetVersion}`,
    dataset_version: datasetVersion,
    analysis_version: analysisVersion,
    period: { from_utc: period.from.toISOString(), to_utc: period.to.toISOString() },
    metric_definition: metricDefinition,
    sample_size: sampleSize,
    result,
    quality,
    limitations,
    hypotheses: hypotheses.map((h) => ({ ...h, status: 'hypothesis' })),
    tier: 'private',
    generated_at_utc: generatedAt.toISOString(),
  };
}

module.exports = { buildResult };
