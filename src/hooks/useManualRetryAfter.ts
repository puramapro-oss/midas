'use client';
import { useEffect, useState } from 'react';
import { retryAfterDelay } from '@/lib/trading/retry-after';

export function useManualRetryAfter() {
  const [retry, setRetry] = useState<{ delay: number | null; notBefore: number; receivedAt: number } | null>(null);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!retry || retry.delay === null) return;
    const timer = setTimeout(() => setWaiting(false), Math.max(0, retry.notBefore - Date.now()));
    return () => clearTimeout(timer);
  }, [retry]);
  return { retry, waiting,
    blocked: () => retry !== null && Date.now() < retry.notBefore,
    observe: (response: Response) => {
      const now = Date.now();
      const delay = response.status === 429 ? retryAfterDelay(response.headers?.get('retry-after') ?? null, now) : null;
      setRetry({ delay, notBefore: now + (delay ?? 0), receivedAt: now }); setWaiting(delay !== null && delay > 0);
    },
  };
}
