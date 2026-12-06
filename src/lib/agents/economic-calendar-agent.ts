import type { AgentResult } from './types';
import { readBEASchedule } from '@/lib/data/bea-calendar';

/** Macro observations are useful context, not evidence of crypto-calendar coverage
 * or a prediction of a release's value, surprise, or price direction. */
export async function analyzeEconomicCalendar(pair: string): Promise<AgentResult> {
  const timestamp = new Date();
  try {
    const read = await readBEASchedule();
    if (!read.available) {
      return { agent_name: 'calendar', signal: 'neutral', score: 0, confidence: 0, timestamp,
        reasoning: `Calendrier économique indisponible pour ${pair}; couverture crypto non vérifiée.`,
        data: { available: false, availability: 'unavailable', source: 'bea',
          unavailable_reason: 'source_unavailable', source_state: read.reason, status: read.status } };
    }
    const now = Date.now();
    if (read.schedule.fetchedAt > now + 5000 || now - read.schedule.fetchedAt > 300_000) {
      throw new Error('ECONOMIC_CALENDAR_OBSERVATION_STALE');
    }
    const upcoming = read.schedule.events.filter(event => {
      const delta = Date.parse(event.releaseAt) - now;
      return delta >= 0 && delta <= 7 * 86_400_000;
    });
    const highImpactSoon = upcoming.some(event => Date.parse(event.releaseAt) - now <= 2 * 86_400_000);
    return { agent_name: 'calendar', signal: 'neutral', score: 0, confidence: 0, timestamp: new Date(now),
      reasoning: `Calendrier BEA pour ${pair} : ${upcoming.length} publications économiques américaines dans 7 jours. ` +
        `Dates de publication uniquement, sans prévision directionnelle. Couverture crypto indisponible.` +
        (highImpactSoon ? ' Prudence : publication macroéconomique dans les 2 jours.' : ''),
      data: {
        // Do not let a successful macro fetch certify the required crypto source
        // or turn fullObservationCoverage green in the coordinator/watchdog.
        available: false, availability: 'partial', unavailable_reason: 'crypto_calendar_coverage_missing',
        macro_available: true, source: 'bea', source_url: read.schedule.sourceUrl,
        attribution: read.schedule.attribution, license_url: read.schedule.licenseUrl,
        fetched_at: read.schedule.fetchedAt, coverage: read.schedule.coverage,
        coverage_complete: false, source_content: 'untrusted_data_only',
        upcoming_events: upcoming.slice(0, 10).map(event => ({
          id: event.id, title: event.title, date: event.releaseAt,
          days_until: Math.ceil((Date.parse(event.releaseAt) - now) / 86_400_000),
          sentiment: 'neutral', impact: 'high', categories: ['Macro'],
          description: 'Date officielle de publication ; résultat et effet de marché inconnus.',
          source: read.schedule.sourceUrl,
        })),
        event_risk_score: highImpactSoon ? 1 : upcoming.length ? 0.4 : 0,
        caution_advised: highImpactSoon, directional_evidence: false,
        crypto_calendar_available: false,
      } };
  } catch {
    return { agent_name: 'calendar', signal: 'neutral', score: 0, confidence: 0, timestamp,
      reasoning: `Calendrier économique non vérifiable pour ${pair}; aucune absence d'événement déduite.`,
      data: { available: false, availability: 'unavailable', source: 'bea', unavailable_reason: 'invalid_observation' } };
  }
}
