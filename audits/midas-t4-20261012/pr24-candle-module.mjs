// Exact committed dependency used by the isolated source harness. Not T5 integration.
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
import vm from 'node:vm';
const source = execFileSync('git', ['show', 'e3ae5f817bcd1a5d543f09b7da9691e862fcd42e:src/lib/exchange/candle-contract.ts'], { encoding: 'utf8' });
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
export const committedCandleContract = {};
vm.runInThisContext('(function(exports){' + js + '\n})')(committedCandleContract);
