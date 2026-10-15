import { readFile } from 'node:fs/promises';

const PROVIDER_SECRET_PATH = '/run/secrets/midas_provider_env';
const ALLOWED_PROVIDER_VARIABLES = new Set([
  'METAAPI_TOKEN',
  'METAAPI_ACCOUNT_ID',
  'METAAPI_REGION',
  'KRAKEN_API_KEY',
  'KRAKEN_API_SECRET',
  'BINANCE_API_KEY',
  'BINANCE_API_SECRET',
  'BINANCE_TESTNET',
]);

export function parseAllowedProviderEnvironment(source) {
  const parsed = {};
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
    if (!match || !ALLOWED_PROVIDER_VARIABLES.has(match[1])) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (value && !value.includes('\0')) parsed[match[1]] = value;
  }
  return parsed;
}

export async function loadProviderEnvironment(
  path = PROVIDER_SECRET_PATH,
  environment = process.env,
) {
  let source;
  try {
    source = await readFile(path, 'utf8');
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') return [];
    throw error;
  }

  const parsed = parseAllowedProviderEnvironment(source);
  const loaded = [];
  for (const [name, value] of Object.entries(parsed)) {
    if (environment[name] === undefined) {
      environment[name] = value;
      loaded.push(name);
    }
  }
  return loaded;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  await loadProviderEnvironment();
  if (process.env.LIVE_TRADING_ENABLED?.trim().toLowerCase() !== 'false') {
    throw new Error('LIVE_TRADING_ENABLED must remain false');
  }
  await import('/app/server.js');
}
