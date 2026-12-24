import { crc32 } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import {
  CELLS,
  chooseColor,
  chooseLayout,
  comparePictures,
  engineOf,
  expect,
  expectImported,
  expectNear,
  exportFile,
  importFile,
  open,
  openBarcode,
  openPanel,
  pngChunks,
  readPixels,
  setDemoSamples,
  setSamples,
  slowSeeks,
  svgCells,
  svgTexts,
  test,
} from './support.ts';

test('opens on a demo that is labeled synthetic @mobile', async ({ page }) => {
  await open(page);
  await expect(page.locator('.source-name')).toHaveText('Synthetic demo');
  await expect(page.locator('.source-name')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.poster')).toContainText('Synthetic demo');
  await chooseLayout(page, 'Barcode');
  await expect(page.locator(CELLS)).toHaveCount(72);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});

const sizes = [
  ['2:3', 'Barcode', 2000, 3000],
  ['3:4', 'Rows', 2250, 3000],
  ['1:1', 'Grid', 3000, 3000],
  ['4:3', 'Rows', 3000, 2250],
  ['16:9', 'Barcode', 3000, 1688],
] as const;
for (const [ratio, layout, width, height] of sizes) {
  test(`exports matching ${ratio} ${layout} PNG and SVG files`, async ({ page }) => {
    await openBarcode(page);
    await page.getByRole('radio', { name: ratio, exact: true }).click();
    await chooseLayout(page, layout);
    const svg = await exportFile(page, 'SVG');
    const png = await exportFile(page, 'PNG');
    const stem = `low-light-ferry-${ratio.replace(':', 'x')}`;
    expect(svg.name).toBe(`${stem}.svg`);
    expect(png.name).toBe(`${stem}-3000px.png`);

    const cells = svgCells(svg.bytes.toString());
    expect(cells).toHaveLength(72);
    const points = cells.map(
      (c) => [c.x + Math.floor(c.w / 2), c.y + Math.floor(c.h / 2)] as [number, number],
    );
    const texts = svgTexts(svg.bytes.toString());
    // The title and four lines of credits.
    expect(texts.length).toBeGreaterThanOrEqual(5);
    const ink: Awaited<ReturnType<typeof readPixels>>['ink'][] = [];
    for (const [bytes, type] of [
      [png.bytes, 'image/png'],
      [svg.bytes, 'image/svg+xml'],
    ] as const) {
      const image = await readPixels(page, bytes, type, points, texts);
      ink.push(image.ink);
      expect([image.width, image.height]).toEqual([width, height]);
      expect(image.colors).toEqual(cells.map((c) => c.rgb));
    }
    // Every line of text is printed in the same place in both files, give or take antialiasing.
    texts.forEach((_, i) => {
      const [inPng, inSvg] = ink.map((lines) => lines[i]);
      if (!inPng || !inSvg) throw new Error('Missing text measurement');
      expect(inPng.count).toBeGreaterThan(100);
      expect(Math.abs(inPng.count - inSvg.count) / inSvg.count).toBeLessThan(0.15);
      expect(Math.abs(inPng.left - inSvg.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(inPng.right - inSvg.right)).toBeLessThanOrEqual(1);
    });
  });
}

// Gradients, curves and pictures take different routes to the two files.
for (const layout of [
  'Strata',
  'Horizon',
  'Scenes',
  'Squares',
  'Rings',
  'Pictures',
  'Palette',
] as const) {
  test(`draws ${layout} alike in PNG and SVG`, async ({ page }) => {
    await open(page);
    await chooseLayout(page, layout);
    const png = await exportFile(page, 'PNG');
    const svg = await exportFile(page, 'SVG');
    const { worst, mean } = await comparePictures(page, png.bytes, svg.bytes);
    expect(mean).toBeLessThan(0.5);
    // Browsers may place a letter a fraction of a pixel apart. A line one pixel off gives 130.
    // In WebKit two words of the credits are a quarter of a pixel apart, which gives 33.
    expect(worst).toBeLessThan(engineOf(page) === 'webkit' ? 40 : 32);
    // The comparison would notice another poster.
    await page.getByRole('radio', { name: 'Charcoal' }).click();
    const other = await comparePictures(page, png.bytes, (await exportFile(page, 'SVG')).bytes);
    expect(other.mean).toBeGreaterThan(5);
  });
}

test('exports a print-size PNG at twice the scale', async ({ page }) => {
  await openBarcode(page);
  const cells = svgCells((await exportFile(page, 'SVG')).bytes.toString());
  const points = cells.map((c) => [c.x * 2 + c.w, c.h] as [number, number]);
  const { name, bytes } = await exportFile(page, 'PNG-large');
  expect(name).toBe('low-light-ferry-4x3-6000px.png');
  await expect(page.getByText(`Exported ${name}`)).toBeVisible();
  const image = await readPixels(page, bytes, 'image/png', points);
  expect([image.width, image.height]).toEqual([6000, 4500]);
  expect(image.colors).toEqual(cells.map((c) => c.rgb));
});

for (const format of ['PNG', 'PNG-large'] as const) {
  test(`marks the ${format} file as 300 dpi, once and before the picture`, async ({ page }) => {
    await openBarcode(page);
    const chunks = pngChunks((await exportFile(page, format)).bytes);
    for (const { name, body, checksum } of chunks) {
      expect(crc32(body, crc32(name)), `checksum of ${name}`).toBe(checksum);
    }
    const names = chunks.map((chunk) => chunk.name);
    expect([names[0], names.at(-1)]).toEqual(['IHDR', 'IEND']);
    expect(names.filter((name) => name === 'pHYs')).toHaveLength(1);
    expect(names.indexOf('pHYs')).toBeLessThan(names.indexOf('IDAT'));
    const density = chunks[names.indexOf('pHYs')]?.body as Buffer;
    // Pixels per meter across and down, and the code for the meter.
    expect([density.readUInt32BE(0), density.readUInt32BE(4), density[8]]).toEqual([
      11811, 11811, 1,
    ]);
  });
}

test('shows only the poster on request, larger, and comes back', async ({ page }) => {
  await open(page);
  const width = async () => (await page.locator('.poster').boundingBox())?.width as number;
  const before = await width();
  await page.getByRole('button', { name: 'Show only the poster' }).click();
  for (const part of ['.toolbar', '.transport', '.inspector']) {
    await expect(page.locator(part)).toBeHidden();
  }
  expect(await width()).toBeGreaterThan(before);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
  expect(await width()).toBeCloseTo(before, 0);
  // The keys work wherever the focus is, and give it back.
  const paper = page.getByRole('radio', { name: 'White' });
  await paper.focus();
  await page.keyboard.press('Control+.');
  await expect(page.getByRole('button', { name: 'Show the tools' })).toBeFocused();
  await page.keyboard.press('Control+.');
  await expect(paper).toBeFocused();
  // Letters alone do nothing, so that dictated words cannot trigger anything.
  await page.keyboard.press('f');
  await expect(page.locator('.inspector')).toBeVisible();
});

test('magnifies the poster to full size and scrolls around in it', async ({ page }) => {
  await openBarcode(page);
  await page.getByRole('button', { name: 'Show only the poster' }).click();
  await page.getByRole('button', { name: 'Show at full size' }).click();
  const view = page.getByRole('region', { name: 'Poster at full size' });
  await expect(view).toBeFocused();
  const state = () =>
    view.evaluate((e) => ({
      left: e.scrollLeft,
      sheet: (e.querySelector('.poster')?.getBoundingClientRect().width ?? 0) * devicePixelRatio,
    }));
  // It opens on the middle of the sheet. WebKit takes a moment to get there.
  const offCenter = () => view.evaluate((e) => e.scrollLeft - (e.scrollWidth - e.clientWidth) / 2);
  await expect.poll(async () => Math.abs(await offCenter())).toBeLessThanOrEqual(1);
  const { left, sheet } = await state();
  expect(sheet).toBeCloseTo(3000, 0);
  expect(left).toBeGreaterThan(200);
  // A drag moves the sheet by as much, and picks no frame.
  await page.mouse.move(700, 400);
  await page.mouse.down();
  await page.mouse.move(600, 400, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs((await state()).left - left - 100)).toBeLessThan(3);
  await expect(page.locator('.mark')).toHaveCount(0);
  const { left: dragged } = await state();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await state()).left).toBeGreaterThan(dragged);
  await page.getByRole('button', { name: 'Fit the window' }).click();
  await expect(page.locator('.poster')).toBeInViewport({ ratio: 1 });
});

test('offers the poster alone on a phone too @mobile', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phone layout');
  await open(page);
  const poster = page.locator('.poster');
  await expect(poster).toHaveCSS('touch-action', 'pinch-zoom');
  const before = await poster.boundingBox();
  await page.getByRole('button', { name: 'More actions' }).tap();
  await page.getByRole('menuitem', { name: 'Show only the poster' }).tap();
  await expect(page.locator('.inspector')).toBeHidden();
  expect((await poster.boundingBox())?.width).toBeGreaterThan(before?.width as number);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Show at full size' }).tap();
  const view = page.getByRole('region', { name: 'Poster at full size' });
  expect(await view.evaluate((e) => e.scrollWidth / e.clientWidth)).toBeGreaterThan(1.5);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Show the tools' }).tap();
  await expect(page.getByRole('button', { name: 'More actions' })).toBeFocused();
});

test('opens the title for editing from the poster', async ({ page }) => {
  await open(page);
  await page.locator('.poster-title text').click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused();
});

const HOSTILE = [
  '</text><script>window.hacked=1</script>',
  '"><image href=x onerror="window.hacked=1"/>',
  "]]>&#60;' {}\u202Eabc",
  '\u{1F3AC} \u05E1\u05E8\u05D8 \u96FB\u5F71 e\u0301',
];
for (const title of HOSTILE) {
  test(`prints the title ${JSON.stringify(title)} as plain text`, async ({ page }) => {
    await open(page);
    await page.getByRole('textbox', { name: 'Title' }).fill(title);
    const expected = title.replace(/\s+/g, '');
    const flat = (text: string | null) => (text ?? '').replace(/\s+/g, '');
    await expect
      .poll(async () => flat(await page.locator('.poster .poster-title').textContent()))
      .toBe(expected);
    const svg = (await exportFile(page, 'SVG')).bytes.toString();
    const found = await page.evaluate((text) => {
      const file = new DOMParser().parseFromString(text, 'image/svg+xml');
      return {
        broken: file.querySelector('parsererror') !== null,
        foreign: file.querySelectorAll('script, image, [onerror]').length,
        name: file.querySelector('title')?.textContent,
        preview: document.querySelectorAll('.poster :is(script, image)').length,
        hacked: 'hacked' in window,
      };
    }, svg);
    expect(found).toMatchObject({ broken: false, foreign: 0, preview: 0, hacked: false });
    expect(flat(found.name ?? null)).toBe(expected);
  });
}

test('embeds its fonts and an escaped title in the SVG', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Title' }).fill('Fog & <Tide>');
  const { name, bytes } = await exportFile(page, 'SVG');
  const svg = bytes.toString();
  expect(name).toBe('fog-tide-4x3.svg');
  expect(svg.match(/@font-face/g)).toHaveLength(2);
  expect(svg).toContain('Fog &amp; &lt;Tide&gt;');
  const parsed = await page.evaluate(
    (text) =>
      new DOMParser().parseFromString(text, 'image/svg+xml').querySelector('parsererror') === null,
    svg,
  );
  expect(parsed).toBe(true);
});

test('sets letters its own fonts lack in bold, alike in both files', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Title' }).fill('Ночь Νύχτα');
  await expect(page.locator('.poster .poster-title')).toContainText('Ночь');
  const png = await exportFile(page, 'PNG');
  const svg = await exportFile(page, 'SVG');
  const text = svg.bytes.toString();
  const weights = [
    ...text.matchAll(/<text [^>]*font-family="'Frameprint (\w+)'[^>]*font-weight="(\d+)"/g),
  ];
  expect(new Set(weights.map(([, face, weight]) => `${face} ${weight}`))).toEqual(
    new Set(['Title 700', 'Credits 400']),
  );
  // The fonts in the file have the same weights, or browsers would thicken them further.
  expect(text).toMatch(/font-family:'Frameprint Title';font-weight:700/);
  expect(text).toMatch(/font-family:'Frameprint Credits';font-weight:400/);
  const { worst, mean } = await comparePictures(page, png.bytes, svg.bytes);
  expect(mean).toBeLessThan(0.5);
  expect(worst).toBeLessThan(32);
});

test('applies the title, background, count and color method', async ({ page }) => {
  await openBarcode(page);
  const poster = page.locator('.poster');
  await page.getByRole('textbox', { name: 'Title' }).fill('Night Crossing');
  await expect(poster).toContainText('Night Crossing');
  await page.getByRole('textbox', { name: 'Title' }).fill('');
  await expect(poster).not.toContainText('Night Crossing');

  await page.getByRole('radio', { name: 'Charcoal' }).click();
  await expect(poster.locator('.paper')).toHaveAttribute('fill', '#1b1b1c');
  await page.getByLabel('Custom paper color').fill('#336699');
  await expect(poster.locator('.paper')).toHaveAttribute('fill', '#336699');

  await setSamples(page, 120);
  await expect(page.locator(CELLS)).toHaveCount(120);
  await setDemoSamples(page, 24);
  const fills = () =>
    page.locator(CELLS).evaluateAll((all) => all.map((r) => r.getAttribute('fill')));
  const average = await fills();
  expect(average).toHaveLength(24);
  const strip = page.getByLabel('Marked frame');
  await expect(strip).not.toHaveAttribute('aria-valuetext', /of pixels/);
  await page.getByRole('radio', { name: 'Dominant' }).click();
  await expect(poster).toContainText('Dominant color of each frame');
  await expect(strip).toHaveAttribute('aria-valuetext', /, \d+% of pixels$/);
  expect(await fills()).not.toEqual(average);
});

test('hover previews a frame, click keeps it, and the mark is never exported', async ({ page }) => {
  await openBarcode(page);
  const clean = await exportFile(page, 'SVG');
  const box = await page.locator('.poster').boundingBox();
  if (!box) throw new Error('No poster');
  const at = (sample: number) => [box.x + ((sample - 0.5) / 72) * box.width, box.y + 80] as const;
  const strip = page.getByLabel('Marked frame');
  await page.mouse.click(...at(26));
  await expect(page.getByText('Sample 26 of 72', { exact: true })).toBeVisible();
  await page.mouse.move(...at(54), { steps: 4 });
  await expect(page.getByText('Sample 54 of 72', { exact: true })).toBeVisible();
  // The way to the inspector crosses other samples; the picked one has to come back.
  const dominant = page.getByRole('radio', { name: 'Dominant' });
  const target = await dominant.boundingBox();
  if (!target) throw new Error('No radio');
  await page.mouse.move(target.x + 20, target.y + 10, { steps: 12 });
  await expect(page.getByText('Sample 26 of 72', { exact: true })).toBeVisible();
  await dominant.click();
  await expect(page.getByText('Sample 26 of 72', { exact: true })).toBeVisible();
  await expect(page.locator('.mark')).toHaveCount(1);
  // While another frame is previewed, the picked one keeps a mark of its own.
  await page.mouse.move(...at(54));
  await expect(page.locator('.mark:not(.held)')).toHaveCount(1);
  await expect(page.locator('.mark.held')).toHaveCount(1);
  await expect(page.locator('.gate.held')).toHaveCount(1);
  await page.getByRole('radio', { name: 'Average' }).click();
  await expect(page.locator('.held')).toHaveCount(0);

  await strip.focus();
  await page.keyboard.press('End');
  await expect(strip).toHaveAttribute('aria-valuetext', /^Sample 72 of 72, 1:35\.3, #[0-9a-f]{6}$/);
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText('Sample 71 of 72', { exact: true })).toBeVisible();
  expect((await exportFile(page, 'SVG')).bytes.equals(clean.bytes)).toBe(true);
});

test('steps through frames with the buttons and with the keys', async ({ page }) => {
  await open(page);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('Sample 38 of 72', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Previous sample' }).click();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText('Sample 36 of 72', { exact: true })).toBeVisible();
  await page.getByLabel('Marked frame').focus();
  await page.keyboard.press('PageDown');
  await expect(page.getByText('Sample 46 of 72', { exact: true })).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByText('Sample 72 of 72', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next sample' })).toBeDisabled();
  // The strip tells screen readers where it is; steps from elsewhere have to be said.
  await page.getByRole('button', { name: 'Previous sample' }).click();
  await expect(page.getByText(/^Sample 71 of 72, 1:34\.0, #[0-9a-f]{6}$/)).toHaveRole('status');
  await page.keyboard.press('End');
  // Page keys scroll the inspector while the focus is in it.
  await page.getByRole('button', { name: 'Copy vivid' }).focus();
  await page.keyboard.press('PageUp');
  // Arrow keys that belong to another control must not move the frame.
  await page.getByRole('radio', { name: 'Strata' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Barcode' })).toBeChecked();
  await expect(page.getByText('Sample 72 of 72', { exact: true })).toBeVisible();
});

test('explains every reading, and says where it is used @mobile', async ({ page, isMobile }) => {
  await open(page);
  const note = page.locator('.panel-frame .note');
  await chooseColor(page, 'Dominant');
  await expect(note).toHaveText(
    /^The largest group of similar pixels, \d+% of this frame\. In Strata it only colors/,
  );
  await expect(note).toBeInViewport({ ratio: isMobile ? 1 : 0.9 });
  await chooseLayout(page, 'Barcode');
  await chooseColor(page, 'Average');
  await expect(note).toHaveText(/^All pixels mixed as light.*\. Barcode is printed in it\.$/);
});

test('copies every color of the picked frame @chromium', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  for (const reading of ['average', 'dominant', 'vivid']) {
    const button = page.getByRole('button', { name: `Copy ${reading}` });
    const hex = (await button.getAttribute('aria-label'))?.split(' ').at(-1) as string;
    expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    await button.click();
    await expect(page.getByText(`Copied ${hex}`)).toBeAttached();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(hex);
  }
});

test('closes a video, resets the settings, and undoes both', async ({ page }) => {
  await open(page);
  const demo = await exportFile(page, 'SVG');
  const name = page.locator('.source-name');
  await importFile(page, 'six-colors.webm');
  await expectImported(page, 'six-colors.webm');
  await chooseLayout(page, 'Squares');
  await page.getByRole('radio', { name: 'White' }).click();
  const film = await exportFile(page, 'SVG');
  await page.getByRole('button', { name: 'Close video' }).click();
  await page.getByRole('button', { name: 'Reset poster settings' }).click();
  await expect(name).toHaveText('Synthetic demo');
  const after = await exportFile(page, 'SVG');
  expect(after.name).toBe(demo.name);
  expect(after.bytes.equals(demo.bytes)).toBe(true);

  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expectImported(page, 'six-colors.webm');
  expect((await exportFile(page, 'SVG')).bytes.equals(film.bytes)).toBe(true);
  await page.keyboard.press('Control+Shift+z');
  await expect(name).toHaveText('Synthetic demo');
});

test('undoes a typed title as one step', async ({ page }) => {
  await open(page);
  const title = page.getByRole('textbox', { name: 'Title' });
  await title.pressSequentially(' At Dawn');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(title).toHaveValue('Low Light Ferry');
  await expect(page.getByText('Undone: title')).toHaveRole('status');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('reports an export the browser cannot make', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.toBlob = (callback) => callback(null);
  });
  await open(page);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: 'PNG image' }).click();
  await expect(page.getByRole('alert')).toHaveText("The PNG couldn't be created. Try SVG.");
  await exportFile(page, 'SVG');
});

test('clears a message that needs no action, and leaves an error in place', async ({ page }) => {
  await page.clock.install();
  await open(page);
  await exportFile(page, 'SVG');
  const done = page.getByText('Exported low-light-ferry-4x3.svg');
  await expect(done).toHaveRole('status');
  await page.clock.fastForward(6500);
  await expect(done).toBeHidden();
  await importFile(page, 'unsupported-codec.mp4');
  await expect(page.getByRole('alert')).toHaveText(/can't decode the picture/);
  await page.clock.fastForward(20_000);
  await expect(page.getByRole('alert')).toHaveText(/can't decode the picture/);
});

test('has no detectable accessibility violations @mobile', async ({ page, isMobile }) => {
  await open(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await chooseColor(page, 'Dominant');
  await importFile(page, 'unsupported-codec.mp4');
  await expect(page.getByRole('alert')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // On a phone the message lies below the poster, so it never hides the title.
  const [poster, message] = await Promise.all(
    ['.poster', '.message'].map((name) => page.locator(name).boundingBox()),
  );
  if (isMobile) expect(message?.y).toBeGreaterThan((poster?.y ?? 0) + (poster?.height ?? 0));
});

test('imports, marks and exports by touch @mobile', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch flow');
  await openBarcode(page);
  await importFile(page, 'six-colors.mp4');
  await expectImported(page, 'six-colors.mp4');
  const box = await page.locator('.poster').boundingBox();
  if (!box) throw new Error('No poster');
  await page.touchscreen.tap(box.x + box.width - 2, box.y + 30);
  await expect(page.getByText('Sample 72 of 72', { exact: true })).toBeVisible();
  await expect(page.locator('.mark')).toHaveCount(1);
  const { bytes } = await exportFile(page, 'PNG');
  const { width, height, colors } = await readPixels(page, bytes, 'image/png', [[5, 5]]);
  expect([width, height]).toEqual([2250, 3000]);
  expectNear(colors[0] as [number, number, number], [200, 30, 30]);
});

test('moves nothing when reduced motion is requested @mobile', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const trigger = page.getByRole('button', { name: 'Export', exact: true });
  await expect(trigger).not.toHaveCSS('transition-property', /transform/);
  await trigger.click();
  const popup = page.locator(isMobile ? '.sheet' : '.menu');
  await expect(popup).toBeVisible();
  await expect(popup).not.toHaveCSS('transition-property', /transform/);
});

test('scrolls every focused setting fully into view on a short screen', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 600 });
  await open(page);
  await page.locator('.inspector').evaluate((e) => e.scrollTo(0, 0));
  const seen = new Set<string>();
  await page.getByRole('radio', { name: 'Strata' }).focus();
  const hiddenPart = () =>
    page.evaluate(() => {
      const panel = document.querySelector('.inspector')?.getBoundingClientRect();
      const active = document.activeElement;
      const field = active?.closest('.option, .slider-control') ?? active;
      if (!panel || !field?.closest('.inspector')) return null;
      const box = field.getBoundingClientRect();
      return {
        name: field.className,
        by: Math.max(panel.top - box.top, box.bottom - panel.bottom),
      };
    });
  for (let i = 0; i < 10; i++) {
    const field = await hiddenPart();
    if (field) {
      seen.add(field.name);
      // WebKit scrolls there smoothly.
      await expect
        .poll(async () => (await hiddenPart())?.by, { message: field.name })
        .toBeLessThanOrEqual(1);
    }
    await page.keyboard.press('Tab');
  }
  expect(seen.size).toBeGreaterThanOrEqual(3);
});

// The last two are 1366x768 and 1280x1024 windows at 200% and 400%.
const tight = [
  [600, 960],
  [640, 960],
  [740, 360],
  [844, 390],
  [667, 375],
  [683, 384],
  [320, 256],
] as const;
for (const [width, height] of tight) {
  test(`keeps every action within reach at ${width}x${height}, also during an import`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await slowSeeks(page, 60);
    await open(page);
    /** Clicks the middle of every button in sight, without letting anything happen. */
    const unreachable = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.toolbar button, .job button')]
          .filter((button) => button.checkVisibility())
          .filter((button) => {
            button.scrollIntoView({ block: 'nearest' });
            const { left, right, top, height } = button.getBoundingClientRect();
            const hit = document.elementFromPoint((left + right) / 2, top + height / 2);
            return !button.contains(hit) || right > innerWidth || left < 0;
          })
          .map((button) => button.getAttribute('aria-label') ?? button.textContent),
      );
    await importFile(page, 'six-colors.webm');
    await expect(page.getByText(/^Sampling [1-9]/)).toBeVisible();
    expect(await unreachable()).toEqual([]);
    const cancel = page.getByRole('button', { name: 'Cancel' });
    if (height > 300) {
      await expect(cancel).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('progressbar')).toBeInViewport({ ratio: 1 });
    }
    await cancel.click();
    await expect(page.locator('.source-name')).toHaveText('Synthetic demo');
    expect(await unreachable()).toEqual([]);
    const poster = await page.locator('.poster').boundingBox();
    expect(Math.min(poster?.width ?? 0, poster?.height ?? 0)).toBeGreaterThan(130);
    // Whatever does not fit can be scrolled to, and never sideways.
    const sideways = await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    });
    expect(sideways).toBe(0);
  });
}

const screens = [
  [320, 640],
  [390, 844],
  [768, 1024],
  [844, 390],
  [1024, 768],
  [1366, 600],
  [1440, 900],
  [1920, 1080],
] as const;
for (const [width, height] of screens) {
  test(`fits a ${width}x${height} screen with the whole poster in view`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    for (const ratio of ['2:3', '16:9']) {
      await openPanel(page, 'Format');
      await page.getByRole('radio', { name: ratio, exact: true }).click();
      await expect(page.locator('.poster')).toBeInViewport({ ratio: 0.99 });
      const scroll = await page.evaluate(() => {
        const { scrollWidth, scrollHeight, clientWidth, clientHeight } = document.documentElement;
        return { x: scrollWidth - clientWidth, y: scrollHeight - clientHeight };
      });
      expect(scroll).toEqual({ x: 0, y: 0 });
    }
    const small = await page.getByRole('button').evaluateAll(
      (all) =>
        all.filter((b) => {
          const { width: w, height: h } = b.getBoundingClientRect();
          return w > 0 && Math.min(w, h) < 24;
        }).length,
    );
    expect(small).toBe(0);
  });
}

test('fits every setting of a letterboxed film on a phone @mobile', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phone layout');
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page);
  await importFile(page, 'letterboxed.mp4');
  await expectImported(page, 'letterboxed.mp4');
  await openPanel(page, 'Format');
  const crop = page.getByRole('switch', { name: 'Crop bars' });
  await expect(crop).toBeInViewport({ ratio: 1 });
  const track = await page.locator('.slider-track').boundingBox();
  expect(track?.width).toBeGreaterThan(60);
  for (const panel of ['Layout', 'Color', 'Finish', 'Format'] as const) {
    await openPanel(page, panel);
    const hidden = await page
      // By its name: the panel of the tool before may still be on its way out.
      .getByRole('tabpanel', { name: panel })
      .evaluate((element) => element.scrollHeight - element.clientHeight);
    expect(hidden, panel).toBeLessThanOrEqual(0);
  }
});

test('changes tools without covering the poster @mobile', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch flow');
  await open(page);
  const poster = page.locator('.poster');
  const before = await poster.boundingBox();
  for (const tool of ['Layout', 'Format', 'Finish', 'Color']) {
    await page.getByRole('tab', { name: tool }).tap();
    await expect(page.getByRole('tabpanel', { name: tool })).toBeVisible();
    expect(await poster.boundingBox()).toEqual(before);
  }
  const trigger = page.getByRole('button', { name: 'Export', exact: true });
  await trigger.tap();
  const sheet = page.getByRole('dialog', { name: 'Export poster' });
  await expect(sheet).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();
});
