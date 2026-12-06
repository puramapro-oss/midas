// Scoped diagnostics only; not a global project typecheck or build.
import ts from 'typescript';
const files = ['src/lib/trading/backtest-client.ts', 'src/lib/trading/backtest-contract.ts', 'src/app/api/backtest/run/route.ts'];
const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
if (config.error) throw Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
const program = ts.createProgram(files, { ...parsed.options, incremental: false, noEmit: true });
const diagnostics = [...program.getOptionsDiagnostics(), ...files.flatMap(file => {
  const source = program.getSourceFile(file);
  if (!source) throw Error('Missing source: ' + file);
  return [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)];
})];
console.log(ts.formatDiagnosticsWithColorAndContext(diagnostics, { getCurrentDirectory: () => process.cwd(), getCanonicalFileName: file => file, getNewLine: () => '\n' }));
console.log(JSON.stringify({ scope: files, diagnostics: diagnostics.length, globalProjectChecked: false }));
process.exitCode = diagnostics.length ? 1 : 0;
