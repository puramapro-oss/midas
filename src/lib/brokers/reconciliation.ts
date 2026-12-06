// =============================================================================
// MIDAS — Broker connectors: reconciliation
// Compares our local view of an order/position against the broker's
// reported truth and decides what action restores agreement.
// =============================================================================

import type { OrderResult, Position } from './types.ts';

export type ReconciliationAction =
  | 'no_op'
  | 'update_fills'
  | 'mark_filled'
  | 'mark_canceled'
  | 'alert_mismatch';

export interface OrderReconciliation {
  action: ReconciliationAction;
  clientOrderId: string;
  localStatus: OrderResult['status'];
  remoteStatus: OrderResult['status'];
  filledQuantityDelta: number;
}

const LOCAL_TERMINAL_STATUSES: ReadonlySet<OrderResult['status']> = new Set(['filled', 'canceled', 'rejected', 'expired']);

export function reconcileOrder(local: OrderResult, remote: OrderResult): OrderReconciliation {
  if (local.clientOrderId !== remote.clientOrderId) {
    throw new Error('Cannot reconcile orders with different clientOrderId');
  }

  const filledQuantityDelta = remote.filledQuantity - local.filledQuantity;

  if (local.status === remote.status && filledQuantityDelta === 0) {
    return {
      action: 'no_op',
      clientOrderId: local.clientOrderId,
      localStatus: local.status,
      remoteStatus: remote.status,
      filledQuantityDelta: 0,
    };
  }

  // An older observation cannot advance fills or supersede a newer local state.
  if (remote.updatedAt < local.updatedAt || filledQuantityDelta < 0) {
    return { action: 'alert_mismatch', clientOrderId: local.clientOrderId,
      localStatus: local.status, remoteStatus: remote.status, filledQuantityDelta };
  }

  // Remote regressed (e.g. filled → partially_filled) — never trust that silently.
  const statusRank: Record<OrderResult['status'], number> = {
    pending: 0,
    submitted: 1,
    partially_filled: 2,
    filled: 3,
    canceled: 3,
    rejected: 3,
    expired: 3,
  };
  if (statusRank[remote.status] < statusRank[local.status]) {
    return {
      action: 'alert_mismatch',
      clientOrderId: local.clientOrderId,
      localStatus: local.status,
      remoteStatus: remote.status,
      filledQuantityDelta,
    };
  }

  // Local deja dans un etat terminal et remote rapporte un AUTRE statut
  // terminal (meme rang 3 : filled/canceled/rejected/expired) : un resultat
  // tardif/desordonne ne doit jamais ecraser silencieusement un etat local
  // deja clos (ex: remote='filled' recu apres une annulation locale). Le
  // garde-fou ci-dessus ne couvre que les rangs STRICTEMENT inferieurs ; ce
  // cas-ci a le MEME rang et passait inapercu avant ce correctif (P8-2350-T5,
  // goal 2, point 6 : "resultat tardif apres annulation et reponses
  // desordonnees").
  if (LOCAL_TERMINAL_STATUSES.has(local.status) && remote.status !== local.status) {
    return {
      action: 'alert_mismatch',
      clientOrderId: local.clientOrderId,
      localStatus: local.status,
      remoteStatus: remote.status,
      filledQuantityDelta,
    };
  }

  if (remote.status === 'filled') {
    return {
      action: 'mark_filled',
      clientOrderId: local.clientOrderId,
      localStatus: local.status,
      remoteStatus: remote.status,
      filledQuantityDelta,
    };
  }

  if (remote.status === 'canceled' || remote.status === 'rejected' || remote.status === 'expired') {
    return {
      action: 'mark_canceled',
      clientOrderId: local.clientOrderId,
      localStatus: local.status,
      remoteStatus: remote.status,
      filledQuantityDelta,
    };
  }

  if (filledQuantityDelta > 0) {
    return {
      action: 'update_fills',
      clientOrderId: local.clientOrderId,
      localStatus: local.status,
      remoteStatus: remote.status,
      filledQuantityDelta,
    };
  }

  return {
    action: 'alert_mismatch',
    clientOrderId: local.clientOrderId,
    localStatus: local.status,
    remoteStatus: remote.status,
    filledQuantityDelta,
  };
}

export interface PositionMismatch {
  symbol: string;
  localQuantity: number;
  remoteQuantity: number;
  delta: number;
}

export function reconcilePositions(local: Position[], remote: Position[]): PositionMismatch[] {
  const remoteBySymbol = new Map(remote.map((position) => [position.symbol, position]));
  const mismatches: PositionMismatch[] = [];

  for (const localPosition of local) {
    const remotePosition = remoteBySymbol.get(localPosition.symbol);
    const remoteQuantity = remotePosition?.quantity ?? 0;
    if (remoteQuantity !== localPosition.quantity) {
      mismatches.push({
        symbol: localPosition.symbol,
        localQuantity: localPosition.quantity,
        remoteQuantity,
        delta: remoteQuantity - localPosition.quantity,
      });
    }
    remoteBySymbol.delete(localPosition.symbol);
  }

  for (const [symbol, remotePosition] of remoteBySymbol) {
    mismatches.push({ symbol, localQuantity: 0, remoteQuantity: remotePosition.quantity, delta: remotePosition.quantity });
  }

  return mismatches;
}
