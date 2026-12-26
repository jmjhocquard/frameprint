// Draws the icons of the app in public/ from one set of shapes: `node scripts/make-icons.mjs`.
// The same sign is in src/ui/Mark.tsx, where it shows the colors of the open film.
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const STRIPES = ['#2a86a8', '#e9a945', '#c04c6c', '#3f7a5c'];
const [INK, SHEET] = ['#141414', '#fbfbfb'];
const target = (name) => new URL(`../public/${name}`, import.meta.url);

/** `size` is the part of the height that the sign takes. */
function icon(size, corner) {
  const scale = (32 * size) / 28;
  const [x, y] = [(32 - 20 * scale) / 2, (32 - 28 * scale) / 2];
  const stripes = STRIPES.map(
    (color, i) => `<path fill="${color}" d="M${9 + i * 2.75} 6h2.75v5h-2.75z"/>`,
  ).join('');
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><title>Frameprint</title>' +
    `<rect width="32" height="32" rx="${corner}" fill="${INK}"/>` +
    `<g transform="translate(${x.toFixed(3)} ${y.toFixed(3)}) scale(${scale.toFixed(4)})">` +
    `<path fill="${SHEET}" d="M0 0h20v5H7v7h11v5H7v11H0z"/>${stripes}</g></svg>\n`
  );
}

await writeFile(target('icon.svg'), icon(0.75, 3));
const browser = await chromium.launch();
for (const [name, side, size] of [
  ['icon-180.png', 180, 0.62],
  ['icon-192.png', 192, 0.62],
  ['icon-512.png', 512, 0.62],
  // Android cuts a circle out of this one, up to a tenth from every edge.
  ['icon-mask.png', 512, 0.5],
]) {
  const page = await browser.newPage({ viewport: { width: side, height: side } });
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${icon(size, 0)}`);
  await page.screenshot({ path: target(name).pathname });
  await page.close();
}
await browser.close();
