'use client';

import { useEffect, useRef } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';

interface UseRealtimeParams<T extends Record<string, unknown> = Record<string, unknown>> {
  table: string;
  schema?: string;
  filter?: string;
  event?: 'INSERT' | 'UPDATE' | 'DELETE' | '*';
  onInsert?: (payload: RealtimePostgresChangesPayload<T>) => void;
  onUpdate?: (payload: RealtimePostgresChangesPayload<T>) => void;
  onDelete?: (payload: RealtimePostgresChangesPayload<T>) => void;
  enabled?: boolean;
}

export function useRealtime<T extends Record<string, unknown> = Record<string, unknown>>({
  table,
  schema = 'public',
  filter,
  onInsert,
  onUpdate,
  onDelete,
  enabled = true,
}: UseRealtimeParams<T>): void {
  // Store callbacks in refs to avoid re-subscribing on every render
  const onInsertRef = useRef(onInsert);
  const onUpdateRef = useRef(onUpdate);
  const onDeleteRef = useRef(onDelete);

  useEffect(() => {
    onInsertRef.current = onInsert;
  }, [onInsert]);

  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  useEffect(() => {
    onDeleteRef.current = onDelete;
  }, [onDelete]);

  useEffect(() => {
    if (!enabled) return;

    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const clearRetry = () => {
      if (retryTimer !== undefined) clearTimeout(retryTimer);
      retryTimer = undefined;
    };
    const supabase = createClient();
    const channelName = `realtime-${schema}-${table}-${filter ?? 'all'}`;

    const channelConfig: {
      event: 'INSERT' | 'UPDATE' | 'DELETE' | '*';
      schema: string;
      table: string;
      filter?: string;
    } = {
      event: '*',
      schema,
      table,
    };

    if (filter) {
      channelConfig.filter = filter;
    }

    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes' as const,
        channelConfig,
        (payload: RealtimePostgresChangesPayload<T>) => {
          if (!active) return;
          switch (payload.eventType) {
            case 'INSERT':
              onInsertRef.current?.(payload);
              break;
            case 'UPDATE':
              onUpdateRef.current?.(payload);
              break;
            case 'DELETE':
              onDeleteRef.current?.(payload);
              break;
          }
        }
      )
      .subscribe((status: string) => {
        if (!active) return;
        if (status === 'SUBSCRIBED' || status === 'CLOSED') clearRetry();
        if (status === 'CHANNEL_ERROR' && retryTimer === undefined) {
          // Retry connection after 5 seconds
          retryTimer = setTimeout(() => {
            retryTimer = undefined;
            if (active) channel.subscribe();
          }, 5000);
        }
      });

    return () => {
      active = false;
      clearRetry();
      void supabase.removeChannel(channel);
    };
  }, [table, schema, filter, enabled]);
}
