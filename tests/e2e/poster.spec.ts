import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  expectImported,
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
  await expect(page.locator('.source-name')).toHaveText('Synthetic demo');
  await expect(page.locator('.source-name')).toBeInViewport({ ratio: 1 });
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
  await page.getByLabel('Custom paper color').fill('#336699');
  await expect(poster.locator('.paper')).toHaveAttribute('fill', '#336699');

  await setSamples(page, 120);
  await expect(poster.locator('.cells rect')).toHaveCount(120);
  await setSamples(page, 24);
  const fills = () =>
    poster.locator('.cells rect').evaluateAll((all) => all.map((r) => r.getAttribute('fill')));
  const average = await fills();
  expect(average).toHaveLength(24);
  const strip = page.getByLabel('Marked frame');
  await expect(strip).not.toHaveAttribute('aria-valuetext', /of pixels/);
  await page.getByRole('radio', { name: 'Dominant' }).click();
  await expect(poster).toContainText('Dominant in frame');
  await expect(strip).toHaveAttribute('aria-valuetext', /, \d+% of pixels$/);
  expect(await fills()).not.toEqual(average);
});

test('hover previews a frame, click keeps it, and the mark is never exported', async ({ page }) => {
  await open(page);
  const clean = await exportFile(page, 'SVG');
  const box = await page.locator('.poster').boundingBox();
  if (!box) throw new Error('No poster');
  const at = (sample: number) => [box.x + ((sample - 0.5) / 72) * box.width, box.y + 80] as const;
  const strip = page.getByLabel('Marked frame');
  await page.mouse.click(...at(26));
  await expect(page.getByText('Sample 26 of 72')).toBeVisible();
  await page.mouse.move(...at(54), { steps: 4 });
  await expect(page.getByText('Sample 54 of 72')).toBeVisible();
  // The way to the inspector crosses other samples; the picked one has to come back.
  const dominant = page.getByRole('radio', { name: 'Dominant' });
  const target = await dominant.boundingBox();
  if (!target) throw new Error('No radio');
  await page.mouse.move(target.x + 20, target.y + 10, { steps: 12 });
  await expect(page.getByText('Sample 26 of 72')).toBeVisible();
  await dominant.click();
  await expect(page.getByText('Sample 26 of 72')).toBeVisible();
  await expect(page.locator('.mark')).toHaveCount(1);
  await page.getByRole('radio', { name: 'Average' }).click();

  await strip.focus();
  await page.keyboard.press('End');
  await expect(strip).toHaveAttribute('aria-valuetext', /^Sample 72 of 72, 1:35\.3, #[0-9a-f]{6}$/);
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText('Sample 71 of 72')).toBeVisible();
  expect((await exportFile(page, 'SVG')).bytes.equals(clean.bytes)).toBe(true);
});

test('steps through frames with the buttons and with the keys', async ({ page }) => {
  await open(page);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('Sample 38 of 72')).toBeVisible();
  await page.getByRole('button', { name: 'Previous sample' }).click();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText('Sample 36 of 72')).toBeVisible();
  await page.getByRole('button', { name: 'Last sample' }).click();
  await expect(page.getByText('Sample 72 of 72')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next sample' })).toBeDisabled();
  // Arrow keys that belong to another control must not move the frame.
  await page.getByRole('radio', { name: 'Vertical' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Horizontal' })).toBeChecked();
  await expect(page.getByText('Sample 72 of 72')).toBeVisible();
});

test('copies either color of the picked frame @chromium', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  for (const reading of ['average', 'dominant']) {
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
  await page.getByRole('radio', { name: 'Palette grid' }).click();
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
  await expectImported(page, 'six-colors.mp4');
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
  await page.getByRole('radio', { name: 'Average' }).focus();
  for (let i = 0; i < 10; i++) {
    const hidden = await page.evaluate(() => {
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
    if (hidden) {
      seen.add(hidden.name);
      expect(hidden.by, hidden.name).toBeLessThanOrEqual(1);
    }
    await page.keyboard.press('Tab');
  }
  expect(seen.size).toBeGreaterThanOrEqual(3);
});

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
      const tab = page.getByRole('tab', { name: 'Format' });
      if (await tab.isVisible()) await tab.click();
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
