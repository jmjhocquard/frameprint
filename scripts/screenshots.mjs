// Takes the pictures of the README, and the one that is shown beside a link to the app, from a
// running build: `pnpm build && pnpm preview`, then `pnpm screenshots`. They are made from the films
// to try, which come with the app. `pnpm screenshots <address>` uses another server.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const [url = 'http://localhost:4331/frameprint/'] = process.argv.slice(2);

const FILMS = ['Sintel', 'Big Buck Bunny', 'Tears of Steel'];
/** In reading order: the film, and the look it gets. */
const POSTERS = [
  ['Sintel', 'Double Exposure'],
  ['Big Buck Bunny', 'Marquee'],
  ['Tears of Steel', 'Hill Country'],
  ['Sintel', 'Long Exposure'],
  ['Tears of Steel', 'Swiss Diagonal'],
  ['Sintel', 'Midnight Screening'],
  ['Big Buck Bunny', 'Front Row'],
  ['Tears of Steel', 'Nautilus'],
  ['Big Buck Bunny', 'Departures'],
  ['Sintel', 'Homage'],
  ['Tears of Steel', 'Grid System'],
  ['Big Buck Bunny', 'Sediment'],
];
/** Those beside the name of the app, by their place above. */
const SOCIAL = [0, 2, 1];
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
const PHONE = {
  ...{ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 },
  ...{ isMobile: true, hasTouch: true },
};

const target = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const FONT =
  'node_modules/@fontsource-variable/special-gothic/files/special-gothic-latin-standard-normal.woff2';
/** The letters of the interface, for pages that are made here. */
const face = `@font-face { font-family: Interface; font-weight: 400 700; font-stretch: 75% 100%;
  src: url(data:font/woff2;base64,${(await readFile(target(FONT))).toString('base64')}) }`;
const browser = await chromium.launch();

const idle = (page) =>
  page.locator('.workspace[data-activity=idle]').waitFor({ state: 'attached', timeout: 60_000 });
async function panel(page, name) {
  const tab = page.getByRole('tab', { name, exact: true });
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
}
/** Without a panel, the poster has the room, and the marked frame stands with the film. */
async function closePanel(page) {
  const tab = page.getByRole('tab', { selected: true });
  if ((await tab.count()) > 0) await tab.click();
  await page.locator('.timeline').waitFor();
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
  await panel(page, 'Film');
  await page.getByRole('button', { name: title, exact: true }).click();
  await page.locator('.project-name', { hasText: title }).waitFor({ state: 'attached' });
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
      body { margin: 0; padding: 40px; background: #a6a6a6; color: #141414;
        display: grid; grid-template-columns: repeat(${columns}, 1fr); gap: 32px 28px }
      ${face}
      figure { margin: 0; font: 500 17px Interface }
      img { display: block; width: 100%; box-shadow: 0 2px 10px rgb(0 0 0 / 0.28) } figcaption { margin-top: 8px }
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

/** What sites show beside a link to the app: 1200 by 630 pixels. */
async function social(pictures) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  const mark = (await readFile(target('public/icon.svg'), 'utf8')).replace(/<rect[^>]*>/, '');
  await page.setContent(
    `<style>${face}
      body { margin: 0; height: 630px; overflow: hidden; background: #cecece; color: #141414;
        font: 500 34px/1.2 Interface }
      .words { position: absolute; left: 56px; bottom: 52px; width: 330px }
      .mark { position: absolute; left: 56px; top: 56px; height: 116px; overflow: visible }
      h1 { margin: 0 0 14px -3px; font: 700 84px/0.9 Interface; font-stretch: 75%;
        letter-spacing: -0.01em }
      p { margin: 0 }
      .wall { position: absolute; inset: 0 0 0 432px; background: #a6a6a6 }
      img { position: absolute; width: 300px; box-shadow: 0 3px 16px rgb(0 0 0 / 0.34) }
    </style>
    <div class="mark"></div>
    <div class="words"><h1>Frameprint</h1><p>Posters made from the frames and colors of a film</p></div>
    <div class="wall">${pictures
      .map((src, i) => {
        const [x, y] = [28 + (i % 3) * 328, [-58, 44, 146][i % 3]];
        return `<img src="${src}" style="left:${x}px;top:${y}px">`;
      })
      .join('')}</div>`,
  );
  // Only the sign, without the dark square that it has as an icon.
  await page.evaluate((svg) => {
    const place = document.querySelector('.mark');
    place.innerHTML = svg;
    const drawing = place.querySelector('svg');
    const { x, y, width, height } = drawing.querySelector('g').getBBox();
    const [, dx, dy, scale] = /translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/.exec(
      drawing.querySelector('g').getAttribute('transform'),
    );
    const box = [+dx + x * scale, +dy + y * scale, width * scale, height * scale];
    drawing.setAttribute('viewBox', box.join(' '));
    drawing.setAttribute('height', '116');
    drawing.querySelector('g > path').setAttribute('fill', '#141414');
  }, mark);
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: target('public/social.jpg'), type: 'jpeg', quality: 88 });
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
  await closePanel(page);
  const film = await page.locator('.strip').boundingBox();
  await page.mouse.click(film.x + film.width * 0.572, film.y + 20);
  await page.mouse.move(0, 0);
  await settle(page);
  await page.screenshot({ path: target('docs/screenshots/desktop.png'), animations: 'disabled' });

  // Every artwork, without words, in the colors of one film.
  await panel(page, 'Sheet');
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
  await hang('docs/artwork/artworks.jpg', 9, artworks);
  await page.close();
}

async function phone() {
  const page = await open(PHONE, 'Sintel');
  await look(page, 'Double Exposure');
  await closePanel(page);
  await settle(page);
  await page.screenshot({ path: target('docs/screenshots/mobile.png'), animations: 'disabled' });
  await panel(page, 'Color');
  await settle(page);
  await page.screenshot({
    path: target('docs/screenshots/mobile-color.png'),
    animations: 'disabled',
  });
  await page.close();
}

await Promise.all([workspace(), phone(), ...FILMS.map(gallery)]);
await hang(
  'docs/artwork/gallery.jpg',
  4,
  posters.map((src) => ({ src })),
);
await social(SOCIAL.map((i) => posters[i]));
await browser.close();
