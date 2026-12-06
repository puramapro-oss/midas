import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { migration } from './schema.mjs';

async function withSchema(run) {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (
        id UUID PRIMARY KEY,
        raw_user_meta_data JSONB NOT NULL DEFAULT '{}'
      );
      CREATE TABLE public.profiles (
        id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
        full_name TEXT,
        referral_code TEXT UNIQUE
      );
      CREATE TABLE public.trading_settings (
        user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
        capital_usd DECIMAL(20,8) NOT NULL DEFAULT 1000,
        paper_capital DECIMAL(20,8) NOT NULL DEFAULT 10000
      );
      CREATE FUNCTION public.handle_new_user()
      RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
      BEGIN
        INSERT INTO public.profiles (id) VALUES (NEW.id);
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER on_auth_user_created
        AFTER INSERT ON auth.users
        FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
    `);
    await run(db);
  } finally {
    await db.close();
  }
}

test('migration backfills risk settings and initializes future signups atomically', async () => {
  await withSchema(async db => {
    const existingUser = randomUUID();
    await db.query('INSERT INTO auth.users(id) VALUES ($1)', [existingUser]);

    const sql = await migration('20261015160000_trading_settings_bootstrap.sql');
    await db.exec(sql);
    await db.exec(sql);

    const freshUser = randomUUID();
    await db.query(
      'INSERT INTO auth.users(id, raw_user_meta_data) VALUES ($1, $2)',
      [freshUser, JSON.stringify({ full_name: 'Staging Test' })],
    );

    const result = await db.query(`
      SELECT users.id,
        profiles.full_name,
        settings.capital_usd::text AS capital_usd,
        settings.paper_capital::text AS paper_capital
      FROM auth.users AS users
      JOIN public.profiles AS profiles ON profiles.id = users.id
      JOIN public.trading_settings AS settings ON settings.user_id = users.id
      WHERE users.id IN ($1, $2)
      ORDER BY users.id
    `, [existingUser, freshUser]);

    assert.equal(result.rows.length, 2);
    assert.equal(result.rows.find(row => row.id === freshUser)?.full_name, 'Staging Test');
    assert.ok(result.rows.every(row => row.capital_usd === '1000.00000000'));
    assert.ok(result.rows.every(row => row.paper_capital === '10000.00000000'));
  });
});
