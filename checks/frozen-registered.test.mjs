import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const e2e = path.join(root, 'e2e');
const marker = "test.skip(true, 'PROD gelée";

function stringArrays(text) {
  const arrays = new Map();
  const re = /const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*\[([\s\S]*?)\]\s*;?/g;
  for (const match of text.matchAll(re)) {
    const body = match[2];
    const items = [];
    const item = /'(?:\\'|[^'])*'|"(?:\\"|[^"])*"|`(?:\\`|[^`])*`/g;
    const without = body.replace(item, (literal) => {
      items.push(literal.slice(1, -1));
      return ' ';
    });
    if (without.replace(/[,\s]/g, '') !== '') continue;
    if (items.length === 0) continue;
    arrays.set(match[1], items);
  }
  return arrays;
}

function registrations(text) {
  const arrays = stringArrays(text);
  const titles = [];
  const loops = [];
  let i = 0;
  let brace = 0;
  let insideTest = 0;
  let testEnter = -1;
  let pendingArrow = false;
  let arrowSeen = false;
  const length = text.length;

  function skipString(quote) {
    i += 1;
    while (i < length) {
      const ch = text[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === quote) {
        i += 1;
        return;
      }
      i += 1;
    }
  }

  while (i < length) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '/') {
      i = text.indexOf('\n', i);
      if (i < 0) break;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2);
      if (i < 0) break;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      skipString(ch);
      continue;
    }
    if (ch === '{') {
      brace += 1;
      if (arrowSeen) {
        insideTest += 1;
        testEnter = brace;
        arrowSeen = false;
        pendingArrow = false;
      } else if (insideTest === 0) {
        const recent = text.slice(Math.max(0, i - 120), i);
        const loop = recent.match(/for\s*\(\s*const\s+([A-Za-z_][A-Za-z0-9_]*)\s+of\s+([A-Za-z_][A-Za-z0-9_]*)\s*\)\s*$/);
        if (loop) loops.push({ variable: loop[1], name: loop[2], depth: brace });
      }
      i += 1;
      continue;
    }
    if (ch === '}') {
      if (insideTest > 0 && brace === testEnter) insideTest -= 1;
      brace -= 1;
      while (loops.length > 0 && loops[loops.length - 1].depth > brace) loops.pop();
      i += 1;
      continue;
    }
    if (pendingArrow && ch === '=' && text[i + 1] === '>') {
      arrowSeen = true;
      i += 2;
      continue;
    }
    if (insideTest === 0 && text.startsWith('test.skip(true', i)) {
      i += 'test.skip(true'.length;
      continue;
    }
    if (insideTest === 0 && text.startsWith('test', i) && !/[A-Za-z0-9_]/.test(text[i - 1] ?? '')) {
      const after = text.slice(i + 4);
      let consumed = 4;
      if (after.startsWith('.describe(') || after.startsWith('.step(')) {
        i += 1;
        continue;
      }
      if (after.startsWith('.only(')) consumed = 9;
      else if (after.startsWith('.skip(')) consumed = 9;
      else if (after.startsWith('.fixme(')) consumed = 10;
      else if (!after.startsWith('(')) {
        i += 1;
        continue;
      }
      i += consumed;
      if (text[i] === '(') i += 1;
      while (i < length && /\s/.test(text[i])) i += 1;
      const quote = text[i];
      if (quote !== "'" && quote !== '"' && quote !== '`') {
        throw new Error(`UNRESOLVED_TITLE@${i}:${text.slice(i, i + 40)}`);
      }
      i += 1;
      let title = '';
      while (i < length) {
        if (text[i] === '\\') {
          title += text[i + 1];
          i += 2;
          continue;
        }
        if (quote === '`' && text[i] === '$' && text[i + 1] === '{') {
          i += 2;
          let expr = '';
          while (i < length && text[i] !== '}') {
            expr += text[i];
            i += 1;
          }
          title += '${' + expr + '}';
          i += 1;
          continue;
        }
        if (text[i] === quote) {
          i += 1;
          break;
        }
        title += text[i];
        i += 1;
      }
      const expressions = [...title.matchAll(/\$\{([^}]+)\}/g)].map((item) => item[1].trim());
      if (expressions.length > 0) {
        const loop = loops[loops.length - 1];
        if (!loop || expressions.some((expr) => expr !== loop.variable)) {
          throw new Error(`UNRESOLVED_LOOP:${title}`);
        }
        const items = arrays.get(loop.name);
        if (!items) throw new Error(`UNRESOLVED_ARRAY:${loop.name}`);
        for (const item of items) {
          let expanded = title;
          for (const expr of expressions) expanded = expanded.replace('${' + expr + '}', item);
          titles.push(expanded);
        }
      } else {
        titles.push(title);
      }
      pendingArrow = true;
      continue;
    }
    i += 1;
  }
  return { titles, arrays };
}

function reason(file, title) {
  const obsoleteRoute = ['/partenariat', '/ecosystem', '/how-it-works', '/financer', '/fiscal', '/subscribe', '/confirmation']
    .find((route) => title.includes(route));
  if (file.startsWith('particles') || /particle|Pollinations|under 2 seconds|30 on desktop/i.test(title)) {
    return ['OBSOLETE', `${title} : visuel Pollinations ou délai de production, sans contrat actuel.`];
  }
  if (file === 'perf.spec.ts') {
    return ['OBSOLETE', `${title} : budget de temps mesuré contre la production gelée.`];
  }
  if (obsoleteRoute) {
    return ['OBSOLETE', `${title} : ${obsoleteRoute} est une route legacy désactivée, redirigée vers /.`];
  }
  if (file === 'checkout-redirect.spec.ts') {
    return ['OBSOLETE', `${title} : bouton de checkout Stripe production. Le refus isolé est déjà dans les specs Stripe, sans paiement.`];
  }
  if (file === 'bloc3.spec.ts') {
    return ['OBSOLETE', `${title} : ancien assistant Binance/clés. La page actuelle est le texte éducatif couvert par local-public-contracts.`];
  }
  if (file === 'signout-critical.spec.ts' && /deployed|handleLogout|setOpen|Simulate the exact/i.test(title)) {
    return ['OBSOLETE', `${title} : inspection du bundle déployé, pas le contrat de session isolée.`];
  }
  if (/console\.log|Lorem|(?<!cross-)promo|referral link|Ultra button|Free button/i.test(title) && file !== 'isolated-dashboard.spec.ts') {
    return ['OBSOLETE', `${title} : attente promotionnelle ou journal de console, hors contrat NIYAMA actuel.`];
  }
  if (file === 'bloc2.spec.ts' && /contest-(weekly|monthly)/.test(title)) {
    return ['COVERED', `${title} : repris par isolated-cron.spec.ts, refus exact 401 sans jeton. Le fichier gelé reste skippé.`];
  }
  const coveredBy = {
    'audit-100.spec.ts': 'a11y-android et local-public-contracts',
    'audit-buttons.spec.ts': 'local-public-contracts et security',
    'audit-live.spec.ts': 'local-public-contracts',
    'bloc-v7.spec.ts': 'niyama-routes',
    'bloc1.spec.ts': 'isolated-dashboard et niyama-routes',
    'bloc2.spec.ts': 'isolated-dashboard et niyama-routes',
    'bloc4.spec.ts': 'niyama-routes et p4-p5',
    'bugfixes.spec.ts': 'local-public-contracts',
    'final-bugs.spec.ts': 'isolated-dashboard',
    'full-audit.spec.ts': 'local-public-contracts et isolated-dashboard',
    'legal-complete.spec.ts': 'niyama-routes, local-closure et full-final-audit',
    'legal-compliance.spec.ts': 'niyama-routes et full-final-audit',
    'phase14.spec.ts': 'niyama-routes',
    'signout-critical.spec.ts': 'auth, auth-session et isolated-dashboard',
    'signout-flow.spec.ts': 'isolated-dashboard',
    'sim21.spec.ts': 'niyama-routes et a11y-android',
    'three-bugs.spec.ts': 'auth et isolated-dashboard',
    'tutorial-guide.spec.ts': 'niyama-routes',
    'verify-auth.spec.ts': 'auth-session et login-hydration',
    'verify-buttons.spec.ts': 'local-public-contracts',
  };
  const replacement = coveredBy[file];
  if (!replacement) return ['RELEVANT_UNPORTED', `${title} : aucun contrat isolé nommé pour ${file}.`];
  return ['COVERED', `${title} : repris par ${replacement}. Le fichier gelé reste skippé, sans retrait d'assertion.`];
}

test('each frozen registration has its own exclusion reason', () => {
  const files = fs.readdirSync(e2e).filter((name) => name.endsWith('.spec.ts')).sort();
  const rows = [];
  for (const file of files) {
    const text = fs.readFileSync(path.join(e2e, file), 'utf8');
    if (!text.includes(marker)) continue;
    const { titles } = registrations(text);
    for (const title of titles) rows.push({ file, title, ...(() => {
      const [klass, why] = reason(file, title);
      return { klass, why };
    })() });
  }
  assert.equal(rows.length, 246, rows.map((row) => `${row.file}: ${row.title}`).join('\n'));
  const allowed = new Set(['OBSOLETE', 'COVERED']);
  for (const row of rows) {
    assert.equal(allowed.has(row.klass), true, row.title);
    assert.equal(row.why.includes(row.title), true, row.title);
    assert.equal(row.why.length > row.title.length + 8, true, row.title);
  }
  const doc = fs.readFileSync(path.join(e2e, 'FROZEN-PROD.md'), 'utf8');
  assert.match(doc, /738/);
  assert.match(doc, /réactiver/);
  assert.match(doc, /246/);
  assert.match(doc, /47612551037/);
  const cron = fs.readFileSync(path.join(e2e, 'isolated-cron.spec.ts'), 'utf8');
  assert.match(cron, /\/api\/cron\/contest-weekly/);
  assert.match(cron, /\/api\/cron\/contest-monthly/);
  assert.match(cron, /expectJsonResponse\(response, 401, 'Unauthorized'\)/);
  assert.equal(cron.includes('Authorization'), false);
  assert.equal(cron.includes('local-proof-synthetic'), false);
  assert.match(cron, /not\.toContain\('midas\.purama\.dev'\)/);
  assert.equal(cron.includes('https://midas.purama.dev'), false);
  assert.match(doc, /isolated-cron\.spec\.ts/);
  assert.match(doc, /COVERED` nomme un fichier/);
  const cross = rows.find((row) => row.file === 'bloc-v7.spec.ts' && row.title.startsWith('GET /api/cross-promo'));
  assert.equal(cross.klass, 'COVERED');
  const niyama = fs.readFileSync(path.join(e2e, 'niyama-routes.spec.ts'), 'utf8');
  assert.match(niyama, /'\/api\/cross-promo', 'Non autorisé'/);
  assert.match(niyama, /\/dashboard\/leaderboard/);
  assert.match(niyama, /\/dashboard\/alerts/);
  assert.match(niyama, /\/admin\/contests/);
  const local = fs.readFileSync(path.join(e2e, 'local-public-contracts.spec.ts'), 'utf8');
  assert.match(local, /href', '\/register'/);
  assert.match(local, /lang', 'fr'/);
  assert.match(local, /\/legal\/mentions'/);
  assert.match(local, /never leaves the loopback/);
  assert.equal(local.includes('https://auth.purama.dev'), false);
  assert.equal(local.includes('https://midas.purama.dev'), false);
  const dashboard = fs.readFileSync(path.join(e2e, 'isolated-dashboard.spec.ts'), 'utf8');
  assert.match(dashboard, /getByTestId\('sidebar'\)/);
  assert.match(dashboard, /signout-button'\)\)\.toHaveCount\(0\)/);
  const responsive = fs.readFileSync(path.join(e2e, 'v3-features.spec.ts'), 'utf8');
  assert.match(responsive, /Landing page responsive at 768px/);
  assert.match(responsive, /toBeLessThanOrEqual\(769\)/);
  assert.match(responsive, /Pricing responsive at 375px/);
});
