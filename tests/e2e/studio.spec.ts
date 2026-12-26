import { copyFile, readFile, rm } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import {
  allow,
  chooseArtwork,
  engineOf,
  expect,
  expectImported,
  FOLLOWS_SCROLL,
  fixture,
  idle,
  importFilm,
  layer,
  menu,
  nameOf,
  open,
  outline,
  PANELS,
  panel,
  REEL,
  save,
  settled,
  TOLERANCE,
  test,
} from './support.ts';

test('shows a film that was shot upright the right way up', async ({ page }) => {
  await open(page);
  await importFilm(page, 'upright.mp4');
  const seen = await page
    .locator('.film-slot img')
    .first()
    .evaluate(async (image: HTMLImageElement) => {
      await image.decode();
      const { naturalWidth: width, naturalHeight: height } = image;
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('No canvas');
      context.drawImage(image, 0, 0);
      const at = (y: number) => [...context.getImageData(width / 2, height * y, 1, 1).data];
      return { aspect: width / height, top: at(0.2), bottom: at(0.8) };
    });
  expect(seen.aspect).toBeCloseTo(9 / 16, 1);
  // Red above, blue below. The stored pictures lie on their side.
  expect(seen.top[0]).toBeGreaterThan((seen.top[2] ?? 0) + 100);
  expect(seen.bottom[2]).toBeGreaterThan((seen.bottom[0] ?? 0) + 100);
});

test('keeps the choices for a file in their place while its preview is drawn', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await open(page);
  // The preview is above the choices. If it changes its height, a click on one of them can miss.
  await page.evaluate(() => {
    const places = new Set<number>();
    Object.assign(window, { places });
    const look = () => {
      const choices = document.querySelector<HTMLElement>('.export [role=radiogroup]');
      if (choices) places.add(choices.offsetTop);
      requestAnimationFrame(look);
    };
    look();
  });
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const isDrawn = () =>
    page.getByRole('img', { name: 'How the file will look' }).evaluate((element) => {
      const context = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      context?.drawImage(element as HTMLCanvasElement, 0, 0, 1, 1);
      return (context?.getImageData(0, 0, 1, 1).data[3] ?? 0) > 0;
    });
  await expect.poll(isDrawn).toBe(true);
  const places = await page.evaluate(async () => {
    await new Promise((then) => requestAnimationFrame(() => requestAnimationFrame(then)));
    return [...(window as unknown as { places: Set<number> }).places];
  });
  expect(places).toHaveLength(1);
});

test('needs no further script, on a phone or when the window narrows', async ({
  page,
  baseURL,
}) => {
  // Fails every request but those for the page itself and the files its HTML names.
  const html = await (await page.request.get(baseURL as string)).text();
  await page.route(/\.js(\?|$)/, (route) =>
    html.includes(new URL(route.request().url()).pathname) ? route.continue() : route.abort(),
  );
  await page.setViewportSize({ width: 390, height: 664 });
  await open(page);
  expect((await save(page, 'SVG')).name).toBe('Low Light Ferry.svg');
  for (const [item, title] of [
    ['Projects', 'Projects'],
    ['Keyboard shortcuts', 'Keyboard shortcuts'],
  ] as const) {
    await menu(page, item);
    await expect(page.getByRole('dialog', { name: title })).toBeVisible();
    await page.keyboard.press('Escape');
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await panel(page, 'Words');
  await page.getByLabel('Title', { exact: true }).fill('Typed Before');
  await page.setViewportSize({ width: 590, height: 900 });
  await expect(page.getByRole('img', { name: /Typed Before/ })).toBeVisible();
  await idle(page);
  expect((await save(page, 'SVG')).name).toBe('Typed Before.svg');
});

test('works on after the server is gone', async ({ page, problems }) => {
  // Browsers log what they could not fetch, which is the point of this test. Firefox also logs a
  // note about itself whenever a page, and not a worker, uses a CompressionStream.
  allow(problems, /Failed to load resource|ERR_FAILED|execution of microtasks on this page was/);
  await open(page);
  await page.route(/^http/, (route) => route.abort());
  // Without the worker, the film is read from a video player, which seeks to every frame.
  test.slow();
  await importFilm(page, 'six-colors.webm', 60_000);
  await panel(page, 'Artwork');
  for (const name of ['Contact sheet', 'Rings']) {
    await page.getByRole('radio', { name, exact: true }).click();
    await expect(page.getByRole('radio', { name, exact: true })).toBeChecked();
  }
  await page.setViewportSize({ width: 590, height: 900 });
  await idle(page);
  expect((await save(page, 'SVG')).bytes.toString()).toContain('<path');
  expect((await save(page, 'PNG')).bytes.subarray(1, 4).toString()).toBe('PNG');
  expect((await save(page, 'PDF')).bytes.subarray(0, 5).toString()).toBe('%PDF-');

  // The page makes the file itself now, and still listens meanwhile.
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('radio', { name: 'PNG', exact: true }).click();
  let downloads = 0;
  page.on('download', () => downloads++);
  await dialog.getByRole('button', { name: 'Save PNG' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog.getByRole('button', { name: 'Save PNG' })).toBeEnabled();
  await expect(dialog.getByText(/^Saved /)).toHaveCount(0);
  expect(downloads).toBe(0);
});

test('marks other frames with the arrow keys, and copies what is read from one @chromium', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  const marked = page.getByRole('slider', { name: 'Marked frame' });
  const at = async () => Number(await marked.inputValue());
  const first = await at();
  await page.keyboard.press('ArrowRight');
  expect(await at()).toBe(first + 1);
  await expect(page.getByText(/^Frame at \d:\d\d\.\d, #[0-9a-f]{6}$/)).toHaveRole('status');
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await at()).toBe(first - 9);
  const copy = page.getByRole('button', { name: /^Copy #[0-9a-f]{6}, the/ });
  const hex = /#[0-9a-f]{6}/.exec((await copy.getAttribute('aria-label')) ?? '')?.[0];
  await copy.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(hex);
  // With something selected, the same keys move that instead.
  await page.keyboard.press('Control+a');
  await page.locator('.stage').focus();
  await page.keyboard.press('ArrowRight');
  expect(await at()).toBe(first - 9);
});

test('resets the design in one step, and keeps the words', async ({ page }) => {
  await open(page);
  await panel(page, 'Words');
  await page.getByLabel('Title', { exact: true }).fill('Night Ferry');
  await idle(page);
  const usual = await outline(page, 'title');
  await panel(page, 'Artwork');
  await page.getByRole('radio', { name: 'Rings', exact: true }).click();
  await panel(page, 'Sheet');
  await page.getByRole('radio', { name: 'Headline', exact: true }).click();
  await expect.poll(() => outline(page, 'title')).not.toBe(usual);
  const own = await outline(page, 'title');
  await menu(page, 'Reset the design');
  await expect.poll(() => outline(page, 'title')).toBe(usual);
  await page.keyboard.press('Control+z');
  await expect.poll(() => outline(page, 'title')).toBe(own);
});

test.describe('type in the production build', () => {
  test('sets the title as outlines, in fonts of every kind', async ({ page, problems }) => {
    allow(problems, FOLLOWS_SCROLL);
    const files: string[] = [];
    page.on('response', (response) => {
      if (/\.(wasm|woff2)$/.test(response.url())) files.push(response.url());
    });
    await open(page);
    // Text that is still text would mean that HarfBuzz or the font did not arrive.
    await expect(page.locator('.poster text')).toHaveCount(0);
    const first = await outline(page, 'title');
    expect(first.length).toBeGreaterThan(200);
    expect(files.some((url) => url.endsWith('.wasm'))).toBe(true);
    expect(files.some((url) => url.includes('/fonts/archivo/'))).toBe(true);

    await panel(page, 'Type');
    const seen = new Set([first]);
    // One with several axes, one whose name is reserved, and one with a single weight.
    for (const name of ['Fraunces', 'Bluu Next', 'Anton']) {
      await page.getByRole('combobox', { name: 'Font' }).first().click();
      await page
        .getByRole('combobox', { name: 'Search fonts' })
        .or(page.getByLabel('Search fonts'))
        .fill(name);
      await page.getByRole('option', { name }).first().click();
      await idle(page);
      await expect.poll(async () => seen.has(await outline(page, 'title'))).toBe(false);
      seen.add(await outline(page, 'title'));
      await expect(page.locator('.poster text')).toHaveCount(0);
    }
  });

  test('sets letters that the font lacks in a stand-in', async ({ page }) => {
    await open(page);
    await panel(page, 'Words');
    for (const title of ['Ночной паром', 'القطار', 'रात की नाव']) {
      const before = await outline(page, 'title');
      await page.getByLabel('Title', { exact: true }).fill(title);
      await expect.poll(() => outline(page, 'title')).not.toBe(before);
      await idle(page);
      await expect(page.locator('.poster text')).toHaveCount(0);
    }
    // No bundled font has these. The system draws them, and the export says what that means.
    const note = page.getByText('Some letters come from the fonts of this device');
    const openSvg = async () => {
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Export' });
      await dialog.getByRole('radio', { name: 'SVG', exact: true }).click();
    };
    await openSvg();
    await expect(page.getByText('so no fonts are needed')).toBeVisible();
    await expect(note).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByLabel('Title', { exact: true }).fill('夜の船');
    await expect(page.locator('.poster text')).not.toHaveCount(0);
    await openSvg();
    await expect(note).toBeVisible();
  });
});

test.describe('files', () => {
  /** Width and height as the file itself gives them. */
  const pngSize = (bytes: Buffer) => [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];

  for (const kind of ['PNG', 'PDF', 'SVG', 'JPEG', 'WebP']) {
    test(`writes a ${kind} of the poster`, async ({ page, browserName }) => {
      await open(page);
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Export' });
      await dialog.getByRole('radio', { name: kind, exact: true }).click();
      if (kind !== 'PDF' && kind !== 'SVG') {
        const field = dialog.getByLabel('Resolution');
        await field.fill('100');
        await field.press('Tab');
        await expect(dialog.getByText('1969 × 2756 px')).toBeVisible();
      }
      const problem = dialog.getByRole('alert');
      // Firefox saves a WebP and then shows it in a tab, which takes the place of the event.
      const saved =
        browserName === 'firefox' && kind === 'WebP'
          ? page.context().waitForEvent('page', (tab) => tab.url().startsWith('file:'))
          : page.waitForEvent('download');
      const pending = Promise.race([saved, problem.waitFor({ timeout: 30_000 }).then(() => null)]);
      await dialog.getByRole('button', { name: `Save ${kind}` }).click();
      const file = await pending;
      if (!file) {
        // Safari cannot write WebP, and has to say so. Nothing else may fail anywhere.
        expect([browserName, kind]).toEqual(['webkit', 'WebP']);
        await expect(problem).toContainText("can't write WebP");
        return;
      }
      const path = 'path' in file ? await file.path() : fileURLToPath(file.url());
      const suggested = 'path' in file ? file.suggestedFilename() : basename(path);
      const name = await nameOf(page, suggested);
      expect(name).toBe(`Low Light Ferry.${kind === 'JPEG' ? 'jpg' : kind.toLowerCase()}`);
      const bytes = await readFile(path);
      // Playwright takes that tab for a navigation that never ends, so the text is read directly.
      await expect.poll(() => dialog.innerText()).toContain(`Saved ${name}`);
      const start = bytes.subarray(0, 16).toString('latin1');
      if (kind === 'PNG') {
        expect(start).toContain('PNG');
        expect(pngSize(bytes)).toEqual([1969, 2756]);
      }
      if (kind === 'PDF') {
        expect(start).toContain('%PDF-');
        expect(bytes.subarray(-32).toString('latin1')).toContain('%%EOF');
      }
      if (kind === 'SVG') expect(bytes.toString()).toContain('width="500mm"');
      if (kind === 'JPEG') expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
      if (kind === 'WebP') expect(start.startsWith('RIFF')).toBe(true);
      // A sheet that nothing was painted on would be far smaller than this.
      expect(bytes.length).toBeGreaterThan(8000);
    });
  }

  test('paints the same colors into a PNG as on screen', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export' });
    const field = dialog.getByLabel('Resolution');
    await field.fill('72');
    await field.press('Tab');
    const pending = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Save PNG' }).click();
    const png = await readFile(await (await pending).path());
    // The browser draws the poster in the page once more, and both are compared at full size. Browsers
    // shrink pictures and drawings each in their own way, so nothing is scaled before it is read.
    const apart = await page.evaluate(async (data) => {
      const [width, height] = [1417, 1984];
      const pixels = async (href: string) => {
        const image = new Image();
        image.src = href;
        await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width, height });
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('No canvas');
        context.drawImage(image, 0, 0, width, height);
        return { data: context.getImageData(0, 0, width, height).data, of: image.naturalWidth };
      };
      const svg = document.querySelector('.poster') as SVGSVGElement;
      const copy = svg.cloneNode(true) as SVGSVGElement;
      copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      copy.setAttribute('width', String(width));
      copy.setAttribute('height', String(height));
      const source = new XMLSerializer().serializeToString(copy);
      const [file, screen] = await Promise.all([
        pixels(`data:image/png;base64,${data}`),
        pixels(`data:image/svg+xml,${encodeURIComponent(source)}`),
      ]);
      const [a, b] = [file.data, screen.data];
      const around = [-8, 8, -8 * width, 8 * width];
      const colors = new Set<string>();
      let [sum, flat, worst] = [0, 0, 0];
      for (let i = 0; i < a.length; i++) sum += Math.abs((a[i] as number) - (b[i] as number));
      for (let y = 2; y < height - 2; y += 4) {
        for (let x = 2; x < width - 2; x += 4) {
          const at = (y * width + x) * 4;
          // Away from every edge, only the color itself can differ.
          const isFlat = [a, b].every((of) =>
            around.every((next) => [0, 1, 2].every((c) => of[at + next + c] === of[at + c])),
          );
          if (!isFlat) continue;
          flat++;
          colors.add([a[at], a[at + 1], a[at + 2]].join());
          for (let c = 0; c < 3; c++) {
            worst = Math.max(worst, Math.abs((a[at + c] as number) - (b[at + c] as number)));
          }
        }
      }
      return { of: file.of, mean: sum / a.length, flat, worst, colors: colors.size };
    }, png.toString('base64'));
    expect(apart.of).toBe(1417);
    expect(apart.flat).toBeGreaterThan(50_000);
    expect(apart.colors).toBeGreaterThan(5);
    expect(apart.worst).toBeLessThanOrEqual(1);
    expect(apart.mean).toBeLessThan(0.2);
  });
});

test.describe('working on a poster', () => {
  test('reads a film and puts its colors on the poster', async ({ page }) => {
    await open(page);
    await importFilm(page, 'six-colors.mp4');
    await expect(page.locator('.project-name')).toContainText('Six Colors');
    const marked = page.getByRole('slider', { name: 'Marked frame' });
    await marked.focus();
    await page.keyboard.press('Home');
    const colorOf = async () => {
      const text = (await marked.getAttribute('aria-valuetext')) ?? '';
      const hex = /#([0-9a-f]{6})/i.exec(text)?.[1] ?? '';
      return [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    };
    const last = Number(await marked.getAttribute('max'));
    // The middle of each of the six seconds.
    for (const [second, color] of REEL.entries()) {
      await marked.fill(String(Math.round(((second + 0.5) / 6) * last)));
      const found = await colorOf();
      for (const [i, value] of color.entries()) {
        expect(Math.abs((found[i] as number) - value), `second ${second}`).toBeLessThanOrEqual(
          TOLERANCE,
        );
      }
    }
    await page.keyboard.press('Control+z');
    await expect(page.locator('.project-name')).not.toContainText('Six Colors');
  });

  test('moves the title by hand in one step, and puts it back', async ({ page }) => {
    await open(page);
    const title = layer(page, 'title');
    const box = await title.boundingBox();
    if (!box) throw new Error('The title is not on the page.');
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 60, { steps: 5 });
    await page.mouse.move(x, y - 120, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await title.boundingBox())?.y).toBeLessThan(box.y - 90);
    // It keeps its size: the layout must not leave a jump behind.
    expect(Math.abs(((await title.boundingBox())?.height ?? 0) - box.height)).toBeLessThan(2);
    await expect(page.getByRole('heading', { name: 'Title' }).first()).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await title.boundingBox())?.y).toBeCloseTo(box.y, 0);
  });

  test('selects with a frame, and works from the menu of the right button', async ({ page }) => {
    await open(page);
    const poster = await page.getByTestId('poster').boundingBox();
    if (!poster) throw new Error('There is no poster on the page.');
    const selected = page.locator('.outline:not(.quiet)');
    // From beside the sheet across the title and the facts, which both are below the artwork.
    await page.mouse.move(poster.x - 20, poster.y + poster.height + 10);
    await page.mouse.down();
    await page.mouse.move(poster.x + poster.width - 30, poster.y + poster.height * 0.88, {
      steps: 6,
    });
    await expect(page.locator('.selecting')).toBeVisible();
    await page.mouse.up();
    await expect(page.locator('.selecting')).toHaveCount(0);
    await expect(selected).toHaveCount(2);

    const title = await layer(page, 'title').boundingBox();
    if (!title) throw new Error('The title is not on the page.');
    await page.keyboard.press('Escape');
    await expect(selected).toHaveCount(0);
    await page.mouse.click(title.x + title.width / 2, title.y + title.height / 2, {
      button: 'right',
    });
    await expect(selected).toHaveCount(1);
    await page.getByRole('menuitem', { name: 'Remove' }).click();
    await expect(layer(page, 'title')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(layer(page, 'title')).toHaveCount(1);
  });

  test('makes the film higher, and keeps it so', async ({ page }) => {
    await open(page);
    const strip = page.locator('.strip');
    const height = async () => (await strip.boundingBox())?.height ?? 0;
    const usual = await height();
    const edge = page.getByRole('separator', { name: 'Height of the film' });
    const box = await edge.boundingBox();
    if (!box) throw new Error('The film has no edge.');
    await page.mouse.move(box.x + 300, box.y + 5);
    await page.mouse.down();
    await page.mouse.move(box.x + 300, box.y - 75, { steps: 4 });
    await page.mouse.up();
    await expect.poll(height).toBeCloseTo(usual + 80, 0);
    await edge.press('ArrowUp');
    await expect.poll(height).toBeCloseTo(usual + 88, 0);
    // A page that is left within a few milliseconds of the change takes the change along.
    const stored = () =>
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const opening = indexedDB.open('frameprint');
            opening.onsuccess = () => {
              const { result: db } = opening;
              const reading = db.transaction('settings').objectStore('settings').get('film-height');
              reading.onsuccess = () => {
                db.close();
                resolve(reading.result?.value);
              };
            };
          }),
      );
    await expect.poll(stored).toBe(Math.round(usual + 88));
    await page.reload();
    await idle(page);
    await expect.poll(height).toBeCloseTo(usual + 88, 0);
    await edge.dblclick();
    await expect.poll(height).toBeCloseTo(usual, 0);
  });

  test('moves a color as far as wanted, and lets go of the order again', async ({ page }) => {
    await open(page);
    await page.getByRole('tab', { name: 'Color', exact: true }).click();
    const colors = page.locator('.color-trigger');
    const before = await colors.allTextContents();
    await colors.nth(2).click();
    const up = page.getByRole('button', { name: 'Move up' });
    await up.click();
    await expect(colors.nth(1)).toHaveText(before[2] as string);
    await up.click();
    await expect(colors.nth(0)).toHaveText(before[2] as string);
    await expect(up).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(up).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Other colors' })).toBeDisabled();
    await page.getByRole('combobox', { name: 'Order' }).click();
    await page.getByRole('option', { name: 'Light to dark' }).click();
    await expect.poll(() => colors.allTextContents()).toEqual(before);
    await expect(page.getByRole('button', { name: /^Leave color/ })).toHaveCount(0);
  });

  test('filters fonts by kind, and says so if none is left', async ({ page, problems }) => {
    allow(problems, FOLLOWS_SCROLL);
    await open(page);
    await panel(page, 'Type');
    // An untouched poster has nothing to reset.
    await expect(page.getByRole('button', { name: /^Reset/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Filter fonts' }).first().click();
    const filters = page.getByRole('dialog', { name: 'Filter fonts' });
    await filters.getByRole('combobox', { name: 'Kind' }).click();
    await page.getByRole('option', { name: 'Blackletter' }).click();
    await expect(filters).toBeVisible();
    await filters.getByRole('switch', { name: 'Favorites only' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('combobox', { name: 'Font', exact: true }).first().click();
    await expect(page.getByText('No font fits these words and filters.')).toBeVisible();
  });

  test('keeps an open list at its button while the panel scrolls', async ({ page, problems }) => {
    allow(problems, FOLLOWS_SCROLL);
    await page.setViewportSize({ width: 1440, height: 700 });
    await open(page);
    await panel(page, 'Type');
    const button = page.getByRole('combobox', { name: 'Font', exact: true }).first();
    await button.click();
    const list = page.locator('.font-menu');
    await expect(list).toBeVisible();
    const apart = async () => {
      const [from, to] = [await button.boundingBox(), await list.boundingBox()];
      return (to?.y ?? 0) - (from?.y ?? 0);
    };
    // It grows into its place for a moment.
    await expect.poll(async () => (await apart()) - (await apart())).toBe(0);
    await page.waitForTimeout(300);
    const [distance, top] = [await apart(), (await button.boundingBox())?.y ?? 0];
    await page
      .locator('.panel:not([hidden]) .panel-body')
      .evaluate((element) => element.scrollBy(0, 40));
    await expect.poll(async () => (await button.boundingBox())?.y).toBeCloseTo(top - 40, 0);
    await expect.poll(apart).toBeCloseTo(distance, 0);
  });

  test('exports by presets, and keeps one of its own', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export' });
    const choose = async (name: string) => {
      await dialog.getByRole('combobox', { name: 'Preset' }).click();
      await page.getByRole('option', { name }).click();
    };
    await choose('Print shop');
    await expect(dialog.getByRole('radio', { name: 'PDF' })).toBeChecked();
    await expect(dialog.getByRole('switch', { name: 'With crop marks' })).toBeChecked();
    await expect(dialog.getByText('The dashed line is where it is cut')).toBeVisible();
    await dialog.getByRole('switch', { name: 'With crop marks' }).click();
    await dialog.getByRole('button', { name: 'Keep as preset' }).click();
    await dialog.getByLabel('Name of the preset').fill('Riso');
    await dialog.getByRole('button', { name: 'Keep', exact: true }).click();
    await expect(dialog.getByRole('combobox', { name: 'Preset' })).toHaveText(/Riso/);
    await expect(dialog.getByRole('combobox', { name: 'Preset' })).toBeFocused();
    await choose('Design app');
    await expect(dialog.getByRole('radio', { name: 'SVG' })).toBeChecked();

    await page.reload();
    await idle(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await choose('Riso');
    await expect(dialog.getByRole('radio', { name: 'PDF' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Delete preset' }).click();
    await expect(dialog.getByRole('combobox', { name: 'Preset' })).not.toHaveText(/Riso/);
  });

  test('keeps the project for the next visit', async ({ page }) => {
    await open(page);
    await panel(page, 'Words');
    await page.getByLabel('Title', { exact: true }).fill('Night Ferry');
    await expect(page.getByText('Saved in this browser')).toBeVisible();
    await page.reload();
    await idle(page);
    await expect(page.locator('.project-name')).toContainText('Night Ferry');
  });

  test('gives another film a project of its own, and keeps the last one', async ({ page }) => {
    await open(page);
    await importFilm(page, 'six-colors.webm');
    await panel(page, 'Words');
    await page.getByLabel('Title', { exact: true }).fill('First poster');
    // At once, before the change has been stored.
    await importFilm(page, 'reversed.webm');
    await expect(page.getByText('“First poster” is kept as a project of its own.')).toBeVisible();
    await expect(page.locator('.project-name')).toContainText('Reversed');
    await expect(page.getByText('Saved in this browser')).toBeVisible();
    await menu(page, 'Projects');
    const entries = page.locator('.project-entry');
    await expect(entries).toHaveCount(2);
    await entries.filter({ hasText: 'First poster' }).locator('.project-open').click();
    await expect(page.locator('.project-name')).toContainText('First poster');
  });

  test('exports with small pictures if the video is gone', async ({ page, problems }, testInfo) => {
    // What WebKit itself writes about a file that it can no longer read.
    if (engineOf(page) === 'webkit') allow(problems, /^Failed to load resource$/);
    const path = testInfo.outputPath('large.webm');
    await copyFile(fixture('large.webm'), path);
    await open(page);
    await page.getByTestId('file-input').setInputFiles(path);
    await expectImported(page, 'large.webm');
    await chooseArtwork(page, 'Single frame');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export' });
    const write = async () => {
      const pending = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Save PNG' }).click();
      return (await readFile(await (await pending).path())).length;
    };
    const gone = dialog.getByText('The video could not be read again');
    await write();
    await expect(dialog.getByText(/^Saved /)).toBeVisible();
    await expect(gone).toHaveCount(0);
    await rm(path);
    expect(await write()).toBeGreaterThan(10_000);
    await expect(gone).toBeVisible();
  });

  test('opens a film again that undo went away from and came back to', async ({ page }) => {
    await open(page);
    await importFilm(page, 'six-colors.mp4');
    const name = page.locator('.project-name');
    for (const keys of [null, 'Control+z', 'Control+Shift+z']) {
      if (keys) await page.keyboard.press(keys);
      if (keys === 'Control+z') await expect(name).not.toContainText('Six Colors');
      else await expect(name).toContainText('Six Colors');
      await expect(page.getByText('Saved in this browser')).toBeVisible();
    }
    await page.reload();
    await idle(page);
    await expect(name).toContainText('Six Colors');
  });

  test('keeps both versions when a project is changed in two tabs', async ({ page, context }) => {
    await open(page);
    await panel(page, 'Words');
    const title = page.getByLabel('Title', { exact: true });
    await title.fill('Night Ferry');
    await expect(page.getByText('Saved in this browser')).toBeVisible();

    // The second tab has something else open and names the first one's project in the list.
    const other = await context.newPage();
    await open(other);
    await expect(other.locator('.project-name')).toContainText('Night Ferry');
    await menu(other, 'New project');
    await expect(other.locator('.project-name')).not.toContainText('Night Ferry');
    await menu(other, 'Projects');
    const list = other.getByRole('dialog', { name: 'Projects' });
    // The keyboard goes along: into the field, back to the button, and to the safe answer.
    await list.getByRole('button', { name: 'Rename Night Ferry' }).click();
    await expect(list.getByLabel('New name')).toBeFocused();
    await other.keyboard.type('The crossing');
    await other.keyboard.press('Enter');
    await expect(list.getByText('The crossing')).toBeVisible();
    await expect(list.getByRole('button', { name: 'Rename The crossing' })).toBeFocused();
    await list.getByRole('button', { name: 'Delete The crossing' }).press('Enter');
    await expect(list.getByRole('button', { name: 'Keep', exact: true })).toBeFocused();
    await other.keyboard.press('Enter');
    await expect(list.getByRole('button', { name: 'Delete The crossing' })).toBeFocused();

    await title.fill('Night Ferry II');
    await expect(page.locator('.project-name')).toContainText('Night Ferry II (copy)');
    await expect(page.getByText('Saved in this browser')).toBeVisible();
    await menu(page, 'Projects');
    const entries = page.locator('.project-entry');
    await expect(entries).toHaveCount(2);
    await expect(entries.filter({ hasText: 'The crossing' })).toHaveCount(1);
    await entries.getByRole('button', { name: 'Delete The crossing' }).press('Enter');
    await entries.getByRole('button', { name: 'Delete', exact: true }).press('Enter');
    await expect(entries).toHaveCount(1);
    await expect(entries.locator('.project-open')).toBeFocused();
  });
});

test('has no accessibility problems a tool can find @mobile', async ({ page }) => {
  await open(page);
  for (const name of [...PANELS, 'Type'] as const) {
    await panel(page, name);
    await settled(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations.map(({ id, nodes }) => [id, nodes[0]?.html]),
      name,
    ).toEqual([]);
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
});
