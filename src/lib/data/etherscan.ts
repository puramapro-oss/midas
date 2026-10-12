// =============================================================================
// MIDAS — Etherscan Provider
// 100K calls/jour. Suivi whales, gas, prix ETH.
// =============================================================================

import { cacheGetOrSet } from '@/lib/cache/upstash';
import { providerJSON, assertRecord, assertDecimal, assertFreshTimestamp } from './provider-validation.ts';
import type { ReadOptions } from './read-transport.ts';

const ETHERSCAN_BASE = 'https://api.etherscan.io/v2/api';
const TIMEOUT_MS = 15000;

function getKey(): string | null {
  return process.env.ETHERSCAN_API_KEY?.trim() || null;
}

async function esFetch(params: Record<string, string>, options: ReadOptions = {}): Promise<unknown> {
  const key = getKey();
  if (!key) throw Error('Etherscan access unavailable');
  const qs = new URLSearchParams({ ...params, chainid: '1', apikey: key });
  const body = await providerJSON(`${ETHERSCAN_BASE}?${qs}`, { ...options, timeoutMs: options.timeoutMs ?? TIMEOUT_MS });
  assertRecord(body);
  if (body.status !== '1' || body.result == null) throw Error('Etherscan result unavailable');
  return body.result;
}

export interface EthTransaction {
  blockNumber: string;
  timeStamp: string;
  hash: string;
  from: string;
  to: string;
  value: string;
  gas: string;
  gasPrice: string;
  isError: string;
  input: string;
}

/** Latest 50 Ethereum transactions only; this is not an exhaustive historical page walk. */
export async function fetchWhaleTxs(address: string, startBlock = 0, options: ReadOptions = {}): Promise<EthTransaction[]> {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address) || !Number.isSafeInteger(startBlock) || startBlock < 0 || options.signal?.aborted) return [];
  try {
    const load = () => esFetch({ module: 'account', action: 'txlist', address,
      startblock: String(startBlock), endblock: '99999999', page: '1', offset: '50', sort: 'desc' }, options);
    const data = Object.keys(options).length ? await load() : await cacheGetOrSet(`etherscan:v2:txs:${address.toLowerCase()}:${startBlock}`, load, 60);
    if (options.signal?.aborted || !Array.isArray(data) || data.length > 50) return [];
    const seen = new Set<string>(); let previous = Infinity;
    for (const row of data) {
      assertRecord(row);
      for (const field of ['blockNumber', 'timeStamp', 'value', 'gas', 'gasPrice']) {
        if (typeof row[field] !== 'string' || !/^\d+$/.test(row[field])) throw Error('Invalid transaction number');
      }
      const block = Number(row.blockNumber); const timestamp = Number(row.timeStamp) * 1000;
      if (!Number.isSafeInteger(block) || block < startBlock || block > previous || !Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp > Date.now() + 5000) throw Error('Invalid transaction bounds');
      if (typeof row.hash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(row.hash) || seen.has(row.hash.toLowerCase())) throw Error('Invalid transaction identity');
      for (const field of ['from', 'to']) if (typeof row[field] !== 'string' || !(field === 'to' && row[field] === '') && !/^0x[0-9a-fA-F]{40}$/.test(row[field])) throw Error('Invalid transaction address');
      if (String(row.from).toLowerCase() !== address.toLowerCase() && String(row.to).toLowerCase() !== address.toLowerCase()) throw Error('Wrong transaction account');
      if (!['0', '1'].includes(String(row.isError)) || typeof row.input !== 'string' || !/^0x[0-9a-fA-F]*$/.test(row.input)) throw Error('Invalid transaction data');
      seen.add(row.hash.toLowerCase()); previous = block;
    }
    return data as unknown as EthTransaction[];
  } catch { return []; }
}

export interface EthPrice {
  ethbtc: string;
  ethbtc_timestamp: string;
  ethusd: string;
  ethusd_timestamp: string;
}

export async function fetchEthPrice(options: ReadOptions = {}): Promise<EthPrice | null> {
  if (options.signal?.aborted) return null;
  try {
    const load = () => esFetch({ module: 'stats', action: 'ethprice' }, options);
    const data = Object.keys(options).length ? await load() : await cacheGetOrSet('etherscan:v2:ethprice', load, 60);
    if (options.signal?.aborted) return null;
    assertRecord(data);
    for (const currency of ['ethusd', 'ethbtc']) {
      assertDecimal(data[currency]);
      if (Number(data[currency]) <= 0 || typeof data[`${currency}_timestamp`] !== 'string' || !/^\d+$/.test(data[`${currency}_timestamp`] as string)) throw Error('Invalid ETH quote');
      assertFreshTimestamp(Number(data[`${currency}_timestamp`]) * 1000);
    }
    return data as unknown as EthPrice;
  } catch { return null; }
}

export interface GasOracle {
  LastBlock: string;
  SafeGasPrice: string;
  ProposeGasPrice: string;
  FastGasPrice: string;
  suggestBaseFee: string;
  gasUsedRatio: string;
}

export async function fetchGasOracle(options: ReadOptions = {}): Promise<GasOracle | null> {
  if (options.signal?.aborted) return null;
  try {
    const load = () => esFetch({ module: 'gastracker', action: 'gasoracle' }, options);
    const data = Object.keys(options).length ? await load() : await cacheGetOrSet('etherscan:v2:gas', load, 30);
    if (options.signal?.aborted) return null;
    assertRecord(data);
    if (typeof data.LastBlock !== 'string' || !/^\d+$/.test(data.LastBlock) || !Number.isSafeInteger(Number(data.LastBlock))) throw Error('Invalid block');
    for (const field of ['SafeGasPrice', 'ProposeGasPrice', 'FastGasPrice', 'suggestBaseFee']) assertDecimal(data[field]);
    if (typeof data.gasUsedRatio !== 'string' || !data.gasUsedRatio) throw Error('Invalid gas ratios');
    for (const ratio of data.gasUsedRatio.split(',')) assertDecimal(ratio);
    return data as unknown as GasOracle;
  } catch { return null; }
}
