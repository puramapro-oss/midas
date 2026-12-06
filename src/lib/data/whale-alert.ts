// =============================================================================
// MIDAS — Whale Alert Data Provider
// Recupere les grosses transactions crypto via Whale Alert API
// =============================================================================

import { ProviderReadError, providerJSON, assertText, assertFinite, assertFreshTimestamp, unavailableRead, uniqueObservations } from './provider-validation';

const WHALE_ALERT_BASE = 'https://api.whale-alert.io/v1';
const DEFAULT_MIN_VALUE_USD = 100_000;

export interface WhaleTransaction {
  id: string;
  blockchain: string;
  symbol: string;
  transaction_type: 'transfer' | 'mint' | 'burn';
  hash: string;
  from_address: string;
  from_owner: string;
  from_owner_type: 'exchange' | 'unknown' | 'whale';
  to_address: string;
  to_owner: string;
  to_owner_type: 'exchange' | 'unknown' | 'whale';
  timestamp: number;
  amount: number;
  amount_usd: number;
}

interface WhaleAlertRawTransaction {
  id: string;
  blockchain: string;
  symbol: string;
  transaction_type: string;
  hash: string;
  from: {
    address: string;
    owner: string;
    owner_type: string;
  };
  to: {
    address: string;
    owner: string;
    owner_type: string;
  };
  timestamp: number;
  amount: number;
  amount_usd: number;
}

interface WhaleAlertResponse {
  result: string;
  cursor: string;
  count: number;
  transactions: WhaleAlertRawTransaction[];
}

function getApiKey(): never {
  // This legacy contract is not requalified; credentials must not enable it.
  const now = Date.now();
  throw new ProviderReadError({
    state: 'failed', reason: 'contract_not_requalified', phases: ['failed'],
    status: 0, body: null, attempts: 0, started_at: now, completed_at: now,
  });
}

function normalizeOwnerType(type: string): 'exchange' | 'unknown' | 'whale' {
  if (type === 'exchange') return 'exchange';
  if (type === 'whale') return 'whale';
  return 'unknown';
}

function mapTransaction(raw: WhaleAlertRawTransaction): WhaleTransaction {
  assertText(raw?.id); assertText(raw.blockchain); assertText(raw.symbol); assertText(raw.hash);
  if (!['transfer', 'mint', 'burn'].includes(raw.transaction_type) || !raw.from || !raw.to) unavailableRead('invalid_payload');
  assertFinite(raw.amount, 0); assertFinite(raw.amount_usd, 0);
  assertFreshTimestamp(raw.timestamp * 1000, 3600_000);
  return {
    id: raw.id,
    blockchain: raw.blockchain,
    symbol: raw.symbol,
    transaction_type: raw.transaction_type as WhaleTransaction['transaction_type'],
    hash: raw.hash,
    from_address: raw.from.address,
    from_owner: raw.from.owner,
    from_owner_type: normalizeOwnerType(raw.from.owner_type),
    to_address: raw.to.address,
    to_owner: raw.to.owner,
    to_owner_type: normalizeOwnerType(raw.to.owner_type),
    timestamp: raw.timestamp,
    amount: raw.amount,
    amount_usd: raw.amount_usd,
  };
}

async function fetchWhaleAlert<T>(endpoint: string, params?: Record<string, string>): Promise<T> {
  const url = new URL(`${WHALE_ALERT_BASE}${endpoint}`);
  url.searchParams.set('api_key', getApiKey());

  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      url.searchParams.set(key, value);
    });
  }

  return await providerJSON(url.toString(), { headers: { Accept: 'application/json' } }) as T;
}

/**
 * Recupere les transactions recentes au-dessus d'un seuil en USD.
 * Rejette explicitement une panne ou une page incomplète.
 * @param minValue - Seuil minimum en USD (defaut: 100 000)
 */
export async function getRecentTransactions(
  minValue: number = DEFAULT_MIN_VALUE_USD
): Promise<WhaleTransaction[]> {
  assertFinite(minValue, 0);
  const data = await fetchWhaleAlert<WhaleAlertResponse>('/transactions', {
    start: String(Math.floor(Date.now() / 1000) - 3600), min_value: String(minValue), cursor: '',
  });
  if (data?.result !== 'success' || !Array.isArray(data.transactions) || data.count !== data.transactions.length) unavailableRead('invalid_payload');
  // No complete-flow claim from a truncated page, and no unbounded quota loop.
  if (data.cursor) unavailableRead('incomplete_result', 'unknown');
  const transactions = uniqueObservations(data.transactions.map(mapTransaction), item => item.blockchain + ':' + item.id);
  if (transactions.some(item => item.amount_usd < minValue)) unavailableRead('invalid_payload');
  return transactions;
}

/**
 * Detecte les flux exchange significatifs (entrees/sorties) pour une crypto.
 */
export function analyzeExchangeFlows(transactions: WhaleTransaction[]): {
  inflows_usd: number;
  outflows_usd: number;
  net_flow_usd: number;
  signal: 'bullish' | 'bearish' | 'neutral';
  transaction_count: number;
} {
  transactions = uniqueObservations(transactions, item => item.blockchain + ':' + item.id);
  for (const tx of transactions) { assertFinite(tx.amount_usd, 0); assertFreshTimestamp(tx.timestamp * 1000, 3600_000); }
  let inflowsUsd = 0;
  let outflowsUsd = 0;

  for (const tx of transactions) {
    if (tx.to_owner_type === 'exchange' && tx.from_owner_type !== 'exchange') {
      inflowsUsd += tx.amount_usd;
    }
    if (tx.from_owner_type === 'exchange' && tx.to_owner_type !== 'exchange') {
      outflowsUsd += tx.amount_usd;
    }
  }

  const netFlow = inflowsUsd - outflowsUsd;
  const threshold = Math.max(inflowsUsd, outflowsUsd) * 0.2;

  let signal: 'bullish' | 'bearish' | 'neutral' = 'neutral';
  if (netFlow > threshold) {
    signal = 'bearish'; // Large inflows to exchanges = selling pressure
  } else if (netFlow < -threshold) {
    signal = 'bullish'; // Large outflows from exchanges = accumulation
  }

  return {
    inflows_usd: inflowsUsd,
    outflows_usd: outflowsUsd,
    net_flow_usd: netFlow,
    signal,
    transaction_count: transactions.length,
  };
}

export type { WhaleAlertResponse };
