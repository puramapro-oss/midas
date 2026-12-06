import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { expectIsolatedFixture } from './helpers';

const require = createRequire(import.meta.url);
const axe = require('axe-core');
const RULES = ['document-title', 'html-has-lang', 'image-alt', 'button-name', 'label', 'link-name'];

test.beforeEach(async ({ baseURL }) => {
  expectIsolatedFixture(baseURL);
  expect(baseURL).toBe('https://127.0.0.1:4612');
});

for (const path of ['/', '/login', '/legal/mentions']) {
  test(`axe relevant rules on ${path}`, async ({ page, baseURL }) => {
    expect(baseURL).not.toContain('midas.purama.dev');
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
