import type { Page } from '@playwright/test';
import {
  allow,
  CELLS,
  chooseColor,
  engineOf,
  expect,
  expectIdle,
  expectImported,
  expectNear,
  exportFile,
  fixture,
  frameNumber,
  importFile,
  liveObjectUrls,
  open,
  openBarcode,
  playerOnly,
  REEL,
  type Rgb,
  setDemoSamples,
  setSamples,
  slowSeeks,
  svgCells,
  test,
  trackObjectUrls,
} from './support.ts';

const strip = 'Marked frame';

/** The decoders that WebKit has for H.264 on Linux land up to two frames away. VP9 is exact. */
const isLoose = (page: Page, file: string) => engineOf(page) === 'webkit' && file.endsWith('.mp4');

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
    await setDemoSamples(page, 24);
    await importFile(page, file);
    await expectImported(page, file);
    // Before the exports, whose own URLs live on for ten seconds.
    await expect.poll(() => liveObjectUrls(page)).toBe(0);
    // A frame of one color reads the same in all three ways.
    for (const method of ['Average', 'Dominant', 'Vivid'] as const) {
      await chooseColor(page, method);
      const { bytes } = await exportFile(page, 'SVG');
      expectReel(page, file, svgCells(bytes.toString()));
      expect(bytes.toString()).not.toContain('Synthetic');
    }
  });
}

/** Where the last frame ends, which is not always what the header of the file says. */
const LENGTHS: Record<string, number> = {
  // The header says 7.375 s, before the last frame is over.
  'variable-rate.mp4': 7.4583,
  // 290 frames at 24 per second, in whole milliseconds.
  'no-index.webm': 12.084,
};
const NUMBERED = {
  // 120 frames at 24 per second, one keyframe, stored out of order in the MP4.
  'numbered.mp4': (time: number) => Math.floor(time * 24),
  'numbered.webm': (time: number) => Math.floor(time * 24),
  // Sixty frames of 1/24 s, then sixty of 1/12 s.
  'variable-rate.mp4': (time: number) =>
    time < 2.5 ? Math.floor(time * 24) : Math.floor(time * 12 + 30),
  // As browsers record: no length, and no index of its four keyframes. Firefox alone would
  // answer most seeks with a later keyframe. Times are whole milliseconds.
  'no-index.webm': (time: number) => {
    const next = Math.floor(time * 24) + 1;
    return (Math.round((next * 1000) / 24) / 1000 <= time ? next : next - 1) % 125;
  },
};
for (const [file, frameAt] of Object.entries(NUMBERED)) {
  test(`reads exactly the right frames of ${file}`, async ({ page }) => {
    await trackObjectUrls(page);
    const duration = LENGTHS[file] ?? 5;
    await openBarcode(page);
    await importFile(page, file);
    await expectImported(page, file);
    // Before the export, whose own URL lives on for ten seconds.
    await expect.poll(() => liveObjectUrls(page)).toBe(0);
    const cells = svgCells((await exportFile(page, 'SVG')).bytes.toString());
    const read = cells.map((cell) => frameNumber(cell.rgb));
    const wanted = Array.from({ length: 72 }, (_, i) => frameAt(((i + 0.5) * duration) / 72));
    if (isLoose(page, file)) {
      expect(read).toHaveLength(72);
      const errors = read.map((frame, i) => Math.abs(frame - (wanted[i] as number)));
      expect(Math.max(...errors), `${read}`).toBeLessThanOrEqual(2);
    } else expect(read).toEqual(wanted);
  });
}

test('reads the colors of a film that does not name its matrix', async ({ page }) => {
  await openBarcode(page);
  await setDemoSamples(page, 24);
  await importFile(page, 'unnamed-colors.mp4');
  await expectImported(page, 'unnamed-colors.mp4');
  const cells = svgCells((await exportFile(page, 'SVG')).bytes.toString());
  expect(cells.length).toBeGreaterThan(0);
  for (const { rgb } of cells) expectNear(rgb, [255, 0, 0]);
});

test('shows nothing of earlier frames through a transparent video', async ({ page }) => {
  await openBarcode(page);
  await setDemoSamples(page, 24);
  await importFile(page, 'transparent.webm');
  await expectImported(page, 'transparent.webm');
  const cells = svgCells((await exportFile(page, 'SVG')).bytes.toString());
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
  await importFile(page, 'six-colors.mp4');
  await expectIdle(page);
  await expect(page.getByRole('alert')).toHaveText(/can't decode the picture/);
  await expect(page.locator('.source-name')).toHaveText('Synthetic demo');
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
      await playerOnly(page);
      await slowSeeks(page, delay);
    }
    await openBarcode(page);
    await importFile(page, 'late-start.mp4');
    await expectImported(page, 'late-start.mp4');
    const cells = svgCells((await exportFile(page, 'SVG')).bytes.toString());
    // Five seconds of picture. Chromium has them from 1.5 to 6.5 s but gives a length of 5 s,
    // so this test once expected it to miss the last 1.5 s.
    expect(cells.map((cell) => frameNumber(cell.rgb))).toEqual(
      Array.from({ length: 72 }, (_, i) => Math.floor(((i + 0.5) * 5 * 24) / 72)),
    );
    await expect(page.locator('.poster')).toContainText('one every 0.070 s');
    await expect(page.locator('.poster')).toContainText('Running time 0:05.0');
    // The times shown are those of the picture, as in Firefox.
    await page.getByLabel(strip).focus();
    await page.keyboard.press('End');
    await expect(page.getByLabel(strip)).toHaveAttribute('aria-valuetext', /, 0:04\.9, /);
  });
}

test('starts with the picture where the sound comes first', async ({ page }) => {
  test.skip(engineOf(page) === 'webkit', NO_FIRST_PICTURE);
  await openBarcode(page);
  await importFile(page, 'late-picture.mp4');
  await expectImported(page, 'late-picture.mp4');
  const cells = svgCells((await exportFile(page, 'SVG')).bytes.toString());
  const read = cells.map((cell) => frameNumber(cell.rgb));
  expect(read.slice(0, 2)).not.toEqual([0, 0]);
  expect(read.at(0)).toBeLessThanOrEqual(4);
  expect(read.at(-1)).toBe(119);
});

test('leaves black bars out, and keeps them on request', async ({ page }) => {
  await openBarcode(page);
  await setDemoSamples(page, 24);
  const crop = page.getByRole('switch', { name: 'Crop black bars' });
  await expect(crop).toBeHidden();
  await importFile(page, 'letterboxed.mp4');
  await expectImported(page, 'letterboxed.mp4');
  await expect(crop).toBeChecked();
  const read = async () => svgCells((await exportFile(page, 'SVG')).bytes.toString());
  const cropped = await read();
  expectReel(page, 'letterboxed.mp4', cropped);
  await crop.click();
  await expectIdle(page);
  await expect(crop).not.toBeChecked();
  // 76 of 108 lines are lit, averaged as light: 200 falls to about 171.
  expectNear((await read())[0]?.rgb as Rgb, [171, 23, 23]);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(crop).toBeChecked();
  expect(await read()).toEqual(cropped);
});

test('keeps the bars of a film that fills the screen later on', async ({ page }) => {
  await openBarcode(page);
  await setDemoSamples(page, 24);
  await importFile(page, 'opens-up.mp4');
  await expectImported(page, 'opens-up.mp4');
  await expect(page.getByRole('switch', { name: 'Crop black bars' })).toBeHidden();
  const cells = svgCells((await exportFile(page, 'SVG')).bytes.toString());
  expect(cells).toHaveLength(24);
  expectNear(cells[0]?.rgb as Rgb, [171, 23, 23]);
  expectNear(cells[20]?.rgb as Rgb, [235, 235, 235]);
  expect(cells[23]?.rgb[0]).toBeLessThan(210);
});

test('samples the same file identically twice, and again at a new count', async ({ page }) => {
  await openBarcode(page);
  await setDemoSamples(page, 24);
  await importFile(page, 'six-colors.webm');
  await expectImported(page, 'six-colors.webm');
  const first = await exportFile(page, 'SVG');
  await importFile(page, 'six-colors.webm');
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expectIdle(page);
  const second = await exportFile(page, 'SVG');
  expect(second.bytes.equals(first.bytes)).toBe(true);

  await page.getByRole('slider', { name: 'Samples' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(CELLS)).toHaveCount(36);
  await expect(page.getByLabel(strip)).toBeEnabled();
  const cells = svgCells((await exportFile(page, 'SVG')).bytes.toString());
  cells.forEach((cell, i) => {
    expectNear(cell.rgb, REEL[Math.floor(i / 6)] as (typeof REEL)[number]);
  });
});

test('shows progress and restores the previous poster when canceled', async ({ page }) => {
  await slowSeeks(page, 60);
  await trackObjectUrls(page);
  await openBarcode(page);
  const before = await exportFile(page, 'SVG');
  await importFile(page, 'six-colors.webm');
  await expect(page.getByText(/^Sampling [1-9]\d* of 72$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(
    page.getByText('Sampling canceled. Your previous poster is unchanged.'),
  ).toBeVisible();
  await expect(page.getByLabel(strip)).toBeFocused();
  await expect(page.locator('.source-name')).toHaveText('Synthetic demo');
  const after = await exportFile(page, 'SVG');
  expect(after.name).toBe(before.name);
  expect(after.bytes.equals(before.bytes)).toBe(true);
  await expect.poll(() => liveObjectUrls(page), { timeout: 15_000 }).toBe(0);
});

test('a newer import replaces one that is still running', async ({ page }) => {
  await slowSeeks(page, 40);
  await openBarcode(page);
  await setDemoSamples(page, 24);
  await importFile(page, 'reversed.webm');
  await expect(page.getByText(/^Sampling [1-9]/)).toBeVisible();
  await importFile(page, 'six-colors.mp4');
  await expectImported(page, 'six-colors.mp4');
  await expect(page.getByText('Sampling canceled')).toBeHidden();
  expectReel(page, 'six-colors.mp4', svgCells((await exportFile(page, 'SVG')).bytes.toString()));
});

test('keeps a title typed during an import, and restores the old one on cancel', async ({
  page,
}) => {
  await slowSeeks(page, 60);
  await openBarcode(page);
  await setDemoSamples(page, 24);
  const title = page.getByRole('textbox', { name: 'Title' });
  await importFile(page, 'six-colors.webm');
  await expect(title).toHaveValue('Six Colors');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(title).toHaveValue('Low Light Ferry');

  await importFile(page, 'six-colors.webm');
  await expect(title).toHaveValue('Six Colors');
  await title.fill('Color Reel');
  await expectImported(page, 'six-colors.webm');
  await expect(title).toHaveValue('Color Reel');
  await expect(page.getByText('Sampled 24 frames from six-colors.webm')).toHaveAttribute(
    'role',
    'status',
  );
});

test('gives keyboard focus back when a job ends', async ({ page }) => {
  await slowSeeks(page, 30);
  await openBarcode(page);
  await setDemoSamples(page, 24);
  await importFile(page, 'letterboxed.mp4');
  await expectImported(page, 'letterboxed.mp4');
  // The switch cannot be used during a job, so it loses the focus for a while.
  const crop = page.getByRole('switch', { name: 'Crop black bars' });
  await crop.focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expectIdle(page);
  await expect(crop).toBeFocused();

  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Cancel' }).focus();
  await expectIdle(page);
  await expect(page.getByLabel(strip)).toBeFocused();
});

test('adds up key presses on the sample slider, also while it samples', async ({ page }) => {
  await slowSeeks(page, 40);
  await openBarcode(page);
  await importFile(page, 'six-colors.webm');
  await expectImported(page, 'six-colors.webm');
  const samples = page.getByRole('slider', { name: 'Samples' });
  await samples.focus();
  for (let i = 0; i < 4; i++) await samples.press('ArrowRight', { delay: 60 });
  await expect(samples).toHaveValue('120');
  await expect(page.getByText(/^Sampling [1-9]\d* of 120$/)).toBeVisible();
  await expect(samples).toBeFocused();
  // Another count replaces the job, and the count the film already has ends it.
  await samples.press('Home');
  await expect(page.getByText(/^Sampling [1-9]\d* of 24$/)).toBeVisible();
  for (let i = 0; i < 4; i++) await samples.press('ArrowRight');
  await expectIdle(page);
  await expect(samples).toHaveValue('72');
  await expect(samples).toBeFocused();
  await expect(page.locator(CELLS)).toHaveCount(72);
});

test('keeps the new file when the sample count changes during its import', async ({ page }) => {
  await slowSeeks(page, 40);
  await openBarcode(page);
  await importFile(page, 'six-colors.webm');
  await expect(page.getByText(/^Sampling [1-9]/)).toBeVisible();
  await setSamples(page, 24);
  await expect(page.getByText(/^Sampling \d+ of 24$/)).toBeVisible();
  await expectImported(page, 'six-colors.webm');
  await expect(page.locator(CELLS)).toHaveCount(24);
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Six Colors');
});

test('draws Strata from the first samples of an import', async ({ page }) => {
  await slowSeeks(page, 120);
  await open(page);
  await importFile(page, 'six-colors.webm');
  await expect(page.getByText(/^Sampling [2-6] of 72$/)).toBeVisible();
  await expect(page.locator('.poster .art path')).not.toHaveCount(0);
});

test('gives up on a seek that never settles', async ({ page }) => {
  await playerOnly(page);
  await slowSeeks(page, Number.POSITIVE_INFINITY);
  await trackObjectUrls(page);
  await page.clock.install();
  await openBarcode(page);
  await importFile(page, 'six-colors.webm');
  await expect(page.getByText('Opening…')).toBeVisible();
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
    if (typeof file === 'string') await importFile(page, file);
    else await page.getByTestId('file-input').setInputFiles(file);
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(page.locator('.source-name')).toHaveText('Synthetic demo');
    await expect(page.locator(CELLS)).toHaveCount(72);
    expect(await liveObjectUrls(page)).toBe(0);
    await expect(page.locator('video')).toHaveCount(0);
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByText('Sample 37 of 72')).toBeVisible();
  });
}

test('accepts a video dropped anywhere on the page', async ({ page }) => {
  await openBarcode(page);
  const { readFile } = await import('node:fs/promises');
  const data = (await readFile(fixture('six-colors.webm'))).toString('base64');
  const transfer = await page.evaluateHandle((encoded) => {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([bytes], 'dropped.webm', { type: 'video/webm' }));
    return dataTransfer;
  }, data);
  await page.dispatchEvent('.inspector', 'dragover', { dataTransfer: transfer });
  await expect(page.getByText('Drop a video to sample it. It stays on this device.')).toBeVisible();
  await page.dispatchEvent('.inspector', 'drop', { dataTransfer: transfer });
  await expectImported(page, 'dropped.webm');
  await expect(page.getByText('Drop a video')).toBeHidden();
});
