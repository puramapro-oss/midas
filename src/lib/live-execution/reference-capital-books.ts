// Sibling books for the one own-funds gate.
// No balance read and no invented Kraken credit.

import type { LiveProvider, SiblingAccountBook } from './types.ts';
import { demoCashOwnFunds } from './reference-capital-cash.ts';
import type { DemoCapitalColumns } from './reference-capital-units.ts';
import { canonicalMinor, decimalToMinor, MAX_MINOR } from './reference-capital-units.ts';

function objectRows(value: unknown): Record<string, unknown>[] | null {
  if (!Array.isArray(value)) return null;
  const rows: Record<string, unknown>[] = [];
  for (const row of value) {
    if (!row || typeof row !== 'object') return null;
    rows.push(row as Record<string, unknown>);
  }
  return rows;
}

/** Journal rows for every other live provider. No balance read and no invented Kraken credit. */
export function liveSiblingBooks(tradedProvider: LiveProvider, positions: unknown, dailyRows: unknown,
  reservations: unknown): SiblingAccountBook[] {
  const positionRows = objectRows(positions);
  const riskRows = objectRows(dailyRows);
  const reservationRows = objectRows(reservations);
  if (!positionRows || !riskRows || !reservationRows ||
      [...positionRows, ...riskRows, ...reservationRows].some(row => row.provider !== 'kraken' && row.provider !== 'metaapi') ||
      reservationRows.some(row => row.provider === tradedProvider &&
        (row.intent as { operation?: unknown } | null)?.operation !== 'close')) {
    // The positions query covers the traded provider, but never its pending
    // openings. No journal row proves their remaining risk or terminal state.
    const provider: LiveProvider = tradedProvider === 'kraken' ? 'metaapi' : 'kraken';
    return [{ provider, accountId: 'unreadable', hasPosition: true, exposureMinor: null, dailyLossMinor: null,
      ownFundsFault: 'REFERENCE_CAPITAL_UNAVAILABLE' }];
  }
  const byProvider = new Map<LiveProvider, SiblingAccountBook>();
  const book = (provider: LiveProvider): SiblingAccountBook => {
    const existing = byProvider.get(provider);
    if (existing) return existing;
    const created: SiblingAccountBook = { provider, accountId: provider, hasPosition: false, exposureMinor: null,
      dailyLossMinor: '0', ownFundsFault: 'REFERENCE_CAPITAL_UNAVAILABLE' };
    byProvider.set(provider, created);
    return created;
  };
  for (const row of positionRows) {
    if ((row.provider !== 'kraken' && row.provider !== 'metaapi') || row.provider === tradedProvider) continue;
    if (finiteJournalNumber(row.signed_quantity) === 0) continue;
    const entry = book(row.provider);
    entry.hasPosition = true;
    entry.exposureMinor = null;
  }
  for (const row of reservationRows) {
    if ((row.provider !== 'kraken' && row.provider !== 'metaapi') || row.provider === tradedProvider) continue;
    const intent = row.intent as { operation?: unknown } | null;
    if (intent?.operation === 'close') continue;
    const entry = book(row.provider);
    entry.hasPosition = true;
    entry.exposureMinor = null;
  }
  for (const row of riskRows) {
    if ((row.provider !== 'kraken' && row.provider !== 'metaapi') || row.provider === tradedProvider) continue;
    if (finiteJournalNumber(row.realized_pnl) !== 0 || finiteJournalNumber(row.fees) !== 0) {
      book(row.provider).dailyLossMinor = null;
    }
  }
  return [...byProvider.values()].filter(entry => entry.hasPosition || entry.dailyLossMinor !== '0');
}

export interface DemoSiblingSource extends DemoCapitalColumns {
  provider?: unknown;
  account_id?: unknown;
  loss?: unknown;
  quantity?: unknown;
  entry_price?: unknown;
  multiplier?: unknown;
}

/** Demo journal of the owner's other accounts. Null capital stays unproven. */
export function demoSiblingBooks(rows: readonly DemoSiblingSource[], traded: { provider: LiveProvider; accountId: string }): SiblingAccountBook[] {
  const groups = new Map<string, DemoSiblingSource[]>();
  for (const row of rows) {
    if ((row.provider !== 'kraken' && row.provider !== 'metaapi') || typeof row.account_id !== 'string' || !row.account_id) continue;
    if (row.provider === traded.provider && row.account_id === traded.accountId) continue;
    const key = `${row.provider}:${row.account_id}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const books: SiblingAccountBook[] = [];
  for (const list of groups.values()) {
    const provider = list[0].provider as LiveProvider;
    const accountId = String(list[0].account_id);
    const capital = demoCashOwnFunds(list[0]);
    let hasPosition = false;
    let exposure = 0;
    let exposureUnproven = false;
    for (const row of list) {
      if (row.quantity == null) continue;
      const quantity = Number(row.quantity);
      const price = Number(row.entry_price);
      const multiplier = Number(row.multiplier);
      hasPosition = true;
      if (!Number.isFinite(quantity) || quantity === 0 || !Number.isFinite(price) || price <= 0 || !Number.isFinite(multiplier) || multiplier <= 0) {
        exposureUnproven = true;
        continue;
      }
      exposure += Math.abs(quantity) * price * multiplier;
    }
    const lossValue = list[0].loss == null ? 0 : Number(list[0].loss);
    const lossUnproven = !Number.isFinite(lossValue) || lossValue < 0;
    if (!hasPosition && !lossUnproven && lossValue === 0 && !(capital && 'ownFunds' in capital)) continue;
    let dailyLossMinor: string | null = null;
    let exposureMinor: string | null = null;
    if (!lossUnproven) {
      try { dailyLossMinor = decimalToMinor(lossValue, 2, 'ceil').toString(); } catch { dailyLossMinor = null; }
    }
    if (hasPosition && !exposureUnproven) {
      try { exposureMinor = decimalToMinor(exposure, 2, 'ceil').toString(); } catch { exposureMinor = null; }
    }
    const book: SiblingAccountBook = { provider, accountId, hasPosition, dailyLossMinor, exposureMinor };
    if (capital && 'ownFunds' in capital) book.ownFunds = capital.ownFunds;
    else book.ownFundsFault = capital && 'fault' in capital ? capital.fault : 'REFERENCE_CAPITAL_UNAVAILABLE';
    books.push(book);
  }
  return books;
}

function finiteJournalNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function markSiblingExposureUnproven(books: SiblingAccountBook[], provider: LiveProvider, accountId: string): void {
  const existing = books.find(entry => entry.provider === provider && entry.accountId === accountId);
  if (existing) {
    existing.hasPosition = true;
    existing.exposureMinor = null;
    return;
  }
  books.push({
    provider, accountId, hasPosition: true, exposureMinor: null, dailyLossMinor: '0',
    ownFundsFault: 'REFERENCE_CAPITAL_UNAVAILABLE',
  });
}

/**
 * One pending opening on another demo account.
 * A proven same-currency book absorbs the ceiled notional.
 * Missing capital, a non-positive notional, or an already unpriced position stays unvalued.
 * This never reads a balance and never fills Kraken credit.
 */
export function noteDemoSiblingReservation(books: SiblingAccountBook[], row: {
  provider?: unknown;
  account_id?: unknown;
  multiplier?: unknown;
  intent?: { operation?: unknown; quantity?: unknown; expectedPrice?: unknown; limitPrice?: unknown } | null;
}, traded: { provider: LiveProvider; accountId: string }): boolean {
  const intent = row.intent;
  if (intent && intent.operation !== undefined && intent.operation !== 'open') return false;
  if ((row.provider !== 'kraken' && row.provider !== 'metaapi') || typeof row.account_id !== 'string' || !row.account_id) {
    markSiblingExposureUnproven(books, 'metaapi', 'unreadable-reserve');
    return true;
  }
  const provider = row.provider;
  const accountId = row.account_id;
  if (provider === traded.provider && accountId === traded.accountId) return false;
  const quantity = finiteJournalNumber(intent?.quantity);
  const expected = finiteJournalNumber(intent?.expectedPrice);
  const limit = finiteJournalNumber(intent?.limitPrice) ?? 0;
  const multiplier = finiteJournalNumber(row.multiplier);
  const price = expected == null ? limit : Math.max(expected, limit);
  const notional = quantity == null || multiplier == null ? Number.NaN : quantity * multiplier * price;
  const book = books.find(entry => entry.provider === provider && entry.accountId === accountId);
  const unpriced = book?.hasPosition === true && book.exposureMinor == null;
  if (!book?.ownFunds || unpriced || !Number.isFinite(notional) || notional <= 0) {
    markSiblingExposureUnproven(books, provider, accountId);
    return true;
  }
  try {
    const added = decimalToMinor(notional, book.ownFunds.scale, 'ceil');
    const current = book.exposureMinor == null ? BigInt(0) : canonicalMinor(book.exposureMinor);
    const next = current == null ? null : current + added;
    book.hasPosition = true;
    book.exposureMinor = next != null && next <= MAX_MINOR ? next.toString() : null;
  } catch {
    book.hasPosition = true;
    book.exposureMinor = null;
  }
  return true;
}

/** Proven sibling exposure in major units. Unpriced books add nothing and are not treated as zero risk. */
export function siblingExposureMajor(books: readonly SiblingAccountBook[]): number {
  return books.reduce((total, book) => {
    if (!book.ownFunds || book.exposureMinor == null) return total;
    const major = Number(book.exposureMinor) / 10 ** book.ownFunds.scale;
    return Number.isFinite(major) ? total + major : total;
  }, 0);
}
