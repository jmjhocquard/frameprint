import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import {
  allow,
  CELLS,
  cancel,
  chooseArtwork,
  chooseColor,
  engineOf,
  expect,
  expectImported,
  expectNear,
  expectReading,
  fixture,
  frameNumber,
  framesField,
  idle,
  importFile,
  importFilm,
  job,
  liveObjectUrls,
  marked,
  open,
  openBarcode,
  panel,
  playerOnly,
  projectName,
  REEL,
  type Rgb,
  readCells,
  save,
  setFrames,
  slowSeeks,
  test,
  titleField,
  trackObjectUrls,
} from './support.ts';

/** The decoders that WebKit has for H.264 on Linux land up to two frames away. VP9 is exact. */
const isLoose = (page: Page, file: string) => engineOf(page) === 'webkit' && file.endsWith('.mp4');
const bars = (page: Page) =>
  page.getByRole('switch', { name: 'Black bars are part of the picture' });

/** 24 midpoints over six seconds: four samples from each one-second color. */
function expectReel(page: Page, file: string, cells: { rgb: Rgb }[]) {
  expect(cells).toHaveLength(24);
  cells.forEach((cell, i) => {
    // The first and last of the four are within a frame of another color.
    if (isLoose(page, file) && i % 4 !== 1 && i % 4 !== 2) return;
    expectNear(cell.rgb, REEL[Math.floor(i / 4)] as Rgb);
  });
}

for (const file of ['six-colors.mp4', 'six-colors.webm', 'no-duration.webm']) {
  test(`samples ${file} in order, from real pixels`, async ({ page }) => {
    await trackObjectUrls(page);
    await openBarcode(page);
    await setFrames(page, 24);
    await importFilm(page, file);
    // Before the exports, whose own URLs live on for a while.
    await expect.poll(() => liveObjectUrls(page)).toBe(0);
    // A frame of one color reads the same in all three ways.
    for (const method of ['Average', 'Dominant', 'Vivid'] as const) {
      await chooseColor(page, method);
      expectReel(page, file, await readCells(page));
    }
  });
}

const NUMBERED = {
  // 120 frames at 24 per second, one keyframe, stored out of order in the MP4.
  'numbered.mp4': 120,
  'numbered.webm': 120,
  // Sixty frames of 1/24 s, then sixty of 1/12 s.
  'variable-rate.mp4': 120,
};
for (const [file, count] of Object.entries(NUMBERED)) {
  test(`reads every single frame of ${file}, in order`, async ({ page }) => {
    await trackObjectUrls(page);
    await openBarcode(page);
    await setFrames(page, 240);
    await importFilm(page, file);
    await expect.poll(() => liveObjectUrls(page)).toBe(0);
    const read = (await readCells(page)).map((cell) => frameNumber(cell.rgb));
    const wanted = Array.from({ length: count }, (_, i) => i);
    if (isLoose(page, file)) {
      expect(read).toHaveLength(count);
      const errors = read.map((frame, i) => Math.abs(frame - (wanted[i] as number)));
      expect(Math.max(...errors), `${read}`).toBeLessThanOrEqual(2);
    } else expect(read).toEqual(wanted);
  });
}

test('opens a trimmed clip again that begins in the middle of a frame', async ({ page }) => {
  await openBarcode(page);
  await setFrames(page, 240);
  await importFilm(page, 'trimmed.mp4');
  const read = (await readCells(page)).map((cell) => frameNumber(cell.rgb));
  // Cut at 1.02 s: frame 24 is on screen from the beginning.
  if (!isLoose(page, 'trimmed.mp4')) {
    expect(read).toEqual(Array.from({ length: 96 }, (_, i) => i + 24));
  }
  await expect(page.getByText('Saved in this browser')).toBeVisible();
  await page.reload();
  await idle(page);
  await expect(projectName(page)).toContainText('Trimmed');
  expect((await readCells(page)).map((cell) => frameNumber(cell.rgb))).toEqual(read);
});

test('reads the right frames of a film without a length or an index', async ({ page }) => {
  // As browsers record: 290 frames at 24 per second, in whole milliseconds, with four keyframes.
  // Firefox alone would answer most seeks with a later keyframe.
  const duration = 12.084;
  const frameAt = (time: number) => {
    const next = Math.floor(time * 24) + 1;
    return (Math.round((next * 1000) / 24) / 1000 <= time ? next : next - 1) % 125;
  };
  await openBarcode(page);
  await setFrames(page, 240);
  await importFilm(page, 'no-index.webm');
  const read = (await readCells(page)).map((cell) => frameNumber(cell.rgb));
  expect(read).toEqual(
    Array.from({ length: 240 }, (_, i) => frameAt(((i + 0.5) * duration) / 240)),
  );
});

test('reads the colors of a film that does not name its matrix', async ({ page }) => {
  await openBarcode(page);
  await importFilm(page, 'unnamed-colors.mp4');
  const cells = await readCells(page);
  expect(cells.length).toBeGreaterThan(0);
  for (const { rgb } of cells) expectNear(rgb, [255, 0, 0]);
});

test('shows nothing of earlier frames through a transparent video', async ({ page }) => {
  await openBarcode(page);
  await setFrames(page, 24);
  await importFilm(page, 'transparent.webm');
  const cells = await readCells(page);
  expect(cells).toHaveLength(24);
  // A third of the frame is lit, first in red and then in blue: 255 averages to 156 as light.
  cells.forEach(({ rgb }, i) => {
    expectNear(rgb, i < 12 ? [156, 0, 0] : [0, 0, 156]);
  });
});

test('reports a browser that draws nothing, and prints no black poster', async ({ page }) => {
  // WebKit does this, without an error, if the video is not part of the page.
  await playerOnly(page);
  await page.addInitScript(() => {
    const { drawImage } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: unknown[]) {
      if (!(args[0] instanceof HTMLVideoElement)) Reflect.apply(drawImage, this, args);
    };
  });
  await openBarcode(page);
  // In VP9: some H.264 decoders of WebKit miss the frame, which is refused before it is drawn.
  // The whole film is looked at first, because a transparent one may begin with nothing.
  await importFile(page, 'six-colors.webm');
  await expect(page.getByRole('alert')).toHaveText(/can't decode the picture/, { timeout: 20_000 });
  await expect(projectName(page)).toContainText('Low Light Ferry');
  await expect(page.locator('video')).toHaveCount(0);
});

const NO_FIRST_PICTURE = 'WebKit on Linux shows nothing before the first picture (see README).';

for (const delay of [0, 80]) {
  const opened = delay ? 'in a slow player' : 'directly';
  test(`reads all of a late-starting film ${opened}, and its first frame once`, async ({
    page,
  }) => {
    test.skip(engineOf(page) === 'webkit', NO_FIRST_PICTURE);
    if (delay) {
      // It answers the first seek long after the file has opened.
      test.slow();
      await playerOnly(page);
      await slowSeeks(page, delay);
    }
    await openBarcode(page);
    await setFrames(page, 240);
    await importFilm(page, 'late-start.mp4', 60_000);
    // Five seconds of picture. Chromium has them from 1.5 to 6.5 s but gives a length of 5 s.
    const read = (await readCells(page)).map((cell) => frameNumber(cell.rgb));
    expect(read).toEqual(Array.from({ length: 120 }, (_, i) => i));
    // The panel gave way to the frames of the new film.
    await panel(page, 'Film');
    await expect(page.getByRole('tabpanel', { name: 'Film' })).toContainText('0:05.0');
    // The times shown are those of the picture, as in Firefox.
    await marked(page).focus();
    await page.keyboard.press('End');
    await expect(marked(page)).toHaveAttribute('aria-valuetext', /^0:04\.9, /);
  });
}

test('starts with the picture where the sound comes first', async ({ page }) => {
  test.skip(engineOf(page) === 'webkit', NO_FIRST_PICTURE);
  await openBarcode(page);
  await setFrames(page, 72);
  await importFilm(page, 'late-picture.mp4');
  const read = (await readCells(page)).map((cell) => frameNumber(cell.rgb));
  expect(read.slice(0, 2)).not.toEqual([0, 0]);
  expect(read.at(0)).toBeLessThanOrEqual(4);
  expect(read.at(-1)).toBe(119);
});

test('leaves black bars out, and keeps them on request', async ({ page }) => {
  await openBarcode(page);
  await setFrames(page, 24);
  await expect(bars(page)).toHaveCount(0);
  await importFilm(page, 'letterboxed.mp4');
  await panel(page, 'Film');
  await expect(bars(page)).not.toBeChecked();
  const cropped = await readCells(page);
  expectReel(page, 'letterboxed.mp4', cropped);
  await bars(page).click();
  await expectImported(page, 'letterboxed.mp4');
  await expect(bars(page)).toBeChecked();
  // 76 of 108 lines are lit, averaged as light: 200 falls to about 171.
  expectNear((await readCells(page))[0]?.rgb as Rgb, [171, 23, 23]);
  await page.getByRole('button', { name: 'Undo keep black bars' }).click();
  await expect(bars(page)).not.toBeChecked();
  expect(await readCells(page)).toEqual(cropped);
});

test('keeps the bars of a film that fills the screen later on', async ({ page }) => {
  await openBarcode(page);
  await setFrames(page, 24);
  await importFilm(page, 'opens-up.mp4');
  await panel(page, 'Film');
  await expect(bars(page)).toHaveCount(0);
  const cells = await readCells(page);
  expect(cells).toHaveLength(24);
  expectNear(cells[0]?.rgb as Rgb, [171, 23, 23]);
  expectNear(cells[20]?.rgb as Rgb, [235, 235, 235]);
  expect(cells[23]?.rgb[0]).toBeLessThan(210);
});

test('samples the same file identically twice, and again at a new count', async ({ page }) => {
  await openBarcode(page);
  await setFrames(page, 24);
  await importFilm(page, 'six-colors.webm');
  const first = await save(page, 'SVG');
  await importFile(page, 'six-colors.webm');
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expectImported(page, 'six-colors.webm');
  const second = await save(page, 'SVG');
  expect(second.bytes.equals(first.bytes)).toBe(true);

  await setFrames(page, 36);
  const cells = await readCells(page);
  expect(cells).toHaveLength(36);
  cells.forEach((cell, i) => {
    expectNear(cell.rgb, REEL[Math.floor(i / 6)] as Rgb);
  });
});

test('shows progress and restores the previous poster when canceled', async ({ page }) => {
  await slowSeeks(page, 60);
  await trackObjectUrls(page);
  await openBarcode(page);
  const before = await save(page, 'SVG');
  await importFile(page, 'six-colors.webm');
  await expectReading(page, 'six-colors.webm');
  await expect(page.getByRole('progressbar', { name: 'Importing the film' })).toBeVisible();
  // A poster of half a film cannot be saved by accident, and the keyboard says why.
  const button = page.getByRole('button', { name: 'Export', exact: true });
  await expect(button).toBeDisabled();
  await expect(button).toHaveAccessibleDescription(/still being read/);
  await page.locator('.stage').focus();
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.getByText('The film is still being read.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await cancel(page).click();
  await expect(page.getByText('Import canceled. Your previous poster is back.')).toBeVisible();
  await expect(page.locator('.stage')).toBeFocused();
  await expect(projectName(page)).toContainText('Low Light Ferry');
  await idle(page);
  const after = await save(page, 'SVG');
  expect(after.name).toBe(before.name);
  expect(after.bytes.equals(before.bytes)).toBe(true);
  await expect.poll(() => liveObjectUrls(page), { timeout: 65_000 }).toBe(0);
});

test('a newer import replaces one that is still running', async ({ page }) => {
  await slowSeeks(page, 20);
  await openBarcode(page);
  await setFrames(page, 24);
  await importFile(page, 'reversed.webm');
  await expectReading(page, 'reversed.webm');
  await importFilm(page, 'six-colors.mp4');
  await expect(page.getByText('Import canceled')).toHaveCount(0);
  expectReel(page, 'six-colors.mp4', await readCells(page));
});

test('keeps a title typed during an import, and restores the old one on cancel', async ({
  page,
}) => {
  await slowSeeks(page, 30);
  await open(page);
  await panel(page, 'Words');
  await importFile(page, 'six-colors.webm');
  await expect(titleField(page)).toHaveValue('Six Colors');
  await cancel(page).click();
  await expect(titleField(page)).toHaveValue('Low Light Ferry');

  await importFile(page, 'six-colors.webm');
  await expect(titleField(page)).toHaveValue('Six Colors');
  await titleField(page).fill('Color Reel');
  await expectImported(page, 'six-colors.webm');
  await expect(titleField(page)).toHaveValue('Color Reel');
});

test('gives keyboard focus back when a job ends', async ({ page }) => {
  await slowSeeks(page, 15);
  await open(page);
  await importFilm(page, 'letterboxed.mp4');
  // The switch cannot be used during a job, so it could lose the focus.
  await panel(page, 'Film');
  await bars(page).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expectImported(page, 'letterboxed.mp4');
  await expect(bars(page)).toBeFocused();

  // The button of the job goes away with it.
  await page.keyboard.press('Space');
  await cancel(page).focus();
  await expectImported(page, 'letterboxed.mp4');
  await expect(page.locator('.stage')).toBeFocused();
});

test('takes another number of frames while a film is read', async ({ page }) => {
  await slowSeeks(page, 30);
  await openBarcode(page);
  await importFile(page, 'six-colors.webm');
  await expectReading(page, 'six-colors.webm');
  await panel(page, 'Film');
  await framesField(page).fill('24');
  for (let i = 0; i < 4; i++) await framesField(page).press('ArrowUp');
  await expect(framesField(page)).toHaveValue('28');
  await expect(job(page)).toBeVisible();
  await expectImported(page, 'six-colors.webm');
  await expect(page.locator(CELLS)).toHaveCount(28);
  await expect(framesField(page)).toBeFocused();
  await expect(projectName(page)).toContainText('Six Colors');
});

test('draws the poster from the first moments of an import', async ({ page }) => {
  await slowSeeks(page, 120);
  await open(page);
  await chooseArtwork(page, 'Strata');
  await importFile(page, 'six-colors.webm');
  await expect(job(page)).toContainText(/ [2-9] of \d+/);
  await expect(page.locator('.poster [data-layer="art"] path')).not.toHaveCount(0);
  await expect(page.getByRole('img', { name: /“Six Colors”/ })).toBeVisible();
});

test('gives up on a seek that never settles', async ({ page }) => {
  await playerOnly(page);
  await slowSeeks(page, Number.POSITIVE_INFINITY);
  await trackObjectUrls(page);
  await page.clock.install();
  await openBarcode(page);
  await importFile(page, 'six-colors.webm');
  await expect(page.getByText('Opening six-colors.webm')).toBeVisible();
  await expect(page.locator('video')).toHaveJSProperty('readyState', 4);
  await page.clock.fastForward(10_500);
  await expect(page.getByRole('alert')).toHaveText(
    'The video stopped responding. Try a shorter file.',
  );
  expect(await liveObjectUrls(page)).toBe(0);
  await expect(page.locator(CELLS)).toHaveCount(72);
});

const rejected: [string, { name: string; mimeType: string; buffer: Buffer } | string, RegExp][] = [
  ['an undecodable codec', 'unsupported-codec.mp4', /can't decode the picture/],
  [
    'bytes that are not a video',
    { name: 'fake.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a video at all') },
    /can't decode the picture/,
  ],
  [
    'an empty file',
    { name: 'empty.webm', mimeType: 'video/webm', buffer: Buffer.alloc(0) },
    /That file is empty/,
  ],
  [
    'another kind of file',
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
    /isn't a video/,
  ],
];
for (const [name, file, message] of rejected) {
  test(`explains ${name} and keeps the poster`, async ({ page, problems }) => {
    // Firefox itself logs a file it cannot decode, which is the point of these tests.
    allow(problems, /Media resource blob:\S+ could not/);
    await trackObjectUrls(page);
    await openBarcode(page);
    const before = await marked(page).getAttribute('aria-valuetext');
    if (typeof file === 'string') await importFile(page, file);
    else await page.getByTestId('file-input').setInputFiles(file);
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(projectName(page)).toContainText('Low Light Ferry');
    await expect(page.locator(CELLS)).toHaveCount(72);
    expect(await liveObjectUrls(page)).toBe(0);
    await expect(page.locator('video')).toHaveCount(0);
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(marked(page)).toHaveAttribute('aria-valuetext', before as string);
  });
}

test('accepts a video dropped anywhere on the page', async ({ page }) => {
  await open(page);
  const data = (await readFile(fixture('six-colors.webm'))).toString('base64');
  const transfer = await page.evaluateHandle((encoded) => {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([bytes], 'dropped.webm', { type: 'video/webm' }));
    return dataTransfer;
  }, data);
  const note = page.getByText('Drop a video, a project, presets or a font');
  await page.dispatchEvent('.timeline', 'dragover', { dataTransfer: transfer });
  await expect(note).toBeVisible();
  await page.dispatchEvent('.timeline', 'drop', { dataTransfer: transfer });
  await expectImported(page, 'dropped.webm');
  await expect(note).toBeHidden();
});
