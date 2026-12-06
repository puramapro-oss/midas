import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const route = readFileSync(join(root, 'src/app/api/broker-connections/route.ts'), 'utf8');
const validation = readFileSync(join(root, 'src/lib/brokers/connection-validation.ts'), 'utf8');
const middleware = readFileSync(join(root, 'src/middleware.ts'), 'utf8');
const migration = readFileSync(join(root, 'supabase/migrations/20261014180000_broker_connections_readonly.sql'), 'utf8');
const providerMigration = readFileSync(join(root, 'supabase/migrations/20261015170000_metaapi_readonly_connections.sql'), 'utf8');
const metaApiServer = readFileSync(join(root, 'src/lib/brokers/metaapi/server-config.ts'), 'utf8');
const settingsPage = readFileSync(join(root, 'src/app/dashboard/settings/exchanges/page.tsx'), 'utf8');

describe('broker connection security boundary', () => {
  it('authenticates each route request and never uses privileged or decrypted credentials', () => {
    expect(route).toContain('client.auth.getUser()');
    expect(route).toContain("db: { schema: 'midas' }");
    expect(route).not.toMatch(/service[_-]?role|decrypt|console\.|identifier_encrypted,|secret_encrypted,/i);
  });

  it('contains no provider order, withdrawal or cancellation call', () => {
    expect(validation).not.toMatch(/createOrder|placeOrder|cancelOrder|withdraw|\/order\b/i);
    expect(validation).toContain('fetchBalance()');
  });

  it('keeps the server MetaApi token server-only and client tokens in the encrypted POST flow', () => {
    expect(metaApiServer).toContain("import 'server-only'");
    expect(metaApiServer).toContain("required(environment, 'METAAPI_TOKEN')");
    expect(metaApiServer).toContain('LIVE_TRADING_ENABLED must remain false');
    expect(metaApiServer).not.toMatch(/NEXT_PUBLIC_|console\.|createOrder|placeOrder|withdraw/i);
    expect(settingsPage).toContain('type="password"');
    expect(settingsPage).toContain("method: 'POST'");
    expect(settingsPage).not.toMatch(/METAAPI_TOKEN|localStorage|sessionStorage|console\./i);
  });

  it('keeps legacy exchange APIs blocked while exposing only the authenticated settings page', () => {
    expect(middleware).toContain("'/api/exchange/'");
    expect(middleware).not.toContain("'/dashboard/settings/exchanges'");
  });

  it('never grants authenticated users access to ciphertext columns or direct mutations', () => {
    expect(migration).toContain('REVOKE ALL ON midas.broker_connections');
    expect(migration).toMatch(/GRANT SELECT \(id,user_id,provider,environment,platform,label,validation_state,permissions,last_validated_at,created_at\)/);
    expect(migration).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL).*broker_connections TO authenticated/i);
    expect(migration).toContain('broker_connections_owner_read');
    expect(migration).toContain('pg_advisory_xact_lock');
  });

  it('stores new Kraken and MetaApi connections only as verified read-only records', () => {
    expect(providerMigration).toContain("p_provider='kraken' AND p_environment='mainnet_readonly'");
    expect(providerMigration).toContain("p_provider='metaapi' AND p_environment IN ('demo','mainnet_readonly')");
    expect(providerMigration).toContain("validation_state='verified_read_only'");
    expect(providerMigration).toContain("permissions=ARRAY['read']::text[]");
    expect(providerMigration).not.toMatch(/GRANT .*authenticated|trading|withdraw/i);
  });
});
