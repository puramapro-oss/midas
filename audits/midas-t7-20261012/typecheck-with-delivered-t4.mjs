// Read-only compiler overlay. No checkout, engine edit, emit or integration claim.
import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { writeFileSync } from 'node:fs';

const ownerSha = 'fee8c02f6f265bea819c5b1cd5a96ba02ba47f56';
const base = '9cf7b1d5c349b2d8b1dc2da6463c01bdb217bded';
const paths = execFileSync('git', ['diff', '--name-only', base, ownerSha, '--', 'src'], { encoding: 'utf8' }).trim().split('\n');
paths.push('audits/midas-t4-20261012/source-loader.mjs', 'audits/midas-t4-20261012/synthetic-history.mjs');
const overlay = new Map(paths.map(file => [path.resolve(file), execFileSync('git', ['show', `${ownerSha}:${file}`], { encoding: 'utf8' })]));
const configFile = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
if (configFile.error) throw new Error(ts.flattenDiagnosticMessageText(configFile.error.messageText, '\n'));
const config = ts.parseJsonConfigFileContent(configFile.config, ts.sys, process.cwd(), { noEmit: true, incremental: false });
const host = ts.createCompilerHost(config.options);
const read = host.readFile.bind(host), exists = host.fileExists.bind(host);
const directoryExists = host.directoryExists.bind(host);
host.readFile = file => overlay.get(path.resolve(file)) ?? read(file);
host.fileExists = file => overlay.has(path.resolve(file)) || exists(file);
host.directoryExists = directory => [...overlay.keys()].some(file => file.startsWith(`${path.resolve(directory)}${path.sep}`)) || directoryExists(directory);
const roots = [...new Set([...config.fileNames, ...overlay.keys()])];
const program = ts.createProgram(roots, config.options, host);
const diagnostics = [...config.errors, ...ts.getPreEmitDiagnostics(program)];
const output = {
  kind: 'READ_ONLY_TYPESCRIPT_OVERLAY_NOT_INTEGRATED', ownerSha, base,
  ownerBlobs: paths.map(file => ({ file, sha256: createHash('sha256').update(overlay.get(path.resolve(file))).digest('hex') })),
  sourceFiles: program.getSourceFiles().filter(file => file.fileName.includes('/src/') && !file.fileName.includes('node_modules'))
    .map(file => ({ file: path.relative(process.cwd(), file.fileName), sha256: createHash('sha256').update(file.text).digest('hex') })),
  diagnostics: diagnostics.map(diagnostic => ({ file: diagnostic.file?.fileName, code: diagnostic.code,
    message: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n') })),
};
writeFileSync('audits/midas-t7-20261012/typecheck-overlay.json', `${JSON.stringify(output, null, 2)}\n`);
console.log(`${output.kind}: ${diagnostics.length} diagnostics; ${overlay.size} exact T4 blobs over current T7 sources`);
for (const diagnostic of output.diagnostics) console.log(diagnostic);
process.exitCode = diagnostics.length ? 1 : 0;
