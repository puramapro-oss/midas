import type { NextConfig } from "next";
import path from "node:path";
import { realpathSync } from "node:fs";
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

// Resolve installed local packages, including isolated worktrees whose dependencies
// link to the canonical checkout. Turbopack must contain both real paths in its root.
const localPackages = ['retention', 'antifraud', 'entraide'];
const localAliases = Object.fromEntries(localPackages.map(name => [
  `@purama/${name}`, realpathSync(path.join(__dirname, `node_modules/@purama/${name}/src/index.ts`)),
]));
let workspaceRoot = path.resolve(__dirname, '..');
for (const entry of Object.values(localAliases)) {
  while (path.relative(workspaceRoot, entry).startsWith(`..${path.sep}`)) {
    workspaceRoot = path.dirname(workspaceRoot);
  }
}

// CSP : production stricte. En dev, HMR (ws://), React-refresh ('unsafe-eval')
// et les fetch http localhost exigent une politique permissive — on ne durcit
// qu'en build production (jamais appliquée à la prod tant que non déployée).
const isDev = process.env.NODE_ENV !== 'production';
const csp = isDev
  ? [
      "default-src 'self'",
      "script-src 'self' 'unsafe-eval' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https://auth.purama.dev https://api.stripe.com ws: wss:",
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
      "connect-src 'self' https://auth.purama.dev https://api.stripe.com wss:",
      "frame-src https://js.stripe.com",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "upgrade-insecure-requests",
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
  },
  outputFileTracingRoot: workspaceRoot,
  turbopack: {
    root: workspaceRoot,
    resolveAlias: Object.fromEntries(Object.entries(localAliases).map(([name, entry]) => [
      name, `./${path.relative(__dirname, entry).split(path.sep).join('/')}`,
    ])),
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
