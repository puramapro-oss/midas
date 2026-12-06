// Isolate WebKit's keyboard policy from the application and its network.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire('/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012/package.json');
const { webkit, devices } = require('@playwright/test');
const report = [];
const browser = await webkit.launch();
try {
  for (const [name, options] of [['desktop', {}], ['iPhone 14', devices['iPhone 14']]]) {
    for (const key of ['Tab', 'Alt+Tab']) {
      const context = await browser.newContext(options);
      const page = await context.newPage();
      await page.setContent('<button id="first">First</button><a id="link" href="#target">Link</a><input id="input"><button id="last">Last</button>');
      const focus = [];
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press(key);
        focus.push(await page.evaluate(() => ({ tag: document.activeElement.tagName, id: document.activeElement.id })));
      }
      report.push({ name, key, focus });
      await context.close();
    }
  }
} finally { await browser.close(); }
writeFileSync(new URL('./integrated-27b9e5a/webkit-keyboard-control.json', import.meta.url), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(report));
