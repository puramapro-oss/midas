import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const WALLET_TABLES = [
  'midas.wallets',
  'midas.wallet_transactions',
  'midas.withdrawal_requests',
];

export function extractTable(source, name) {
  const pattern = new RegExp(
    `CREATE TABLE IF NOT EXISTS ${name.replaceAll('.', '\\.')} \\([\\s\\S]*?\\n\\);`,
  );
  const statement = source.match(pattern);
  if (!statement) throw new Error(`BASELINE_TABLE_MISSING:${name}`);
  return statement[0];
}

export function walletBaseline(source) {
  return `${WALLET_TABLES.map((name) => extractTable(source, name)).join('\n\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(walletBaseline(fs.readFileSync(path.join(root, 'schema.sql'), 'utf8')));
}
