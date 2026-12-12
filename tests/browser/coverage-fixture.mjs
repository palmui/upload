import { test as base, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

// The command runner supplies the mutant id to Node, not the browser realm.
// Install it before any application module is evaluated, including static mutants.
function activateMutation(id) {
  (globalThis.__stryker__ ??= {}).activeMutant = id;
}

export { expect };
export const test = base.extend({
  mutationActivation: [async ({ page }, use) => {
    const id = process.env.__STRYKER_ACTIVE_MUTANT__;
    if (id !== undefined) await page.addInitScript(activateMutation, id);
    await use();
  }, { auto: true }],
  coverageCapture: [async ({ page, browserName }, use, info) => {
    if (process.env.PALMUI_BROWSER_COVERAGE !== '1') {
      await use();
      return;
    }
    if (browserName !== 'chromium') throw new Error('Browser coverage requires Chromium');
    await page.coverage.startJSCoverage({ resetOnNavigation: false });
    try { await use(); }
    finally {
      const entries = (await page.coverage.stopJSCoverage()).filter(entry => {
        try {
          const url = new URL(entry.url);
          return url.origin === 'http://127.0.0.1:5174' && /^\/dist\/.+\.js$/.test(url.pathname);
        } catch { return false; }
      });
      if (!entries.length) throw new Error('No package module coverage captured: ' + info.title);
      await writeFile(info.outputPath('browser-coverage.json'), JSON.stringify(entries));
    }
  }, { auto: true }],
});
