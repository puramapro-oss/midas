// Explicit Linux and Kraken test adapter. Product source stays byte-identical.
// Binance-only transport assertions are replaced by exact Kraken contracts;
// financial oracles, safety assertions and all journey cases remain in force.
import { registerHooks } from 'node:module';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (url.endsWith('/tests/authenticated/security-runtime.mjs')) {
      const source = String(loaded.source);
      assert.equal(createHash('sha256').update(source).digest('hex'), 'a07e8d9bb43ef3e39b91fd8ff073310920d30c037bdb217f20678569a5ec508a');
      // Playwright APIRequestContext does not supply a browser Origin. The
      // cookie transport must obey the candidate's existing CSRF contract.
      return { ...loaded, source: source.replace('extraHTTPHeaders: { Cookie:', "extraHTTPHeaders: { Origin: 'https://127.0.0.1:4612', Cookie:") };
    }
    if (url.endsWith('/tests/authenticated/run-local.mjs')) {
      let source = String(loaded.source);
      assert.equal(createHash('sha256').update(source).digest('hex'), '7932d87a50ca7ee6aeef39c4002b227a8205052ce824bd81ec6b696ca04d3bb7');
      source = source.replace('../../audits/midas-t4-20261012/positive-backtest-c6d1764/history-response.mjs', '/work/tools/kraken-fixture.mjs')
        .replace('../../audits/midas-t4-20261012/bt-faults-626a02c/cases.mjs', '/work/tools/kraken-fixture.mjs')
        .replace("url.pathname === '/api/v3/klines'", "url.pathname === '/0/public/OHLC'")
        .replace("url.origin === 'https://api.binance.com'", "url.origin === 'https://api.kraken.com'");
      return { ...loaded, source };
    }
    if (url.endsWith('/tests/authenticated/critical-journeys.mjs')) {
      let source = String(loaded.source);
      assert.equal(createHash('sha256').update(source).digest('hex'), 'bb423ecc8b2aa244668690d7494600840a6744dd602440698cd06d1015d7e647');
      source = source.replace("r.path.endsWith('/klines')", "r.path === '/0/public/OHLC'")
        .replace("assert.equal(pages.length, 3); assert.equal(Number(new URLSearchParams(pages[0].query).get('limit')), 1000);",
          "assert.equal(pages.length, 1); assert.deepEqual([...new URLSearchParams(pages[0].query)].sort(), [['interval', '240'], ['pair', 'XBTUSDT'], ['since', String(backtest.coverage.first_open_time / 1000)]]);")
        .replace('ordinary_pro_ui_backtest_three_pages_zero_trade_oracle_no_sql_mutation', 'ordinary_pro_ui_backtest_kraken_exact_window_zero_trade_oracle_no_sql_mutation');
      return { ...loaded, source };
    }
    if (url.endsWith('/bt-faults-626a02c/cases.mjs') || url.endsWith('/positive-backtest-c6d1764/assertions.mjs')) {
      let source = String(loaded.source);
      const expected = url.endsWith('/cases.mjs') ? '5e393c6ef9313f82e2d4dd70a7ae15862f8a09a834d503cda86ed21a6ea631ef' : 'b230cb3c4e020f4321d97188dc1d1553ff420fc3c0b69162195d7162a7162f6b';
      assert.equal(createHash('sha256').update(source).digest('hex'), expected);
      source = source.replace("market_data_source, 'binance'", "market_data_source, 'kraken'")
        .replace("r.path === '/api/v3/klines'", "r.path === '/0/public/OHLC'");
      return { ...loaded, source };
    }
    if (url.endsWith('/tests/midasquota/local-runtime.mjs')) {
      const source = String(loaded.source);
      assert.equal(createHash('sha256').update(source).digest('hex'), '9f717dbffb5636786a56f30f41b80ca613cf23c805b3d3054470c203e4428733');
      // The private namespace has no network route. Only the build gets a
      // CONNECT relay which allows fonts.googleapis.com/fonts.gstatic.com:443.
      return { ...loaded, source: source.replace("    ...env,", "    ...env,\n    ...(mode === 'build' ? { HTTPS_PROXY: 'http://127.0.0.1:4769', HTTP_PROXY: 'http://127.0.0.1:4769', NO_PROXY: 'localhost,127.0.0.1' } : {}),") };
    }
    if (url.endsWith('/tests/midasquota/local-tls-fixture.mjs')) {
      const source = String(loaded.source);
      assert.equal(createHash('sha256').update(source).digest('hex'), 'b480e044efb8386f9ae2f99e70cef7c535f77898ab485a8502d642b8a7d0a9cc');
      // Linux cannot fopen Node's socket-backed stdin through /dev/stdin.
      // OpenSSL's '-' reads the same supplied configuration from stdin directly.
      return { ...loaded, source: source.replace("'-config', '/dev/stdin'", "'-config', '-'") };
    }
    if (!url.endsWith('/tests/authenticated/backend.mjs')) return loaded;
    let source = String(loaded.source);
    assert.equal(createHash('sha256').update(source).digest('hex'), '52a9e027a507646cf51a879709f0b7cafc85d86aa069b39eb473f87c30d312f0');
    source = source.replace("postgresDirectory = '/opt/homebrew/opt/postgresql@18/bin'", "postgresDirectory = '/nix/var/nix/profiles/default/bin'")
      .replace("postgrestBinary = '/opt/homebrew/bin/postgrest'", "postgrestBinary = '/tools/postgrest/postgrest'")
      .replace("'20261014180000_broker_connections_readonly.sql'];", "'20261014180000_broker_connections_readonly.sql', '20261015121000_kraken_paper_sources.sql'];")
      .replace("const archive = await readFile(path.join(authDirectory, 'auth-v2.197.0-darwin-arm64.tar.gz'));", "const archive = await readFile(path.join(authDirectory, 'auth'));")
      .replace("authRelease.archiveSha256);", "'f2aa147268461f74784ddc8b2240aa446ee71ceb9633bac41c30e7b852a860aa');");
    return { ...loaded, source };
  },
});
