import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

/**
 * Non-régression : LOCKS.md CONFIRMÉ:R5-midas-daily-performance-schema-mismatch.
 *
 * Le cron `daily-report` upsertait des colonnes qui n'existent pas sur la vraie table
 * `public.daily_performance` (`total_trades`, `closed_trades`, `total_pnl`, `win_rate`,
 * `updated_at`) — l'upsert échouait à chaque exécution, `daily_performance` restait
 * vide en permanence, et l'export RGPD (`legal/my-data`) servait un agrégat vide.
 *
 * Ce test n'utilise AUCUNE réimplémentation de la logique métier en fake DB : il capture
 * le payload EXACT envoyé par le vrai handler `GET` importé, puis l'exécute comme un vrai
 * `INSERT ... ON CONFLICT DO UPDATE` contre un Postgres 18 local jetable où la table
 * `daily_performance` a été créée avec le VRAI schéma des migrations
 * (`supabase/migrations/001_initial_schema.sql`). Si le handler référence une colonne
 * absente du schéma réel, Postgres lève une vraie erreur SQL et le test échoue.
 *
 * Prérequis : Postgres 18 accessible via PG_TEST_DSN (postgresql://... ), sinon le test
 * est skip (pas de dépendance réseau/service dans le CI par défaut).
 */

const projectRoot = path.resolve(import.meta.dirname, '../../../../..');
const srcURL = pathToFileURL(path.join(projectRoot, 'src') + '/').href;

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

const PG_TEST_DSN = process.env.PG_TEST_DSN;

test(
  'GET /api/cron/daily-report : upsert daily_performance contre le VRAI schéma Postgres (pas de colonne inexistante)',
  { skip: !PG_TEST_DSN ? 'PG_TEST_DSN non défini — test schéma réel sauté (voir route.schema.test.ts)' : false },
  async () => {
    const { Client } = await import('pg');
    const client = new Client({ connectionString: PG_TEST_DSN });
    await client.connect();

    try {
      // Génère dynamiquement un vrai INSERT ... ON CONFLICT DO UPDATE à partir du payload
      // produit par le handler réel — traduction générique (pas de logique métier dupliquée).
      const toSqlUpsert = (table: string, row: Record<string, unknown>, conflictCols: string[]) => {
        const cols = Object.keys(row);
        const values = cols.map((_, i) => `$${i + 1}`);
        const updates = cols
          .filter((c) => !conflictCols.includes(c))
          .map((c) => `${c} = EXCLUDED.${c}`)
          .join(', ');
        const sql = `INSERT INTO public.${table} (${cols.join(', ')}) VALUES (${values.join(', ')}) ON CONFLICT (${conflictCols.join(', ')}) DO UPDATE SET ${updates}`;
        return { sql, params: cols.map((c) => row[c]) };
      };

      const captured: Array<{ table: string; row: Record<string, unknown>; conflictCols: string[] }> = [];

      const fakeSupabaseClient = {
        from(table: string) {
          const builder = {
            select() {
              return builder;
            },
            gt() {
              // profiles.gt('login_count', 0) -> renvoie 1 profil de test
              return Promise.resolve({ data: [{ id: TEST_USER_ID }], error: null });
            },
            eq() {
              return builder;
            },
            gte() {
              return builder;
            },
            lte() {
              // trades select final -> 1 trade clôturé gagnant
              return Promise.resolve({
                data: [{ pnl: 50, status: 'closed', side: 'buy', pair: 'BTC/EUR' }],
                error: null,
              });
            },
            upsert(row: Record<string, unknown>, opts: { onConflict: string }) {
              captured.push({ table, row, conflictCols: opts.onConflict.split(',') });
              // Exécution réelle contre le vrai schéma — pas de simulation du résultat.
              const { sql, params } = toSqlUpsert(table, row, opts.onConflict.split(','));
              return client.query(sql, params).then(
                () => ({ error: null }),
                (err: Error) => ({ error: { message: err.message } })
              );
            },
          };
          return builder;
        },
      };

      mock.module('@supabase/supabase-js', {
        namedExports: { createClient: () => fakeSupabaseClient },
      });
      mock.module('@/lib/cron-auth', {
        namedExports: { assertCronAuth: () => null },
      });

      const { GET } = await import('./route.ts');
      const res = await GET({ headers: new Map() } as never);
      const body = await res.json();

      assert.equal(res.status ?? 200, 200);
      assert.equal(body.success, true, `Le cron a échoué : ${JSON.stringify(body)}`);
      assert.equal(body.processed, 1, 'Le seul profil de test doit être traité (upsert réussi contre le vrai schéma)');
      assert.equal(captured.length, 1);
      assert.equal(captured[0].table, 'daily_performance');

      // Vérification directe en base : la ligne existe bien avec les vraies colonnes.
      const { rows } = await client.query(
        'SELECT trades_count, winning_trades, losing_trades, pnl FROM public.daily_performance WHERE user_id = $1',
        [TEST_USER_ID]
      );
      assert.equal(rows.length, 1);
      assert.equal(rows[0].trades_count, 1);
      assert.equal(rows[0].winning_trades, 1);
      assert.equal(Number(rows[0].pnl), 50);
    } finally {
      await client.end();
    }
  }
);

const TEST_USER_ID = '4560c612-82f2-40cd-8f5f-36c936d4a340';
