// Captures the README screenshots from a running build: `pnpm build && pnpm preview`, then this.
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://localhost:4331/frameprint/';
const shots = [
  ['desktop', { width: 1440, height: 900 }],
  ['mobile', { width: 390, height: 844 }],
];

const browser = await chromium.launch();
for (const [name, viewport] of shots) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
  await page.goto(url);
  await page.locator('.poster text').first().waitFor();
  await page.getByRole('radio', { name: 'Dominant' }).click();
  await page.evaluate(() => scrollTo(0, 0));
  const path = fileURLToPath(new URL(`../docs/screenshots/${name}.png`, import.meta.url));
  await page.screenshot({ path, animations: 'disabled' });
}
await browser.close();
