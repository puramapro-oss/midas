import test from 'node:test';
import assert from 'node:assert/strict';
import { isOfficialProductionCommand, officialHttpsCommand, resolveNode24 } from './node24-bin.mjs';

test('Node 24 resolution leaves the parent PATH unchanged', () => {
  const before = process.env.PATH;
  const resolved = resolveNode24();
  assert.equal(process.env.PATH, before);
  assert.equal(resolved.version.split('.')[0], '24');
  assert.equal(resolved.bin.startsWith('/'), true);
  assert.equal(/\s/.test(resolved.bin), false);
});

test('the production webServer command is only the absolute Node 24 launcher', () => {
  const command = officialHttpsCommand();
  assert.equal(isOfficialProductionCommand(command), true);
  assert.equal(isOfficialProductionCommand('node tests/midasquota/local-https.mjs'), false);
  assert.equal(isOfficialProductionCommand('npm run dev'), false);
  assert.equal(isOfficialProductionCommand(`${command}; exit 1`), false);
  assert.equal(isOfficialProductionCommand(`/tmp/not-node24 ${command.split(' ').slice(1).join(' ')}`), false);
});
