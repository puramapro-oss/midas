import ts from '../../../node_modules/typescript/lib/typescript.js';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const directory = resolve('audits/midas-t1-final-integration-20261020/observations');
const sourcePath = resolve(directory, 'virtual-owner-compatibility.ts');
const t04 = '/Users/matissdornier/purama/midas/.worktrees/midas-t04-world-intelligence-20261020';
const t02 = '/Users/matissdornier/purama/midas/.worktrees/midas-t02-osiris-global-20261020';
const source = `
import type { NormalizedObservation } from '${t02}/src/lib/osiris/global-observation-contract.ts';
import type { OsirisObservationInput, OsirisToMidasOptions } from '${t04}/src/lib/intelligence/world/contracts.ts';
import { adaptOsirisObservation } from '${t04}/src/lib/intelligence/world/osiris-boundary.ts';
declare const observation: NormalizedObservation;
declare const options: OsirisToMidasOptions;
adaptOsirisObservation(observation, options);
const redistribution: OsirisObservationInput['provenance']['redistribution'] = observation.provenance.redistribution;
const confidenceBasis: OsirisObservationInput['confidence']['basis'] = observation.confidence.basis;
void redistribution; void confidenceBasis;
`;
const options = { noEmit: true, strict: true, skipLibCheck: true, types: [],
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler, allowImportingTsExtensions: true };
const host = ts.createCompilerHost(options);
const original = host.getSourceFile.bind(host);
host.getSourceFile = (file, languageVersion, onError, shouldCreateNewSourceFile) =>
  file === sourcePath ? ts.createSourceFile(file, source, languageVersion, true)
    : original(file, languageVersion, onError, shouldCreateNewSourceFile);
const program = ts.createProgram([sourcePath], options, host);
const diagnostics = ts.getPreEmitDiagnostics(program).map(item => ({
  code: item.code,
  category: ts.DiagnosticCategory[item.category],
  message: ts.flattenDiagnosticMessageText(item.messageText, '\n'),
}));
const result = { status: diagnostics.length ? 'FAIL_OWNER_CONTRACT_COMPATIBILITY' : 'PASS',
  t04_commit: '4b2cede4d7922a48d2068f28720a0e3db1aad37e',
  t02_commit: '3b48348cca8daf0137448fe46415851cce89661f',
  explanation: 'TypeScript compiler checked the current delivered owner types in memory; no owner file or runtime modified.',
  diagnostics };
writeFileSync(resolve(directory, 'type-compatibility.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
process.exitCode = diagnostics.length ? 1 : 0;
