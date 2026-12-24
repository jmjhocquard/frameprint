import { copyFile, writeFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import {
  allow,
  CELLS,
  chooseLayout,
  expect,
  expectIdle,
  expectImported,
  exportFile,
  fixture,
  importFile,
  open,
  openBarcode,
  openPanel,
  setDemoSamples,
  setSamples,
  slowOpening,
  slowSeeks,
  test,
} from './support.ts';

// What must not be lost or left behind when something goes wrong, or when two things overlap.

const strip = (page: Page) => page.getByLabel('Marked frame');
const samples = (page: Page) => page.getByRole('slider', { name: 'Samples' });
const titleField = (page: Page) => page.getByRole('textbox', { name: 'Title' });
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' });
const progress = (page: Page) => page.getByRole('progressbar');

/** Fails every request but those for the page itself and the files its HTML names. */
async function serveOnlyThePage(page: Page, baseURL: string) {
  const html = await (await page.request.get(baseURL)).text();
  await page.route(/\.js(\?|$)/, (route) =>
    html.includes(new URL(route.request().url()).pathname) ? route.continue() : route.abort(),
  );
}

test('needs no further script, on a phone or when the window narrows', async ({
  page,
  baseURL,
}) => {
  await serveOnlyThePage(page, baseURL as string);
  await page.setViewportSize({ width: 390, height: 664 });
  await open(page);
  expect((await exportFile(page, 'SVG')).name).toBe('low-light-ferry-3x4.svg');

  await page.setViewportSize({ width: 1440, height: 900 });
  await titleField(page).fill('Typed Before');
  await page.setViewportSize({ width: 590, height: 900 });
  await expect(page.locator('.poster')).toContainText('Typed Before');
  expect((await exportFile(page, 'SVG')).name).toBe('typed-before-3x4.svg');
});

test('works on after the server is gone', async ({ page }) => {
  await open(page);
  await page.route(/^http/, (route) => route.abort());
  await importFile(page, 'six-colors.webm');
  await expectImported(page, 'six-colors.webm');
  for (const layout of ['Pictures', 'Rings'] as const) await chooseLayout(page, layout);
  await page.setViewportSize({ width: 590, height: 900 });
  expect((await exportFile(page, 'SVG')).bytes.toString()).toContain('@font-face');
  await exportFile(page, 'PNG');
});

test('keeps a title typed during an import when the count changes', async ({ page }) => {
  await slowSeeks(page, 40);
  await openBarcode(page);
  await importFile(page, 'six-colors.webm');
  await expect(titleField(page)).toHaveValue('Six Colors');
  await titleField(page).fill('My Own Title');
  await setSamples(page, 24);
  await expect(page.getByText(/^Sampling [1-9]\d* of 24$/)).toBeVisible();
  await expect(titleField(page)).toHaveValue('My Own Title');
  await page.getByRole('button', { name: 'Cancel' }).click();
  // The poster on screen is the demo again, with the title it had.
  await expect(titleField(page)).toHaveValue('Low Light Ferry');

  await importFile(page, 'six-colors.webm');
  await expect(titleField(page)).toHaveValue('Six Colors');
  await titleField(page).fill('My Own Title');
  await setSamples(page, 36);
  await expectImported(page, 'six-colors.webm');
  await expect(page.locator(CELLS)).toHaveCount(36);
  await expect(titleField(page)).toHaveValue('My Own Title');
});

test('keeps a title typed while a file is still opening', async ({ page }) => {
  await slowOpening(page, 1500);
  await slowSeeks(page, 40);
  await openBarcode(page);
  await setDemoSamples(page, 24);
  await importFile(page, 'six-colors.webm');
  await expect(page.getByText('Opening…')).toBeVisible();
  await titleField(page).fill('Early Bird');
  await expect(page.getByText(/^Sampling \d+ of 24$/)).toBeVisible();
  await expect(titleField(page)).toHaveValue('Early Bird');
  await expectImported(page, 'six-colors.webm');
  await expect(titleField(page)).toHaveValue('Early Bird');
});

test('reports an export even if an import failed before it', async ({ page, problems }) => {
  allow(problems, /Media resource blob:\S+ could not/);
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.toBlob = (callback) => callback(null);
  });
  await open(page);
  await importFile(page, 'unsupported-codec.mp4');
  await expect(page.getByRole('alert')).toHaveText(/can't decode the picture/);
  await exportFile(page, 'SVG');
  await expect(page.getByText('Exported low-light-ferry-4x3.svg')).toBeVisible();
  await expect(page.getByRole('alert')).toBeEmpty();

  await importFile(page, 'unsupported-codec.mp4');
  await expect(page.getByRole('alert')).toHaveText(/can't decode the picture/);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.locator('[data-format=png]').click();
  await expect(page.getByRole('alert')).toHaveText("The PNG couldn't be created. Try SVG.");
});

test('undoes a custom paper from the color field itself', async ({ page }) => {
  await open(page);
  const paper = page.locator('.poster .paper');
  const custom = page.getByLabel('Custom paper color');
  await custom.fill('#aa3344');
  await expect(paper).toHaveAttribute('fill', '#aa3344');
  await custom.focus();
  await page.keyboard.press('Control+z');
  await expect(paper).toHaveAttribute('fill', '#f4f3ee');
  await page.getByRole('radio', { name: 'Charcoal' }).click();
  await page.keyboard.press('Control+z');
  await expect(paper).toHaveAttribute('fill', '#f4f3ee');
});

test('never drops the keyboard focus with the button that had it', async ({ page, problems }) => {
  allow(problems, /Media resource blob:\S+ could not/);
  await page.clock.install();
  await openBarcode(page);
  await importFile(page, 'six-colors.webm');
  await expectImported(page, 'six-colors.webm');
  await page.getByRole('button', { name: 'Close video' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.source-name')).toHaveText('Synthetic demo');
  await expect(strip(page)).toBeFocused();

  // Good news stays for as long as its button has the focus, and leaves after that.
  await exportFile(page, 'SVG');
  const done = page.getByText('Exported low-light-ferry-4x3.svg');
  await expect(done).toBeVisible();
  const dismiss = page.getByRole('button', { name: 'Dismiss' });
  await dismiss.focus();
  await page.clock.runFor(8000);
  await expect(dismiss).toBeFocused();
  await strip(page).focus();
  await page.clock.runFor(8000);
  await expect(done).toBeHidden();

  // With the tools out of the way, the strip is not there to take it.
  await importFile(page, 'unsupported-codec.mp4');
  await expect(page.getByRole('alert')).toHaveText(/can't decode the picture/);
  await page.keyboard.press('Control+.');
  await dismiss.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Show the tools' })).toBeFocused();
});

test('leaves the poster-only view at the first Escape', async ({ page }) => {
  await open(page);
  await page.getByRole('radio', { name: 'White' }).focus();
  await page.keyboard.press('Control+.');
  // The focus opens the tooltip of the button, which listens for Escape too.
  await expect(page.locator('.tooltip')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.inspector')).toBeVisible();
});

test('leaves the title and the step buttons free of messages on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await slowSeeks(page, 60);
  await open(page);
  await importFile(page, 'six-colors.webm');
  await page.getByRole('button', { name: 'Cancel' }).click();
  const message = page.locator('.message');
  await expect(message).toContainText('Sampling canceled');
  for (const name of ['Previous sample', 'Next sample']) {
    await page.getByRole('button', { name }).click({ trial: true, timeout: 2000 });
  }
  const [poster, box] = [await page.locator('.poster').boundingBox(), await message.boundingBox()];
  expect(box?.y).toBeGreaterThanOrEqual((poster?.y ?? 0) + (poster?.height ?? 0));
});

test('leaves the page keys to a page that scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await open(page);
  const text = await strip(page).getAttribute('aria-valuetext');
  await page.keyboard.press('PageDown');
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(50);
  await page.keyboard.press('End');
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight - scrollY))
    .toBeLessThan(2);
  await expect(strip(page)).toHaveAttribute('aria-valuetext', text as string);
});

test('keeps a change of the black bars when the count goes there and back', async ({ page }) => {
  await slowSeeks(page, 40);
  await openBarcode(page);
  await setDemoSamples(page, 24);
  await importFile(page, 'letterboxed.mp4');
  await expectImported(page, 'letterboxed.mp4');
  const crop = page.getByRole('switch', { name: 'Crop black bars' });
  await crop.click();
  await expect(progress(page)).toBeVisible();
  await setSamples(page, 36);
  await expect(page.getByText(/^Sampling \d+ of 36$/)).toBeVisible();
  await setSamples(page, 24);
  await expectIdle(page);
  await expect(crop).not.toBeChecked();
});

test('closing a video that is still opening leaves nothing to undo', async ({ page }) => {
  // Only on phones are Cancel and "Close video" there at the same time.
  await page.setViewportSize({ width: 390, height: 844 });
  await slowSeeks(page, 60);
  await open(page);
  await importFile(page, 'six-colors.webm');
  await expect(page.getByText(/^Sampling [1-9]/)).toBeVisible();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Close video' }).click();
  await expect(page.locator('.source-name')).toHaveText('Synthetic demo');
  await expectIdle(page);
  await expect(page.locator('.poster')).toContainText(/Low Light\s*Ferry/);
  await expect(undo(page)).toBeDisabled();
});

test('undo drops a sample count that is still waiting for more keys', async ({ page }) => {
  await openBarcode(page);
  await samples(page).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+z');
  await expect(samples(page)).toHaveValue('72');
  await page.waitForTimeout(900);
  await expect(page.locator(CELLS)).toHaveCount(72);
  // Nothing else was undone with it, and the next one goes on from there.
  await expect(page.getByRole('radio', { name: 'Barcode' })).toBeChecked();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('radio', { name: 'Strata' })).toBeChecked();
});

test('keeps a waiting sample count when the layout of the page changes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openBarcode(page);
  await openPanel(page, 'Format');
  await samples(page).focus();
  await page.keyboard.press('ArrowRight');
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator(CELLS)).toHaveCount(84);
});

test('picks samples only with a drag that began on them', async ({ page }) => {
  await openBarcode(page);
  const poster = await page.locator('.poster').boundingBox();
  const field = await titleField(page).boundingBox();
  const film = await page.locator('.film').boundingBox();
  if (!poster || !field || !film) throw new Error('Nothing to drag');
  const before = await strip(page).getAttribute('aria-valuetext');
  await page.mouse.move(field.x + 60, field.y + field.height / 2);
  await page.mouse.down();
  await page.mouse.move(poster.x + 40, poster.y + 60, { steps: 6 });
  await page.mouse.move(film.x + film.width / 2, film.y + 40, { steps: 6 });
  await page.mouse.up();
  await page.mouse.move(field.x + 60, field.y + field.height / 2);
  await expect(strip(page)).toHaveAttribute('aria-valuetext', before as string);
  // One that did begin there still picks what it crosses.
  await page.mouse.move(poster.x + 40, poster.y + 60);
  await page.mouse.down();
  await page.mouse.move(poster.x + poster.width - 5, poster.y + 60, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByText('Sample 72 of 72', { exact: true })).toBeVisible();
});

test('stays at full size when the pixel ratio of the screen changes @chromium', async ({
  page,
}) => {
  const client = await page.context().newCDPSession(page);
  // Zooming changes both: a window of 2000 device pixels has fewer or more CSS pixels.
  const ratio = (deviceScaleFactor: number) =>
    client.send('Emulation.setDeviceMetricsOverride', {
      ...{ width: 2000 / deviceScaleFactor, height: 1200 / deviceScaleFactor },
      ...{ mobile: false, deviceScaleFactor },
    });
  await ratio(2);
  await open(page);
  await page.getByRole('button', { name: 'Show only the poster' }).click();
  await page.getByRole('button', { name: 'Show at full size' }).click();
  const pixels = () =>
    page
      .locator('.poster')
      .evaluate((e) => Math.round(e.getBoundingClientRect().width * devicePixelRatio));
  await expect.poll(pixels).toBe(3000);
  await ratio(1.25);
  await expect.poll(pixels).toBe(3000);
});

test('says that a file has changed when it is needed again', async ({
  page,
  problems,
}, testInfo) => {
  // Each browser logs that it could not read the file, in its own words.
  allow(
    problems,
    /Media resource blob:\S+ could not|ERR_UPLOAD_FILE_CHANGED|ERR_FILE_NOT_FOUND|^Failed to load resource/,
  );
  const path = testInfo.outputPath('moving.webm');
  await copyFile(fixture('six-colors.webm'), path);
  await openBarcode(page);
  await setDemoSamples(page, 24);
  await page.getByTestId('file-input').setInputFiles(path);
  await expectImported(page, 'moving.webm');
  await writeFile(path, 'something else');
  await setSamples(page, 36);
  await expect(page.getByRole('alert')).toHaveText(
    "This file can't be read. It may have changed or moved. Import it again.",
  );
  await expect(page.locator(CELLS)).toHaveCount(24);
});

test('stays responsive while it draws the demo at another count', async ({ page }) => {
  await openBarcode(page);
  await samples(page).focus();
  // Counts how often other work got its turn before the new poster was there.
  await page.evaluate(() => {
    const state = Object.assign(window, { turns: 0 });
    const cells = () => document.querySelectorAll('.poster .art rect:not(.paper)').length;
    const { port1, port2 } = new MessageChannel();
    let last = performance.now();
    port1.onmessage = () => {
      // Turns closer together than a frame are one.
      if (performance.now() - last > 8) {
        state.turns += 1;
        last = performance.now();
      }
      if (cells() !== 120) port2.postMessage(null);
    };
    port2.postMessage(null);
  });
  const turns = () => page.evaluate(() => (window as unknown as { turns: number }).turns);
  await page.keyboard.press('End');
  const before = await turns();
  await samples(page).blur();
  await expect(page.locator(CELLS)).toHaveCount(120);
  expect((await turns()) - before).toBeGreaterThan(10);
  await expect(page.locator('.poster')).toContainText('Synthetic demo');
  await expect(titleField(page)).toHaveValue('Low Light Ferry');
});

test('keeps the miniatures while a paper color is dragged', async ({ page }) => {
  await open(page);
  const custom = page.getByLabel('Custom paper color');
  await custom.fill('#336699');
  await page.locator('.layouts').evaluate((element) => {
    const state = Object.assign(window, { rebuilt: 0 });
    new MutationObserver((all) => {
      state.rebuilt += all.length;
    }).observe(element, { childList: true, subtree: true });
  });
  await custom.fill('#993366');
  await expect(page.locator('.poster .paper')).toHaveAttribute('fill', '#993366');
  const papers = await page
    .locator('.miniature .paper')
    .evaluateAll((all) => all.map((paper) => getComputedStyle(paper).fill));
  expect(papers).toEqual(Array(10).fill('rgb(153, 51, 102)'));
  expect(await page.evaluate(() => (window as unknown as { rebuilt: number }).rebuilt)).toBe(0);
});
