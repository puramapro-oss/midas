import type { NextConfig } from "next";
import path from "node:path";
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

// @purama/retention + @purama/antifraud sont des packages locaux (file:../packages/*),
// hors du dossier de l'app — piège SMARANA (PIEGES.md 2026-08-23) : transpilePackages +
// externalDir + outputFileTracingRoot + turbopack.root + resolveAlias, sinon
// `Module not found` malgré un tsc propre (rencontré 9x sur les pilotes précédents).
//
// Depuis un `git worktree` (ex. .worktrees/<nom>/), __dirname pointe sous
// .worktrees/, donc un simple ".." atterrit sur .worktrees/ au lieu du vrai
// monorepo racine (packages/ n'y est atteignable que via le symlink
// .worktrees/packages -> ../packages, que Turbopack refuse de suivre : "points
// out of the filesystem root"). On neutralise le segment .worktrees/<nom> pour
// retrouver la racine réelle, sans changer le calcul depuis le checkout principal.
function monorepoRoot(appDir: string): string {
  const segments = appDir.split(path.sep);
  const worktreesIdx = segments.lastIndexOf('.worktrees');
  if (worktreesIdx !== -1) {
    return path.join(segments.slice(0, worktreesIdx).join(path.sep), '..');
  }
  return path.join(appDir, '..');
}

// CSP : production stricte. En dev, HMR (ws://), React-refresh ('unsafe-eval')
// et les fetch http localhost exigent une politique permissive — on ne durcit
// qu'en build production (jamais appliquée à la prod tant que non déployée).
const isDev = process.env.NODE_ENV !== 'production';
const stagingHttpRequested = process.env.MIDAS_STAGING_HTTP === '1';

function browserSupabaseOrigin(): { origin: string; allowLoopbackHttp: boolean } {
  const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://auth.purama.dev';
  const url = new URL(configuredUrl);
  const isLoopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  const allowLoopbackHttp = stagingHttpRequested && isLoopback && url.protocol === 'http:';

  if (url.protocol !== 'https:' && !allowLoopbackHttp) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL must use HTTPS outside isolated loopback staging');
  }

  return { origin: url.origin, allowLoopbackHttp };
}

const { origin: supabaseBrowserOrigin, allowLoopbackHttp } = browserSupabaseOrigin();
const csp = isDev
  ? [
      "default-src 'self'",
      "script-src 'self' 'unsafe-eval' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      `connect-src 'self' ${supabaseBrowserOrigin} https://api.stripe.com ws: wss:`,
      "frame-src https://js.stripe.com",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
  : [
      "default-src 'self'",
      // 'unsafe-inline' reste requis pour les scripts d'hydration Next (sans
      // middleware nonce) ; 'unsafe-eval' retiré en production.
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      // Clients : Supabase (auth+realtime), Stripe — les providers market-data
      // passent par nos routes serveur /api/*, jamais en direct navigateur
      // (vérifié grep 2026-09-18).
      `connect-src 'self' ${supabaseBrowserOrigin} https://api.stripe.com wss:`,
      "frame-src https://js.stripe.com",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      // Le staging OVH est volontairement exposé uniquement sur loopback via
      // tunnel SSH. Ne pas réécrire son endpoint Supabase HTTP en HTTPS.
      ...(allowLoopbackHttp ? [] : ["upgrade-insecure-requests"]),
    ].join('; ');

const securityHeaders = [
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Content-Security-Policy', value: csp },
];

const nextConfig: NextConfig = {
  transpilePackages: ["@purama/smarana", "@purama/retention", "@purama/antifraud", "@purama/entraide"],
  experimental: {
    externalDir: true,
    // Node preloads are outside Turbopack's dependency graph: a previous
    // rejected IPC connection must not be replayed from the persistent cache.
    ...(process.env.MIDAS_LOCAL_BUILD_IPC === '1' ? { turbopackFileSystemCacheForBuild: false } : {}),
  },
  outputFileTracingRoot: monorepoRoot(__dirname),
  turbopack: {
    root: monorepoRoot(__dirname),
    resolveAlias: {
      "@purama/retention": "../packages/purama-retention/src/index.ts",
      "@purama/antifraud": "../packages/purama-antifraud/src/index.ts",
      "@purama/entraide": "../packages/purama-entraide/src/index.ts",
    },
  },
  async headers() {
    return [{ source: '/(.*)', headers: securityHeaders }];
  },
  async redirects() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'midas.vercel.app' }],
        destination: 'https://midas.purama.dev/:path*',
        permanent: true,
      },
      { source: '/signup', destination: '/register', permanent: true },
      { source: '/mentions-legales', destination: '/legal/mentions', permanent: true },
      { source: '/politique-confidentialite', destination: '/legal/privacy', permanent: true },
      { source: '/cgv', destination: '/legal/cgv', permanent: true },
      { source: '/cgu', destination: '/legal/cgu', permanent: true },
      // Alias historique : le classement remplace le leaderboard (l'ancienne
      // cible copy-trading est neutralisée D2=A). Redirection serveur, plus
      // de shim client.
      { source: '/dashboard/leaderboard', destination: '/dashboard/classement', permanent: true },
    ];
  },
  serverExternalPackages: ['ccxt'],
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '**.googleusercontent.com' },
    ],
  },
};

export default withNextIntl(nextConfig);
