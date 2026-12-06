/** Process health is distinct from source coverage and inference verification. */
export function summarizeAnalysisCycle(market, analysis) {
  const pairs = new Set(['BTC/USDT', 'ETH/USDT', 'SOL/USDT']);
  if (market?.success !== true || analysis?.ok !== true || analysis.mode !== 'education_only' ||
      analysis.failures !== 0 || !Array.isArray(analysis.decisions) || analysis.decisions.length !== pairs.size) {
    throw new Error('analysis evidence invalid');
  }
  for (const decision of analysis.decisions) {
    if (!decision || !pairs.delete(decision.pair) || decision.action !== 'hold' ||
        !Number.isFinite(decision.score) || Math.abs(decision.score) > 1 ||
        typeof decision.available !== 'boolean' || !Array.isArray(decision.agents) ||
        decision.agents.length !== 6 || decision.completion_verified !== false) {
      throw new Error('analysis evidence invalid');
    }
    const names = new Set(['technical', 'sentiment', 'onchain', 'pattern', 'calendar', 'risk']);
    for (const agent of decision.agents) {
      if (!agent || !names.delete(agent.name) || typeof agent.admitted !== 'boolean' ||
          (agent.name === 'risk' && agent.admitted)) throw new Error('agent evidence invalid');
    }
    if (decision.available && !decision.agents.some(agent => agent.admitted)) throw new Error('availability evidence invalid');
  }
  const availableMarkets = analysis.decisions.filter(d => d.available).length;
  const fullCoverage = analysis.decisions.every(d => d.available && d.agents.filter(a => a.admitted).length === 5);
  return { state: fullCoverage ? 'observing' : 'degraded', mode: 'education_only',
    decisions: analysis.decisions.length, availableMarkets, fullObservationCoverage: fullCoverage,
    modelReturnedMarkets: analysis.decisions.filter(d => d.model_status === 'returned_unverified').length,
    inferenceVerified: false, errors: analysis.failures };
}
