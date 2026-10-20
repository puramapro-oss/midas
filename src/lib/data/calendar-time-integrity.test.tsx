import { afterEach, expect, it, vi } from 'vitest';
import { assessEventImpact, type CryptoEvent } from './coinmarketcal';

const now = Date.parse('2026-10-20T12:00:00Z');
const day = 86_400_000;
function event(offset: number): CryptoEvent {
  return { id: 'fixture', title: 'Synthetic event', coins: [], date_event: new Date(now + offset).toISOString(),
    categories: [], source: 'fixture', is_hot: false, vote_count: 10, positive_vote_count: 6,
    confidence_pct: 50, description: 'Not a provider observation' };
}
afterEach(() => vi.restoreAllMocks());

it.each([-1, -day, -30 * day])('does not turn a past event (%sms) into an imminent event', offset => {
  vi.spyOn(Date, 'now').mockReturnValue(now);
  expect(assessEventImpact(event(offset)).daysUntil).toBeLessThan(0);
});
it.each([2, 7])('does not admit an event beyond the %s-day window by flooring', days => {
  vi.spyOn(Date, 'now').mockReturnValue(now);
  expect(assessEventImpact(event(days * day + 1)).daysUntil).toBeGreaterThan(days);
  expect(assessEventImpact(event(days * day)).daysUntil).toBe(days);
});
