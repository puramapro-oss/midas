import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export const migration = name => readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8');
export const additive = '20261012010000_paper_admission_guards.sql';
export const krakenPaperSources = '20261015121000_kraken_paper_sources.sql';
/** Execute actual table definitions, RLS policies and migration chain in a fresh
 * database. Supabase auth.uid is the only synthetic service dependency. */
export async function prepareSchema(exec) {
  await exec(`CREATE SCHEMA auth; CREATE TABLE auth.users (id UUID PRIMARY KEY, email text);
    CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;`);
  const original = await migration('001_initial_schema.sql');
  for (const table of ['profiles', 'exchange_connections', 'bots', 'trades']) {
    const statement = original.match(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table} \\([\\s\\S]*?\\n\\);`));
    assert.ok(statement, `Missing baseline table ${table}`);
    await exec(statement[0]);
    const enable = original.match(new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`));
    const policy = original.match(new RegExp(`CREATE POLICY [^\\n]*ON public\\.${table} [^\\n]*;`));
    assert.ok(enable && policy, `Missing real RLS for ${table}`);
    await exec(enable[0] + '\n' + policy[0]);
  }
  for (const name of ['007_trade_execution_intents.sql', '010_paper_trade_atomic_quota.sql',
    '011_midas_m3_risk_hardening.sql', '20261011153000_atomic_paper_execution.sql',
    '20261011194000_atomic_paper_observation.sql', additive, krakenPaperSources]) await exec(await migration(name));
  // Supabase grants table privileges; RLS must be the effective restriction,
  // not an accidentally missing GRANT in this disposable harness.
  await exec('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role');
}
