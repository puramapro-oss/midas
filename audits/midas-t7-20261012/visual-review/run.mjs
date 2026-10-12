// Local rendering of the committed candidate. No Next server, auth or provider proof.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const candidate = '27b9e5aeaebc501324dcebbbda0fe57ac3f3a6de';
const source = path.resolve(here, '../../../../midas-t1-integration-20261012');
const req = createRequire(path.join(source, 'package.json'));
const { build } = await import(req.resolve('vite'));
const output = mkdtempSync('/private/tmp/midas-t7-visual-');
const inputs = {};
const patched = process.argv.includes('--patch');
const patches = new Map();
if (patched) {
  const patch = path.join(here, 'ui-corrections.patch');
  const staging = mkdtempSync('/private/tmp/midas-t7-patch-');
  const names = readFileSync(patch, 'utf8').split('\n').filter(l => l.startsWith('+++ b/')).map(l => l.slice(6));
  const { mkdirSync } = await import('node:fs');
  for (const name of names) {
    mkdirSync(path.dirname(path.join(staging, name)), { recursive: true });
    writeFileSync(path.join(staging, name), execFileSync('git', ['show', `${candidate}:${name}`], { cwd: source }));
  }
  execFileSync('git', ['apply', patch], { cwd: staging });
  for (const name of names) patches.set(path.join(source, name), readFileSync(path.join(staging, name), 'utf8'));
}
await build({ configFile: false, root: here, envDir: false, logLevel: 'warn',
  build: { outDir: output, emptyOutDir: false, minify: false,
    lib: { entry: path.join(here, 'bootstrap.ts'), formats: ['es'], fileName: () => 'view.js' }, rollupOptions: { output: { inlineDynamicImports: true } } },
  define: { 'process.env.NODE_ENV': '\"production\"' },
  resolve: { alias: [
    { find: '@/hooks/useAuth', replacement: path.join(here, 'auth.ts') },
    { find: '@/lib/supabase/client', replacement: path.join(here, 'supabase.ts') },
    { find: '@', replacement: path.join(source, 'src') },
    { find: 'next/link', replacement: path.join(here, 'link.tsx') },
    { find: 'next/navigation', replacement: path.join(here, 'navigation.ts') },
    { find: 'next-intl', replacement: path.join(here, 'intl.ts') },
    ...['react', 'react-dom', 'framer-motion', 'sonner'].map(name => ({find:name, replacement:path.join(source,'node_modules',name)})),
  ] },
  plugins: [{ name: 'committed-inputs', enforce: 'pre', load(id) {
    if (!id.startsWith(source + '/src/') || !/\.[tj]sx?$/.test(id)) return;
    const name = path.relative(source, id);
    const committed = execFileSync('git', ['show', `${candidate}:${name}`], { cwd: source });
    inputs[name] = createHash('sha256').update(committed).digest('hex');
    return patches.get(id) ?? committed.toString();
  } }],
});
const cssDir = path.join(source, '.next/static/chunks');
const styles = readdirSync(cssDir).filter(n => n.endsWith('.css'));
writeFileSync(path.join(here, patched ? 'render-inputs-patched.json' : 'render-inputs.json'), JSON.stringify({ candidate, patched, inputs, patchSha256: patched ? createHash('sha256').update(readFileSync(path.join(here, 'ui-corrections.patch'))).digest('hex') : null, patchedInputs: Object.fromEntries([...patches].map(([name, text])=>[path.relative(source,name),createHash('sha256').update(text).digest('hex')])),
  compiledStyles: Object.fromEntries(styles.map(n => [n, createHash('sha256').update(readFileSync(path.join(cssDir, n))).digest('hex')])),
  boundaries: 'Client components only; auth, routing, Supabase and network synthetic; compiled candidate CSS and fonts; no integrated Next authentication.' }, null, 2) + '\n');
if (process.argv.includes('--build-only')) { console.log('T7_PATCH_COMPONENT_BUILD_PASS'); process.exit(0); }
const html = (body) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MIDAS T7 — recette synthétique</title>${styles.map(n => `<link rel="stylesheet" href="/_next/static/chunks/${n}">`).join('')}<style>:root{--font-dm-sans:'DM Sans';--font-orbitron:'Orbitron';--font-jetbrains-mono:'JetBrains Mono'}</style></head><body>${body}</body></html>`;
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1:4717');
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'");
  response.setHeader('Cache-Control', 'no-store');
  if (url.pathname === '/evidence' && request.method === 'POST') {
    let body = ''; request.on('data', c => { body += c; }); request.on('end', () => {
      const data = JSON.parse(body);
      const filename = `${patched ? 'after' : 'before'}-${data.page}-${data.scenario}-${data.width}.json`.replace(/[^a-zA-Z0-9.-]/g, '_');
      writeFileSync(path.join(here, filename), JSON.stringify(data, null, 2) + '\n'); response.end('ok');
    }); return;
  }
  if (url.pathname === '/view.js') { response.setHeader('Content-Type', 'text/javascript'); response.end(readFileSync(path.join(output, 'view.js'))); return; }
  if (url.pathname.startsWith('/_next/static/')) {
    const file = path.resolve(source, '.' + url.pathname.replace('/_next/', '/.next/'));
    if (!file.startsWith(path.join(source, '.next/static/'))) { response.writeHead(403).end(); return; }
    try { response.setHeader('Content-Type', file.endsWith('.css') ? 'text/css' : 'font/woff2'); response.end(readFileSync(file)); } catch { response.writeHead(404).end(); } return;
  }
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (url.pathname === '/view') { response.end(html('<div id="root"></div><script type="module" src="/view.js"></script>')); return; }
  const width = Number(url.searchParams.get('w') || 390);
  const safeWidth = [320,390,768,1440].includes(width) ? width : 390;
  const page = ['paper','form','markets','backtesting','settings','chat','session'].includes(url.searchParams.get('page')) ? url.searchParams.get('page') : 'paper';
  const scenario = ['loaded','empty','error','invalid','long','loading','expired','denied','uncertain','confirmed'].includes(url.searchParams.get('scenario')) ? url.searchParams.get('scenario') : 'loaded';
  response.end(html(`<div style="font:14px system-ui;padding:8px;background:#eee;color:#111">T7 • ${candidate.slice(0,7)} ${patched ? '+ correctif T7' : ''} • ${page}/${scenario} • ${safeWidth}px • composants et données synthétiques • auth/API non validées</div><iframe title="MIDAS ${page} ${scenario} ${safeWidth}px" src="/view?page=${page}&scenario=${scenario}" style="display:block;box-sizing:content-box;width:${safeWidth}px;height:850px;border:1px solid #777;margin:8px ${safeWidth === 1440 ? 0 : 'auto'};${safeWidth === 1440 ? 'transform:scale(.55);transform-origin:top left' : ''}"></iframe>`));
});
server.listen(4717, '127.0.0.1', () => console.log(`T7_VISUAL_READY http://127.0.0.1:4717 ${patched ? 'patched' : candidate} ${Object.keys(inputs).length} committed modules`));
process.on('SIGTERM', () => server.close());
process.on('SIGINT', () => server.close());
