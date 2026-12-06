import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { extractTable, walletBaseline, WALLET_TABLES } from './schema-baseline.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = fs.readFileSync(path.join(root, 'schema.sql'), 'utf8');

test('the wallet baseline is the three tables from schema.sql and nothing else', () => {
  const sql = walletBaseline(source);
  for (const name of WALLET_TABLES) {
    assert.equal(sql.includes(`CREATE TABLE IF NOT EXISTS ${name} (`), true, name);
  }
  assert.equal(sql.includes('CREATE TABLE IF NOT EXISTS midas.profiles'), false);
  assert.equal(sql.includes('CREATE POLICY'), false);
  assert.throws(() => extractTable(source, 'midas.not_a_table'), /BASELINE_TABLE_MISSING/);
});
