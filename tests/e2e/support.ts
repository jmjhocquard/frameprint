import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test as base, expect, type Page } from '@playwright/test';

export { expect };
export type Rgb = [number, number, number];

/** The colors in tests/fixtures/six-colors.*, one second each (see scripts/make-fixtures.mjs). */
export const REEL: Rgb[] = [
  [200, 30, 30],
  [30, 140, 60],
  [30, 60, 200],
  [230, 200, 50],
  [20, 20, 20],
  [235, 235, 235],
];
/** Chromium's YUV conversion shifts saturated colors by up to 8 levels. */
export const TOLERANCE = 9;

export const fixture = (name: string) =>
  fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

const allowed = new WeakMap<string[], RegExp>();
/** Lets one kind of message pass, whenever it arrives. */
export const allow = (problems: string[], pattern: RegExp) => void allowed.set(problems, pattern);

/**
 * Firefox remarks on this once a page when an open list follows its button while the panel behind it
 * scrolls. Base UI moves it from a scroll listener, as it should: without that the list would stay
 * behind. Seen by recording which code sets styles during scroll events.
 */
export const FOLLOWS_SCROLL =
  /^\[JavaScript Warning: "This site appears to use a scroll-linked positioning effect/;

/** Every test fails on an unexpected console message, page error or off-origin request. */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = [];
      const { origin } = new URL(baseURL as string);
      page.on('console', (message) => {
        if (['error', 'warning'].includes(message.type())) problems.push(message.text());
      });
      page.on('pageerror', (error) => problems.push(String(error)));
      page.on('request', (request) => {
        const url = request.url();
        if (!url.startsWith(origin) && !/^(blob|data):/.test(url)) problems.push(`Request: ${url}`);
      });
      // Browsers may change the name of a file. What the app asked for is kept to compare it with.
      await page.addInitScript(() => {
        const state = Object.assign(window, { askedName: '' });
        const { click } = HTMLAnchorElement.prototype;
        HTMLAnchorElement.prototype.click = function () {
          state.askedName = this.download;
          click.call(this);
        };
      });
      await use(problems);
      expect(problems.filter((text) => !allowed.get(problems)?.test(text))).toEqual([]);
    },
    { auto: true },
  ],
});

/** Every test waits for the page to say that it is idle. */
export const idle = (page: Page) =>
  expect(page.locator('.workspace')).toHaveAttribute('data-activity', 'idle', { timeout: 20_000 });

/** What fades in has other colors on its way, and a contrast that nobody has to read by. */
export const settled = (page: Page) =>
  page.waitForFunction(() =>
    document.getAnimations().every((animation) => {
      const isEndless = animation.effect?.getComputedTiming().endTime === Number.POSITIVE_INFINITY;
      return isEndless || animation.playState === 'finished';
    }),
  );

export async function open(page: Page) {
  await page.goto('./');
  await idle(page);
}

export const layer = (page: Page, id: string) => page.locator(`.poster [data-layer="${id}"]`);
/** The letters of a text as they are drawn. */
export const outline = (page: Page, id: string) =>
  layer(page, id)
    .locator('path')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d')).join(' '));

export async function menu(page: Page, item: string) {
  await page.getByRole('button', { name: 'Frameprint menu' }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

export const PANELS = ['Film', 'Looks', 'Artwork', 'Color', 'Text', 'Sheet', 'Layers'] as const;
/** The panel for text has two parts, which go by their own names here. */
type Panel = (typeof PANELS)[number] | 'Words' | 'Type';
/** Opens a panel, and leaves it open if it is already. */
export async function panel(page: Page, part: Panel) {
  const name = part === 'Words' || part === 'Type' ? 'Text' : part;
  const tab = page.getByRole('tab', { name, exact: true });
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  const open = page.getByRole('tabpanel', { name, exact: true });
  await expect(open).toBeVisible();
  if (part !== name) await open.getByRole('radio', { name: part, exact: true }).click();
}

/** Closes the open panel. On a phone the marked frame and the film stand in its place then. */
export async function closePanel(page: Page) {
  const tab = page.getByRole('tab', { selected: true });
  if ((await tab.count()) > 0) await tab.click();
  await expect(page.locator('.panel:not([hidden])')).toHaveCount(0);
}
/** What is needed less often about the marked frame has a window of its own. */
export async function frameOptions(page: Page) {
  await page.getByRole('button', { name: 'More about this frame' }).click();
  const options = page.getByRole('dialog', { name: 'This frame' });
  await expect(options).toBeVisible();
  return options;
}

/** Uses every moment of a film: the test films are full of what posters usually leave out. */
export async function keepAllMoments(page: Page) {
  await panel(page, 'Film');
  const rules = ['Dark frames', 'Even tones', 'Frames like the one before', 'End credits'];
  for (const name of rules) {
    const rule = page.getByRole('switch', { name: new RegExp(`^${name}`) });
    await rule.click();
    await expect(rule).not.toBeChecked();
  }
}

export async function chooseArtwork(page: Page, name: string) {
  await panel(page, 'Artwork');
  const option = page
    .getByRole('radiogroup', { name: 'Artwork' })
    .getByRole('radio', { name, exact: true });
  await option.click();
  await expect(option).toBeChecked();
}

/** One of the sizes on offer, upright or on its side. */
export async function chooseFormat(page: Page, name: string, isWide = false) {
  await panel(page, 'Sheet');
  const format = page.getByRole('combobox', { name: 'Format', exact: true });
  if ((await format.textContent())?.trim() !== name) {
    await format.click();
    await page.getByRole('option', { name, exact: true }).click();
    await expect(format).toHaveText(name);
  }
  const turn = page.getByRole('button', { name: isWide ? 'Turn on its side' : 'Turn upright' });
  if ((await turn.count()) > 0) await turn.click();
  await expect(turn).toHaveCount(0);
  await idle(page);
}

/** Which color of a frame is printed. */
export async function chooseColor(page: Page, name: 'Average' | 'Dominant' | 'Vivid') {
  await panel(page, 'Artwork');
  await page.getByRole('combobox', { name: 'Color of a frame' }).click();
  await page.getByRole('option', { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole('combobox', { name: 'Color of a frame' })).toHaveText(
    new RegExp(`^${name}`),
  );
}

/** One flat cell per sample in a known reading, so that every sample can be checked. */
export async function openBarcode(page: Page) {
  await open(page);
  await keepAllMoments(page);
  await chooseArtwork(page, 'Barcode');
  await chooseColor(page, 'Average');
}

/** The artwork of the preview, one element per sample in flat compositions. */
export const CELLS = '.poster [data-layer="art"] rect';

/** In the film panel. */
export const framesField = (page: Page) => page.getByLabel('Frames', { exact: true });
/** How many moments the poster shows. The film itself is not read again for it. */
export async function setFrames(page: Page, count: number) {
  await panel(page, 'Film');
  await framesField(page).fill(String(count));
  await framesField(page).press('Tab');
  await expect(framesField(page)).toHaveValue(String(count));
}

/** What the browser keeps for a setting. A change shows at once, and is stored a moment later. */
export const storedSetting = (page: Page, id: string): Promise<unknown> =>
  page.evaluate(
    (key) =>
      new Promise((resolve, reject) => {
        const opening = indexedDB.open('frameprint');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const request = opening.result.transaction('settings').objectStore('settings').get(key);
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            opening.result.close();
            resolve(request.result?.value);
          };
        };
      }),
    id,
  );

export const marked = (page: Page) => page.getByRole('slider', { name: 'Marked frame' });
export const projectName = (page: Page) => page.locator('.project-name');
export const titleField = (page: Page) => page.getByLabel('Title', { exact: true });
export const job = (page: Page) => page.locator('.message.job');
export const cancel = (page: Page) => job(page).getByRole('button', { name: 'Cancel' });
/** The film is open, and its first moments have arrived. */
export const expectReading = (page: Page, name: string) =>
  expect(job(page).locator('.message-text')).toHaveText(
    new RegExp(`^Reading ${name.replace('.', '\\.')} [1-9]\\d* of \\d+$`),
  );

export const engineOf = (page: Page) => page.context().browser()?.browserType().name();

export async function importFile(page: Page, file: string) {
  const input = page.getByTestId('file-input');
  if (file !== 'unsupported-codec.mp4' || engineOf(page) !== 'webkit') {
    return input.setInputFiles(fixture(file));
  }
  // WebKit on Linux can play MPEG-4 Part 2, so there the file claims a codec that nobody has.
  const bytes = await readFile(fixture(file));
  bytes.write('nope', bytes.indexOf('mp4v', bytes.indexOf('stsd')), 'latin1');
  return input.setInputFiles({ name: file, mimeType: 'video/mp4', buffer: bytes });
}

/** Waits until every moment of a film has been read, which the page says to screen readers. */
export async function expectImported(page: Page, name: string, timeout = 20_000) {
  await expect(page.getByRole('status').filter({ hasText: `moments from ${name}` })).toBeAttached({
    timeout,
  });
  await idle(page);
}
export async function importFilm(page: Page, name: string, timeout?: number) {
  await importFile(page, name);
  await expectImported(page, name, timeout);
}

/**
 * The name that the app gave to a file. The one that the browser suggests has to be the same, except
 * that the WebKit of Ubuntu 26.04 writes `_` for spaces, where the same version on 24.04 does not.
 */
export async function nameOf(page: Page, suggested: string) {
  const asked = await page.evaluate(() => (window as unknown as { askedName: string }).askedName);
  const isPlain = engineOf(page) !== 'webkit' || suggested.includes(' ');
  expect(suggested).toBe(isPlain ? asked : asked.replaceAll(' ', '_'));
  return asked;
}

/** Saves the poster and returns the file. */
export async function save(page: Page, kind: 'PNG' | 'SVG' | 'PDF') {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('radio', { name: kind, exact: true }).click();
  const pending = page.waitForEvent('download');
  await dialog.getByRole('button', { name: `Save ${kind}` }).click();
  const file = await pending;
  await expect(dialog.getByText(/^Saved /)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  const name = await nameOf(page, file.suggestedFilename());
  return { name, bytes: await readFile(await file.path()) };
}

/** The parts of a PNG file in order, each with the checksum that is written after it. */
export function pngChunks(bytes: Buffer) {
  const chunks: { name: string; body: Buffer; checksum: number }[] = [];
  for (let at = 8; at < bytes.length; ) {
    const end = at + 8 + bytes.readUInt32BE(at);
    chunks.push({
      name: bytes.toString('latin1', at + 4, at + 8),
      body: bytes.subarray(at + 8, end),
      checksum: bytes.readUInt32BE(end),
    });
    at = end + 4;
  }
  return chunks;
}

export interface SvgCell {
  x: number;
  y: number;
  w: number;
  h: number;
  rgb: Rgb;
}

/** Every flat rectangle of an exported poster but the paper, in units of the drawing. */
export function svgCells(svg: string): SvgCell[] {
  const pattern =
    /<rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="#(..)(..)(..)"\/>/g;
  // The paper lies before the first layer.
  return [...svg.slice(svg.indexOf('<g')).matchAll(pattern)].map(([, x, y, w, h, ...hex]) => ({
    x: Number(x),
    y: Number(y),
    w: Number(w),
    h: Number(h),
    rgb: hex.map((v) => Number.parseInt(v, 16)) as Rgb,
  }));
}
export const readCells = async (page: Page) => svgCells((await save(page, 'SVG')).bytes.toString());

/** Decodes an exported file on a blank page, outside the app and its security policy. */
export async function readPixels(
  page: Page,
  bytes: Buffer,
  type: string,
  points: [number, number][],
) {
  const blank = await page.context().newPage();
  const result = await blank.evaluate(
    async ({ data, type, points }) => {
      const image = new Image();
      image.src = `data:${type};base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('No canvas');
      context.drawImage(image, 0, 0);
      return {
        width: canvas.width,
        height: canvas.height,
        colors: points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data].slice(0, 3)),
      };
    },
    { data: bytes.toString('base64'), type, points },
  );
  await blank.close();
  return result;
}

/**
 * Decodes two exported files and compares the mean colors of all blocks of ten by ten pixels, which
 * evens out how browsers smooth edges. The blocks are added up here, because browsers shrink
 * pictures in ways of their own. A picture that is one pixel off gives a `worst` of 22 or more.
 * `far` is the share of blocks that anybody could tell apart.
 */
export async function comparePictures(page: Page, png: Buffer, svg: Buffer) {
  const blank = await page.context().newPage();
  const result = await blank.evaluate(
    async (files) => {
      const [a, b] = await Promise.all(
        files.map(async ([type, data]) => {
          const image = new Image();
          image.src = `data:${type};base64,${data}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext('2d', { willReadFrequently: true });
          if (!context) throw new Error('No canvas');
          context.drawImage(image, 0, 0);
          const { data: pixels, width } = context.getImageData(0, 0, canvas.width, canvas.height);
          const columns = Math.ceil(width / 10);
          const blocks = new Float64Array(columns * Math.ceil(canvas.height / 10) * 4);
          for (let at = 0; at < pixels.length; at += 4) {
            const x = (at / 4) % width;
            const y = Math.floor(at / 4 / width);
            const block = (Math.floor(y / 10) * columns + Math.floor(x / 10)) * 4;
            for (let c = 0; c < 4; c++) {
              blocks[block + c] = (blocks[block + c] as number) + (pixels[at + c] as number) / 100;
            }
          }
          return blocks;
        }),
      );
      if (!a || !b || a.length !== b.length) throw new Error('The files differ in size');
      let worst = 0;
      let sum = 0;
      let far = 0;
      a.forEach((v, i) => {
        const difference = Math.abs(v - (b[i] as number));
        worst = Math.max(worst, difference);
        sum += difference;
        if (difference > 8) far += 1;
      });
      return { worst, mean: sum / a.length, far: far / a.length };
    },
    [
      ['image/png', png.toString('base64')],
      ['image/svg+xml', svg.toString('base64')],
    ] as const,
  );
  await blank.close();
  return result;
}

const LEVELS = [30, 78, 126, 174, 222];
/** The number of the frame whose color this is, in tests/fixtures/numbered.* and its variants. */
export function frameNumber(rgb: Rgb): number {
  return rgb.reduce((sum, value) => {
    const digit = Math.min(4, Math.max(0, Math.round((value - 30) / 48)));
    expectNear([value, value, value], [LEVELS[digit], LEVELS[digit], LEVELS[digit]] as Rgb, 12);
    return sum * 5 + digit;
  }, 0);
}

export function expectNear(actual: Rgb, wanted: Rgb, tolerance = TOLERANCE) {
  const distance = Math.max(...actual.map((v, i) => Math.abs(v - (wanted[i] as number))));
  expect(distance, `${actual} should be close to ${wanted}`).toBeLessThanOrEqual(tolerance);
}

/** Lets every file open late, so a test can act before it has. */
export const slowOpening = (page: Page, delay: number) =>
  page.addInitScript((ms) => {
    const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
    if (!own?.set) throw new Error('No src accessor');
    const { set } = own;
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      ...own,
      set(this: HTMLMediaElement, value: string) {
        setTimeout(() => set.call(this, value), ms);
      },
    });
  }, delay);

/**
 * Leaves the pictures to a video player, as in a browser that opens the container but has no
 * decoder of its own for what is in it.
 */
export const playerOnly = (page: Page) =>
  page.addInitScript(() => {
    const own = Object.getOwnPropertyDescriptor(Worker.prototype, 'onmessage');
    if (!own?.set) throw new Error('No onmessage accessor');
    const { set } = own;
    Object.defineProperty(Worker.prototype, 'onmessage', {
      ...own,
      set(this: Worker, handler: (event: MessageEvent) => void) {
        set.call(this, (event: MessageEvent) => {
          const { result } = event.data;
          if (result && 'decodable' in result) result.decodable = false;
          handler.call(this, event);
        });
      },
    });
  });

/** Slows down the reading of every frame, so a test can act while sampling is under way. */
export const slowSeeks = (page: Page, delay: number) =>
  page.addInitScript((ms) => {
    const messages = Object.getOwnPropertyDescriptor(Worker.prototype, 'onmessage');
    if (!messages?.set) throw new Error('No onmessage accessor');
    const { set: listen } = messages;
    Object.defineProperty(Worker.prototype, 'onmessage', {
      ...messages,
      set(this: Worker, handler: (event: MessageEvent) => void) {
        let turn = Promise.resolve();
        listen.call(this, (event: MessageEvent) => {
          turn = turn.then(async () => {
            if (event.data.kind === 'frame') await new Promise((next) => setTimeout(next, ms));
            handler.call(this, event);
          });
        });
      },
    });
    const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
    if (!own?.set || !own.get) throw new Error('No currentTime accessor');
    const { get, set } = own;
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
      configurable: true,
      get,
      set(this: HTMLMediaElement, value: number) {
        if (Number.isFinite(ms)) setTimeout(() => set.call(this, value), ms);
      },
    });
  }, delay);

/** Counts object URLs, so a test can prove that they are all released. */
export const trackObjectUrls = (page: Page) =>
  page.addInitScript(() => {
    const live = new Set<string>();
    const { createObjectURL, revokeObjectURL } = URL;
    URL.createObjectURL = (object: Blob) => {
      const url = createObjectURL.call(URL, object);
      live.add(url);
      return url;
    };
    URL.revokeObjectURL = (url: string) => {
      live.delete(url);
      revokeObjectURL.call(URL, url);
    };
    Object.assign(window, { liveObjectUrls: () => live.size });
  });
export const liveObjectUrls = (page: Page) =>
  page.evaluate(() => (window as unknown as { liveObjectUrls(): number }).liveObjectUrls());
