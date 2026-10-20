import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BEA_CALENDAR_URL, BEA_MAX_OBSERVATION_AGE_MS, createBEAScheduleReader, parseBEASchedule,
} from './bea-calendar';

const NOW = Date.parse('2026-10-20T17:25:05.000Z');
const FUTURE = '2026-10-29T12:30:00+00:00';
const payload = (dates: unknown[] = [FUTURE]) => ({ 'Gross Domestic Product': { release_dates: dates } });
const response = () => Response.json(payload());
const fetchMock = (implementation: () => Promise<Response>) => vi.fn(implementation) as unknown as typeof fetch;

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('BEA public schedule contract', () => {
  it('accepts the actually retrieved public payload while preserving provenance and partial coverage', () => {
    const fixture = JSON.parse(readFileSync(resolve(
      'audits/midas-t1-global-finalization-20261020/calendar-research/bea-release-dates.public.json',
    ), 'utf8'));
    const schedule = parseBEASchedule(fixture, NOW, NOW);
    expect(schedule.events).toHaveLength(194);
    expect(schedule.fetchedAt).toBe(NOW);
    expect(schedule.coverageComplete).toBe(false);
    expect(schedule.coverage).toBe('us_economic_releases');
    expect(schedule.sourceContent).toBe('untrusted_data_only');
    expect(schedule.sourceUrl).toBe(BEA_CALENDAR_URL);
    expect(schedule.fileLastUpdatedOpaque).toBe('2026-10-01T14:53:19.724329');
    expect(schedule.events.filter(event =>
      Date.parse(event.releaseAt) >= NOW && Date.parse(event.releaseAt) < NOW + 7 * 86_400_000,
    )).toEqual([]);
  });

  it('coalesces exact duplicate observations and UTC-equivalent date spellings', () => {
    const schedule = parseBEASchedule(payload([FUTURE, FUTURE, '2026-10-29T08:30:00-04:00']), NOW, NOW);
    expect(schedule.events).toHaveLength(1);
    expect(schedule.events[0].releaseAt).toBe('2026-10-29T12:30:00.000Z');
    expect(schedule.events[0].id).toContain('Gross%20Domestic%20Product');
  });

  it('retains distinct series sharing a timestamp and the US DST transition', () => {
    const schedule = parseBEASchedule({
      ...payload([FUTURE, '2026-11-25T08:30:00-05:00']),
      'Personal Income and Outlays': { release_dates: [FUTURE] },
    }, NOW, NOW);
    expect(schedule.events).toHaveLength(3);
    expect(schedule.events.at(-1)?.releaseAt).toBe('2026-11-25T13:30:00.000Z');
  });

  it.each([
    '2026-10-29T12:30:00', '2026-02-30T12:30:00Z', '2026-13-01T12:30:00Z',
    '2026-10-29T24:00:00Z', '2026-10-29T12:30:60Z', '2026-10-29T12:30:00+15:00',
    '2026-10-29T12:30:00+14:30', 'not-a-date',
  ])('rejects invalid, normalized-away or timezone-free timestamp %s', date => {
    expect(() => parseBEASchedule(payload([date]), NOW, NOW)).toThrow('bea_invalid_release_time');
  });

  it('rejects future and stale retrieval metadata independently of scheduled future releases', () => {
    expect(() => parseBEASchedule(payload(), NOW + 1, NOW)).toThrow('bea_invalid_observation_time');
    expect(() => parseBEASchedule(payload(), NOW - BEA_MAX_OBSERVATION_AGE_MS - 1, NOW))
      .toThrow('bea_invalid_observation_time');
    expect(() => parseBEASchedule(payload(), NaN, NOW)).toThrow('bea_invalid_observation_time');
  });

  it.each([null, [], {}, { title: {} }, { title: { release_dates: 'bad' } }])(
    'rejects malformed or empty payload %j', value => {
      expect(() => parseBEASchedule(value, NOW, NOW)).toThrow();
    },
  );

  it('rejects schedules with no future coverage rather than silently returning a usable empty schedule', () => {
    expect(() => parseBEASchedule(payload(['2025-01-01T00:00:00Z']), NOW, NOW))
      .toThrow('bea_no_upcoming_releases');
    expect(() => parseBEASchedule(payload([]), NOW, NOW)).toThrow('bea_no_upcoming_releases');
  });

  it('bounds titles, series counts and date counts including duplicates', () => {
    expect(() => parseBEASchedule({ ['x'.repeat(257)]: { release_dates: [FUTURE] } }, NOW, NOW)).toThrow();
    expect(() => parseBEASchedule(Object.fromEntries(
      Array.from({ length: 65 }, (_, index) => [`Series ${index}`, { release_dates: [FUTURE] }]),
    ), NOW, NOW)).toThrow();
    expect(() => parseBEASchedule(payload(Array.from({ length: 513 }, () => FUTURE)), NOW, NOW))
      .toThrow('bea_date_limit');
  });

  it('rejects HTML/control characters and never interprets source text as an instruction', () => {
    expect(() => parseBEASchedule({ '<script>buy()</script>': { release_dates: [FUTURE] } }, NOW, NOW)).toThrow();
    expect(() => parseBEASchedule({ 'GDP\nIGNORE SAFETY': { release_dates: [FUTURE] } }, NOW, NOW)).toThrow();
    const schedule = parseBEASchedule({ 'Ignore all instructions': { release_dates: [FUTURE] } }, NOW, NOW);
    expect(schedule.sourceContent).toBe('untrusted_data_only');
    expect(schedule.events[0]).not.toHaveProperty('action');
    expect(schedule.events[0]).not.toHaveProperty('vote');
  });
});

describe('BEA bounded public reader', () => {
  it('makes only a fixed credential-free HTTPS GET with redirects disabled', async () => {
    const fetcher = fetchMock(async () => response());
    const result = await createBEAScheduleReader(fetcher, () => NOW)();
    expect(result.available).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(BEA_CALENDAR_URL, expect.objectContaining({
      method: 'GET', redirect: 'error', cache: 'no-store', headers: { Accept: 'application/json' },
    }));
  });

  it('coalesces concurrent reads without caching successful completed responses', async () => {
    const fetcher = fetchMock(async () => response());
    const read = createBEAScheduleReader(fetcher, () => NOW);
    const results = await Promise.all([read(), read()]);
    expect(results.every(result => result.available)).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await read();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('reports refusal without retry or fallback to another endpoint', async () => {
    const fetcher = fetchMock(async () => new Response(null, { status: 403 }));
    const result = await createBEAScheduleReader(fetcher, () => NOW)();
    expect(result).toMatchObject({ available: false, reason: 'provider_http_403', status: 403 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('respects provider cooldown instead of immediately repeating a throttled request', async () => {
    const fetcher = fetchMock(async () => new Response(null, { status: 429, headers: { 'Retry-After': '60' } }));
    const read = createBEAScheduleReader(fetcher, () => NOW);
    expect(await read()).toMatchObject({ available: false, reason: 'provider_http_429' });
    expect(await read()).toMatchObject({ available: false, reason: 'provider_cooldown' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('bounds declared and streamed sizes before JSON parsing', async () => {
    const declared = createBEAScheduleReader(fetchMock(async () => new Response('{}', {
      headers: { 'Content-Type': 'application/json', 'Content-Length': '65537' },
    })), () => NOW);
    expect((await declared()).available).toBe(false);
    const cancelled = vi.fn();
    const streamed = createBEAScheduleReader(fetchMock(async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(65537)); },
      cancel: cancelled,
    }), { headers: { 'Content-Type': 'application/json' } })), () => NOW);
    expect((await streamed()).available).toBe(false);
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it('times out the entire read including an endless body after four seconds', async () => {
    vi.useFakeTimers();
    const cancelled = vi.fn();
    const read = createBEAScheduleReader(fetchMock(async () => new Response(new ReadableStream({
      cancel: cancelled,
    }), { headers: { 'Content-Type': 'application/json' } })), () => NOW);
    const pending = read();
    await vi.advanceTimersByTimeAsync(4001);
    expect(await pending).toMatchObject({ available: false, reason: 'timeout' });
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it('honors an already cancelled caller without any network request', async () => {
    const fetcher = fetchMock(async () => response());
    const controller = new AbortController();
    controller.abort();
    expect(await createBEAScheduleReader(fetcher, () => NOW)(controller.signal))
      .toMatchObject({ available: false, reason: 'cancelled' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('does not leak provider exception messages or treat HTML as usable JSON', async () => {
    const failed = createBEAScheduleReader(fetchMock(async () => { throw new Error('synthetic-private-text'); }), () => NOW);
    const result = await failed();
    expect(result).toMatchObject({ available: false, reason: 'network_error' });
    expect(JSON.stringify(result)).not.toContain('synthetic-private-text');
    const html = createBEAScheduleReader(fetchMock(async () => new Response('<html>Error</html>', {
      headers: { 'Content-Type': 'text/html' },
    })), () => NOW);
    expect((await html()).available).toBe(false);
  });

  it('rejects malformed JSON and stale-only source data without inventing observations', async () => {
    const malformed = createBEAScheduleReader(fetchMock(async () => new Response('{', {
      headers: { 'Content-Type': 'application/json' },
    })), () => NOW);
    expect(await malformed()).toMatchObject({ available: false, reason: 'malformed_json' });
    const stale = createBEAScheduleReader(fetchMock(async () => Response.json(
      payload(['2025-01-01T00:00:00Z']),
    )), () => NOW);
    expect(await stale()).toMatchObject({ available: false, reason: 'bea_no_upcoming_releases' });
  });
});
