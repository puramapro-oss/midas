// =============================================================================
// MIDAS — Broker connectors: audit trail
// Pluggable sink — this module never writes to Supabase itself (deliberate
// decoupling; the final integration phase wires InMemoryAuditSink's
// interface to a persistent sink without touching this file).
// =============================================================================

import type { BrokerKind } from './types.ts';

export type AuditEventType =
  | 'credentials_validated'
  | 'credentials_rejected'
  | 'connected'
  | 'disconnected'
  | 'reconnected'
  | 'order_submitted'
  | 'order_rejected'
  | 'duplicate_order_blocked'
  | 'fill_received'
  | 'order_canceled'
  | 'reconciliation_mismatch'
  | 'rate_limited'
  | 'prop_firm_rule_blocked';

export interface AuditEvent {
  type: AuditEventType;
  brokerKind: BrokerKind;
  userId: string;
  clientOrderId?: string;
  brokerOrderId?: string;
  timestamp: number;
  details: Record<string, unknown>;
}

export interface AuditSink {
  record(event: AuditEvent): Promise<void> | void;
}

export class InMemoryAuditSink implements AuditSink {
  private readonly events: AuditEvent[] = [];

  record(event: AuditEvent): void {
    this.events.push(event);
  }

  getEvents(): readonly AuditEvent[] {
    return this.events;
  }

  getEventsByType(type: AuditEventType): readonly AuditEvent[] {
    return this.events.filter((event) => event.type === type);
  }
}
