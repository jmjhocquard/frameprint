import { copyFile, writeFile } from 'node:fs/promises';
import {
  allow,
  CELLS,
  cancel,
  chooseArtwork,
  expect,
  expectImported,
  expectReading,
  fixture,
  frameOptions,
  framesField,
  idle,
  importFile,
  importFilm,
  job,
  layer,
  marked,
  menu,
  open,
  openBarcode,
  outline,
  panel,
  playerOnly,
  projectName,
  save,
  setFrames,
  slowOpening,
  slowSeeks,
  test,
  titleField,
} from './support.ts';

// What must not be lost or left behind when something goes wrong, or when two things overlap.

test('keeps a title typed during an import when the count changes', async ({ page }) => {
  await slowSeeks(page, 30);
  await openBarcode(page);
  await panel(page, 'Words');
  await importFile(page, 'six-colors.webm');
  await expect(titleField(page)).toHaveValue('Six Colors');
  await titleField(page).fill('My Own Title');
  await setFrames(page, 24);
  await expectReading(page, 'six-colors.webm');
  await panel(page, 'Words');
  await expect(titleField(page)).toHaveValue('My Own Title');
  await cancel(page).click();
  // The poster on screen is the demo again, with the title and the count it had.
  await expect(titleField(page)).toHaveValue('Low Light Ferry');
  await panel(page, 'Film');
  await expect(framesField(page)).toHaveValue('72');

  await panel(page, 'Words');
  await importFile(page, 'six-colors.webm');
  await expect(titleField(page)).toHaveValue('Six Colors');
  await titleField(page).fill('My Own Title');
  await setFrames(page, 36);
  await expectImported(page, 'six-colors.webm');
  await expect(page.locator(CELLS)).toHaveCount(36);
  await panel(page, 'Words');
  await expect(titleField(page)).toHaveValue('My Own Title');
});

test('keeps a title typed while a file is still opening', async ({ page }) => {
  await playerOnly(page);
  await slowOpening(page, 1500);
  await open(page);
  await panel(page, 'Words');
  await importFile(page, 'six-colors.webm');
  await expect(page.getByText('Opening six-colors.webm')).toBeVisible();
  await titleField(page).fill('Early Bird');
  await expectReading(page, 'six-colors.webm');
  await expect(titleField(page)).toHaveValue('Early Bird');
  await expectImported(page, 'six-colors.webm', 40_000);
  await expect(titleField(page)).toHaveValue('Early Bird');
});

for (const width of [390, 768, 1024, 1440]) {
  test(`keeps the button to cancel in one place at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await playerOnly(page);
    await slowOpening(page, 1500);
    await slowSeeks(page, 40);
    await open(page);
    await importFile(page, 'six-colors.webm');
    await expect(page.getByText('Opening six-colors.webm')).toBeVisible();
    const isPart = (text: RegExp) => expect(job(page)).toContainText(text);
    // Pressed on one place and let go on another, it would not be a click. Every picture that the
    // page draws counts, because the button once left for a tenth of a second only.
    await cancel(page).evaluate((button) => {
      const places = new Set<string>();
      Object.assign(window, { places });
      const look = () => {
        const { x, y, width, height } = button.getBoundingClientRect();
        if (button.isConnected) places.add([x, y, width, height].join());
        requestAnimationFrame(look);
      };
      look();
    });
    await isPart(/^Reading/);
    await isPart(/ [1-9]\d of \d+/);
    const places = await page.evaluate(() => [
      ...(window as unknown as { places: Set<string> }).places,
    ]);
    expect(places).toHaveLength(1);
  });
}

test('exports after a failed import, and says when an export fails too', async ({
  page,
  problems,
}) => {
  allow(problems, /Media resource blob:\S+ could not/);
  // The worker that writes pictures breaks. The one that reads films has other answers.
  await page.addInitScript(() => {
    const own = Object.getOwnPropertyDescriptor(Worker.prototype, 'onmessage');
    if (!own?.set) throw new Error('No onmessage accessor');
    const { set } = own;
    Object.defineProperty(Worker.prototype, 'onmessage', {
      ...own,
      set(this: Worker, handler: (event: MessageEvent) => void) {
        set.call(this, (event: MessageEvent) => {
          const isExport = event.data.blob instanceof Blob;
          const failed = { kind: 'failed', message: 'out of memory', isForUser: false };
          handler.call(this, isExport ? new MessageEvent('message', { data: failed }) : event);
        });
      },
    });
  });
  await open(page);
  await importFile(page, 'unsupported-codec.mp4');
  await expect(page.getByRole('alert')).toHaveText(/can't decode the picture/);
  expect((await save(page, 'SVG')).name).toBe('Low Light Ferry.svg');

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('radio', { name: 'PNG', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save PNG' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(/could not be made\. Close other tabs/);
  await expect(dialog.getByRole('button', { name: 'Save PNG' })).toBeEnabled();
});

test('undoes a paper of your own, from the field and from the choice', async ({ page }) => {
  await open(page);
  await panel(page, 'Color');
  const paper = page.locator('.poster .paper');
  const section = page
    .locator('.section')
    .filter({ has: page.getByRole('heading', { name: 'Paper' }) });
  await section.getByRole('button', { name: /^Own color/ }).click();
  const value = page.getByLabel('Color value');
  await value.fill('#aa3344');
  await expect(paper).toHaveAttribute('fill', '#aa3344');
  await page.keyboard.press('Escape');
  await expect(value).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(paper).toHaveAttribute('fill', '#f4f3ee');
  await page.getByRole('radio', { name: 'Charcoal' }).click();
  await expect(paper).toHaveAttribute('fill', '#1b1b1c');
  await page.keyboard.press('Control+z');
  await expect(paper).toHaveAttribute('fill', '#f4f3ee');
});

test('never drops the keyboard focus with the button that had it', async ({ page, problems }) => {
  // Reads a film and the demo twice, which takes WebKit half a minute on a busy machine.
  test.slow();
  allow(problems, /Media resource blob:\S+ could not/);
  await page.clock.install();
  // Or so short a film would be read before anybody could cancel.
  await slowSeeks(page, 20);
  await open(page);
  await importFilm(page, 'six-colors.webm', 60_000);
  await menu(page, 'Go back to Low Light Ferry');
  await expect(projectName(page)).toContainText('Low Light Ferry');
  await idle(page);
  await expect(page.getByRole('button', { name: 'Frameprint menu' })).toBeFocused();

  // News stay for as long as their button has the focus, and leave after that.
  await importFile(page, 'six-colors.webm');
  await cancel(page).click();
  const news = page.getByText('Import canceled. Your previous poster is back.');
  await expect(news).toBeVisible();
  const dismiss = page.getByRole('button', { name: 'Dismiss' });
  await dismiss.focus();
  await page.clock.runFor(12_000);
  await expect(dismiss).toBeFocused();
  await marked(page).focus();
  await page.clock.runFor(12_000);
  await expect(news).toHaveCount(0);

  // An error waits for its button, and hands the focus on.
  await importFile(page, 'unsupported-codec.mp4');
  await expect(page.getByRole('alert')).toHaveText(/can't decode the picture/);
  await page.clock.runFor(30_000);
  await dismiss.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.stage')).toBeFocused();
});

test('an import takes the keyboard along only from the button that began it', async ({ page }) => {
  await slowSeeks(page, 60);
  await open(page);
  await importFile(page, 'six-colors.webm');
  await expectReading(page, 'six-colors.webm');
  await expect(page.locator('body')).toBeFocused();
  await cancel(page).click();
  await idle(page);

  // Its panel gives way to the film, which has the button to cancel.
  await page.setViewportSize({ width: 390, height: 844 });
  await panel(page, 'Film');
  const begin = page.locator('.panel').getByRole('button', { name: 'Import film' });
  await begin.focus();
  const choosing = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await choosing).setFiles(fixture('six-colors.webm'));
  await expect(cancel(page)).toBeFocused();
});

for (const [width, height] of [
  [390, 844],
  [1024, 440],
  // Here the film is in its panel.
  [568, 320],
] as const) {
  test(`shows one progress in view for more frames at ${width} px`, async ({ page }) => {
    test.slow();
    await slowSeeks(page, 100);
    await page.setViewportSize({ width, height });
    await open(page);
    await importFile(page, 'six-colors.webm');
    await expectReading(page, 'six-colors.webm');
    await expect(job(page)).toHaveCount(1);
    await expect(cancel(page)).toBeInViewport({ ratio: 1 });
    // Nothing else of that row may be pushed out of the window instead.
    const spill = await page
      .locator('.film-bar')
      .evaluate((bar) => bar.scrollWidth - bar.clientWidth);
    expect(spill).toBeLessThanOrEqual(1);
    await expectImported(page, 'six-colors.webm', 60_000);
    await frameOptions(page);
    await page.getByRole('button', { name: 'Read more frames around it' }).click();
    await page.keyboard.press('Escape');
    await expect(job(page)).toHaveCount(1);
    await expect(cancel(page)).toBeInViewport({ ratio: 1 });
    // A panel in the place of the film hands it over to the messages.
    await panel(page, 'Looks');
    await expect(job(page)).toHaveCount(1);
    await expect(cancel(page)).toBeInViewport({ ratio: 1 });
    await cancel(page).click();
    await expect(page.getByText('Reading canceled.')).toBeVisible();
  });
}

test('leaves the poster alone at the first Escape', async ({ page }) => {
  await open(page);
  await page.locator('.stage').focus();
  await page.keyboard.press('p');
  // The focus opens the tooltip of the button, which listens for Escape too.
  await expect(page.getByRole('button', { name: 'Back to editing' })).toBeFocused();
  await expect(page.locator('.tooltip')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.timeline')).toBeVisible();
});

test('leaves the poster free of messages on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await slowSeeks(page, 60);
  await open(page);
  await importFile(page, 'six-colors.webm');
  await cancel(page).click();
  const message = page.locator('.message');
  await expect(message).toContainText('Import canceled');
  await idle(page);
  const [poster, box] = [await page.locator('.poster').boundingBox(), await message.boundingBox()];
  expect(box?.y).toBeGreaterThanOrEqual((poster?.y ?? 0) + (poster?.height ?? 0));
});

test('keeps a change of the black bars when the count changes meanwhile', async ({ page }) => {
  await slowSeeks(page, 20);
  await openBarcode(page);
  await importFilm(page, 'letterboxed.mp4');
  await panel(page, 'Film');
  const bars = page.getByRole('switch', { name: 'Black bars are part of the picture' });
  await bars.click();
  await expectReading(page, 'letterboxed.mp4');
  await setFrames(page, 36);
  await setFrames(page, 24);
  await expectImported(page, 'letterboxed.mp4');
  await expect(bars).toBeChecked();
  await expect(page.locator(CELLS)).toHaveCount(24);
});

test('closing a video that is still opening leaves nothing to undo', async ({ page }) => {
  await slowSeeks(page, 60);
  await open(page);
  const before = await outline(page, 'title');
  await importFile(page, 'six-colors.webm');
  await expectReading(page, 'six-colors.webm');
  await menu(page, 'Go back to Low Light Ferry');
  await expect(projectName(page)).toContainText('Low Light Ferry');
  await expect(job(page)).toHaveCount(0);
  await idle(page);
  expect(await outline(page, 'title')).toBe(before);
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
});

test('undoes a count that was changed with several keys in one step', async ({ page }) => {
  await openBarcode(page);
  await panel(page, 'Film');
  await framesField(page).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
  await expect(page.locator(CELLS)).toHaveCount(75);
  await page.getByRole('button', { name: 'Undo number of frames' }).click();
  await expect(framesField(page)).toHaveValue('72');
  await expect(page.locator(CELLS)).toHaveCount(72);
  // Nothing else was undone with it, and the next ones go on from there.
  await panel(page, 'Artwork');
  await expect(page.getByRole('radio', { name: 'Barcode', exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Undo color of a frame' }).click();
  await page.getByRole('button', { name: 'Undo artwork' }).click();
  await expect(page.getByRole('radio', { name: 'Strata', exact: true })).toBeChecked();
  await expect(page.getByText('Undone: artwork')).toHaveRole('status');
});

test('keeps a count that is being typed when the layout of the page changes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openBarcode(page);
  await panel(page, 'Film');
  await framesField(page).fill('84');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(framesField(page)).toHaveValue('84');
  await expect(page.locator(CELLS)).toHaveCount(84);
});

test('marks frames only with a drag that began on the film', async ({ page }) => {
  await open(page);
  await panel(page, 'Words');
  const field = await titleField(page).boundingBox();
  const film = await page.locator('.film').boundingBox();
  const poster = await page.getByTestId('poster').boundingBox();
  if (!field || !film || !poster) throw new Error('Nothing to drag');
  const before = await marked(page).getAttribute('aria-valuetext');
  await page.mouse.move(field.x + 60, field.y + field.height / 2);
  await page.mouse.down();
  await page.mouse.move(poster.x + 40, poster.y + 60, { steps: 6 });
  await page.mouse.move(film.x + 20, film.y + 20, { steps: 6 });
  await page.mouse.up();
  await expect(marked(page)).toHaveAttribute('aria-valuetext', before as string);
  // One that did begin there marks what it crosses, to the last frame.
  await page.mouse.move(film.x + 100, film.y + 20);
  await page.mouse.down();
  await page.mouse.move(film.x + film.width - 2, film.y + 20, { steps: 6 });
  await page.mouse.up();
  await expect(marked(page)).toHaveValue('119');
});

test('stays at real size when the pixel ratio of the screen changes @chromium', async ({
  page,
}) => {
  const client = await page.context().newCDPSession(page);
  // Zooming changes both: a window of 2000 device pixels has fewer or more CSS pixels.
  const ratio = (deviceScaleFactor: number) =>
    client.send('Emulation.setDeviceMetricsOverride', {
      ...{ width: Math.round(2000 / deviceScaleFactor), height: 1200 / deviceScaleFactor },
      ...{ mobile: false, deviceScaleFactor },
    });
  await ratio(1.5);
  await open(page);
  await page.getByRole('button', { name: /Zoom, \d+%/ }).click();
  const width = async () => (await page.getByTestId('poster').boundingBox())?.width ?? 0;
  // 500 mm at 96 pixels to an inch.
  await expect.poll(width).toBeCloseTo(1889.8, 0);
  await ratio(1.25);
  await expect.poll(width).toBeCloseTo(1889.8, 0);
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
  const path = testInfo.outputPath('moving.mp4');
  // Long enough that not every frame is read at once.
  await copyFile(fixture('variable-rate.mp4'), path);
  await openBarcode(page);
  await page.getByTestId('file-input').setInputFiles(path);
  await expectImported(page, 'moving.mp4');
  await writeFile(path, 'something else');
  await frameOptions(page);
  await page.getByRole('button', { name: 'Read more frames around it' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    "This file can't be read. It may have changed or moved. Import it again.",
  );
  await expect(page.locator(CELLS)).toHaveCount(72);
  await expect(projectName(page)).toContainText('Moving');
});

test('stays responsive while it draws the demo', async ({ page }) => {
  // Counts how often other work got its turn before the poster was there.
  await page.addInitScript(() => {
    const state = Object.assign(window, { turns: 0 });
    const { port1, port2 } = new MessageChannel();
    let last = performance.now();
    port1.onmessage = () => {
      const activity = document.querySelector<HTMLElement>('.workspace')?.dataset.activity;
      // Turns closer together than a frame are one.
      if (activity === 'reading' && performance.now() - last > 8) {
        state.turns += 1;
        last = performance.now();
      }
      if (activity !== 'idle') port2.postMessage(null);
    };
    port2.postMessage(null);
  });
  await open(page);
  const turns = await page.evaluate(() => (window as unknown as { turns: number }).turns);
  expect(turns).toBeGreaterThan(10);
});

test('keeps the small pictures while a paper color is dragged', async ({ page }) => {
  await open(page);
  await panel(page, 'Color');
  await page.getByRole('radio', { name: 'White' }).click();
  await panel(page, 'Artwork');
  const drawn = page.locator('.art-gallery canvas[data-drawn]');
  await expect.poll(() => drawn.count()).toBeGreaterThan(5);
  await page.locator('.art-gallery').evaluate((element) => {
    const state = Object.assign(window, { rebuilt: 0 });
    new MutationObserver((all) => {
      state.rebuilt += all.length;
    }).observe(element, { childList: true, subtree: true });
  });
  const pictures = () =>
    drawn.evaluateAll((all) => (all as HTMLCanvasElement[]).slice(0, 4).map((c) => c.toDataURL()));
  const before = await pictures();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await pictures()).join() !== before.join()).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { rebuilt: number }).rebuilt)).toBe(0);
});

test('puts a poster back that was reset or closed by mistake', async ({ page }) => {
  await open(page);
  const demo = await save(page, 'SVG');
  await importFilm(page, 'six-colors.webm');
  await chooseArtwork(page, 'Squares');
  await panel(page, 'Color');
  await page.getByRole('radio', { name: 'White' }).click();
  const film = await save(page, 'SVG');
  await menu(page, 'Go back to Low Light Ferry');
  await idle(page);
  await expect(layer(page, 'title')).toHaveCount(1);
  await menu(page, 'Reset the design');
  await idle(page);
  const after = await save(page, 'SVG');
  expect(after.name).toBe(demo.name);
  expect(after.bytes.equals(demo.bytes)).toBe(true);

  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(projectName(page)).toContainText('Six Colors');
  await idle(page);
  expect((await save(page, 'SVG')).bytes.equals(film.bytes)).toBe(true);
  await page.keyboard.press('Control+Shift+z');
  await expect(projectName(page)).toContainText('Low Light Ferry');
});
