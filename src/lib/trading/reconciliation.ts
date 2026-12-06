// =============================================================================
// MIDAS — Reconciliation
// Détecte les incohérences après une reprise (cold start, crash, déploiement)
// sur le pipeline paper-trading. Lecture seule : ne mute jamais `trades`,
// journalise uniquement les anomalies dans trade_audit_logs pour revue
// humaine. Politique PURAMA §18 : au doute, ne jamais supprimer/corriger
// automatiquement des données non régénérables.
// =============================================================================

import { createServiceClient } from '../supabase/server.ts';
import { isPnlConsistent } from './pnl-consistency.ts';

export interface ReconciliationAnomaly {
  trade_id: string;
  user_id: string;
  type: 'stuck_open' | 'inconsistent_pnl' | 'duplicate_order_id';
  detail: string;
}

const STUCK_OPEN_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours sans clôture

export async function runReconciliation(): Promise<ReconciliationAnomaly[]> {
  const supabase = createServiceClient();
  const anomalies: ReconciliationAnomaly[] = [];

  // 1. Positions "open" trop anciennes (orphelines : cron check-positions en
  //    panne, prix jamais disponible, ou bug amont jamais arrivé à clôture).
  const staleBefore = new Date(Date.now() - STUCK_OPEN_THRESHOLD_MS).toISOString();
  const { data: stuckTrades } = await supabase
    .from('trades')
    .select('id, user_id, pair, opened_at, created_at')
    .eq('status', 'open')
    .eq('is_paper_trade', true)
    .lt('opened_at', staleBefore)
    .limit(1000);

  for (const trade of stuckTrades ?? []) {
    anomalies.push({
      trade_id: trade.id as string,
      user_id: trade.user_id as string,
      type: 'stuck_open',
      detail: `Position ${trade.pair as string} ouverte depuis plus de 7 jours sans clôture (opened_at=${trade.opened_at as string})`,
    });
  }

  // 2. pnl incohérent avec entry/exit/quantity/side pour les trades clôturés
  //    récemment (fenêtre 24h — suffisant pour détecter une régression de
  //    calcul sans scanner tout l'historique à chaque run).
  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: closedTrades } = await supabase
    .from('trades')
    .select('id, user_id, side, entry_price, exit_price, quantity, pnl')
    .eq('status', 'closed')
    .eq('is_paper_trade', true)
    .gte('closed_at', sinceIso)
    .limit(5000);

  for (const trade of closedTrades ?? []) {
    const entryPrice = Number(trade.entry_price ?? 0);
    const exitPrice = Number(trade.exit_price ?? 0);
    const quantity = Number(trade.quantity ?? 0);
    const pnl = Number(trade.pnl ?? 0);
    const side = trade.side as string;

    if (!isPnlConsistent(side, entryPrice, exitPrice, quantity, pnl)) {
      anomalies.push({
        trade_id: trade.id as string,
        user_id: trade.user_id as string,
        type: 'inconsistent_pnl',
        detail: `pnl stocké ${pnl} incohérent avec side=${side}, entry=${entryPrice}, exit=${exitPrice}, qty=${quantity}`,
      });
    }
  }

  // 3. exchange_order_id dupliqué entre positions encore ouvertes (le module
  //    d'idempotence Redis a un TTL de 5min ; une vraie collision persistée
  //    en DB serait un signal plus grave — bug de génération d'ID ou replay).
  const { data: openOrderIds } = await supabase
    .from('trades')
    .select('id, user_id, exchange_order_id')
    .eq('status', 'open')
    .eq('is_paper_trade', true)
    .not('exchange_order_id', 'is', null)
    .limit(5000);

  const seen = new Map<string, { id: string; user_id: string }>();
  for (const trade of openOrderIds ?? []) {
    const orderId = trade.exchange_order_id as string;
    const existing = seen.get(orderId);
    if (existing) {
      anomalies.push({
        trade_id: trade.id as string,
        user_id: trade.user_id as string,
        type: 'duplicate_order_id',
        detail: `exchange_order_id ${orderId} partagé avec le trade ${existing.id}`,
      });
    } else {
      seen.set(orderId, { id: trade.id as string, user_id: trade.user_id as string });
    }
  }

  // Journalisation — jamais de mutation sur `trades`.
  for (const anomaly of anomalies) {
    await supabase.from('trade_audit_logs').insert({
      user_id: anomaly.user_id,
      action: 'reconciliation_anomaly',
      symbol: 'N/A',
      side: 'N/A',
      details: { trade_id: anomaly.trade_id, type: anomaly.type, detail: anomaly.detail },
      created_at: new Date().toISOString(),
    });
  }

  return anomalies;
}
