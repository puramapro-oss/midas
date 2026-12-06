// Temporary test dependency only. Exact COMMITTED PR24 source; NOT T5 WIP or integration evidence.
import { registerHooks } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const path = join(mkdtempSync(join(tmpdir(), 'midas-t4-candle-')), 'candle-contract.ts');
writeFileSync(path, execFileSync('git', ['show', 'e3ae5f817bcd1a5d543f09b7da9691e862fcd42e:src/lib/exchange/candle-contract.ts']));
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.endsWith('/candle-contract.ts') || specifier === '@/lib/exchange/candle-contract') return nextResolve(pathToFileURL(path).href, context);
  return nextResolve(specifier, context);
} });
