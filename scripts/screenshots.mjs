// Captures the README screenshots from a running build: `pnpm build && pnpm preview`, then this.
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://localhost:4331/frameprint/';
const shots = [
  ['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }],
  [
    'mobile',
    {
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    },
  ],
];

const browser = await chromium.launch();
for (const [name, options] of shots) {
  const page = await browser.newPage(options);
  await page.goto(url);
  await page.locator('.poster text').first().waitFor();
  const path = fileURLToPath(new URL(`../docs/screenshots/${name}.png`, import.meta.url));
  await page.screenshot({ path, animations: 'disabled' });
}
await browser.close();
