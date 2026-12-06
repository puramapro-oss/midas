// T1 wiring of T2's transferred cases. All identities and DDL are disposable.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { request } from '@playwright/test';
import { createChunks } from '@supabase/ssr';
import fixture from '../../audits/midas-t4-20261012/positive-backtest-c6d1764/fixture.json' with { type: 'json' };
import { crossAccountUuidCase, forgedBodyCase, realCloseCase, adminCase,
  interleavedBacktestCase, profileUnavailableCase, clientServiceMarkerCase } from './security-cases.mjs';

export async function securityRuntime(ctx) {
  const { backend, fixtures, row } = ctx;
  const transports = [];
  const previousMode = fixtures.mode;
  assert.equal(backend.admin.connectionParameters.database, 'midas_ci');
  assert.equal(backend.admin.connectionParameters.host, '127.0.0.1');
  assert.equal(backend.admin.connectionParameters.port, 5643);
  const security = { disposable: true, actors: {}, backtestBody: fixture.request };
  try {
    for (const label of ['A', 'B', 'Free']) {
      const credentials = { email: `security-${randomUUID()}@midas-qa.invalid`, password: randomBytes(24).toString('base64url') };
      const created = await backend.request('/auth/v1/admin/users', { token: backend.serviceKey, body: { ...credentials, email_confirm: true } });
      assert.equal(created.status, 200);
      const id = created.body.id;
      await backend.admin.query("UPDATE public.profiles SET plan=$2,role='user',onboarding_completed=true WHERE id=$1", [id, label === 'Free' ? 'free' : 'pro']);
      await backend.admin.query('INSERT INTO public.trading_settings(user_id) VALUES($1)', [id]);
      const login = await backend.request('/auth/v1/token?grant_type=password', { body: credentials });
      assert.equal(login.status, 200);
      const token = login.body.access_token;
      const cookies = createChunks('sb-127-auth-token', 'base64-' + Buffer.from(JSON.stringify(login.body)).toString('base64url'));
      const transport = await request.newContext({ baseURL: 'https://127.0.0.1:4612', ignoreHTTPSErrors: true,
        extraHTTPHeaders: { Cookie: cookies.map(c => `${c.name}=${c.value}`).join('; ') } });
      transports.push(transport);
      security.actors[label] = { id,
        rest: (resource, options = {}) => backend.request(resource, { ...options, token }),
        call: async (resource, options = {}) => {
          assert.ok(resource.startsWith('/api/') && !resource.startsWith('//'));
          const response = await transport.fetch(resource, { method: options.method ?? 'GET', headers: options.headers, data: options.body, maxRedirects: 0, timeout: 45000 });
          return { status: response.status(), cache: response.headers()['cache-control'], body: await response.json() };
        },
      };
    }
    security.withProfileUnavailable = async (id, exercise) => {
      assert.equal(id, security.actors.A.id);
      const name = 't1_sec_' + randomUUID().replaceAll('-', '');
      // Restrictive SELECT policy adds a real, owner-scoped database error. It
      // neither grants privileges nor changes a profile. Service-role snapshots
      // retain BYPASSRLS; only this synthetic user's authenticated read fails.
      let installed = false;
      try {
        await backend.admin.query(`CREATE FUNCTION public.${name}() RETURNS boolean LANGUAGE plpgsql AS $f$
          BEGIN IF auth.uid()='${id}'::uuid THEN RAISE EXCEPTION 'T1_SYNTHETIC_PROFILE_UNAVAILABLE'; END IF; RETURN true; END $f$;
          CREATE POLICY ${name} ON public.profiles AS RESTRICTIVE FOR SELECT TO authenticated USING (public.${name}());`);
        installed = true;
        await exercise();
      } finally {
        if (installed) await backend.admin.query(`DROP POLICY ${name} ON public.profiles; DROP FUNCTION public.${name}();`);
        const count = await backend.admin.query('SELECT count(*)::int AS n FROM pg_policy WHERE polname=$1', [name]);
        assert.equal(count.rows[0].n, 0, 'Owned error policy restored');
      }
    };
    const context = { ...ctx, security };
    fixtures.mode = 'available';
    await crossAccountUuidCase(context);
    fixtures.mode = 'positive';
    for (const run of [forgedBodyCase, realCloseCase, adminCase, interleavedBacktestCase, profileUnavailableCase]) {
      await run(context);
      console.log('LOCAL_SECURITY_PASS', row.name, run.name);
    }
    if (fixtures.clientBuild?.released) {
      security.clientBuild = fixtures.clientBuild;
      await clientServiceMarkerCase(context);
    } else row.security.clientBuild = 'NOT_TESTED_UNCOMMITTED_INPUTS';
  } finally {
    fixtures.mode = previousMode;
    for (const transport of transports) await transport.dispose();
  }
}
