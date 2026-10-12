import { syntheticAsOf, syntheticHistory } from '../../audits/midas-t4-20261012/synthetic-history.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const tradeId = (owner, index) => `${owner}0000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;

/** Data only: identities must come from the disposable, real Auth service. No session injection. */
export function buildAuthenticatedHistoryFixture({ userAId, userBId }) {
  if (!uuid.test(userAId ?? '') || !uuid.test(userBId ?? '') || userAId.toLowerCase() === userBId.toLowerCase()) {
    throw new Error('Two distinct UUIDs returned by local Auth are required');
  }
  const source = syntheticHistory();
  const a = source.map((row, index) => ({ ...row, id: tradeId('a', index), user_id: userAId }));
  const b = source.slice(0, 2).map((row, index) => ({ ...row, id: tradeId('b', index), user_id: userBId,
    exit_price: 90, pnl: index % 2 ? -12 : -10 }));
  return {
    provenance: { synthetic: true, source: 'T4 synthetic-history.mjs', sourceCommit: '8870071c069a57211b8e37abf1721fff715f4822', asOf: new Date(syntheticAsOf).toISOString(), currency: 'USDT' },
    profiles: [userAId, userBId].map(id => ({ id, role: 'user', plan: 'free', onboarding_completed: true })),
    trades: [...a, ...b],
    expected: {
      A: { userId: userAId, count: 120, grossPnl: 1200, fees: 240, netPnl: 960, wins: 120, losses: 0, pageSizes: [50, 50, 20] },
      B: { userId: userBId, count: 2, grossPnl: -20, fees: 4, netPnl: -24, wins: 0, losses: 2, pageSizes: [2] },
    },
  };
}

// Bind $1=user UUID, $2=period start, $3=period end. Run on disposable local DB only.
// Independent oracle, not an invocation of the product's JavaScript summary.
export const historyOracleSql = `
SELECT count(*)::int AS count,
       sum(CASE WHEN pnl_basis = 'gross' THEN pnl ELSE pnl + fees END) AS gross_pnl,
       sum(fees) AS fees,
       sum(CASE WHEN pnl_basis = 'gross' THEN pnl - fees ELSE pnl END) AS net_pnl
FROM public.trades
WHERE user_id = $1::uuid AND is_paper_trade = true AND status = 'closed'
  AND closed_at >= $2::timestamptz AND closed_at <= $3::timestamptz;
`;
