/** Bounded, GET-only transport. A reader belongs to one credential scope.
 * No persistent cache, alternate origin, quota bypass or background retries. */
export type ReadState = 'confirmed' | 'failed' | 'unknown' | 'cancelled';
export interface ReadResult {
  state: ReadState;
  phases: Array<'sent' | 'accepted' | 'confirmed' | 'failed' | 'unknown' | 'cancelled'>;
  status: number;
  body: unknown;
  reason?: string;
  retry_after_ms?: number;
  attempts: number;
  started_at: number;
  completed_at: number;
}
export interface ReadOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  maxAttempts?: number;
  headers?: Record<string, string>;
  jsonPrefix?: 'google-xssi';
}
export function retryAfterMs(value: string | null, now = Date.now()): number | undefined {
  if (value === null) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(value.trim())) {
    const delay = Number(value) * 1000;
    return Number.isFinite(delay) ? Math.ceil(delay) : undefined;
  }
  // Date.parse also accepts negative numbers and non-HTTP dates as old dates.
  if (!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value.trim())) return undefined;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}

function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('read_aborted'));
    if (signal.aborted) { reject(new Error('read_aborted')); return; }
    signal.addEventListener('abort', abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export function createJsonReader(fetchImpl: typeof fetch = (...args) => fetch(...args), maxPending = 256) {
  if (!Number.isInteger(maxPending) || maxPending < 1) throw new Error('Invalid pending limit');
  type Entry = { controller: AbortController; users: number; work: Promise<ReadResult>; progress?: ReadResult };
  const pending = new Map<string, Entry>();
  const cooldowns = new Map<string, number>();
  let overflowCooldown = 0;

  async function load(url: string, options: ReadOptions, controller: AbortController, progress: (value: ReadResult) => void): Promise<ReadResult> {
    const started_at = Date.now();
    const phases: ReadResult['phases'] = [];
    let attempts = 0;
    let status = 0;
    let timedOut = false;
    const finish = (state: ReadState, reason?: string, body: unknown = null, retry_after_ms?: number): ReadResult => ({
      state, phases: [...phases, state], status, body, reason, retry_after_ms, attempts, started_at, completed_at: Date.now(),
    });
    const origin = new URL(url).origin;
    for (const [key, expiry] of cooldowns) if (expiry <= Date.now()) cooldowns.delete(key);
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, options.timeoutMs ?? 4000);
    try {
      for (let attempt = 0; attempt < (options.maxAttempts ?? 2); attempt++) {
        if (controller.signal.aborted) return finish('cancelled', 'cancelled');
        const remaining = Math.max(cooldowns.get(origin) ?? 0, overflowCooldown) - Date.now();
        if (remaining > 0) return finish('failed', 'provider_cooldown', null, remaining);
        attempts++;
        phases.push('sent');
        progress(finish('unknown', 'in_flight'));
        const response = await abortable(Promise.resolve().then(() => fetchImpl(url, {
          method: 'GET', headers: options.headers, signal: controller.signal, redirect: 'error', cache: 'no-store',
        })), controller.signal);
        status = response.status;
        const retry_after_ms = retryAfterMs(response.headers?.get('retry-after') ?? null);
        if (status === 429 || status === 418 || retry_after_ms !== undefined) {
          const expiry = Date.now() + (retry_after_ms ?? 60_000);
          if (cooldowns.size < maxPending || cooldowns.has(origin)) {
            cooldowns.set(origin, Math.max(cooldowns.get(origin) ?? 0, expiry));
          } else {
            // A bounded map must never silently forget a provider refusal.
            overflowCooldown = Math.max(overflowCooldown, expiry);
          }
        }
        if (status >= 200 && status < 300) {
          phases.push('accepted');
          progress(finish('unknown', 'body_pending'));
          if (status === 202) { void response.body?.cancel().catch(() => {}); return finish('unknown', 'provider_pending', null, retry_after_ms); }
          let body: unknown;
          try {
            body = options.jsonPrefix === 'google-xssi'
              ? JSON.parse((await abortable(response.text(), controller.signal)).replace(/^\)\]\}',?\s*/, ''))
              : await abortable(response.json(), controller.signal);
          }
          catch (error) {
            if (controller.signal.aborted) throw error;
            return finish('failed', 'malformed_json');
          }
          return finish('confirmed', undefined, body);
        }
        // Never immediately retry throttling/refusal. Publish Retry-After, and
        // suppress subsequent reads of this provider within the same reader.
        if (status === 429 || status === 418 || retry_after_ms !== undefined) {
          const delay = retry_after_ms ?? 60_000;
          void response.body?.cancel().catch(() => {});
          return finish('failed', `provider_http_${status}`, null, delay);
        }
        void response.body?.cancel().catch(() => {});
        if (status < 500 || attempt + 1 >= (options.maxAttempts ?? 2)) return finish('failed', `provider_http_${status}`);
        await abortable(new Promise<void>(resolve => setTimeout(resolve, 100 * (attempt + 1))), controller.signal);
      }
      return finish('failed', 'attempt_limit');
    } catch {
      return finish(timedOut ? 'unknown' : controller.signal.aborted ? 'cancelled' : 'unknown',
        timedOut ? 'timeout' : controller.signal.aborted ? 'cancelled' : 'network_error');
    } finally { clearTimeout(timer); }
  }

  return async function readJSON(url: string, options: ReadOptions = {}): Promise<ReadResult> {
    options = { ...options, headers: options.headers ? { ...options.headers } : undefined };
    const timeout = options.timeoutMs ?? 4000;
    const attempts = options.maxAttempts ?? 2;
    if (!Number.isFinite(timeout) || timeout < 1 || timeout > 30_000 || !Number.isInteger(attempts) || attempts < 1 || attempts > 3) {
      throw new Error('Invalid read budget');
    }
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.username || target.password) throw new Error('Invalid read URL');
    const cancelled = (): ReadResult => ({ state: 'cancelled', phases: ['cancelled'], status: 0, body: null,
      reason: 'cancelled', attempts: 0, started_at: Date.now(), completed_at: Date.now() });
    if (options.signal?.aborted) return cancelled();
    // Readers are per credential scope; differing headers are never coalesced.
    const key = JSON.stringify([url, timeout, attempts, options.jsonPrefix, Object.entries(options.headers ?? {}).sort()]);
    let entry = pending.get(key);
    if (!entry) {
      if (pending.size >= maxPending) return { ...cancelled(), state: 'failed', phases: ['failed'], reason: 'capacity' };
      const controller = new AbortController();
      entry = { controller, users: 0, work: Promise.resolve().then(() => load(url, options, controller, value => { current.progress = value; })) };
      pending.set(key, entry);
      const current = entry;
      void entry.work.finally(() => { if (pending.get(key) === current) pending.delete(key); });
    }
    const current = entry;
    current.users++;
    return new Promise<ReadResult>(resolve => {
      let done = false;
      const complete = (result: ReadResult) => {
        if (done) return;
        done = true;
        options.signal?.removeEventListener('abort', abort);
        if (--current.users === 0) {
          if (pending.get(key) === current) pending.delete(key);
          current.controller.abort();
        }
        resolve(structuredClone(result));
      };
      const abort = () => complete(current.progress ? { ...current.progress, state: 'cancelled',
        phases: [...current.progress.phases.filter(phase => phase !== 'unknown'), 'cancelled'],
        reason: 'cancelled', completed_at: Date.now() } : cancelled());
      options.signal?.addEventListener('abort', abort, { once: true });
      current.work.then(complete);
      if (options.signal?.aborted) abort();
    });
  };
}

/** Public market readers share in-flight reads only, never completed results. */
export const readPublicJSON = createJsonReader();
