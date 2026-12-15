import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import puramaConfig from "@purama/eslint-config";

const eslintConfig = [
  {
    ignores: [
      ".next/**",
      "tests/notifications-ui/fixture/.next/**",
      ".vercel/**",
      "out/**",
      "build/**",
      "dist/**",
      "node_modules/**",
      "playwright-report/**",
      "test-results/**",
      "coverage/**",
      "public/sw.js",
      "mobile/**",
      ".worktrees/**",
      ".gitnexus/**",
      "next-env.d.ts",
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  ...puramaConfig,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
      "no-console": ["warn", { allow: ["warn", "error"] }],
    },
  },
  {
    // Tests E2E et scripts Node : console.log = sortie de diagnostic des tests
    // eux-mêmes, pas du code applicatif (src/ reste strict : warn/error only).
    files: ["e2e/**", "scripts/**", "tests/**"],
    rules: {
      "no-console": "off",
    },
  },
  {
    files: ["tests/**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    // Exact immutable T2 evidence: CommonJS is the native Node file format,
    // as for tests/**/*.cjs above. All other checks still apply.
    files: ["audits/midas-t2-20261012/c6-security-blobs.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    // Immutable received T8 QA sources. Preserve their exact bytes; this size
    // ceiling is limited to these two evidence files, never product code.
    files: ["audits/midas-t8-20261012/candidate-998299f-extension.mjs", "audits/midas-t8-20261012/authenticated-998299f/extension-initial-source.mjs"],
    rules: { "max-lines": ["error", { max: 350, skipBlankLines: true, skipComments: true }] },
  },
  {
    // Immutable SQL qualification receipts: preserve the recorded source bytes.
    // The limit is scoped to these three historical files, never active code.
    files: [
      "audits/midas-t1-blocker-resolution-20261020/execution/sql-qualification-green-v1.mjs",
      "audits/midas-t1-blocker-resolution-20261020/execution/sql-qualification-numeric-red.mjs",
      "audits/midas-t1-blocker-resolution-20261020/execution/sql-qualification.mjs",
    ],
    rules: { "max-lines": ["error", { max: 409, skipBlankLines: true, skipComments: true }] },
  },
  {
    // Immutable local-browser receipt polls readiness after connection refusal.
    // Only that historical catch is allowed; empty ordinary blocks still fail.
    files: ["audits/midas-t09-clients-security-20261025/local-browser.mjs"],
    rules: { "no-empty": ["error", { allowEmptyCatch: true }] },
  },
  {
    // Exact immutable T6 evidence: `module` is an isolated vm sandbox record,
    // not the Next application module. Keep the producer bytes/verdict intact.
    files: [
      "audits/midas-t6-20261012/consumer-audit-c6d1764/probe.mjs",
      "audits/midas-t2-20261012/auth01-r1-patch-20261014/acceptance.test.mjs",
    ],
    rules: { "@next/next/no-assign-module-variable": "off" },
  },
];

export default eslintConfig;
