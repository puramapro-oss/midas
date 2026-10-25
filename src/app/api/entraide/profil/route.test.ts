import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import type { NextRequest } from 'next/server';

let authenticated = true;
let upserts = 0;

mock.module('@/lib/supabase/server', { namedExports: {
  createServiceClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: authenticated ? { id: 'synthetic-user' } : null },
        error: null,
      }),
    },
    from: () => ({
      upsert: async () => {
        upserts++;
        return { error: null };
      },
    }),
  }),
} });

const { PUT } = await import('./route.ts');

const validProfile = {
  skillsOffered: ['TypeScript'],
  skillsNeeded: ['Risk management'],
  availabilityDays: ['lundi'],
  radiusKm: 25,
  locationLat: 48.8566,
  locationLng: 2.3522,
};

function request(body: string, headers: Record<string, string> = {}): NextRequest {
  return new Request('https://midas.purama.dev/api/entraide/profil', {
    method: 'PUT',
    body,
    headers: { 'content-type': 'application/json', ...headers },
  }) as NextRequest;
}

beforeEach(() => {
  authenticated = true;
  upserts = 0;
});

test('accepts a bounded valid profile', async () => {
  const response = await PUT(request(JSON.stringify(validProfile)));
  assert.equal(response.status, 200);
  assert.equal(upserts, 1);
});

test('rejects an oversized request before validation or persistence', async () => {
  const response = await PUT(request('x', { 'content-length': String(64 * 1024 + 1) }));
  assert.equal(response.status, 413);
  assert.equal(upserts, 0);
});

test('enforces the byte limit while streaming when Content-Length is absent', async () => {
  const response = await PUT(request('x'.repeat(64 * 1024 + 1)));
  assert.equal(response.status, 413);
  assert.equal(upserts, 0);
});

test('bounds invalid array validation without expanding one issue per item', async () => {
  const response = await PUT(request(JSON.stringify({
    ...validProfile,
    skillsOffered: Array.from({ length: 4_096 }, () => 0),
  })));
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.ok(Array.isArray(body.error));
  assert.ok(body.error.length <= 2, `expected bounded issues, received ${body.error.length}`);
  assert.equal(upserts, 0);
});

test('does not consume or validate an anonymous oversized request', async () => {
  authenticated = false;
  const response = await PUT(request('x', { 'content-length': String(64 * 1024 + 1) }));
  assert.equal(response.status, 401);
  assert.equal(upserts, 0);
});
