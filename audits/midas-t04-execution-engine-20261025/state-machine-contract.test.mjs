import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const migration = readFileSync(
  new URL('../../supabase/migrations/20261025120000_live_execution_state_machine.sql', import.meta.url),
  'utf8',
);

function transitionAllowed(from, to) {
  if (from === to) return true;
  if (['confirmed', 'rejected', 'canceled'].includes(from)) return false;
  if (to === 'prepared') return false;
  return ['submitted', 'unknown', 'confirmed', 'rejected', 'canceled'].includes(to);
}

test('migration installs one explicit before-update state guard', () => {
  assert.match(migration, /CREATE FUNCTION midas\.enforce_live_execution_state_transition\(\)/);
  assert.match(migration, /BEFORE UPDATE OF state ON midas\.live_execution_intents/);
  assert.match(migration, /OLD\.state IS DISTINCT FROM NEW\.state/);
  assert.match(migration, /INVALID_LIVE_EXECUTION_STATE_TRANSITION/);
});

test('state graph permits recovery but rejects regressions and terminal rewrites', () => {
  const states = ['prepared', 'submitted', 'unknown', 'confirmed', 'rejected', 'canceled'];
  const allowed = new Set([
    'prepared:submitted', 'prepared:unknown', 'prepared:confirmed', 'prepared:rejected', 'prepared:canceled',
    'submitted:unknown', 'submitted:confirmed', 'submitted:rejected', 'submitted:canceled',
    'unknown:submitted', 'unknown:confirmed', 'unknown:rejected', 'unknown:canceled',
  ]);
  for (const from of states) {
    for (const to of states) {
      assert.equal(transitionAllowed(from, to), from === to || allowed.has(`${from}:${to}`), `${from} -> ${to}`);
    }
  }
});

test('migration encodes the same state graph as the executable contract', () => {
  assert.match(migration, /OLD\.state = 'prepared' AND NEW\.state IN \('submitted','unknown','confirmed','rejected','canceled'\)/);
  assert.match(migration, /OLD\.state IN \('submitted','unknown'\) AND NEW\.state IN \('submitted','unknown','confirmed','rejected','canceled'\)/);
  assert.match(migration, /RETURN NEW;/);
});
