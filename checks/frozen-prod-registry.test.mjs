import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const e2e = path.join(root, 'e2e');
const marker = "test.skip(true, 'PROD gelée";

function staticCalls(text) {
  let count = 0;
  for (const line of text.split('\n')) {
    if (/test\.skip\(true,\s*'PROD gelée/.test(line)) continue;
    if (/^\s*test(?:\.(?:only|skip|fixme))?\(/.test(line)) count += 1;
  }
  return count;
}

test('frozen production specs stay skipped and are listed with their replacements', () => {
  const specs = fs.readdirSync(e2e).filter(name => name.endsWith('.spec.ts')).sort();
  const frozen = [];
  let calls = 0;
  for (const name of specs) {
    const text = fs.readFileSync(path.join(e2e, name), 'utf8');
    if (!text.includes(marker)) continue;
    assert.match(text, /https:\/\/midas\.purama\.dev/);
    frozen.push(name);
    calls += staticCalls(text);
  }
  assert.equal(frozen.length, 25);
  assert.equal(calls, 215);
  const doc = fs.readFileSync(path.join(e2e, 'FROZEN-PROD.md'), 'utf8');
  for (const name of frozen) assert.ok(doc.includes(name), name);
  assert.match(doc, /738/);
  assert.match(doc, /réactiver/);
  const live = specs.filter(name => !frozen.includes(name));
  for (const name of live) {
    const text = fs.readFileSync(path.join(e2e, name), 'utf8');
    assert.equal(text.includes(marker), false, name);
    assert.equal(text.includes("const BASE = 'https://midas.purama.dev'"), false, name);
    assert.equal(text.includes('page.goto(\'https://midas.purama.dev'), false, name);
  }
});
