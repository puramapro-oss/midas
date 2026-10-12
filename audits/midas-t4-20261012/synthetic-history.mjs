// Shared by actual GET/JSON/CSV handler tests and actual PDF QA. No real account.
export const syntheticAsOf = Date.parse('2026-10-12T00:00:00Z');
export function syntheticHistory() {
  return Array.from({ length: 120 }, (_, i) => ({ id: String(i).padStart(4, '0'), user_id: 'owner', is_paper_trade: true,
    pair: 'BTC/USDT', side: 'buy', strategy: 'momentum', status: 'closed', quantity: 1, quote_amount: 100,
    entry_price: 100, exit_price: 110, pnl: i % 2 ? 8 : 10, pnl_basis: i % 2 ? 'net' : 'gross', fees: 2,
    stop_loss: 95, take_profit: 110, exchange: 'paper', created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-11T12:00:00Z', closed_at: '2026-10-11T12:00:00Z' }));
}
