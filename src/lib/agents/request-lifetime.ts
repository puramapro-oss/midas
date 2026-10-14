/** Bounds local waiting only. Legacy agents do not promise upstream cancellation. */
export class AgentRequestInterrupted extends Error {
  readonly code: 'AGENTS_CANCELLED' | 'AGENTS_TIMEOUT';
  constructor(code: 'AGENTS_CANCELLED' | 'AGENTS_TIMEOUT') { super(code); this.code = code; }
}

export function agentRequestLifetime(signal: AbortSignal, timeoutMs = 30_000) {
  let interrupted: AgentRequestInterrupted | undefined;
  let rejectInterruption: (error: AgentRequestInterrupted) => void;
  const interruption = new Promise<never>((_, reject) => { rejectInterruption = reject; });
  // A pre-abort may precede the first wait. Always consume this rejection.
  void interruption.catch(() => {});
  const interrupt = (code: AgentRequestInterrupted['code']) => {
    interrupted ??= new AgentRequestInterrupted(code);
    rejectInterruption(interrupted);
  };
  const onAbort = () => interrupt('AGENTS_CANCELLED');
  signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => interrupt('AGENTS_TIMEOUT'), timeoutMs);
  if (signal.aborted) onAbort();
  return {
    async run<T>(start: () => Promise<T>): Promise<T> {
      if (interrupted) throw interrupted;
      const result = await Promise.race([Promise.resolve().then(() => {
        if (interrupted) throw interrupted;
        return start();
      }), interruption]);
      if (interrupted) throw interrupted;
      return result;
    },
    dispose() {
      // Terminal response closes every parallel branch, even when a sibling
      // failed before the request was aborted. Already started I/O is unknown.
      interrupt('AGENTS_CANCELLED');
      clearTimeout(timer); signal.removeEventListener('abort', onAbort);
    },
  };
}
