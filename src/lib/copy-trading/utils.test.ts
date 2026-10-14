import { test } from 'node:test';
import assert from 'node:assert/strict';

/*
 * FAULT INJECTION CAMPAIGN - MIDAS COPY TRADING UTILS
 *
 * Target functions:
 * - formatPnl: formats profit/loss percentage with sign
 *
 * Invariants:
 * 1. Positive values prefixed with '+'
 * 2. Negative values have '-' sign
 * 3. Zero has '+' prefix
 * 4. Two decimal places always
 * 5. '%' suffix always present
 * 6. Handles NaN/Infinity gracefully (doesn't crash, but output may be weird)
 */

test('formatPnl: positive values get + prefix', async (t) => {
  // Mock lucide-react to avoid React dependency in test environment
  t.mock.module('lucide-react', {
    namedExports: {
      Users: () => null,
      Trophy: () => null,
      Copy: () => null,
      UserPlus: () => null,
    },
  });

  const { formatPnl } = await import(`./utils?case=${1}`);

  assert.equal(formatPnl(5.5), '+5.50%', 'Positive value with +');
  assert.equal(formatPnl(10.123), '+10.12%', 'Rounded to 2 decimals');
  assert.equal(formatPnl(0.01), '+0.01%', 'Small positive');
  assert.equal(formatPnl(100), '+100.00%', 'Large positive');
});

test('formatPnl: negative values keep - sign', async (t) => {
  t.mock.module('lucide-react', {
    namedExports: {
      Users: () => null,
      Trophy: () => null,
      Copy: () => null,
      UserPlus: () => null,
    },
  });

  const { formatPnl } = await import(`./utils?case=${2}`);

  assert.equal(formatPnl(-5.5), '-5.50%', 'Negative value with -');
  assert.equal(formatPnl(-10.123), '-10.12%', 'Rounded to 2 decimals');
  assert.equal(formatPnl(-0.01), '-0.01%', 'Small negative');
  assert.equal(formatPnl(-100), '-100.00%', 'Large negative');
});

test('formatPnl: zero gets + prefix', async (t) => {
  t.mock.module('lucide-react', {
    namedExports: {
      Users: () => null,
      Trophy: () => null,
      Copy: () => null,
      UserPlus: () => null,
    },
  });

  const { formatPnl } = await import(`./utils?case=${3}`);

  assert.equal(formatPnl(0), '+0.00%', 'Zero with + prefix');
  assert.equal(formatPnl(-0), '+0.00%', 'Negative zero becomes positive zero');
});

test('formatPnl: rounds to exactly 2 decimal places', async (t) => {
  t.mock.module('lucide-react', {
    namedExports: {
      Users: () => null,
      Trophy: () => null,
      Copy: () => null,
      UserPlus: () => null,
    },
  });

  const { formatPnl } = await import(`./utils?case=${4}`);

  assert.equal(formatPnl(1.999), '+2.00%', 'Rounds up');
  assert.equal(formatPnl(1.001), '+1.00%', 'Rounds down');
  assert.equal(formatPnl(1.235), '+1.24%', 'Banker rounding (depends on toFixed impl)');
  assert.equal(formatPnl(-1.999), '-2.00%', 'Negative rounds up in magnitude');
});

test('formatPnl: handles edge cases without crashing', async (t) => {
  t.mock.module('lucide-react', {
    namedExports: {
      Users: () => null,
      Trophy: () => null,
      Copy: () => null,
      UserPlus: () => null,
    },
  });

  const { formatPnl } = await import(`./utils?case=${5}`);

  // These may produce weird output but should not crash
  const nanResult = formatPnl(NaN);
  assert(typeof nanResult === 'string', 'NaN returns string');
  assert(nanResult.includes('%'), 'NaN result has % suffix');

  const infResult = formatPnl(Infinity);
  assert(typeof infResult === 'string', 'Infinity returns string');
  assert(infResult.includes('%'), 'Infinity result has % suffix');

  const negInfResult = formatPnl(-Infinity);
  assert(typeof negInfResult === 'string', '-Infinity returns string');
  assert(negInfResult.includes('%'), '-Infinity result has % suffix');
});

test('formatPnl: very large numbers', async (t) => {
  t.mock.module('lucide-react', {
    namedExports: {
      Users: () => null,
      Trophy: () => null,
      Copy: () => null,
      UserPlus: () => null,
    },
  });

  const { formatPnl } = await import(`./utils?case=${6}`);

  const large = formatPnl(999999.99);
  assert.equal(large, '+999999.99%', 'Very large number');

  const veryLarge = formatPnl(1e10);
  assert(veryLarge.startsWith('+'), 'Very large scientific notation has +');
  assert(veryLarge.endsWith('%'), 'Very large scientific notation has %');
});

test('tabs constant structure', async (t) => {
  t.mock.module('lucide-react', {
    namedExports: {
      Users: () => null,
      Trophy: () => null,
      Copy: () => null,
      UserPlus: () => null,
    },
  });

  const { tabs } = await import(`./utils?case=${7}`);

  assert(Array.isArray(tabs), 'tabs is an array');
  assert.equal(tabs.length, 3, 'Has 3 tabs');

  const ids = tabs.map((t) => t.id);
  assert(ids.includes('traders'), 'Has traders tab');
  assert(ids.includes('my-copies'), 'Has my-copies tab');
  assert(ids.includes('become'), 'Has become tab');

  for (const tab of tabs) {
    assert(typeof tab.id === 'string', 'tab.id is string');
    assert(typeof tab.label === 'string', 'tab.label is string');
    assert(typeof tab.icon === 'function', 'tab.icon is a component (function)');
  }
});
