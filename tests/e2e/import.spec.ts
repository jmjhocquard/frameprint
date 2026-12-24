import {
  expect,
  expectImported,
  expectNear,
  exportFile,
  fixture,
  importFile,
  liveObjectUrls,
  open,
  REEL,
  setSamples,
  slowSeeks,
  svgCells,
  test,
  trackObjectUrls,
} from './support.ts';

const strip = 'Marked frame';

for (const file of ['six-colors.mp4', 'six-colors.webm', 'no-duration.webm']) {
  test(`samples ${file} in order, from real pixels`, async ({ page }) => {
    await trackObjectUrls(page);
    await open(page);
    await setSamples(page, 24);
    await importFile(page, file);
    await expectImported(page, file);
    for (const method of ['Average', 'Dominant']) {
      await page.getByRole('radio', { name: method }).click();
      const { bytes } = await exportFile(page, 'SVG');
      const cells = svgCells(bytes.toString());
      expect(cells).toHaveLength(24);
      // 24 midpoints over six seconds: four samples from each one-second color.
      cells.forEach((cell, i) => {
        expectNear(cell.rgb, REEL[Math.floor(i / 4)] as (typeof REEL)[number]);
      });
      expect(bytes.toString()).not.toContain('Synthetic');
    }
    await expect.poll(() => liveObjectUrls(page), { timeout: 15_000 }).toBe(0);
  });
}

test('samples the same file identically twice, and again at a new count', async ({ page }) => {
  await open(page);
  await setSamples(page, 24);
  await importFile(page, 'six-colors.webm');
  await expectImported(page, 'six-colors.webm');
  const first = await exportFile(page, 'SVG');
  await importFile(page, 'six-colors.webm');
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expect(page.getByRole('progressbar')).toBeHidden();
  const second = await exportFile(page, 'SVG');
  expect(second.bytes.equals(first.bytes)).toBe(true);

  await page.getByRole('slider', { name: 'Samples' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.cells rect')).toHaveCount(36);
  await expect(page.getByLabel(strip)).toBeEnabled();
  const cells = svgCells((await exportFile(page, 'SVG')).bytes.toString());
  cells.forEach((cell, i) => {
    expectNear(cell.rgb, REEL[Math.floor(i / 6)] as (typeof REEL)[number]);
  });
});

test('shows progress and restores the previous poster when canceled', async ({ page }) => {
  await slowSeeks(page, 60);
  await trackObjectUrls(page);
  await open(page);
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
  await open(page);
  await setSamples(page, 24);
  await importFile(page, 'reversed.webm');
  await expect(page.getByText(/^Sampling [1-9]/)).toBeVisible();
  await importFile(page, 'six-colors.mp4');
  await expectImported(page, 'six-colors.mp4');
  await expect(page.getByText('Sampling canceled')).toBeHidden();
  const cells = svgCells((await exportFile(page, 'SVG')).bytes.toString());
  expect(cells).toHaveLength(24);
  cells.forEach((cell, i) => {
    expectNear(cell.rgb, REEL[Math.floor(i / 4)] as (typeof REEL)[number]);
  });
});

test('keeps a title typed during an import, and restores the old one on cancel', async ({
  page,
}) => {
  await slowSeeks(page, 60);
  await open(page);
  await setSamples(page, 24);
  const title = page.getByRole('textbox', { name: 'Title' });
  await importFile(page, 'six-colors.webm');
  await expect(title).toHaveValue('six-colors');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(title).toHaveValue('Low Light Ferry');

  await importFile(page, 'six-colors.webm');
  await expect(title).toHaveValue('six-colors');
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
  await open(page);
  await setSamples(page, 24);
  await importFile(page, 'six-colors.webm');
  await expectImported(page, 'six-colors.webm');
  const samples = page.getByRole('slider', { name: 'Samples' });
  await samples.focus();
  await page.keyboard.press('ArrowRight');
  await expect(samples).toBeDisabled();
  await expect(samples).toBeEnabled();
  await expect(samples).toBeFocused();

  await page.keyboard.press('ArrowLeft');
  await page.getByRole('button', { name: 'Cancel' }).focus();
  await expect(page.getByRole('progressbar')).toBeHidden();
  await expect(page.getByLabel(strip)).toBeFocused();
});

test('gives up on a seek that never settles', async ({ page }) => {
  await slowSeeks(page, Number.POSITIVE_INFINITY);
  await trackObjectUrls(page);
  await page.clock.install();
  await open(page);
  await importFile(page, 'six-colors.webm');
  await expect(page.getByText('Sampling 0 of 72')).toBeVisible();
  await page.clock.fastForward(10_500);
  await expect(page.getByRole('alert')).toHaveText(
    'The video stopped responding at 0:00.0. Try fewer samples or a shorter file.',
  );
  expect(await liveObjectUrls(page)).toBe(0);
  await expect(page.locator('.cells rect')).toHaveCount(72);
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
    await trackObjectUrls(page);
    await open(page);
    await page
      .getByTestId('file-input')
      .setInputFiles(typeof file === 'string' ? fixture(file) : file);
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(page.locator('.source-name')).toHaveText('Synthetic demo');
    // Firefox itself logs a file it cannot decode, which is the point of these tests.
    const logged = problems.findIndex((text) => /Media resource blob:\S+ could not/.test(text));
    if (logged >= 0) problems.splice(logged, 1);
    await expect(page.locator('.cells rect')).toHaveCount(72);
    expect(await liveObjectUrls(page)).toBe(0);
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByText('Sample 37 of 72')).toBeVisible();
  });
}

test('accepts a video dropped anywhere on the page', async ({ page }) => {
  await open(page);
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
