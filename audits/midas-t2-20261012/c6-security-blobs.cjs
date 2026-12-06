// T2 audit preparation only. Reads immutable git blobs; no application execution,
// network, database, environment files or compiled-bundle claims.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path').posix;
const ts = require('typescript');
const SHA = 'c6d17641ab3a8680028c93d9e83613cfe9a3ca65';
const git = (...args) => execFileSync('git', args, { maxBuffer: 32 * 1024 * 1024 });
const rows = git('ls-tree', '-r', SHA).toString().trim().split('\n').map(row => {
  const [meta, name] = row.split('\t'); return { name, oid: meta.split(' ')[2] };
});
const evidenceFiles = new Set([
  'tsconfig.json', 'next.config.ts', 'package.json', 'package-lock.json',
  'schema.sql', 'scripts/check-niyama-decisions.mjs',
  'audits/midas-t1-20261012/AUTH-LOCAL.md',
]);
const selected = rows.filter(({ name }) =>
  /^src\/.*\.(tsx?|jsx?|mjs|cjs)$/.test(name) ||
  /^supabase\/migrations\/.*\.sql$/.test(name) ||
  /^tests\/(paper|authenticated)\/.*\.(mjs|md)$/.test(name) || evidenceFiles.has(name));
const batch = execFileSync('git', ['cat-file', '--batch'], {
  input: selected.map(row => row.oid).join('\n') + '\n', maxBuffer: 32 * 1024 * 1024,
});
const blobs = new Map(); let offset = 0;
for (const row of selected) {
  const end = batch.indexOf(10, offset), header = batch.subarray(offset, end).toString().split(' ');
  if (header[0] !== row.oid || header[1] !== 'blob') throw new Error('Unexpected object');
  const size = Number(header[2]), content = batch.subarray(end + 1, end + 1 + size);
  blobs.set(row.name, content); offset = end + size + 2;
}
const sources = new Map([...blobs].filter(([name]) => name.startsWith('src/') && !/\.(test|spec)\./.test(name)));
const resolve = (from, spec) => {
  let base;
  if (spec.startsWith('@/')) base = 'src/' + spec.slice(2);
  else if (spec.startsWith('.')) base = path.normalize(path.join(path.dirname(from), spec));
  else return { external: spec };
  const stems = [base, base.replace(/\.(js|jsx|mjs)$/, '')];
  for (const stem of stems) for (const suffix of ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js']) {
    if (sources.has(stem + suffix)) return { local: stem + suffix };
    if (blobs.has(stem + suffix)) return { asset: stem + suffix };
  }
  if (/\.(css|svg|png|jpg|webp|json)$/.test(base) && rows.some(row => row.name === base)) return { asset: base };
  return { unresolved: spec };
};
const graph = new Map(), roots = [], diagnostics = [];
for (const [name, bytes] of sources) {
  const ast = ts.createSourceFile(name, bytes.toString(), ts.ScriptTarget.Latest, true);
  if (ast.parseDiagnostics.length) diagnostics.push({ file: name, count: ast.parseDiagnostics.length });
  const directives = [];
  for (const statement of ast.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    directives.push(statement.expression.text);
  }
  if (directives.includes('use client')) roots.push(name);
  const edges = [], dynamic = [], env = [], identifiers = new Set();
  const add = (node, spec) => edges.push({ line: ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1, ...resolve(name, spec) });
  const visit = node => {
    if (ts.isImportDeclaration(node)) {
      const c = node.importClause;
      const typesOnly = c?.isTypeOnly || (c && !c.name && c.namedBindings && ts.isNamedImports(c.namedBindings) && c.namedBindings.elements.length > 0 && c.namedBindings.elements.every(x => x.isTypeOnly));
      if (!typesOnly && ts.isStringLiteral(node.moduleSpecifier)) add(node, node.moduleSpecifier.text);
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
      const typesOnly = node.exportClause && ts.isNamedExports(node.exportClause) && node.exportClause.elements.length > 0 && node.exportClause.elements.every(x => x.isTypeOnly);
      if (!typesOnly && ts.isStringLiteral(node.moduleSpecifier)) add(node, node.moduleSpecifier.text);
    }
    if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) add(node, node.moduleReference.expression.text);
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const arg = node.arguments[0];
      if (arg && (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg))) add(node, arg.text);
      else dynamic.push(ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1);
    }
    if (ts.isPropertyAccessExpression(node) && node.expression.getText(ast) === 'process.env') env.push(node.name.text);
    if (ts.isElementAccessExpression(node) && node.expression.getText(ast) === 'process.env') env.push(ts.isStringLiteral(node.argumentExpression) ? node.argumentExpression.text : '<computed>');
    if (ts.isIdentifier(node)) identifiers.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ast); graph.set(name, { edges, dynamic, env: [...new Set(env)], identifiers, directives });
}
const reachable = new Set(), queue = [...roots], parents = new Map();
while (queue.length) {
  const file = queue.shift(); if (reachable.has(file)) continue; reachable.add(file);
  for (const edge of graph.get(file).edges) if (edge.local && !reachable.has(edge.local)) { if (!parents.has(edge.local)) parents.set(edge.local, file); queue.push(edge.local); }
}
const privateEnv = [], serviceSinks = [], unresolved = [], dynamic = [], external = new Set(), serverActions = [];
for (const file of [...reachable].sort()) {
  const node = graph.get(file);
  for (const variable of node.env) if (!variable.startsWith('NEXT_PUBLIC_') && variable !== 'NODE_ENV') privateEnv.push({ file, variable });
  if (/\/supabase\/server\./.test(file) || node.identifiers.has('createServiceClient') || node.env.includes('SUPABASE_SERVICE_ROLE_KEY')) serviceSinks.push(file);
  for (const edge of node.edges) {
    if (edge.unresolved) unresolved.push({ file, ...edge });
    if (edge.external) external.add(edge.external);
  }
  if (node.dynamic.length) dynamic.push({ file, lines: node.dynamic });
  if (node.directives.includes('use server')) serverActions.push(file);
}
const report = {
  subject_sha: SHA, auditor_head: git('rev-parse', 'HEAD').toString().trim(),
  method: 'Immutable git cat-file blobs + TypeScript AST local value-import closure; no tests or build executed',
  typescript: ts.version,
  limits: ['External package implementations and production chunks not inspected', 'No fresh runtime/Auth/SQL/provider result', 'This manifest is inventory/identity, not a claim that every source was manually reviewed'],
  client: { roots: roots.sort(), reachable: [...reachable].sort(), privateEnv, serviceSinks, unresolved, dynamic, external: [...external].sort(), serverActions, diagnostics },
  blobs: selected.map(row => ({ path: row.name, git_blob: row.oid, sha256: createHash('sha256').update(blobs.get(row.name)).digest('hex') })),
};
fs.writeFileSync(path.join(__dirname, 'C6D1764-SECURITY-BLOBS.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ subject_sha: SHA, blob_count: report.blobs.length, client_roots: roots.length, client_reachable: reachable.size, privateEnv, serviceSinks, unresolved, dynamic, external: report.client.external, serverActions, parse_diagnostics: diagnostics.length }, null, 2));
