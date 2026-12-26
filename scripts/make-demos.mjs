/**
 * Writes the films to try in public/demos: a project file and a small picture of its poster for
 * each. It uses the app itself, so build and serve it first (`pnpm build && pnpm preview`).
 *
 *     node scripts/make-demos.mjs <folder with the videos> [folder for what was read]
 *
 * The videos are those named in src/app/demos.ts, unpacked. With a second folder, what was read of
 * them is kept there and used again, since reading takes a minute or two.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const URL_OF_APP = process.env.FRAMEPRINT_URL ?? 'http://localhost:4331/frameprint/';
const [videos, kept] = process.argv.slice(2).map((path) => resolve(path));
if (!videos) throw new Error('Name the folder with the videos.');
const target = new URL('../public/demos/', import.meta.url);

/** Moments of each film that go into its file, and how their pictures are packed. */
const FRAMES = 120;
const QUALITY = 0.72;
/** Pixels across the picture of a poster. */
const PREVIEW = 300;

/**
 * `leave` names parts of the film in seconds that show nothing but titles, credits or logos. The
 * logos are not under the license of the films.
 */
const FILMS = [
  {
    id: 'sintel',
    video: 'Sintel.2010.720p.mkv',
    fields: {
      ...{ title: 'Sintel', director: 'Colin Levy', year: '2010' },
      credits: '© copyright Blender Foundation | www.sintel.org',
    },
    look: 'Double Exposure',
    leave: [
      [0, 13],
      [741, 900],
    ],
  },
  {
    id: 'big-buck-bunny',
    video: 'BigBuckBunny_640x360.m4v',
    fields: {
      ...{ title: 'Big Buck Bunny', director: 'Sacha Goedegebure', year: '2008' },
      credits: '© copyright 2008, Blender Foundation / www.bigbuckbunny.org',
    },
    look: 'Front Row',
    leave: [
      [0, 3],
      [18, 30],
      [489, 582],
    ],
  },
  {
    id: 'tears-of-steel',
    video: 'tears_of_steel_720p.mov',
    fields: {
      ...{ title: 'Tears of Steel', director: 'Ian Hubert', year: '2012' },
      credits: '(CC) Blender Foundation | mango.blender.org',
    },
    look: 'Grid System',
    leave: [
      [0, 12],
      [18, 23],
      [42, 47],
      [66, 71],
      [586, 710],
    ],
  },
];

const browser = await chromium.launch();

async function openApp(viewport) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
  await page.goto(URL_OF_APP);
  await idle(page);
  return page;
}
const idle = (page) =>
  page.locator('.workspace[data-activity=idle]').waitFor({ state: 'attached', timeout: 90_000 });

async function save(page) {
  await page.getByRole('button', { name: 'Frameprint menu' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Save as file' }).click(),
  ]);
  return JSON.parse(await readFile(await download.path(), 'utf8'));
}

async function read({ id, video }) {
  const known = kept && join(kept, `${id}.frameprint`);
  if (known && existsSync(known)) return JSON.parse(await readFile(known, 'utf8'));
  const page = await openApp({ width: 1280, height: 900 });
  await page.getByTestId('file-input').setInputFiles(join(videos, video));
  await page
    .getByRole('status')
    .filter({ hasText: 'moments from' })
    .waitFor({ state: 'attached', timeout: 600_000 });
  await idle(page);
  const project = await save(page);
  await page.close();
  if (known) await writeFile(known, JSON.stringify(project));
  return project;
}

/** Packs a picture again, or paints a screenshot smaller. Runs in the page. */
const repack = async ({ href, quality, width }) => {
  const image = new Image();
  image.src = href;
  await image.decode();
  const scale = width ? width / image.naturalWidth : 1;
  const canvas = Object.assign(document.createElement('canvas'), {
    width: Math.round(image.naturalWidth * scale),
    height: Math.round(image.naturalHeight * scale),
  });
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality);
};

async function make(film) {
  const { id, fields, look, leave } = film;
  const project = await read(film);
  const page = await openApp({ width: 1440, height: 1100 });
  const usable = project.film.frames.filter(
    ({ time }) => !leave.some(([from, to]) => time >= from && time <= to),
  );
  const count = Math.min(FRAMES, usable.length);
  const frames = Array.from({ length: count }, (_, i) => {
    return usable[Math.floor(((i + 0.5) * usable.length) / count)];
  });
  for (const frame of frames) {
    frame.picture = await page.evaluate(repack, { href: frame.picture, quality: QUALITY });
  }
  project.name = null;
  project.film.frames = frames;
  Object.assign(project.doc.fields, fields);

  await page.getByTestId('file-input').setInputFiles({
    name: `${id}.frameprint`,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await page.locator('.project-name', { hasText: fields.title }).waitFor();
  await idle(page);
  const tab = page.getByRole('tab', { name: 'Looks', exact: true });
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await page.locator('.look', { hasText: look }).first().click();
  await idle(page);
  const done = await save(page);
  const text = JSON.stringify(done);
  // Under this ending, because GitHub Pages packs JSON on its way but not what it does not know.
  await writeFile(new URL(`${id}.json`, target), text);

  // Nothing may lie over the poster: no message, no tooltip, and no look that is only being tried.
  await page.getByRole('button', { name: 'Dismiss' }).click();
  const stage = await page.locator('.stage-area').boundingBox();
  await page.mouse.move(stage.x + 6, stage.y + 6);
  await page.waitForTimeout(500);
  const shot = await page.getByTestId('poster').screenshot();
  const preview = await page.evaluate(repack, {
    ...{ href: `data:image/png;base64,${shot.toString('base64')}` },
    ...{ quality: 0.85, width: PREVIEW },
  });
  const bytes = Buffer.from(preview.split(',')[1], 'base64');
  await writeFile(new URL(`${id}.jpg`, target), bytes);
  await page.close();
  console.log(`${id}: ${frames.length} frames, ${text.length} bytes, preview ${bytes.length}`);
}

try {
  await mkdir(target, { recursive: true });
  if (kept) await mkdir(kept, { recursive: true });
  await Promise.all(FILMS.map(make));
} finally {
  await browser.close();
}
