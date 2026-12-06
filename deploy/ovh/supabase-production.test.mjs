import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const compose = await readFile(new URL('./supabase.production.yaml', import.meta.url), 'utf8')
const appCompose = await readFile(new URL('./compose.yaml', import.meta.url), 'utf8')
const antifraudIdentity = await readFile(new URL('../../supabase/migrations/005_antifraud_identity.sql', import.meta.url), 'utf8')
const poolFoundation = await readFile(new URL('../../migrations/v4.0-pool-system.sql', import.meta.url), 'utf8')
const authProfileTriggers = await readFile(new URL('../../supabase/migrations/20261016010000_restore_auth_profile_triggers.sql', import.meta.url), 'utf8')
const subscriptionPermissions = await readFile(new URL('../../supabase/migrations/20261016011000_subscription_read_permissions.sql', import.meta.url), 'utf8')

test('production Supabase owns distinct containers, network, volumes and loopback port', () => {
  for (const name of [
    'purama-midas-supabase-db-production',
    'purama-midas-supabase-auth-production',
    'purama-midas-supabase-rest-production',
    'realtime-dev.supabase-realtime-midas-production',
    'purama-midas-supabase-kong-production',
  ]) assert.ok(compose.includes(`container_name: ${name}`), name)
  assert.match(compose, /production:\n\s+external: true\n\s+name: purama-midas-supabase-production/)
  assert.match(compose, /name: purama-midas-supabase-production/)
  assert.match(compose, /name: purama-midas-supabase-db-production/)
  assert.match(compose, /name: purama-midas-supabase-db-config-production/)
  assert.match(compose, /127\.0\.0\.1:4622:8000\/tcp/)
  assert.doesNotMatch(compose, /purama-midas-supabase-db-staging/)
  assert.doesNotMatch(compose, /\/staging\//)
})

test('production Auth accepts only the public MIDAS origin and never auto-confirms email', () => {
  assert.match(compose, /API_EXTERNAL_URL: https:\/\/midas\.purama\.dev/)
  assert.match(compose, /GOTRUE_SITE_URL: https:\/\/midas\.purama\.dev/)
  assert.match(compose, /GOTRUE_URI_ALLOW_LIST: https:\/\/midas\.purama\.dev\/\*\*/)
  assert.match(compose, /GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI: https:\/\/midas\.purama\.dev\/auth\/v1\/callback/)
  assert.match(compose, /GOTRUE_MAILER_AUTOCONFIRM: "false"/)
  assert.doesNotMatch(compose, /127\.0\.0\.1:4623|0\.0\.0\.0:3000/)
})

test('public routing is opt-in while internal app traffic uses the isolated network', () => {
  assert.match(compose, /traefik\.enable: \$\{MIDAS_PRODUCTION_PUBLIC_ROUTING_ENABLED:-false\}/)
  assert.match(compose, /PathPrefix\(`\/auth\/v1`\)/)
  assert.match(compose, /PathPrefix\(`\/rest\/v1`\)/)
  assert.match(compose, /traefik\.http\.routers\.midas-supabase\.priority: "100"/)
  assert.match(appCompose, /SUPABASE_URL: http:\/\/midas-supabase-kong-production:8000/)
  assert.match(appCompose, /name: purama-midas-supabase-production/)
})

test('database migrations are explicit, immutable and fail on first SQL error', () => {
  assert.match(compose, /profiles: \[setup\]/)
  assert.match(compose, /MIDAS_DEPLOY_ROOT must name an immutable production release/)
  assert.match(compose, /source\/supabase\/migrations:\/migrations:ro/)
  assert.match(compose, /source\/migrations:\/legacy-migrations:ro/)
  assert.match(compose, /files=\(\/migrations\/0\*\.sql \/legacy-migrations\/\*\.sql \/migrations\/2\*\.sql\)/)
  assert.match(compose, /psql -v ON_ERROR_STOP=1/)
  assert.doesNotMatch(compose.slice(compose.indexOf('  migrate:'), compose.indexOf('\nnetworks:')), /-U postgres/)
  assert.match(compose.slice(compose.indexOf('  migrate:'), compose.indexOf('\nnetworks:')), /-U supabase_admin/)
  assert.match(compose, /CREATE TABLE IF NOT EXISTS public\.midas_schema_migrations/)
  assert.match(compose, /migration checksum mismatch/)
  assert.match(compose, /--single-transaction/)
  assert.match(compose, /INSERT INTO public\.midas_schema_migrations/)
  assert.match(compose, /SET trading_halted = true/)
  assert.match(compose, /production kill switch was not armed/)
})

test('fresh production migration scopes fingerprint administration to service_role without auth.jwt dependency', () => {
  assert.match(antifraudIdentity, /CREATE POLICY "Service role full access"[\s\S]*FOR ALL TO service_role[\s\S]*USING \(true\)[\s\S]*WITH CHECK \(true\)/)
  assert.doesNotMatch(antifraudIdentity, /auth\.jwt\(\)/)
})

test('Karma migration has an idempotent pool ledger foundation', () => {
  assert.match(poolFoundation, /BEGIN;[\s\S]*CREATE TABLE IF NOT EXISTS midas\.pool_balances/)
  assert.match(poolFoundation, /CREATE TABLE IF NOT EXISTS midas\.pool_transactions/)
  assert.match(poolFoundation, /REFERENCES midas\.pool_balances\(pool_type\)/)
  assert.match(poolFoundation, /ON CONFLICT \(pool_type\) DO NOTHING;[\s\S]*COMMIT;/)
})

test('fresh production restores both profile triggers owned by auth.users', () => {
  assert.match(authProfileTriggers, /DROP TRIGGER IF EXISTS on_auth_user_created ON auth\.users;[\s\S]*EXECUTE FUNCTION public\.handle_new_user\(\)/)
  assert.match(authProfileTriggers, /DROP TRIGGER IF EXISTS on_auth_user_created_midas ON auth\.users;[\s\S]*EXECUTE FUNCTION midas\.handle_new_user\(\)/)
})

test('subscription RLS has read-only SQL privileges for authenticated users', () => {
  assert.match(subscriptionPermissions, /GRANT SELECT ON TABLE[\s\S]*midas\.subscriptions[\s\S]*TO authenticated;/)
  assert.match(subscriptionPermissions, /REVOKE INSERT, UPDATE, DELETE ON TABLE[\s\S]*midas\.subscriptions[\s\S]*FROM authenticated;/)
  assert.match(subscriptionPermissions, /GRANT ALL ON TABLE[\s\S]*midas\.subscriptions[\s\S]*TO service_role;/)
})
