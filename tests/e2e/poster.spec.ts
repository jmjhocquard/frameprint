import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  expectNear,
  exportFile,
  importFile,
  open,
  readPixels,
  setSamples,
  svgCells,
  svgTexts,
  test,
} from './support.ts';

test('opens on a demo that is labeled synthetic @mobile', async ({ page }) => {
  await open(page);
  await expect(page.getByText('A synthetic color sequence, drawn in your browser.')).toBeVisible();
  await expect(page.locator('.poster')).toContainText('Synthetic demo');
  await expect(page.locator('.cells rect')).toHaveCount(72);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});

const sizes = [
  ['2:3', 'Vertical', 2000, 3000],
  ['3:4', 'Horizontal', 2250, 3000],
  ['1:1', 'Palette grid', 3000, 3000],
  ['4:3', 'Horizontal', 3000, 2250],
  ['16:9', 'Vertical', 3000, 1688],
] as const;
for (const [ratio, layout, width, height] of sizes) {
  test(`exports matching ${ratio} ${layout} PNG and SVG files`, async ({ page }) => {
    await open(page);
    await page.getByRole('radio', { name: ratio, exact: true }).click();
    await page.getByRole('radio', { name: layout }).click();
    const svg = await exportFile(page, 'SVG');
    const png = await exportFile(page, 'PNG');
    const stem = `low-light-ferry-${ratio.replace(':', 'x')}`;
    expect(svg.name).toBe(`${stem}.svg`);
    expect(png.name).toBe(`${stem}.png`);

    const cells = svgCells(svg.bytes.toString());
    expect(cells).toHaveLength(72);
    const points = cells.map(
      (c) => [c.x + Math.floor(c.w / 2), c.y + Math.floor(c.h / 2)] as [number, number],
    );
    const texts = svgTexts(svg.bytes.toString());
    expect(texts.length).toBeGreaterThanOrEqual(9);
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

test('applies the title, background, count and color method', async ({ page }) => {
  await open(page);
  const poster = page.locator('.poster');
  await page.getByRole('textbox', { name: 'Title' }).fill('Night Crossing');
  await expect(poster).toContainText('Night Crossing');
  await page.getByRole('textbox', { name: 'Title' }).fill('');
  await expect(poster).not.toContainText('Night Crossing');

  await page.getByRole('radio', { name: 'Charcoal' }).click();
  await expect(poster.locator('.paper')).toHaveAttribute('fill', '#242628');
  await page.getByLabel('Custom').fill('#336699');
  await expect(poster.locator('.paper')).toHaveAttribute('fill', '#336699');

  await setSamples(page, 120);
  await expect(poster.locator('.cells rect')).toHaveCount(120);
  await setSamples(page, 24);
  const fills = () =>
    poster.locator('.cells rect').evaluateAll((all) => all.map((r) => r.getAttribute('fill')));
  const average = await fills();
  expect(average).toHaveLength(24);
  await expect(page.getByText('of pixels')).toBeHidden();
  await page.getByRole('radio', { name: 'Dominant' }).click();
  await expect(poster).toContainText('Dominant in frame');
  await expect(page.getByText(/^\d+% of pixels$/)).toBeVisible();
  expect(await fills()).not.toEqual(average);
});

test('reads frames with pointer and keyboard, and never exports the mark', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  const clean = await exportFile(page, 'SVG');
  const box = await page.locator('.poster').boundingBox();
  if (!box) throw new Error('No poster');
  await page.mouse.move(box.x + 3, box.y + 40);
  await expect(page.getByText('Sample 1 of 72')).toBeVisible();
  await expect(page.locator('.mark')).toHaveCount(1);

  const strip = page.getByLabel('Marked frame');
  await strip.focus();
  await page.keyboard.press('End');
  await expect(strip).toHaveAttribute('aria-valuetext', /^Sample 72 of 72, 1:35\.3, #[0-9a-f]{6}$/);
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText('Sample 71 of 72')).toBeVisible();
  await expect(page.locator('.mark')).toHaveCount(1);
  expect((await exportFile(page, 'SVG')).bytes.equals(clean.bytes)).toBe(true);

  const hex = await page.locator('.facts').getByText(/^#/).innerText();
  await page.getByRole('button', { name: `Copy ${hex}` }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(hex);
});

test('resets an imported film and every setting to the demo', async ({ page }) => {
  await open(page);
  const before = await exportFile(page, 'SVG');
  await importFile(page, 'six-colors.webm');
  await expect(page.locator('.source-name')).toHaveText('six-colors.webm');
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('six-colors');
  await page.getByRole('radio', { name: 'Palette grid' }).click();
  await page.getByRole('radio', { name: 'White' }).click();
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.locator('.source-name')).toHaveText('Built-in demo');
  const after = await exportFile(page, 'SVG');
  expect(after.name).toBe(before.name);
  expect(after.bytes.equals(before.bytes)).toBe(true);
});

test('reports an export the browser cannot make', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.toBlob = (callback) => callback(null);
  });
  await open(page);
  await page.getByRole('button', { name: 'Export PNG' }).click();
  await expect(page.getByRole('alert')).toHaveText("The PNG couldn't be created. Try SVG.");
  await exportFile(page, 'SVG');
});

test('has no detectable accessibility violations @mobile', async ({ page }) => {
  await open(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('radio', { name: 'Dominant' }).click();
  await importFile(page, 'unsupported-codec.mp4');
  await expect(page.getByRole('alert')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('imports, marks and exports by touch @mobile', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch flow');
  await open(page);
  await importFile(page, 'six-colors.mp4');
  await expect(page.locator('.source-name')).toHaveText('six-colors.mp4');
  const box = await page.locator('.poster').boundingBox();
  if (!box) throw new Error('No poster');
  await page.touchscreen.tap(box.x + box.width - 2, box.y + 30);
  await expect(page.getByText('Sample 72 of 72')).toBeVisible();
  await expect(page.locator('.mark')).toHaveCount(1);
  const { bytes } = await exportFile(page, 'PNG');
  const { width, height, colors } = await readPixels(page, bytes, 'image/png', [[5, 5]]);
  expect([width, height]).toEqual([3000, 2250]);
  expectNear(colors[0] as [number, number, number], [200, 30, 30]);
});

test('drops the fade when reduced motion is requested', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await expect(page.locator('.artwork')).toHaveCSS('animation-name', 'none');
});

test('keeps focused settings clear of the export bar @mobile', async ({ page }) => {
  await open(page);
  await page.setViewportSize({ width: page.viewportSize()?.width ?? 390, height: 700 });
  const bar = page.locator('.export');
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const option = document.activeElement?.closest('.settings .option, .settings .field');
      return option ? option.getBoundingClientRect().bottom : null;
    });
    const top = (await bar.boundingBox())?.y as number;
    if (focused !== null) expect(focused).toBeLessThanOrEqual(top + 1);
  }
});
