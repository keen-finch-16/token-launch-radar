// Regenerate the three dossier screenshots from the built dashboard (1440x900).
// Usage: node scripts/shots.mjs <out-dir>
import { chromium } from '/home/hatch/workspace/tools/playwright-cli/node_modules/playwright-core/index.mjs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const outDir = process.argv[2] ?? 'out';
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const page_url = `file://${join(root, outDir, 'dashboard', 'index.html')}`;

const browser = await chromium.launch({
  executablePath: `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`,
  args: ['--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(page_url, { waitUntil: 'load' });
await page.waitForSelector('table tbody tr', { timeout: 10000 });
await page.waitForTimeout(400);

// 1. The board, top of the page.
await page.screenshot({ path: join(root, 'screenshots', '1-board.png') });

// 2. Detail view: open the first row's detail drawer.
await page.locator('table tbody tr').first().click();
await page.waitForTimeout(400);
await page.screenshot({ path: join(root, 'screenshots', '2-detail.png') });

// 3. Filtered view: close the dialog, filter to one category.
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
await page.selectOption('#category', { label: 'Lending' });
await page.waitForTimeout(400);
await page.screenshot({ path: join(root, 'screenshots', '3-filtered.png') });

await browser.close();
console.log('shots done');
