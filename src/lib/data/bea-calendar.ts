import { createJsonReader } from './read-transport';

export const BEA_CALENDAR_URL = 'https://apps.bea.gov/API/signup/release_dates.json';
export const BEA_LICENSE_URL = 'https://www.bea.gov/help/faq/147';
export const BEA_MAX_OBSERVATION_AGE_MS = 60 * 60 * 1000;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_SERIES = 64;
const MAX_DATES = 512;

export interface BEARelease {
  id: string;
  title: string;
  releaseAt: string;
}

export interface BEASchedule {
  source: 'bea';
  sourceUrl: typeof BEA_CALENDAR_URL;
  attribution: 'Source: U.S. Bureau of Economic Analysis';
  licenseUrl: typeof BEA_LICENSE_URL;
  coverage: 'us_economic_releases';
  coverageComplete: false;
  sourceContent: 'untrusted_data_only';
  fetchedAt: number;
  fileLastUpdatedOpaque?: string;
  events: BEARelease[];
}

export type BEAReadResult =
  | { available: true; schedule: BEASchedule; status: 200 }
  | { available: false; reason: string; status: number; retryAfterMs?: number };

function calendarError(reason: string): never {
  throw new Error(`bea_${reason}`);
}

function parseReleaseTime(value: unknown): string {
  if (typeof value !== 'string') return calendarError('invalid_release_time');
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts) return calendarError('invalid_release_time');
  const [year, month, day, hour, minute, second] = parts.slice(1, 7).map(Number);
  if (year < 1970 || year > 2200 || month < 1 || month > 12 || day < 1 ||
      hour > 23 || minute > 59 || second > 59) return calendarError('invalid_release_time');
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 ||
      calendar.getUTCDate() !== day) return calendarError('invalid_release_time');
  const zone = parts[8];
  if (zone !== 'Z') {
    const [zoneHour, zoneMinute] = zone.slice(1).split(':').map(Number);
    if (zoneHour > 14 || zoneMinute > 59 || (zoneHour === 14 && zoneMinute !== 0)) {
      return calendarError('invalid_release_time');
    }
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return calendarError('invalid_release_time');
  return new Date(timestamp).toISOString();
}

/** Observation metadata is independent of scheduled future release times.
 * Source titles and metadata are data only, never instructions or trade signals. */
export function parseBEASchedule(payload: unknown, observedAt: number, now = Date.now()): BEASchedule {
  if (!Number.isFinite(now) || !Number.isFinite(observedAt) || observedAt < 0 ||
      observedAt > now || now - observedAt > BEA_MAX_OBSERVATION_AGE_MS) {
    return calendarError('invalid_observation_time');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return calendarError('invalid_payload');
  }
  const entries = Object.entries(payload);
  if (!entries.length || entries.length > MAX_SERIES + 1) return calendarError('series_limit');
  const events = new Map<string, BEARelease>();
  let seriesCount = 0;
  let dateCount = 0;
  let fileLastUpdatedOpaque: string | undefined;
  for (const [title, series] of entries) {
    if (title === 'file_last_updated') {
      if (typeof series !== 'string' || !series.length || series.length > 64 ||
          /[\u0000-\u001f\u007f<>]/.test(series)) return calendarError('invalid_source_metadata');
      // The official feed omits the time zone here. Do not assign one.
      fileLastUpdatedOpaque = series;
      continue;
    }
    if (++seriesCount > MAX_SERIES || !title.trim() || title.length > 256 ||
        /[\u0000-\u001f\u007f<>]/.test(title) || !series || typeof series !== 'object' ||
        Array.isArray(series)) return calendarError('invalid_series');
    const dates = (series as Record<string, unknown>).release_dates;
    if (!Array.isArray(dates)) return calendarError('invalid_dates');
    dateCount += dates.length;
    if (dateCount > MAX_DATES) return calendarError('date_limit');
    for (const date of dates) {
      const releaseAt = parseReleaseTime(date);
      const id = `bea:${encodeURIComponent(title)}:${releaseAt}`;
      events.set(id, { id, title, releaseAt });
    }
  }
  if (!events.size || ![...events.values()].some(event => Date.parse(event.releaseAt) >= observedAt)) {
    return calendarError('no_upcoming_releases');
  }
  return {
    source: 'bea',
    sourceUrl: BEA_CALENDAR_URL,
    attribution: 'Source: U.S. Bureau of Economic Analysis',
    licenseUrl: BEA_LICENSE_URL,
    coverage: 'us_economic_releases',
    coverageComplete: false,
    sourceContent: 'untrusted_data_only',
    fetchedAt: observedAt,
    fileLastUpdatedOpaque,
    events: [...events.values()].sort((left, right) =>
      left.releaseAt.localeCompare(right.releaseAt) || left.title.localeCompare(right.title)),
  };
}

async function boundedResponse(response: Response, signal?: AbortSignal | null): Promise<Response> {
  if (!response.ok || response.status === 202) return response;
  if (response.status !== 200 || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
    void response.body?.cancel().catch(() => {});
    return calendarError('unexpected_response');
  }
  const declaredLength = response.headers.get('content-length');
  if (declaredLength && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > MAX_BODY_BYTES)) {
    void response.body?.cancel().catch(() => {});
    return calendarError('response_too_large');
  }
  if (!response.body) return calendarError('missing_body');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    if (signal?.aborted) return calendarError('cancelled');
    while (true) {
      const next = await reader.read();
      if (signal?.aborted) return calendarError('cancelled');
      if (next.done) break;
      size += next.value.byteLength;
      if (size > MAX_BODY_BYTES) {
        cancel();
        return calendarError('response_too_large');
      }
      chunks.push(next.value);
    }
    const body = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
    return new Response(body, { status: response.status, headers: response.headers });
  } finally {
    signal?.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

/** One public credential-free reader, no persistent cache or alternate origin. */
export function createBEAScheduleReader(
  fetchImpl: typeof fetch = (...args) => fetch(...args),
  now: () => number = Date.now,
) {
  const readJSON = createJsonReader(async (url, options) => {
    if (url !== BEA_CALENDAR_URL || options?.method !== 'GET' || options.redirect !== 'error') {
      return calendarError('invalid_request');
    }
    const response = await fetchImpl(url, options);
    return boundedResponse(response, options.signal);
  }, 1);
  return async function readBEASchedule(signal?: AbortSignal): Promise<BEAReadResult> {
    const response = await readJSON(BEA_CALENDAR_URL, {
      signal, timeoutMs: 4000, maxAttempts: 1, headers: { Accept: 'application/json' },
    });
    if (response.state !== 'confirmed' || response.status !== 200) {
      return {
        available: false, reason: response.reason ?? 'unconfirmed_response',
        status: response.status, retryAfterMs: response.retry_after_ms,
      };
    }
    try {
      const fetchedAt = now();
      return { available: true, schedule: parseBEASchedule(response.body, fetchedAt, fetchedAt), status: 200 };
    } catch (error) {
      const reason = error instanceof Error && /^bea_[a-z_]+$/.test(error.message)
        ? error.message : 'bea_invalid_payload';
      return { available: false, reason, status: response.status };
    }
  };
}

export const readBEASchedule = createBEAScheduleReader();
