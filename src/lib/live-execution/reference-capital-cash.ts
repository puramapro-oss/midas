// Cash readers for the one own-funds gate.
// Missing credit stays unproven. This file invents no Kraken balance.

import type { OwnFunds } from './types.ts';
import type { CapitalRead, DemoCapitalColumns } from './reference-capital-units.ts';
import { decimalToMinor, isCurrency, isScale, isTimestamp, parseMinor } from './reference-capital-units.ts';

function cashProof(currency: string, equity: number, credit: number, observedAt: number): CapitalRead {
  if (!isCurrency(currency) || !isTimestamp(observedAt)) return { fault: 'REFERENCE_CAPITAL_UNAVAILABLE' };
  let equityMinor: bigint;
  let creditMinor: bigint;
  try {
    equityMinor = decimalToMinor(equity, 2, 'floor');
    creditMinor = decimalToMinor(credit, 2, 'ceil');
  } catch {
    return { fault: 'INVALID_INPUT' };
  }
  if (creditMinor > equityMinor) return { fault: 'CREDIT_EXCEEDS_EQUITY' };
  if (equityMinor <= creditMinor) return { fault: 'REFERENCE_CAPITAL_UNAVAILABLE' };
  return {
    ownFunds: {
      currency, sourceCurrency: currency, scale: 2,
      equityMinor: equityMinor.toString(), creditMinor: creditMinor.toString(),
      observedAt, fx: null, priceCurrency: currency, priceFx: null,
    },
  };
}

/** USD cash account. Missing credit stays unproven; it is never stored as zero. */
export function readUsdAccountOwnFunds(equity: unknown, credit: unknown, observedAt: unknown): CapitalRead {
  if (typeof equity !== 'number' || typeof credit !== 'number' || typeof observedAt !== 'number') {
    return { fault: 'REFERENCE_CAPITAL_UNAVAILABLE' };
  }
  return cashProof('USD', equity, credit, observedAt);
}

/**
 * Kraken spot cash in the symbol's quote currency only.
 * Any other non-zero asset is incomplete: a quote-only sum would understate the account.
 * Credit must be present on the balance payload. Kraken's native balance has no credit field,
 * so a live open stays refused until that field is actually supplied.
 */
export function krakenQuoteCashOwnFunds(input: {
  symbol: string;
  total: unknown;
  credit: unknown;
  observedAt: unknown;
}): CapitalRead {
  const quote = typeof input.symbol === 'string' ? input.symbol.split('/')[1] : undefined;
  // Only USD cents are proven. Another quote would need its own scale, not a guessed one.
  if (quote !== 'USD') return { fault: 'REFERENCE_CAPITAL_INCOMPLETE' };
  if (!input.total || typeof input.total !== 'object' || Array.isArray(input.total)) return { fault: 'INVALID_INPUT' };
  let equity: number | null = null;
  for (const [asset, amount] of Object.entries(input.total)) {
    if (!/^[A-Z0-9]{2,12}$/.test(asset) || typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
      return { fault: 'INVALID_INPUT' };
    }
    if (amount === 0) continue;
    if (asset !== quote) return { fault: 'REFERENCE_CAPITAL_INCOMPLETE' };
    equity = amount;
  }
  if (equity === null) return { fault: 'REFERENCE_CAPITAL_UNAVAILABLE' };
  if (typeof input.credit !== 'number') return { fault: 'REFERENCE_CAPITAL_UNAVAILABLE' };
  if (typeof input.observedAt !== 'number') return { fault: 'REFERENCE_CAPITAL_UNAVAILABLE' };
  return cashProof(quote, equity, input.credit, input.observedAt);
}

/** Demo journal columns. All empty means unproven. A partial or non-USD row cannot invent capital. */
export function demoCashOwnFunds(row: DemoCapitalColumns): CapitalRead | undefined {
  const values = [row.equity_minor, row.credit_minor, row.capital_currency, row.capital_scale, row.capital_observed_at];
  if (values.every(value => value === null || value === undefined)) return undefined;
  if (values.some(value => value === null || value === undefined)) return { fault: 'REFERENCE_CAPITAL_UNAVAILABLE' };
  const scale = typeof row.capital_scale === 'number' ? row.capital_scale :
    typeof row.capital_scale === 'string' && /^\d+$/.test(row.capital_scale) ? Number(row.capital_scale) : Number.NaN;
  const observedAt = typeof row.capital_observed_at === 'number' ? row.capital_observed_at :
    typeof row.capital_observed_at === 'string' && /^\d+$/.test(row.capital_observed_at) ? Number(row.capital_observed_at) : Number.NaN;
  const equity = parseMinor(row.equity_minor);
  const credit = parseMinor(row.credit_minor);
  if (!isCurrency(row.capital_currency) || row.capital_currency !== 'USD' || !isScale(scale) || scale !== 2 ||
      !isTimestamp(observedAt) || equity === null || credit === null) {
    return { fault: 'REFERENCE_CAPITAL_INCOMPLETE' };
  }
  if (credit > equity) return { fault: 'CREDIT_EXCEEDS_EQUITY' };
  if (equity <= credit) return { fault: 'REFERENCE_CAPITAL_UNAVAILABLE' };
  return {
    ownFunds: {
      currency: 'USD', sourceCurrency: 'USD', scale: 2,
      equityMinor: equity.toString(), creditMinor: credit.toString(),
      observedAt, fx: null, priceCurrency: 'USD', priceFx: null,
    },
  };
}

export function provenCashOwnFunds(observedAt: number, equityMinor = '10000000', creditMinor = '0'): OwnFunds {
  return {
    currency: 'USD', sourceCurrency: 'USD', scale: 2, equityMinor, creditMinor, observedAt,
    fx: null, priceCurrency: 'USD', priceFx: null,
  };
}
