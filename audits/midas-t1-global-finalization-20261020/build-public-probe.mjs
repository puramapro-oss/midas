import ts from 'typescript';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { createHash } from 'node:crypto';

// A closed, import-preserving data-URL graph for stdin execution. No package
// installation, credentials, filesystem access or imports on the remote host.
const root = process.cwd();
const base = resolve(root, 'audits/midas-t1-global-finalization-20261020');
const allowed = new Set([
  'src/lib/agents/calendar-agent.ts', 'src/lib/agents/economic-calendar-agent.ts',
  'src/lib/data/bea-calendar.ts', 'src/lib/data/coinmarketcal.ts',
  'src/lib/data/provider-validation.ts', 'src/lib/data/read-transport.ts',
]);
const cache = new Map();
const hashes = {};
function compile(file) {
  if (cache.has(file)) return cache.get(file);
  const path = relative(root, file);
  if (!allowed.has(path)) throw new Error(`Unexpected probe module: ${path}`);
  const source = readFileSync(file, 'utf8');
  hashes[path] = createHash('sha256').update(source).digest('hex');
  const output = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const ast = ts.createSourceFile(file, output, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const edits = [];
  for (const node of ast.statements) {
    if (!ts.isImportDeclaration(node)) continue;
    const specifier = node.moduleSpecifier.text;
    let dependency = specifier.startsWith('@/') ? resolve(root, 'src', specifier.slice(2))
      : specifier.startsWith('.') ? resolve(dirname(file), specifier) : '';
    if (!dependency) throw new Error('External probe import forbidden');
    if (!dependency.endsWith('.ts')) dependency += '.ts';
    edits.push({ from: node.moduleSpecifier.getStart(ast), to: node.moduleSpecifier.end,
      text: JSON.stringify(compile(dependency)) });
  }
  let compiled = output;
  for (const edit of edits.reverse()) compiled = compiled.slice(0, edit.from) + edit.text + compiled.slice(edit.to);
  const url = 'data:text/javascript;base64,' + Buffer.from(compiled).toString('base64');
  cache.set(file, url);
  return url;
}
const moduleURL = compile(resolve(root, 'src/lib/agents/calendar-agent.ts'));
const probe = `const { analyzeCalendar } = await import(${JSON.stringify(moduleURL)});
const started = performance.now();
const result = await analyzeCalendar('BTC/USDT');
const output = { checked_at: new Date().toISOString(), elapsed_ms: Math.round(performance.now()-started),
  source: result.data.source, macro_available: result.data.macro_available === true,
  overall_available: result.data.available, coverage_complete: result.data.coverage_complete === true,
  reason: result.data.unavailable_reason, source_state: result.data.source_state,
  upcoming_count: Array.isArray(result.data.upcoming_events) ? result.data.upcoming_events.length : null,
  signal: result.signal, score: result.score, confidence: result.confidence,
  orders_sent: 0, credentials_loaded: false, tls_verification_disabled: false };
console.log(JSON.stringify(output, null, 2));
if (!output.macro_available || output.overall_available !== false || output.signal !== 'neutral') process.exitCode = 2;
`;
writeFileSync(resolve(base, 'public-calendar-probe.mjs'), probe);
writeFileSync(resolve(base, 'public-calendar-probe-sources.json'), JSON.stringify({
  sources: hashes, probe_sha256: createHash('sha256').update(probe).digest('hex'),
  source_count: allowed.size, import_allowlist: [...allowed],
}, null, 2) + '\n');
process.stdout.write(JSON.stringify({ modules: cache.size, probe_bytes: Buffer.byteLength(probe) }) + '\n');
