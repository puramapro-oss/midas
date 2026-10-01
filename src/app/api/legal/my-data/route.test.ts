import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

/**
 * Resout les alias TypeScript "@/..." vers src/ pour ce test node:test seul
 * (le repo n'a pas de tsconfig-paths pour l'exécution runtime hors Next.js).
 * N'affecte que ce process de test — pas de changement à l'app.
 */
const projectRoot = path.resolve(import.meta.dirname, '../../../../..');
const srcURL = pathToFileURL(path.join(projectRoot, 'src') + '/').href;

// NB: la source ci-dessous passe par une "data:" URL. Le parsing WHATWG URL
// supprime tous les retours a la ligne du contenu -> tout devient une seule
// ligne. Un commentaire `//` a l'interieur commenterait alors le reste du
// fichier entier ("Unexpected end of input"). Donc AUCUN `//` dans ce bloc.
register(
  `data:text/javascript,
  export async function resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const rewritten = new URL(specifier.slice(2) + '.ts', '${srcURL}').href;
      return { url: rewritten, shortCircuit: true };
    }
    if (specifier === 'next/server') {
      return nextResolve('next/server.js', context);
    }
    return nextResolve(specifier, context);
  }
`,
  import.meta.url
);

/** Fake query-builder : simule la projection de colonnes d'un vrai `.select('a, b')`. */
function fakeFrom(dataByTable: Record<string, unknown>) {
  return (table: string) => {
    let cols: string | null = null;
    const rows = dataByTable[table];
    const project = (row: unknown) => {
      if (!row || typeof row !== 'object') return row ?? null;
      if (!cols || cols.trim() === '*') return row;
      const wanted = cols.split(',').map((s) => s.trim());
      const out: Record<string, unknown> = {};
      for (const k of wanted) if (k in (row as Record<string, unknown>)) out[k] = (row as Record<string, unknown>)[k];
      return out;
    };
    const builder = {
      select(c: string) {
        cols = c;
        return builder;
      },
      eq() {
        return builder;
      },
      maybeSingle: async () => ({ data: project(rows), error: null }),
      then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
        const data = Array.isArray(rows) ? rows.map(project) : [];
        return Promise.resolve({ data, error: null }).then(onFulfilled, onRejected);
      },
    };
    return builder;
  };
}

test('GET /api/legal/my-data exporte les 7 tables manquantes + 2 trouvees en cours de route, sans secrets', async () => {
  const publicData = {
    profiles: { id: 'user-1' },
    trades: [],
    chat_messages: [],
    exchange_connections: [],
    identity_fingerprints: [
      { fingerprint_type: 'phone', fingerprint_hash: 'HASH_ABC', app_slug: 'midas', created_at: '2026-01-01' },
    ],
    connect_accounts: {
      stripe_account_id: 'acct_123',
      country: 'FR',
      default_currency: 'eur',
      onboarding_completed: true,
      details_submitted: true,
      charges_enabled: true,
      payouts_enabled: true,
      kyc_verified_at: '2026-01-01',
      disabled_reason: null,
      capabilities: {},
      requirements: {},
      last_synced_at: '2026-01-02',
      created_at: '2026-01-01',
      updated_at: '2026-01-02',
      // decoy — jamais demandee dans le select, ne doit jamais apparaitre dans l'export
      stripe_secret_key: 'sk_live_FAKE_SHOULD_NEVER_LEAK',
    },
    connect_withdrawals: [
      {
        id: 'w1',
        stripe_account_id: 'acct_123',
        stripe_transfer_id: 'tr_1',
        amount_eur: 25,
        currency: 'eur',
        status: 'paid',
        error: null,
        created_at: '2026-01-01',
        completed_at: '2026-01-02',
        metadata: { raw_api_key: 'sk_test_FAKE_SHOULD_NEVER_LEAK' },
      },
    ],
    trading_settings: {
      user_id: 'user-1',
      capital_usd: 1000,
      paper_capital: 10000,
      daily_loss_limit_usd: 100,
      weekly_loss_limit_usd: 500,
      monthly_loss_limit_usd: 2000,
      max_position_size_pct: 2,
      max_concurrent_positions: 5,
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
    },
    trade_audit_logs: [
      { id: 'a1', action: 'open', symbol: 'BTCUSDT', side: 'buy', strategy: 'trend', created_at: '2026-01-01' },
    ],
    daily_performance: [{ id: 'd1', date: '2026-01-01', pnl: 12.5, trades_count: 3 }],
    karma_split_log: [
      {
        id: 'k1',
        stripe_invoice_id: 'in_1',
        stripe_customer_id: 'cus_1',
        amount_eur_gross: 9.99,
        split_reward_eur: 4.99,
        split_adya_eur: 0,
        split_asso_eur: 3,
        split_sasu_eur: 2,
        status: 'ok',
        skip_reason: null,
        error: null,
        pool_tx_ids: ['should-not-leak-internal-id'],
        created_at: '2026-01-01',
      },
    ],
  };

  const midasData = {
    legal_acceptances: [],
    cookie_consents: null,
    prime_tranches: [
      {
        id: 'p1',
        app_id: 'midas',
        palier: 1,
        amount: 10,
        scheduled_for: '2026-01-01',
        credited_at: '2026-01-01',
        cancelled_at: null,
        status: 'credited',
        created_at: '2026-01-01',
      },
    ],
    subscriptions: [
      {
        id: 's1',
        app_id: 'midas',
        stripe_subscription_id: 'sub_1',
        stripe_customer_id: 'cus_1',
        status: 'active',
        plan: 'pro',
        started_at: '2026-01-01',
        ends_at: null,
        cancelled_at: null,
        cancel_reason: null,
        created_at: '2026-01-01',
        updated_at: '2026-01-01',
      },
    ],
    retractions: [
      {
        id: 'r1',
        app_id: 'midas',
        requested_at: '2026-01-05',
        amount_refunded: 9.99,
        prime_deducted: 10,
        processed: true,
        processed_at: '2026-01-06',
        notes: null,
      },
    ],
  };

  mock.module('@/lib/supabase/server', {
    namedExports: {
      createClient: async () => ({
        auth: {
          getUser: async () => ({
            data: { user: { id: 'user-1', email: 'user@midas.dev', created_at: '2026-01-01' } },
          }),
        },
        from: fakeFrom(publicData),
      }),
    },
  });

  mock.module('@/lib/legal/db', {
    namedExports: {
      getLegalServiceClient: () => ({ from: fakeFrom(midasData) }),
    },
  });

  const { GET } = await import('./route.ts');
  const res = await GET({} as never);
  const body = await res.json();

  // Les 7 tables du gap confirme + les 2 trouvees pendant le grep exhaustif (subscriptions/retractions)
  assert.equal(body.empreintesAntiFraude[0].fingerprint_hash, 'HASH_ABC');
  assert.equal(body.compteStripeConnect.stripe_account_id, 'acct_123');
  assert.equal(body.retraitsStripeConnect[0].stripe_transfer_id, 'tr_1');
  assert.equal(body.parametresTrading.capital_usd, 1000);
  assert.equal(body.journalDecisionsTrading[0].symbol, 'BTCUSDT');
  assert.equal(body.performanceQuotidienne[0].pnl, 12.5);
  assert.equal(body.repartitionKarma[0].split_reward_eur, 4.99);
  assert.equal(body.primesPaliers[0].amount, 10);
  assert.equal(body.abonnements[0].stripe_subscription_id, 'sub_1');
  assert.equal(body.retractations[0].amount_refunded, 9.99);

  // Aucun secret technique ne doit fuiter, meme si la colonne existe en base sur ces tables.
  assert.equal('stripe_secret_key' in body.compteStripeConnect, false);
  assert.equal('metadata' in body.retraitsStripeConnect[0], false);
  assert.equal('pool_tx_ids' in body.repartitionKarma[0], false);
  assert.equal('error' in body.repartitionKarma[0], false);
});
