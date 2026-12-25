import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { allow, expect, fixture, REEL, TOLERANCE, test } from './support.ts';

/** The new studio beside the old workspace. Every test waits for the page to say it is idle. */
const idle = (page: Page) =>
  expect(page.locator('.workspace')).toHaveAttribute('data-activity', 'idle', { timeout: 20_000 });
async function openStudio(page: Page) {
  await page.goto('./?studio');
  await idle(page);
}
const layer = (page: Page, id: string) => page.locator(`.poster [data-layer="${id}"]`);
const outline = (page: Page, id: string) =>
  layer(page, id)
    .locator('path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d')).join(' '));
async function menu(page: Page, item: string) {
  await page.getByRole('button', { name: 'Frameprint menu' }).click();
  await page.getByRole('menuitem', { name: item }).click();
}
const panel = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

async function importFilm(page: Page, name: string) {
  await page.getByTestId('file-input').setInputFiles(fixture(name));
  await expect(page.getByRole('status').filter({ hasText: `moments from ${name}` })).toBeAttached({
    timeout: 20_000,
  });
  await idle(page);
}

test('shows a film that was shot upright the right way up', async ({ page }) => {
  await openStudio(page);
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

test.describe('type in the production build', () => {
  test('sets the title as outlines, in fonts of every kind', async ({ page, problems }) => {
    // Firefox remarks on how the library keeps an open list at its button. That is no fault.
    allow(problems, /^\[JavaScript Warning: "This site appears to use a scroll-linked positioning/);
    const files: string[] = [];
    page.on('response', (response) => {
      if (/\.(wasm|woff2)$/.test(response.url())) files.push(response.url());
    });
    await openStudio(page);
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
    await openStudio(page);
    await panel(page, 'Words');
    for (const title of ['Ночной паром', 'القطار', 'रात की नाव']) {
      const before = await outline(page, 'title');
      await page.getByLabel('Title', { exact: true }).fill(title);
      await expect.poll(() => outline(page, 'title')).not.toBe(before);
      await idle(page);
      await expect(page.locator('.poster text')).toHaveCount(0);
    }
  });
});

test.describe('files', () => {
  /** Width and height as the file itself gives them. */
  const pngSize = (bytes: Buffer) => [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];

  for (const kind of ['PNG', 'PDF', 'SVG', 'JPEG', 'WebP']) {
    test(`writes a ${kind} of the poster`, async ({ page, browserName }) => {
      await openStudio(page);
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
      const pending = Promise.race([
        page.waitForEvent('download'),
        problem.waitFor({ timeout: 30_000 }).then(() => null),
      ]);
      await dialog.getByRole('button', { name: `Save ${kind}` }).click();
      const file = await pending;
      if (!file) {
        // Safari cannot write WebP, and has to say so. Nothing else may fail anywhere.
        expect([browserName, kind]).toEqual(['webkit', 'WebP']);
        await expect(problem).toContainText("can't write WebP");
        return;
      }
      const bytes = await readFile(await file.path());
      await expect(dialog.getByText(/^Saved /)).toBeVisible();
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
    await openStudio(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export' });
    const field = dialog.getByLabel('Resolution');
    await field.fill('72');
    await field.press('Tab');
    const pending = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Save PNG' }).click();
    const png = await readFile(await (await pending).path());
    // The browser draws the poster in the page once more, and both are compared cell by cell.
    const apart = await page.evaluate(async (data) => {
      const size = [100, 140] as const;
      const pixels = async (href: string) => {
        const image = new Image();
        image.src = href;
        await image.decode();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = size;
        const context = canvas.getContext('2d') as CanvasRenderingContext2D;
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, ...size);
        return context.getImageData(0, 0, ...size).data;
      };
      const svg = document.querySelector('.poster') as SVGSVGElement;
      const copy = svg.cloneNode(true) as SVGSVGElement;
      copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      copy.setAttribute('width', '1417');
      copy.setAttribute('height', '1984');
      const source = new XMLSerializer().serializeToString(copy);
      const [file, screen] = await Promise.all([
        pixels(`data:image/png;base64,${data}`),
        pixels(`data:image/svg+xml,${encodeURIComponent(source)}`),
      ]);
      let sum = 0;
      for (let i = 0; i < file.length; i++) {
        sum += Math.abs((file[i] as number) - (screen[i] as number));
      }
      return sum / file.length;
    }, png.toString('base64'));
    expect(apart).toBeLessThan(2);
  });
});

test.describe('working on a poster', () => {
  test('reads a film and puts its colors on the poster', async ({ page }) => {
    await openStudio(page);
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
    await openStudio(page);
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
    await openStudio(page);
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
    await openStudio(page);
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
    await page.reload();
    await idle(page);
    await expect.poll(height).toBeCloseTo(usual + 88, 0);
    await edge.dblclick();
    await expect.poll(height).toBeCloseTo(usual, 0);
  });

  test('moves a color as far as wanted, and lets go of the order again', async ({ page }) => {
    await openStudio(page);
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

  test('filters fonts by kind, and says so if none is left', async ({ page }) => {
    await openStudio(page);
    await page.getByRole('tab', { name: 'Type', exact: true }).click();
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

  test('exports by presets, and keeps one of its own', async ({ page }) => {
    await openStudio(page);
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
    await openStudio(page);
    await panel(page, 'Words');
    await page.getByLabel('Title', { exact: true }).fill('Night Ferry');
    await expect(page.getByText('Saved in this browser')).toBeVisible();
    await page.reload();
    await idle(page);
    await expect(page.locator('.project-name')).toContainText('Night Ferry');
  });

  test('opens a film again that undo went away from and came back to', async ({ page }) => {
    await openStudio(page);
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
    await openStudio(page);
    await panel(page, 'Words');
    const title = page.getByLabel('Title', { exact: true });
    await title.fill('Night Ferry');
    await expect(page.getByText('Saved in this browser')).toBeVisible();

    // The second tab has something else open and names the first one's project in the list.
    const other = await context.newPage();
    await openStudio(other);
    await expect(other.locator('.project-name')).toContainText('Night Ferry');
    await menu(other, 'New project');
    await expect(other.locator('.project-name')).not.toContainText('Night Ferry');
    await menu(other, 'Projects');
    const list = other.getByRole('dialog', { name: 'Projects' });
    await list.getByRole('button', { name: 'Rename Night Ferry' }).click();
    await list.getByLabel('New name').fill('The crossing');
    await list.getByRole('button', { name: 'Rename', exact: true }).click();
    await expect(list.getByText('The crossing')).toBeVisible();

    await title.fill('Night Ferry II');
    await expect(page.locator('.project-name')).toContainText('Night Ferry II (copy)');
    await expect(page.getByText('Saved in this browser')).toBeVisible();
    await menu(page, 'Projects');
    const entries = page.getByRole('dialog', { name: 'Projects' }).getByRole('listitem');
    await expect(entries).toHaveCount(2);
    await expect(entries.filter({ hasText: 'The crossing' })).toHaveCount(1);
  });
});

test('has no accessibility problems a tool can find @mobile', async ({ page }) => {
  await openStudio(page);
  for (const name of ['Looks', 'Artwork', 'Color', 'Type', 'Layout', 'Words', 'Layers']) {
    const tab = page.getByRole('tab', { name, exact: true });
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations.map(({ id, nodes }) => [id, nodes[0]?.html]),
      name,
    ).toEqual([]);
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(wide).toBeLessThanOrEqual(0);
});
