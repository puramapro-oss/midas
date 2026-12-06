import { test, expect } from '@playwright/test';

// Local NIYAMA production build, not a provider/device or Internet benchmark.
// Keep the historical 2s DCL / 4s visible-content budgets; no obsolete hero CTA.
test('local NIYAMA landing: navigation and visible-content performance', async ({ page }, testInfo) => {
  const samples = [];
  for (let run = 0; run < 3; run += 1) {
    const started = performance.now();
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('sans ordre réel');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const visibleContentMs = Math.round(performance.now() - started);
    const timing = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
      return { domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd),
        ttfbMs: Math.round(nav.responseStart), transferBytes: nav.transferSize,
        overflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    samples.push({ run, visibleContentMs, ...timing });
    expect(visibleContentMs).toBeLessThan(4000);
    expect(timing.domContentLoadedMs).toBeLessThan(2000);
    expect(timing.overflowPx).toBeLessThanOrEqual(0);
  }
  await testInfo.attach('local-performance', { body: JSON.stringify({
    project: testInfo.project.name, scope: 'loopback production build, desktop/mobile emulation', samples,
  }, null, 2), contentType: 'application/json' });
  console.log('LOCAL_PERFORMANCE', JSON.stringify({ project: testInfo.project.name, samples }));
});
