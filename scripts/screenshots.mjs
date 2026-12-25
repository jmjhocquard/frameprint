// Takes the pictures of the README from a running build: `pnpm build && pnpm preview`, then
// `pnpm screenshots <folder>`. The folder holds the four open films, under the names below.
// `pnpm screenshots <folder> <address>` uses another server.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const [folder, url = 'http://localhost:4331/frameprint/'] = process.argv.slice(2);
if (!folder) throw new Error('Name the folder that holds the films.');

const FILMS = {
  'Big Buck Bunny': 'BigBuckBunny_640x360.m4v',
  Sintel: 'sintel_trailer-1080p.mp4',
  'Tears of Steel': 'tears_of_steel_720p.mov',
  'Gran Dillama': 'caminandes_gran_dillama.mp4',
};
/** In reading order: the film, and the look it gets. */
const POSTERS = [
  ['Big Buck Bunny', 'Marquee'],
  ['Tears of Steel', 'Hill Country'],
  ['Gran Dillama', 'Front Row'],
  ['Sintel', 'Sediment'],
  ['Gran Dillama', 'Arcade'],
  ['Sintel', 'Midnight Screening'],
  ['Tears of Steel', 'Loom'],
  ['Big Buck Bunny', 'Departures'],
  ['Tears of Steel', 'Observatory'],
  ['Big Buck Bunny', 'Grid System'],
  ['Sintel', 'Three Acts'],
  ['Gran Dillama', 'Pressure Map'],
];
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
const PHONE = {
  ...{ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 },
  ...{ isMobile: true, hasTouch: true },
};

const target = (path) => fileURLToPath(new URL(`../docs/${path}`, import.meta.url));
const browser = await chromium.launch();

const idle = (page) => page.locator('.workspace[data-activity=idle]').waitFor({ timeout: 60_000 });
async function panel(page, name) {
  const tab = page.getByRole('tab', { name, exact: true });
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
}
/** Small pictures are drawn when nothing else is going on, and projects are saved after a while. */
async function settle(page) {
  await idle(page);
  await page.waitForFunction(() => {
    const isInView = (e) => {
      const { top, bottom, height } = e.getBoundingClientRect();
      const panel = e.closest('[role=tabpanel]')?.getBoundingClientRect();
      return height > 0 && bottom > 0 && top < Math.min(innerHeight, panel?.bottom ?? 0);
    };
    const small = [...document.querySelectorAll('canvas.thumb')].filter(isInView);
    return small.every((e) => e.dataset.drawn) && !document.body.textContent.includes('Saving');
  });
}
async function open(options, title) {
  const page = await browser.newPage(options);
  await page.goto(url);
  await idle(page);
  await page.getByTestId('file-input').setInputFiles(join(folder, FILMS[title]));
  const done = page.getByRole('status').filter({ hasText: 'moments from' });
  await done.waitFor({ timeout: 240_000 });
  await panel(page, 'Words');
  await page.getByLabel('Title', { exact: true }).fill(title);
  await idle(page);
  return page;
}
async function look(page, name) {
  await panel(page, 'Looks');
  await page
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .first()
    .click();
  await idle(page);
}
/** The poster as a file, the way everybody gets one. */
async function save(page) {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('combobox', { name: 'Preset' }).click();
  await page.getByRole('option', { name: 'To share' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 120_000 }),
    dialog.getByRole('button', { name: 'Save JPEG' }).click(),
  ]);
  const file = await readFile(await download.path());
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  return `data:image/jpeg;base64,${file.toString('base64')}`;
}
/** Pictures side by side on a neutral wall. */
async function hang(path, columns, pictures) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  await page.setContent(
    `<style>
      body { margin: 0; padding: 40px; background: #2a2a2a; color: #cfcdc6;
        display: grid; grid-template-columns: repeat(${columns}, 1fr); gap: 32px 28px }
      figure { margin: 0; font: 500 15px Archivo, Arial, sans-serif }
      img { display: block; width: 100% } figcaption { margin-top: 8px }
    </style>${pictures
      .map(({ src, name }) => {
        const caption = name ? `<figcaption>${name}</figcaption>` : '';
        return `<figure><img src="${src}">${caption}</figure>`;
      })
      .join('')}`,
  );
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
  await page.screenshot({ path: target(path), fullPage: true, type: 'jpeg', quality: 86 });
  await page.close();
}

const posters = POSTERS.map(() => '');
async function gallery(film) {
  const page = await open(DESKTOP, film);
  // As they come out of the app, not as the page shows them.
  for (const [i, [title, name]] of POSTERS.entries()) {
    if (title !== film) continue;
    await look(page, name);
    posters[i] = await save(page);
  }
  await page.close();
}

async function workspace() {
  const page = await open(DESKTOP, 'Tears of Steel');
  await look(page, 'Hill Country');
  await panel(page, 'Artwork');
  await page.mouse.move(0, 0);
  await settle(page);
  await page.screenshot({ path: target('screenshots/desktop.png'), animations: 'disabled' });

  // Every artwork, without words, in the colors of one film.
  await panel(page, 'Layout');
  await page.getByRole('radio', { name: 'Picture only' }).click();
  await panel(page, 'Artwork');
  const options = page.getByRole('radiogroup', { name: 'Artwork' }).getByRole('radio');
  const artworks = [];
  for (const option of await options.all()) {
    await option.click();
    await idle(page);
    const name = (await option.getAttribute('aria-label')) ?? (await option.innerText());
    const picture = await page.getByTestId('poster').screenshot();
    artworks.push({ name, src: `data:image/png;base64,${picture.toString('base64')}` });
  }
  await hang('artwork/artworks.jpg', 9, artworks);
  await page.close();
}

async function phone() {
  const page = await open(PHONE, 'Gran Dillama');
  await look(page, 'Front Row');
  await settle(page);
  await page.screenshot({ path: target('screenshots/mobile.png'), animations: 'disabled' });
  await panel(page, 'Color');
  await settle(page);
  await page.screenshot({ path: target('screenshots/mobile-color.png'), animations: 'disabled' });
  await page.close();
}

await Promise.all([workspace(), gallery('Big Buck Bunny'), gallery('Sintel')]);
await Promise.all([phone(), gallery('Tears of Steel'), gallery('Gran Dillama')]);
await hang(
  'artwork/gallery.jpg',
  4,
  posters.map((src) => ({ src })),
);
await browser.close();
