export function formatHoldingTime(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '—';
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export const pairOptions = [
  { value: 'BTC/USDT', label: 'BTC/USDT' },
  { value: 'ETH/USDT', label: 'ETH/USDT' },
  { value: 'SOL/USDT', label: 'SOL/USDT' },
  { value: 'BNB/USDT', label: 'BNB/USDT' },
  { value: 'XRP/USDT', label: 'XRP/USDT' },
  { value: 'ADA/USDT', label: 'ADA/USDT' },
];

// Doit matcher la limite 1 an max de /api/backtest/run (maxRangeMs).
export const periodOptions = [
  { value: '1m', label: '1 mois' },
  { value: '3m', label: '3 mois' },
  { value: '6m', label: '6 mois' },
  { value: '1y', label: '1 an' },
];

const PERIOD_DAYS: Record<string, number> = { '1m': 30, '3m': 90, '6m': 180, '1y': 365 };

export function periodToDates(period: string): { startDate: string; endDate: string } {
  const days = PERIOD_DAYS[period] ?? 90;
  const end = new Date();
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
  return { startDate: start.toISOString(), endDate: end.toISOString() };
}

// Doit matcher createStrategy() dans src/app/api/backtest/run/route.ts — une
// valeur absente de cette liste tombe silencieusement sur Momentum côté API.
export const strategyOptions = [
  { value: 'momentum', label: 'Momentum' },
  { value: 'mean_reversion', label: 'Mean Reversion' },
  { value: 'grid', label: 'Grid Trading' },
  { value: 'scalping', label: 'Scalping' },
  { value: 'swing', label: 'Swing' },
  { value: 'dca', label: 'DCA' },
  { value: 'smart_entry', label: 'Smart Entry' },
];

export const slOptions = [
  { value: '1', label: '1%' },
  { value: '2', label: '2%' },
  { value: '3', label: '3%' },
  { value: '5', label: '5%' },
  { value: '10', label: '10%' },
];

export const tpOptions = [
  { value: '2', label: '2%' },
  { value: '3', label: '3%' },
  { value: '5', label: '5%' },
  { value: '8', label: '8%' },
  { value: '15', label: '15%' },
];
