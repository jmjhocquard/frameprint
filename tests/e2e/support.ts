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
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export async function open(page: Page) {
  await page.goto('./');
  await expect(page.locator('.poster text').first()).toBeVisible();
}

export const importFile = (page: Page, file: string) =>
  page.getByTestId('file-input').setInputFiles(fixture(file));

/** The name appears as soon as an import starts, so the end is when the frames can be used. */
export async function expectImported(page: Page, name: string) {
  await expect(page.locator('.source-name')).toHaveText(name);
  await expect(page.getByRole('progressbar')).toBeHidden();
  await expect(page.getByLabel('Marked frame')).toBeEnabled();
}

export async function setSamples(page: Page, count: number) {
  const slider = page.getByRole('slider', { name: 'Samples' });
  await slider.focus();
  await page.keyboard.press('Home');
  for (let n = 24; n < count; n += 12) await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue(String(count));
}

export async function exportFile(page: Page, format: 'PNG' | 'SVG') {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.locator(`[data-format=${format.toLowerCase()}]`).click();
  const download = await pending;
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

export interface SvgCell {
  x: number;
  y: number;
  w: number;
  h: number;
  rgb: Rgb;
}

export function svgCells(svg: string): SvgCell[] {
  const pattern = /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="#(..)(..)(..)"\/>/g;
  return [...svg.matchAll(pattern)].map(([, x, y, w, h, ...hex]) => ({
    x: Number(x),
    y: Number(y),
    w: Number(w),
    h: Number(h),
    rgb: hex.map((v) => Number.parseInt(v, 16)) as Rgb,
  }));
}

/** The left edge, baseline and size of every line of text. */
export function svgTexts(svg: string) {
  return [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*font-size="([\d.]+)"/g)].map(
    (m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
      size: Number(m[3]),
    }),
  );
}

/** Decodes an exported file on a blank page, outside the app and its security policy. */
export async function readPixels(
  page: Page,
  bytes: Buffer,
  type: string,
  points: [number, number][],
  texts: { x: number; y: number; size: number }[] = [],
) {
  const blank = await page.context().newPage();
  const result = await blank.evaluate(
    async ({ data, type, points, texts }) => {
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
        // Where the ink of each line starts and ends, and how much there is, on ivory paper.
        ink: texts.map(({ x, y, size }) => {
          const width = Math.round(size * 6);
          const { data } = context.getImageData(x, y - size, width, Math.round(size * 1.2));
          const inked = [...data.keys()].filter((i) => i % 4 === 0 && (data[i] as number) < 170);
          const columns = inked.map((i) => (i / 4) % width);
          return {
            count: inked.length,
            left: columns.reduce((a, b) => Math.min(a, b), width),
            right: columns.reduce((a, b) => Math.max(a, b), 0),
          };
        }),
      };
    },
    { data: bytes.toString('base64'), type, points, texts },
  );
  await blank.close();
  return result;
}

export function expectNear(actual: Rgb, wanted: Rgb, tolerance = TOLERANCE) {
  const distance = Math.max(...actual.map((v, i) => Math.abs(v - (wanted[i] as number))));
  expect(distance, `${actual} should be close to ${wanted}`).toBeLessThanOrEqual(tolerance);
}

/** Slows every seek down, so a test can act while sampling is under way. */
export const slowSeeks = (page: Page, delay: number) =>
  page.addInitScript((ms) => {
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
