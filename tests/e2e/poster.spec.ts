import { crc32 } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  allow,
  CELLS,
  cancel,
  chooseArtwork,
  chooseColor,
  chooseFormat,
  closePanel,
  comparePictures,
  expect,
  expectNear,
  expectReading,
  FOLLOWS_SCROLL,
  frameOptions,
  framesField,
  idle,
  importFile,
  importFilm,
  layer,
  marked,
  open,
  openBarcode,
  outline,
  PANELS,
  panel,
  pngChunks,
  projectName,
  type Rgb,
  readCells,
  readPixels,
  save,
  setFrames,
  settled,
  slowSeeks,
  svgCells,
  test,
  titleField,
} from './support.ts';

const problemsOf = async (page: Page, without: string[] = []) => {
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).disableRules(without).analyze();
  return violations.map(({ id, nodes }) => [id, nodes[0]?.html]);
};
/** How far the page could be scrolled. It never should be. */
const overflow = (page: Page) =>
  page.evaluate(() => {
    const { scrollWidth, scrollHeight, clientWidth, clientHeight } = document.documentElement;
    return { x: scrollWidth - clientWidth, y: scrollHeight - clientHeight };
  });
const widthOf = async (page: Page) => (await page.getByTestId('poster').boundingBox())?.width ?? 0;
/** The middle of every cell, in pixels of a file that is `width` pixels wide. */
const middles = (svg: string, width: number) => {
  const scale = width / Number(/viewBox="[-\d.]+ [-\d.]+ ([\d.]+) /.exec(svg)?.[1]);
  return svgCells(svg).map(
    (c) => [(c.x + c.w / 2) * scale, (c.y + c.h / 2) * scale].map(Math.floor) as [number, number],
  );
};

test('opens on a demo that says what it is @mobile', async ({ page }) => {
  await open(page);
  const note = page.getByText('it never leaves this browser');
  await expect(note).toBeInViewport({ ratio: 1 });
  await expect(projectName(page)).toContainText('Low Light Ferry');
  await expect(page.getByRole('img', { name: 'Poster “Low Light Ferry”' })).toBeVisible();
  await chooseArtwork(page, 'Barcode');
  await expect(page.locator(CELLS)).toHaveCount(72);
  expect(await overflow(page)).toEqual({ x: 0, y: 0 });
});

const sizes = [
  ['2:3', false, 'Barcode', 2000, 3000],
  ['3:4', false, 'Color field', 2250, 3000],
  ['Square', false, 'Color field', 3000, 3000],
  ['3:4', true, 'Skyline', 3000, 2250],
  ['9:16', true, 'Barcode', 3840, 2160],
] as const;
for (const [name, isWide, artwork, width, height] of sizes) {
  test(`exports matching ${width}x${height} ${artwork} files`, async ({ page }) => {
    await openBarcode(page);
    await chooseFormat(page, name, isWide);
    await chooseArtwork(page, artwork);
    const svg = await save(page, 'SVG');
    const png = await save(page, 'PNG');
    const cells = svgCells(svg.bytes.toString());
    expect(cells).toHaveLength(72);
    const points = middles(svg.bytes.toString(), width);
    for (const [bytes, type] of [
      [png.bytes, 'image/png'],
      [svg.bytes, 'image/svg+xml'],
    ] as const) {
      const image = await readPixels(page, bytes, type, points);
      expect([image.width, image.height]).toEqual([width, height]);
      expect(image.colors).toEqual(cells.map((c) => c.rgb));
    }
    // Every letter lies in the same place in both files, give or take antialiasing.
    const { worst, mean } = await comparePictures(page, png.bytes, svg.bytes);
    expect(mean).toBeLessThan(0.5);
    expect(worst).toBeLessThan(20);
  });
}

// Gradients, curves, pictures, clips and rotation take different routes to the two files.
for (const artwork of [
  ...['Strata', 'Horizon', 'Scenes', 'Squares', 'Rings', 'Contact sheet', 'Palette'],
  ...['Slit scan', 'Mosaic', 'Portholes', 'Orbits', 'Halftone', 'Lettering'],
]) {
  test(`draws ${artwork} alike in PNG and SVG`, async ({ page }) => {
    await open(page);
    await chooseFormat(page, '2:3');
    await chooseArtwork(page, artwork);
    const png = await save(page, 'PNG');
    const svg = await save(page, 'SVG');
    const { worst, mean, far } = await comparePictures(page, png.bytes, svg.bytes);
    expect(mean).toBeLessThan(0.5);
    // Its slices show a few pixels of small pictures at eight times their size, and browsers smooth
    // those in two ways. Slices that are one pixel off would make this share 0.03.
    if (artwork === 'Slit scan') expect(far).toBeLessThan(0.003);
    else expect(worst).toBeLessThan(20);
    // The comparison would notice another poster.
    await panel(page, 'Color');
    await page.getByRole('radio', { name: 'Charcoal' }).click();
    const other = await comparePictures(page, png.bytes, (await save(page, 'SVG')).bytes);
    expect(other.mean).toBeGreaterThan(5);
  });
}

test('exports a PNG in the size of the print, marked as 300 dpi', async ({ page }) => {
  await openBarcode(page);
  const svg = (await save(page, 'SVG')).bytes.toString();
  const { name, bytes } = await save(page, 'PNG');
  expect(name).toBe('Low Light Ferry.png');
  // 500 x 700 mm.
  const image = await readPixels(page, bytes, 'image/png', middles(svg, 5906));
  expect([image.width, image.height]).toEqual([5906, 8268]);
  expect(image.colors).toEqual(svgCells(svg).map((c) => c.rgb));

  const chunks = pngChunks(bytes);
  for (const { name, body, checksum } of chunks) {
    expect(crc32(body, crc32(name)), `checksum of ${name}`).toBe(checksum);
  }
  const names = chunks.map((chunk) => chunk.name);
  expect([names[0], names.at(-1)]).toEqual(['IHDR', 'IEND']);
  expect(names.filter((name) => name === 'pHYs')).toHaveLength(1);
  expect(names.indexOf('pHYs')).toBeLessThan(names.indexOf('IDAT'));
  const density = chunks[names.indexOf('pHYs')]?.body as Buffer;
  // Pixels per meter across and down, and the code for the meter.
  expect([density.readUInt32BE(0), density.readUInt32BE(4), density[8]]).toEqual([11811, 11811, 1]);
});

test('shows the poster alone on request, larger, and comes back', async ({ page }) => {
  await open(page);
  const before = await widthOf(page);
  await page.getByRole('button', { name: 'Show the poster alone' }).click();
  for (const part of ['.toolbar', '.timeline', '.panels']) {
    await expect(page.locator(part)).toHaveCount(0);
  }
  await expect.poll(() => widthOf(page)).toBeGreaterThan(before);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Film', exact: true })).toBeVisible();
  await expect.poll(() => widthOf(page)).toBeCloseTo(before, 0);

  const back = page.getByRole('button', { name: 'Back to editing' });
  await page.keyboard.press('p');
  await expect(back).toBeFocused();
  await page.keyboard.press('p');
  await expect(page.getByRole('button', { name: 'Show the poster alone' })).toBeFocused();
  // It is a letter like any other in a field, and can be turned off for dictation.
  await panel(page, 'Words');
  await titleField(page).press('p');
  await expect(page.locator('.timeline')).toBeVisible();
  await page.getByRole('button', { name: 'Frameprint menu' }).click();
  await page.getByRole('menuitem', { name: 'Keyboard shortcuts' }).click();
  await page.getByRole('switch', { name: 'Shortcuts of a single key' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('.stage').focus();
  await page.keyboard.press('p');
  await expect(page.locator('.timeline')).toBeVisible();
  await expect(back).toHaveCount(0);
});

test('magnifies the poster to its real size and moves around in it', async ({ page }) => {
  await openBarcode(page);
  const before = await marked(page).getAttribute('aria-valuetext');
  // A closed list, which has the focus now, takes letters to jump to an entry.
  await page.locator('.stage').focus();
  await page.keyboard.press('p');
  await expect(page.getByRole('button', { name: 'Back to editing' })).toBeFocused();
  await page.keyboard.press('1');
  // 500 mm at 96 pixels to an inch.
  await expect.poll(() => widthOf(page)).toBeCloseTo(1889.8, 0);
  const place = async () => {
    const box = await page.getByTestId('poster').boundingBox();
    return [box?.x ?? 0, box?.y ?? 0] as const;
  };
  // It opens on the middle of the sheet.
  const [left, top] = await place();
  expect(left + 1889.8 / 2).toBeCloseTo(720, -1);
  // A drag moves the sheet by as much, and marks no frame.
  await page.mouse.move(700, 400);
  await page.mouse.down();
  await page.mouse.move(600, 460, { steps: 5 });
  await page.mouse.up();
  await expect.poll(place).toEqual([left - 100, top + 60]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect.poll(place).toEqual([left - 180, top - 20]);
  // Its edge stops at the edge of the window.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(async () => (await place())[0]).toBe(12);
  await page.keyboard.press('0');
  await expect(page.getByTestId('poster')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(marked(page)).toHaveAttribute('aria-valuetext', before as string);
});

test('shows the poster alone on a phone, and magnifies it with two fingers @mobile', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Phone layout');
  await open(page);
  const before = await widthOf(page);
  await page.getByRole('button', { name: 'Show the poster alone' }).tap();
  await expect(page.locator('.panels')).toHaveCount(0);
  await expect.poll(() => widthOf(page)).toBeGreaterThan(before);
  expect(await problemsOf(page)).toEqual([]);
  const alone = await widthOf(page);
  const client = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', apart: number) =>
    client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        type === 'touchEnd' ? [] : [195 - apart, 195 + apart].map((x, id) => ({ x, y: 420, id })),
    });
  await touch('touchStart', 40);
  for (const apart of [50, 65, 80]) await touch('touchMove', apart);
  await touch('touchEnd', 0);
  await expect.poll(async () => (await widthOf(page)) / alone).toBeCloseTo(2, 1);
  expect(await overflow(page)).toEqual({ x: 0, y: 0 });
  await page.getByRole('button', { name: 'Back to editing' }).tap();
  await expect(page.getByRole('button', { name: 'Show the poster alone' })).toBeFocused();
});

test('opens the title for editing from the poster', async ({ page }) => {
  await open(page);
  // The letters themselves have gaps, and a click between them counts as well.
  const box = await layer(page, 'title').boundingBox();
  if (!box) throw new Error('No title');
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(titleField(page)).toBeFocused();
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
    const before = await outline(page, 'title');
    await panel(page, 'Words');
    await titleField(page).fill(title);
    await expect.poll(() => outline(page, 'title')).not.toBe(before);
    await idle(page);
    const svg = (await save(page, 'SVG')).bytes.toString();
    const found = await page.evaluate((text) => {
      const file = new DOMParser().parseFromString(text, 'image/svg+xml');
      const letters = file.querySelectorAll('path').length;
      return {
        broken: file.querySelector('parsererror') !== null,
        foreign: file.querySelectorAll('script, [onerror], foreignObject, image[href="x"]').length,
        letters: letters > 0,
        name: file.querySelector('title')?.textContent,
        preview: document.querySelectorAll('.poster :is(script, [onerror], image[href="x"])')
          .length,
        hacked: 'hacked' in window,
      };
    }, svg);
    expect(found).toEqual({
      ...{ broken: false, foreign: 0, letters: true, name: title, preview: 0, hacked: false },
    });
  });
}

test('needs no font for the SVG, and escapes its title', async ({ page }) => {
  await open(page);
  await panel(page, 'Words');
  await titleField(page).fill('Fog & <Tide>');
  await idle(page);
  const { name, bytes } = await save(page, 'SVG');
  const svg = bytes.toString();
  expect(name).toMatch(/^Fog & Tide\.svg$/);
  expect(svg).toContain('<title>Fog &amp; &lt;Tide&gt;</title>');
  // Letters are shapes, and nothing is fetched from anywhere.
  expect(svg).not.toMatch(/<text|font-face|font-family|@import/);
  expect(svg.replaceAll(/xmlns(:\w+)?="[^"]*"/g, '')).not.toMatch(/https?:|url\((?!#)/);
});

test('sets letters its own fonts lack alike in both files', async ({ page }) => {
  await open(page);
  await chooseFormat(page, '2:3');
  const before = await outline(page, 'title');
  await panel(page, 'Words');
  await titleField(page).fill('Ночь Νύχτα');
  await expect.poll(() => outline(page, 'title')).not.toBe(before);
  await idle(page);
  const png = await save(page, 'PNG');
  const svg = await save(page, 'SVG');
  const { worst, mean } = await comparePictures(page, png.bytes, svg.bytes);
  expect(mean).toBeLessThan(0.5);
  expect(worst).toBeLessThan(20);
});

test('applies the title, paper, count and color method', async ({ page }) => {
  await openBarcode(page);
  await panel(page, 'Words');
  await titleField(page).fill('Night Crossing');
  await expect(page.getByRole('img', { name: /^Poster “Night Crossing”/ })).toBeVisible();
  await titleField(page).fill('');
  await expect(page.getByRole('img', { name: /^Poster without a title/ })).toBeVisible();
  await expect.poll(() => outline(page, 'title')).toBe('');

  await panel(page, 'Color');
  await page.getByRole('radio', { name: 'Charcoal' }).click();
  await expect(page.locator('.poster .paper')).toHaveAttribute('fill', '#1b1b1c');

  await panel(page, 'Sheet');
  await page.getByRole('switch', { name: /^Say how it was made/ }).click();

  await setFrames(page, 120);
  await expect(page.locator(CELLS)).toHaveCount(120);
  await setFrames(page, 24);
  await expect(page.locator(CELLS)).toHaveCount(24);
  const fills = () =>
    page.locator(CELLS).evaluateAll((all) => all.map((r) => r.getAttribute('fill')));
  const average = await fills();
  const facts = await outline(page, 'facts');
  await panel(page, 'Artwork');
  await chooseColor(page, 'Dominant');
  await expect.poll(fills).not.toEqual(average);
  // The poster says how its colors were read.
  await expect.poll(() => outline(page, 'facts')).not.toBe(facts);
});

test('hover names a frame, a click marks it, and neither is exported', async ({ page }) => {
  await openBarcode(page);
  const clean = await save(page, 'SVG');
  const at = async (index: number) => {
    const box = await page.locator(CELLS).nth(index).boundingBox();
    if (!box) throw new Error('No cell');
    return [box.x + box.width / 2, box.y + 40] as const;
  };
  await page.mouse.click(...(await at(25)));
  // 96 s in 72 parts: the middle of the 26th.
  await expect(marked(page)).toHaveAttribute('aria-valuetext', /^0:34\.0, #[0-9A-F]{6}/);
  const text = await marked(page).getAttribute('aria-valuetext');
  await page.mouse.move(...(await at(53)), { steps: 4 });
  await expect(page.locator('.hover-tag')).toHaveText(/^1:1\d\.\d$/);
  await expect(marked(page)).toHaveAttribute('aria-valuetext', text as string);
  // On the way to the panels other frames are crossed. The marked one stays.
  await page.getByRole('tab', { name: 'Color', exact: true }).hover();
  await expect(page.locator('.hover-tag')).toHaveCount(0);
  await expect(marked(page)).toHaveAttribute('aria-valuetext', text as string);
  await page.keyboard.press('Escape');
  await marked(page).focus();
  await page.keyboard.press('End');
  await expect(marked(page)).toHaveAttribute('aria-valuetext', /^1:3\d\.\d, #[0-9A-F]{6}/);
  expect((await save(page, 'SVG')).bytes.equals(clean.bytes)).toBe(true);
});

test('leaves the arrow keys to the controls that need them', async ({ page }) => {
  await open(page);
  await panel(page, 'Artwork');
  const before = await marked(page).inputValue();
  await page.getByRole('radio', { name: 'Strata', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Strata', exact: true })).not.toBeChecked();
  expect(await marked(page).inputValue()).toBe(before);
  // The film has an end, and stays there.
  await marked(page).focus();
  await page.keyboard.press('End');
  await page.locator('.stage').focus();
  await page.keyboard.press('ArrowRight');
  await expect(marked(page)).toHaveValue('119');
});

test('says what each reading of a frame means @mobile', async ({ page }) => {
  await open(page);
  await chooseArtwork(page, 'Barcode');
  await page.getByRole('combobox', { name: 'Color of a frame' }).click();
  for (const text of [
    'Average: all light mixed',
    'Dominant: the largest group',
    'Vivid: the color that stands out',
  ]) {
    await expect(page.getByRole('option', { name: text })).toBeInViewport({ ratio: 1 });
  }
});

test('undoes a typed title as one step', async ({ page }) => {
  await open(page);
  await panel(page, 'Words');
  await titleField(page).focus();
  await page.keyboard.press('End');
  await page.keyboard.type(' At Dawn');
  await expect(titleField(page)).toHaveValue('Low Light Ferry At Dawn');
  await page.getByRole('button', { name: 'Undo title' }).click();
  await expect(titleField(page)).toHaveValue('Low Light Ferry');
  await expect(page.getByText('Undone: title')).toHaveRole('status');
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
});

test('has no accessibility problems in messages, dialogs and lists @mobile', async ({ page }) => {
  await open(page);
  await importFile(page, 'unsupported-codec.mp4');
  await expect(page.getByRole('alert')).toBeVisible();
  expect(await problemsOf(page)).toEqual([]);
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await chooseArtwork(page, 'Barcode');
  await page.getByRole('combobox', { name: 'Color of a frame' }).click();
  await expect(page.getByRole('listbox')).toBeVisible();
  // An open list lies outside of the landmarks, like that of a browser. No rule of WCAG forbids it.
  expect(await problemsOf(page, ['region'])).toEqual([]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Export' })).toBeVisible();
  expect(await problemsOf(page)).toEqual([]);
});

test('imports, marks and exports by touch @mobile', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch flow');
  await openBarcode(page);
  await chooseFormat(page, '2:3');
  await importFilm(page, 'six-colors.mp4');
  const last = await page.locator(CELLS).last().boundingBox();
  if (!last) throw new Error('No cells');
  await page.touchscreen.tap(last.x + last.width / 2, last.y + 30);
  await page.touchscreen.tap(5, last.y + 30);
  await closePanel(page);
  await expect(marked(page)).toHaveAttribute('aria-valuetext', /^0:05\.9, #/);
  const [first] = await readCells(page);
  const { bytes } = await save(page, 'PNG');
  const { width, height, colors } = await readPixels(page, bytes, 'image/png', [
    [Math.floor(((first?.x ?? 0) + 1) * 2), 900],
  ]);
  expect([width, height]).toEqual([2000, 3000]);
  expectNear(colors[0] as Rgb, [200, 30, 30]);
});

test('moves nothing when reduced motion is requested @mobile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const moving = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('*')]
        .filter((element) => {
          const { transitionDuration, animationName, animationDuration } =
            getComputedStyle(element);
          const lasts = (times: string) => times.split(',').some((t) => Number.parseFloat(t) > 0);
          return (
            lasts(transitionDuration) || (animationName !== 'none' && lasts(animationDuration))
          );
        })
        .map((element) => element.className),
    );
  expect(await moving()).toEqual([]);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Export' })).toBeVisible();
  expect(await moving()).toEqual([]);
});

test('scrolls every focused setting fully into view on a short screen', async ({
  page,
  problems,
}) => {
  // The tooltip of a focused button follows it while the panel scrolls.
  allow(problems, FOLLOWS_SCROLL);
  await page.setViewportSize({ width: 1366, height: 600 });
  await open(page);
  // The settings of what is selected have a column of their own, after those of the panel.
  const art = await layer(page, 'art').boundingBox();
  if (!art) throw new Error('No artwork');
  await page.mouse.click(art.x + art.width / 3, art.y + art.height / 3);
  await expect(page.locator('.inspector')).toBeVisible();
  await panel(page, 'Artwork');
  const seen = new Set<string>();
  /** How much of the focused control lies outside of what scrolls it, or outside the window. */
  const hiddenPart = () =>
    page.evaluate(() => {
      const active = document.activeElement;
      const area = active?.closest('.panel-body, .inspector');
      if (!active || !area) return null;
      const field = active.closest('.range, .art-option, .text-field, .toggle') ?? active;
      const [box, room] = [field.getBoundingClientRect(), area.getBoundingClientRect()];
      const bottom = Math.min(room.bottom, innerHeight);
      return {
        name: `${area.className} ${field.className}`,
        by: Math.max(room.top - box.top, box.bottom - bottom),
      };
    });
  await page.getByRole('tab', { name: 'Artwork', exact: true }).focus();
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    const field = await hiddenPart();
    if (!field) continue;
    seen.add(field.name);
    // WebKit scrolls there smoothly.
    await expect
      .poll(async () => (await hiddenPart())?.by, { message: field.name })
      .toBeLessThanOrEqual(1);
  }
  expect(seen.size).toBeGreaterThanOrEqual(5);
  expect([...seen].some((name) => name.startsWith('inspector'))).toBe(true);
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
    /** Looks at what a click in the middle of every button would hit. */
    const unreachable = () =>
      page.evaluate(() =>
        [
          ...document.querySelectorAll(
            '.toolbar button, .job button, .rail button, .view-bar button',
          ),
        ]
          .filter((button) => button.checkVisibility())
          .filter((button) => {
            button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            const { left, right, top, bottom } = button.getBoundingClientRect();
            const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
            // While a job is shown, it may lie over the buttons of the view, which have keys.
            const isUnderJob = hit?.closest('.job') && button.closest('.view-bar');
            return !(button.contains(hit) || isUnderJob) || right > innerWidth + 1 || left < -1;
          })
          .map((button) => button.getAttribute('aria-label') ?? button.textContent),
      );
    await importFile(page, 'six-colors.webm');
    await expectReading(page, 'six-colors.webm');
    expect(await unreachable()).toEqual([]);
    await expect(cancel(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('progressbar')).toBeInViewport({ ratio: 1 });
    await cancel(page).click();
    await expect(projectName(page)).toContainText('Low Light Ferry');
    await page.getByRole('button', { name: 'Dismiss' }).click();
    expect(await unreachable()).toEqual([]);
    // With the open panel closed, the poster is large enough to be judged.
    const tab = page.getByRole('tab', { selected: true });
    if ((await tab.count()) > 0) await tab.click();
    const least = height > 300 ? 130 : 80;
    await expect
      .poll(async () => {
        const box = await page.getByTestId('poster').boundingBox();
        return Math.min(box?.width ?? 0, box?.height ?? 0);
      })
      .toBeGreaterThan(least);
    expect((await overflow(page)).x).toBe(0);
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
    for (const [name, isWide] of [
      ['2:3', false],
      ['9:16', true],
    ] as const) {
      await chooseFormat(page, name, isWide);
      await expect(page.getByTestId('poster')).toBeInViewport({ ratio: 0.99 });
      expect(await overflow(page)).toEqual({ x: 0, y: 0 });
    }
    for (const name of [...PANELS, 'Type'] as const) {
      await panel(page, name);
      const small = await page
        .getByRole('button')
        .or(page.getByRole('tab'))
        .evaluateAll((all) =>
          all
            .filter((b) => {
              const { width: w, height: h } = b.getBoundingClientRect();
              return w > 0 && Math.min(w, h) < 24;
            })
            .map((b) => b.outerHTML.slice(0, 120)),
        );
      expect(small, name).toEqual([]);
    }
  });
}

test('reaches every setting of a letterboxed film on a small phone @mobile', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Phone layout');
  await page.setViewportSize({ width: 320, height: 568 });
  await open(page);
  await importFilm(page, 'letterboxed.mp4');
  await panel(page, 'Film');
  const bars = page.getByRole('switch', { name: 'Black bars are part of the picture' });
  await bars.tap();
  await expect(bars).toBeChecked();
  await expect(bars).toBeInViewport({ ratio: 1 });
  await idle(page);
  for (const part of [...PANELS, 'Type'] as const) {
    await panel(page, part);
    const name = part === 'Type' ? 'Text' : part;
    const sideways = await page
      // By its name: the panel from before may still be on its way out.
      .getByRole('tabpanel', { name })
      .evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(sideways, name).toBeLessThanOrEqual(0);
  }
  await panel(page, 'Film');
  await framesField(page).scrollIntoViewIfNeeded();
  await expect(framesField(page)).toBeInViewport({ ratio: 1 });
  // The longest words of the row for scenes, in a film that has several.
  await importFilm(page, 'six-colors.mp4');
  await closePanel(page);
  const count = page.getByText(/^Scene \d of 6$/);
  await expect(count).toBeVisible();
  const film = page.getByRole('region', { name: 'Film', exact: true });
  for (const part of [film, count]) {
    const spare = await part.evaluate(({ clientWidth, scrollWidth }) => clientWidth - scrollWidth);
    expect(spare).toBeGreaterThanOrEqual(0);
  }
  // On a phone as low as this one, the poster has the room of the picture at first.
  await page.getByRole('button', { name: 'Show the picture and its colors' }).tap();
  await frameOptions(page);
  const only = page.getByRole('button', { name: 'Only this scene' });
  await only.scrollIntoViewIfNeeded();
  await expect(only).toBeInViewport({ ratio: 1 });
});

test('changes panels without covering the poster @mobile', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch flow');
  await open(page);
  const poster = page.getByTestId('poster');
  const before = await poster.boundingBox();
  for (const name of ['Artwork', 'Color', 'Text', 'Sheet', 'Layers', 'Film'] as const) {
    await page.getByRole('tab', { name, exact: true }).tap();
    const open = page.getByRole('tabpanel', { name, exact: true });
    await expect(open).toBeVisible();
    expect(await poster.boundingBox()).toEqual(before);
    const top = (await open.boundingBox())?.y ?? 0;
    expect(top).toBeGreaterThanOrEqual((before?.y ?? 0) + (before?.height ?? 0));
  }
  // The film takes as much room as a panel, so the poster stays in its place.
  await closePanel(page);
  const apart = async () => ((await poster.boundingBox())?.height ?? 0) - (before?.height ?? 0);
  await expect.poll(async () => Math.abs(await apart())).toBeLessThan(8);
  const trigger = page.getByRole('button', { name: 'Export', exact: true });
  await trigger.tap();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});
