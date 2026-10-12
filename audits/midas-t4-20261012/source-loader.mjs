// Executes the actual handler sources with explicit external dependency stubs.
// No Next server, provider, DB or email service is exercised by this harness.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../package.json', import.meta.url));
const ts = require('typescript');
export class TestResponse extends Response { static json(body, options) { return new TestResponse(JSON.stringify(body), { ...options, headers: { 'Content-Type': 'application/json', ...options?.headers } }); } }
export function sourceLoader(mocks = {}, env = {}) {
  const cache = new Map();
  const load = path => {
    path = resolve(root, path);
    if (!path.endsWith('.ts')) path += '.ts';
    if (cache.has(path)) return cache.get(path);
    const js = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const exports = {}; cache.set(path, exports);
    vm.runInThisContext('(function(exports,require,process){'+js+'\n})', { filename: path })(exports, key => {
      if (key in mocks) return mocks[key];
      if (key.startsWith('@/')) return load(resolve(root, 'src', key.slice(2)));
      if (key.startsWith('.')) return load(resolve(dirname(path), key));
      return require(key);
    }, { env });
    return exports;
  };
  return load;
}
