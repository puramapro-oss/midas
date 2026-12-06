import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { expectIsolatedFixture } from './helpers';

const RULES = ['document-title', 'html-has-lang', 'image-alt', 'button-name', 'label', 'link-name'];

test.beforeEach(async ({ baseURL }) => {
  expectIsolatedFixture(baseURL);
  expect(baseURL).toBe('https://127.0.0.1:4612');
});

for (const path of [
  '/',
  '/login',
  '/register',
  '/forgot-password',
  '/offline',
  '/status',
  '/legal/mentions',
  '/legal/cgu',
  '/legal/cgv',
  '/legal/privacy',
  '/legal/disclaimer',
  '/legal/cookies',
  '/pricing',
  '/changelog',
  '/contact',
  '/onboarding',
]) {
  test(`axe relevant rules on ${path}`, async ({ page, baseURL }, testInfo) => {
    expect(baseURL).not.toContain('midas.purama.dev');
    const axe = createRequire(testInfo.file)('axe-core') as { source: string };
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await page.addScriptTag({ content: axe.source });
    const violations = await page.evaluate(async (rules) => {
      const runner = (window as unknown as { axe: { run: (root: Document, options: unknown) => Promise<{ violations: unknown[] }> } }).axe;
      const result = await runner.run(document, { runOnly: { type: 'rule', values: rules }, resultTypes: ['violations'] });
      return result.violations;
    }, RULES);
    expect(violations).toEqual([]);
  });
}
