import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { resolve, dirname, relative, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

// Local source inventory only. Never opens .env, contacts a provider or assumes
// that a textual guard proves the behavior of all branches or database policies.
const root = resolve(import.meta.dirname, '../..');
const destination = import.meta.dirname;
const digest = (value) => createHash('sha256').update(value).digest('hex');
const files = readdirSync(resolve(root, 'src'), { recursive: true })
  .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && !/\.(test|spec)\./.test(file))
  .map((file) => `src/${file}`).sort();
const sources = new Map(files.map((file) => [file, readFileSync(resolve(root, file), 'utf8')]));
const asts = new Map([...sources].map(([file, source]) => [file, ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)]));
const middleware = sources.get('src/middleware.ts');
const disabledPrefixes = [...middleware.split('const EDUCATION_ONLY_API_PREFIXES = [')[1].split('];')[0].matchAll(/'([^']+)'/g)].map((match) => match[1]);
const publicPaths = new Set(['/api/contact', '/api/faq', '/api/locale', '/api/market/candles', '/api/market/pairs', '/api/market/prices', '/api/phase', '/api/status']);
const tested = new Set(['/api/auth/callback', '/api/account/delete', '/api/legal/accept', '/api/legal/cookie-consent', '/api/legal/my-data', '/api/admin/stats', '/api/admin/users', '/api/admin/monitoring', '/api/stripe/webhook', '/api/internal/stripe-fulfillment']);
const routes = [...sources].filter(([file]) => file.endsWith('/route.ts') && file.startsWith('src/app/api/')).map(([file, source]) => {
  const path = '/' + file.slice('src/app/'.length).replace(/\/route\.ts$/, '');
  const ast = asts.get(file);
  const methods = ast.statements.filter((node) => ts.isFunctionDeclaration(node) && node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) && /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(node.name?.text ?? ''))
    .map((node) => ({ method: node.name.text, line: ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1,
      directGuardMarkers: [...new Set(node.getText(ast).match(/getUser\(|getAuthUser\(|getAuthClient\(|assertCronAuth\(|constructEvent\(/g) ?? [])],
    }));
  const disabled = disabledPrefixes.some((prefix) => path.startsWith(prefix));
  const guards = source.split('\n').flatMap((text, index) => /getUser\(|assertCronAuth\(|SUPER_ADMIN|authHeader\s*!==|internalSecret\s*!==|constructEvent\(/.test(text) ? [{ line: index + 1, source: text.trim() }] : []);
  let boundary = disabled ? 'NIYAMA_403' : publicPaths.has(path) ? 'PUBLIC' : /constructEvent\(/.test(source) ? 'SIGNED_WEBHOOK' : /assertCronAuth\(|process\.env\.CRON_SECRET/.test(source) ? 'CRON_BEARER' : /SUPER_ADMIN/.test(source) ? 'SERVER_ADMIN' : /getUser\(/.test(source) ? 'SERVER_USER' : 'REVIEW_REQUIRED';
  if (path === '/api/auth/callback') boundary = 'OAUTH_CODE_EXCHANGE';
  if (path === '/api/legal/cookie-consent') boundary = 'SERVER_USER_OR_ANON_NO_WRITE';
  if (path === '/api/internal/stripe-fulfillment') boundary = 'SIGNED_WEBHOOK_AND_INTERNAL_BEARER';
  for (const method of methods) {
    method.boundary = boundary;
    if (path === '/api/financer' && method.method === 'GET') method.boundary = 'PUBLIC_CATALOG';
    if (path === '/api/entraide/missions' && method.method === 'GET') method.boundary = 'UNAUTHENTICATED_PRIVATE_IDS_EXPOSURE';
    if (path === '/api/entraide/missions' && method.method === 'POST') method.boundary = 'SERVICE_CLIENT_GET_USER_REVIEW_REQUIRED';
  }
  if (new Set(methods.map((method) => method.boundary)).size > 1) boundary = 'MIXED_SEE_METHODS';
  const identityFilters = source.split('\n').flatMap((text, index) => /(?:\.eq\(|user_id:|\.or\(|is_paper_trade)/.test(text) ? [{ line: index + 1, source: text.trim() }] : []);
  return { path, file, sha256: digest(source), methods, boundary, guards, identityFilters,
    storage: [...new Set([...source.matchAll(/\.from\(['"]([^'"]+)['"]\)/g)].map((match) => match[1]))],
    evidence: disabled ? 'LOCAL_MIDDLEWARE_AND_NEXT_MATCHER_SYNTHETIC' : tested.has(path) ? 'LOCAL_DIRECT_HANDLER_SYNTHETIC' : 'SOURCE_ONLY',
    hasRawErrorResponsePattern: /NextResponse\.json\([^;]*(?:error\.message|error: (?:message|msg)|debug:)/s.test(source),
  };
});

function localImport(file, specifier) {
  const base = specifier.startsWith('@/') ? resolve(root, 'src', specifier.slice(2)) : specifier.startsWith('.') ? resolve(root, dirname(file), specifier) : null;
  if (!base) return null;
  const candidates = extname(base) ? [base, base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx')] : [base + '.ts', base + '.tsx', base + '.js', base + '/index.ts', base + '/index.tsx'];
  const found = candidates.find((candidate) => existsSync(candidate) && sources.has(relative(root, candidate)));
  return found ? relative(root, found) : null;
}
const imports = new Map();
const dynamicImports = [];
for (const [file, ast] of asts) {
  const dependencies = new Set();
  function visit(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && !(node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings) && !node.importClause.name && node.importClause.namedBindings.elements.length && node.importClause.namedBindings.elements.every((item) => item.isTypeOnly))) dependencies.add(node.moduleSpecifier.text);
    if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier) dependencies.add(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(ast) === 'require')) {
      const target = node.arguments[0];
      if (target && ts.isStringLiteralLike(target)) dependencies.add(target.text);
      else dynamicImports.push({ file, line: ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1 });
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  imports.set(file, [...dependencies]);
}
const clientRoots = [...asts].filter(([, ast]) => ast.statements.some((node) => ts.isExpressionStatement(node) && ts.isStringLiteral(node.expression) && node.expression.text === 'use client')).map(([file]) => file);
const reached = new Map(clientRoots.map((file) => [file, [file]]));
const queue = [...clientRoots];
for (const file of queue) {
  for (const specifier of imports.get(file) ?? []) {
    const dependency = localImport(file, specifier);
    if (dependency && !reached.has(dependency)) { reached.set(dependency, [...reached.get(file), dependency]); queue.push(dependency); }
  }
}
const privateEnvironment = [];
const serverImports = [];
for (const [file, chain] of reached) {
  const source = sources.get(file);
  for (const match of source.matchAll(/process\.env\.([A-Z_][A-Z_0-9]*)/g)) {
    if (!match[1].startsWith('NEXT_PUBLIC_') && match[1] !== 'NODE_ENV') privateEnvironment.push({ file, name: match[1], chain });
  }
  for (const dependency of imports.get(file) ?? []) {
    if (['@/lib/supabase/server', '@/lib/legal/db', '@/lib/exchange/encryption', 'server-only', 'next/headers', 'node:crypto', 'stripe', 'openai', '@anthropic-ai/sdk'].includes(dependency)) serverImports.push({ file, dependency, chain });
  }
}
const report = {
  base: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  branch: execFileSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' }).trim(),
  qualification: 'LOCAL_UNCOMMITTED_SOURCE_SNAPSHOT_NOT_A_RELEASE_OR_LIVE_AUTH_PROOF',
  middlewareSha256: digest(middleware), routes,
  clientClosure: { roots: clientRoots.length, reachable: reached.size, privateEnvironment, serverImports,
    dynamicImports: dynamicImports.filter(({ file }) => reached.has(file)),
    limitations: 'Literal local TS/JS import closure only; external package internals, nonliteral resolution and compiled chunks are not certified.' },
};
writeFileSync(resolve(destination, 'inventory.json'), JSON.stringify(report, null, 2) + '\n');
const table = routes.flatMap((route) => route.methods.map((method) => `| ${route.path} | ${method.method}:${method.line} | ${method.boundary} | ${route.guards.map((guard) => guard.line).join(', ') || '—'} | ${route.evidence} |`)).join('\n');
writeFileSync(resolve(destination, 'routes.md'), `# MIDAS T2 — parcours API\n\nBase ${report.base}. ${routes.length} fichiers route; ${routes.reduce((sum, route) => sum + route.methods.length, 0)} handlers exportés. Snapshot source local non committé, pas une recette intégrée.\n\nLes lignes de contrôle et filtres user/paper ainsi que les SHA256 figurent dans inventory.json. SOURCE_ONLY signale une lecture statique : présence de contrôle ne prouve ni toutes les branches ni les RLS. Le middleware autorise le préfixe /api/ : chaque handler reste responsable de son contrôle serveur. NIYAMA_403 est attendu et conservé.\n\n| Parcours | Méthodes:lignes | Frontière | Lignes de contrôle du fichier | Preuve |\n|---|---|---|---|---|\n${table}\n`);
process.stdout.write(JSON.stringify({ routes: routes.length, methods: routes.reduce((sum, route) => sum + route.methods.length, 0), boundaries: routes.reduce((counts, route) => ({ ...counts, [route.boundary]: (counts[route.boundary] ?? 0) + 1 }), {}), clientClosure: report.clientClosure }, null, 2) + '\n');
