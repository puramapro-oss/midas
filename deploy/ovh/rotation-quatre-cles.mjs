import { timingSafeEqual } from 'node:crypto';

/** Compose names and the app aliases that must change in the same cutover.
 * Values never come from the process environment. */
export const ROTATION_KEYS = ['JWT_SECRET', 'ANON_KEY', 'SERVICE_ROLE_KEY', 'POSTGRES_PASSWORD'];

export const KEY_ALIASES = {
  ANON_KEY: ['NEXT_PUBLIC_SUPABASE_ANON_KEY', 'EXPO_PUBLIC_SUPABASE_ANON_KEY'],
  SERVICE_ROLE_KEY: ['SUPABASE_SERVICE_ROLE_KEY'],
};

/** Files that must contain the compose or app name. Audits are not consumers. */
export const CONSUMERS = {
  JWT_SECRET: [
    'deploy/ovh/supabase.production.yaml',
    'deploy/ovh/supabase.staging.yaml',
    'deploy/ovh/production-preflight.sh',
  ],
  ANON_KEY: [
    'deploy/ovh/supabase.production.yaml',
    'deploy/ovh/supabase.staging.yaml',
    'deploy/ovh/production-preflight.sh',
  ],
  SERVICE_ROLE_KEY: [
    'deploy/ovh/supabase.production.yaml',
    'deploy/ovh/supabase.staging.yaml',
    'deploy/ovh/production-preflight.sh',
  ],
  POSTGRES_PASSWORD: [
    'deploy/ovh/supabase.production.yaml',
    'deploy/ovh/supabase.staging.yaml',
    'deploy/ovh/production-preflight.sh',
  ],
  NEXT_PUBLIC_SUPABASE_ANON_KEY: [
    '.env.example',
    'src/lib/supabase/server.ts',
    'src/lib/supabase/client.ts',
    'src/lib/supabase/middleware.ts',
    'src/lib/integrations/registry.ts',
  ],
  SUPABASE_SERVICE_ROLE_KEY: [
    '.env.example',
    'src/lib/supabase/server.ts',
    'src/lib/stripe/helpers.ts',
    'src/lib/data/api-manager.ts',
    'src/lib/legal/db.ts',
    'src/lib/karma/dispatch.ts',
    'src/lib/commission-engine-helpers.ts',
    'src/lib/integrations/registry.ts',
  ],
  EXPO_PUBLIC_SUPABASE_ANON_KEY: ['mobile/lib/supabase.ts'],
};

const MIN_LEN = 16;

function synthetic(value, label) {
  if (typeof value !== 'string' || value.length < MIN_LEN || value.length > 256) {
    throw new Error(`SYNTHETIC_SECRET_INVALID:${label}`);
  }
  if (value.includes('eyJ') || value.includes('postgres://') || value.includes('sk_live')) {
    throw new Error(`SYNTHETIC_SECRET_REJECTED:${label}`);
  }
}

function snapshot(values) {
  const next = {};
  for (const key of ROTATION_KEYS) {
    synthetic(values[key], key);
    next[key] = values[key];
  }
  next.NEXT_PUBLIC_SUPABASE_ANON_KEY = values.ANON_KEY;
  next.EXPO_PUBLIC_SUPABASE_ANON_KEY = values.ANON_KEY;
  next.SUPABASE_SERVICE_ROLE_KEY = values.SERVICE_ROLE_KEY;
  return Object.freeze(next);
}

export function createVault(values) {
  return {
    current: snapshot(values),
    backup: null,
    compromised: false,
    sessions: ['session-before-rotation'],
  };
}

export function issueToken(vault, role) {
  if (role !== 'anon' && role !== 'service_role') throw new Error('TOKEN_ROLE_INVALID');
  return `v1.${role}.${vault.current.JWT_SECRET}`;
}

export function verifyToken(vault, token) {
  if (typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1' || (parts[1] !== 'anon' && parts[1] !== 'service_role')) return false;
  const presented = Buffer.from(parts[2]);
  const secret = Buffer.from(vault.current.JWT_SECRET);
  if (presented.length !== secret.length) return false;
  return timingSafeEqual(presented, secret);
}

export function rotateAll(vault, nextValues, options = {}) {
  const reason = options.reason === 'compromise' ? 'compromise' : 'scheduled';
  const next = snapshot(nextValues);
  for (const key of ROTATION_KEYS) {
    if (next[key] === vault.current[key]) throw new Error(`ROTATION_UNCHANGED:${key}`);
  }
  const previous = vault.current;
  if (reason === 'compromise') vault.compromised = true;
  vault.backup = previous;
  vault.current = next;
  vault.sessions = [];
  vault.reason = reason;
  return Object.freeze({ rotated: [...ROTATION_KEYS], sessionsRevoked: true, reason });
}

/** Plan only. Does not rotate, print, or invent a second JWT secret.
 * Published mobile binaries keep one baked anon key until a separate store release. */
export function planMobileCompatibleRotation(input = {}) {
  const reason = input.reason === 'compromise' ? 'compromise' : 'scheduled';
  const held = { launch: false, jwtSecret: 'HOLD', anonKey: 'HOLD', serviceRole: 'HOLD', postgresPassword: 'HOLD', dualSecret: false };
  if (reason === 'compromise') {
    return Object.freeze({ ...held, reason: 'COMPROMISED_SECRET_ROLLBACK_FORBIDDEN', mobileCompatible: false });
  }
  if (input.publishedBuildsRetired !== true) {
    return Object.freeze({
      ...held, postgresPassword: 'ROTATE_SERVER_ONLY', reason: 'PUBLISHED_MOBILE_BUILD_KEEPS_ANON_KEY', mobileCompatible: true,
    });
  }
  if (input.rollbackSet !== 'all-four') {
    return Object.freeze({ ...held, reason: 'ROLLBACK_SET_MUST_BE_ALL_FOUR', mobileCompatible: false });
  }
  return Object.freeze({
    launch: false, jwtSecret: 'READY', anonKey: 'READY', serviceRole: 'READY', postgresPassword: 'READY',
    reason: 'SCHEDULED_AFTER_PUBLISHED_BUILDS_RETIRED', dualSecret: false, mobileCompatible: true,
  });
}

export function rollback(vault) {
  if (vault.compromised) throw new Error('COMPROMISED_SECRET_ROLLBACK_FORBIDDEN');
  if (!vault.backup || vault.reason === 'compromise') throw new Error('COMPROMISED_SECRET_ROLLBACK_FORBIDDEN');
  vault.current = vault.backup;
  vault.backup = null;
  vault.sessions = ['session-restored-from-scheduled-backup'];
  vault.reason = 'rolled-back';
  return Object.freeze({ restored: true });
}
