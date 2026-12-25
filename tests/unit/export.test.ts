import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { type Lab, parseHex, type Rgb, toLab } from '../../src/core/color.ts';
import { bytesOf, jpegInfo } from '../../src/export/bytes.ts';
import { oklchText, paletteFile } from '../../src/export/palette.ts';
import { type PdfOptions, pdfPath, sceneToPdf } from '../../src/export/pdf.ts';
import { crc32, PngWriter, withDensity } from '../../src/export/png.ts';
import type { Layer, Node, Scene } from '../../src/poster/scene.ts';

const latin = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
const bytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

function readPng(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset);
  const chunks: { name: string; body: Uint8Array }[] = [];
  for (let at = 8; at < data.length; ) {
    const length = view.getUint32(at);
    const [type, body] = [data.subarray(at + 4, at + 8), data.subarray(at + 8, at + 8 + length)];
    expect(view.getUint32(at + 8 + length)).toBe(crc32(type, body));
    chunks.push({ name: latin(type), body });
    at += length + 12;
  }
  const head = chunks[0]?.body as Uint8Array;
  const [width, height] = [view.getUint32(16), view.getUint32(20)];
  const channels = head[9] === 6 ? 4 : 3;
  const packed = Buffer.concat(chunks.filter((c) => c.name === 'IDAT').map((c) => c.body));
  const raw = inflateSync(packed);
  const stride = width * channels;
  expect(raw.length).toBe(height * (stride + 1));
  const pixels = new Uint8Array(height * stride);
  const filters = new Set<number>();
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] as number;
    filters.add(filter);
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? (pixels[y * stride + i - channels] as number) : 0;
      const above = y > 0 ? (pixels[(y - 1) * stride + i] as number) : 0;
      const other = filter === 1 ? left : filter === 2 ? above : Number.NaN;
      pixels[y * stride + i] = (raw[y * (stride + 1) + 1 + i] as number) + other;
    }
  }
  return { width, height, channels, pixels, filters, names: chunks.map((c) => c.name), chunks };
}

/** Rows that change across, then rows that change downwards, so that both filters are used. */
const sample = (width: number, height: number) =>
  Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => {
    const [x, y, k] = [Math.floor(i / 4) % width, Math.floor(i / 4 / width), i % 4];
    return y < height / 2 ? (x * 37 + k * 11) % 256 : (y * 53 + k * 5) % 256;
  });

describe('PngWriter', () => {
  it.each([true, false])('gives back the pixels it was given, alpha %s', async (hasAlpha) => {
    const [width, height] = [13, 20];
    const rgba = sample(width, height);
    const writer = new PngWriter({ width, height, dpi: 300, hasAlpha });
    // In strips of uneven height.
    for (const [from, to] of [
      [0, 7],
      [7, 8],
      [8, 20],
    ] as const) {
      await writer.write(rgba.subarray(from * width * 4, to * width * 4));
    }
    const png = readPng(await bytes(await writer.finish()));
    expect(png.names.slice(0, 4)).toEqual(['IHDR', 'sRGB', 'pHYs', 'IDAT']);
    expect(png.names.at(-1)).toBe('IEND');
    expect([png.width, png.height, png.channels]).toEqual([width, height, hasAlpha ? 4 : 3]);
    expect([...png.filters].sort()).toEqual([1, 2]);
    const wanted = [...rgba].filter((_, i) => hasAlpha || i % 4 !== 3);
    expect([...png.pixels]).toEqual(wanted);
    const density = png.chunks[2]?.body as Uint8Array;
    expect([...density]).toEqual([0, 0, 0x2e, 0x23, 0, 0, 0x2e, 0x23, 1]);
  });

  it('knows the checksum of the PNG specification', () => {
    expect(crc32(Buffer.from('IEND'))).toBe(0xae426082);
  });
});

/** The first bytes of a JPEG: start, application data, then the frame header. */
const jpeg = (width: number, height: number, channels = 3) =>
  new Uint8Array([
    ...[0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0],
    ...[0xff, 0xc4, 0, 3, 0],
    ...[0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, channels],
    ...[0, 0, 0, 0, 0, 0, 0, 0, 0],
  ]);
const href = `data:image/jpeg;base64,${Buffer.from(jpeg(512, 288)).toString('base64')}`;

describe('JPEG', () => {
  it('reads the size, past tables that look like a frame header', () => {
    expect(jpegInfo(jpeg(512, 288))).toEqual({ width: 512, height: 288, channels: 3 });
    expect(jpegInfo(jpeg(7, 4000, 1))).toEqual({ width: 7, height: 4000, channels: 1 });
  });
  it('refuses what is not one', () => {
    expect(() => jpegInfo(new Uint8Array([1, 2, 3]))).toThrow();
    expect(() => jpegInfo(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toThrow();
    expect(() => bytesOf('https://example.com/a.jpg')).toThrow();
  });
  it('gets the resolution written into its header, and nothing else changed', () => {
    const before = jpeg(10, 10);
    const after = withDensity(before, 300);
    expect([...after.subarray(13, 18)]).toEqual([1, 1, 44, 1, 44]);
    expect([...after.subarray(18)]).toEqual([...before.subarray(18)]);
    expect(before[13]).toBe(0);
  });
});

const layer = (nodes: Node[], rest: Partial<Layer> = {}): Layer => ({
  ...{ id: 'a', box: { x: 0, y: 0, w: 100, h: 100 }, rotation: 0, opacity: 1, nodes },
  ...rest,
});
const scene = (layers: Layer[], bleed = 0): Scene => ({
  ...{ width: 1000, height: 2000, bleed, paper: '#f4f3ee', layers, zones: [] },
});
const options: PdfOptions = {
  title: 'Å i (Lofoten)',
  width: 5,
  height: 10,
  withBleed: false,
  withMarks: false,
  isTransparent: false,
  drawText: async () => ({
    box: { x: 1, y: 2, w: 3, h: 4 },
    width: 2,
    height: 1,
    alpha: new Uint8Array([0, 255]),
    rgb: null,
  }),
};

/** Follows the table at the end of a file to every object, as a reader does. */
async function readPdf(blob: Blob) {
  const data = await bytes(blob);
  const text = latin(data);
  const table = Number(text.match(/startxref\n(\d+)\n%%EOF\n$/)?.[1]);
  const [, count] = text.slice(table).match(/^xref\n0 (\d+)\n/) ?? [];
  const offsets = [...text.slice(table).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
  expect(offsets).toHaveLength(Number(count) - 1);
  const objects = offsets.map((at, i) => {
    expect(text.slice(at)).toMatch(new RegExp(`^${i + 1} 0 obj\n`));
    const start = text.indexOf('\n', at) + 1;
    const streamAt = text.indexOf('\nstream\n', start);
    const end = text.indexOf('\nendobj\n', start);
    if (streamAt < 0 || streamAt > end) return { dictionary: text.slice(start, end), stream: null };
    const dictionary = text.slice(start, streamAt);
    const length = Number(dictionary.match(/\/Length (\d+)/)?.[1]);
    const stream = data.subarray(streamAt + 8, streamAt + 8 + length);
    expect(text.slice(streamAt + 8 + length)).toMatch(/^\nendstream\nendobj\n/);
    return {
      dictionary,
      stream: dictionary.includes('/FlateDecode') ? inflateSync(stream) : stream,
    };
  });
  const page = objects.find(({ dictionary }) => dictionary.includes('/Type/Page/'));
  const contents = Number(page?.dictionary.match(/\/Contents (\d+)/)?.[1]);
  return {
    objects,
    page: page?.dictionary ?? '',
    content: latin(objects[contents - 1]?.stream as Uint8Array),
  };
}

describe('pdfPath', () => {
  it('writes every command of the scene', () => {
    expect(pdfPath('M1 2L3.5 -4C1 2 3 4 5 6Z')).toBe('1 2 m\n3.5 -4 l\n1 2 3 4 5 6 c\nh');
    expect(pdfPath('M0 0 10 0 10 10')).toBe('0 0 m\n10 0 l\n10 10 l');
  });
  it('raises quadratic curves to cubic ones', () => {
    expect(pdfPath('M0 0Q3 6 6 0')).toBe('0 0 m\n2 4 4 4 6 0 c');
    expect(pdfPath('M0 0Q3 6 6 0 9 -6 12 0')).toContain('8 -4 10 -4 12 0 c');
  });
});

describe('sceneToPdf', () => {
  it('is as large as the sheet, and can be followed by its table', async () => {
    const node: Node = { kind: 'rect', x: 0, y: 0, w: 10, h: 10, fill: '#ff8000' };
    const { page, content, objects } = await readPdf(
      await sceneToPdf(scene([layer([node])]), options),
    );
    expect(page).toContain('/MediaBox[0 0 360 720]/TrimBox[0 0 360 720]');
    expect(content).toContain('0.36 0 0 -0.36 0 720 cm');
    expect(content).toContain('1 0.502 0 rg\n0 0 m\n10 0 l\n10 10 l\n0 10 l\nh\nf');
    expect(objects.some(({ dictionary }) => dictionary.includes('<feff00c5002000690020'))).toBe(
      true,
    );
  });

  it('puts bleed and crop marks around the trimmed sheet', async () => {
    const { page, content } = await readPdf(
      await sceneToPdf(scene([], 50), { ...options, withBleed: true, withMarks: true }),
    );
    // 50 units are 18 points, and the marks are 5 mm long outside of them.
    expect(page).toContain('/MediaBox[0 0 424.3465 784.3465]');
    expect(page).toContain('/TrimBox[32.1732 32.1732 392.1732 752.1732]');
    expect(page).toContain('/BleedBox[14.1732 14.1732 410.1732 770.1732]');
    expect(content.match(/ l S/g)).toHaveLength(8);
    // They end where the bleed begins.
    expect(content).toContain('32.1732 0 m 32.1732 14.1732 l S');
  });

  it('stops between two layers if it is canceled', async () => {
    const layers = [layer([]), layer([]), layer([])];
    const seen: number[] = [];
    const cancel = (done: number) => {
      seen.push(done);
      if (seen.length === 2) throw new Error('canceled');
    };
    await expect(sceneToPdf(scene(layers), options, cancel)).rejects.toThrow('canceled');
    expect(seen).toEqual([0, 1 / 3]);
  });

  it('gives crop marks the same length whatever the bleed is', async () => {
    // Up to 10 mm, the most that a format can have.
    for (const bleed of [0, 20, 55, 78]) {
      const { content } = await readPdf(
        await sceneToPdf(scene([], bleed), { ...options, withBleed: true, withMarks: true }),
      );
      const [, x, from, , to] = content.match(/([\d.]+) (0) m ([\d.]+) ([\d.]+) l S/) ?? [];
      expect(Number(to) - Number(from), `at ${x}`).toBeCloseTo((5 * 72) / 25.4, 3);
    }
  });

  it('keeps the data of a photograph, writes it once, and crops it', async () => {
    const image = (x: number, w: number): Node => ({
      ...{ kind: 'image', time: 0, href, x, y: 0, w: 100, h: 50 },
      crop: { x: 0.25, y: 0, w, h: 1 },
    });
    const { objects, content } = await readPdf(
      await sceneToPdf(scene([layer([image(0, 0.5), image(200, 0.5)])]), options),
    );
    const pictures = objects.filter(({ dictionary }) => dictionary.includes('/DCTDecode'));
    expect(pictures).toHaveLength(1);
    expect(Buffer.from(pictures[0]?.stream as Uint8Array)).toEqual(Buffer.from(jpeg(512, 288)));
    expect(content).toContain('q 200 0 0 -50 -50 50 cm /X0 Do Q');
    expect(content).toContain('q 200 0 0 -50 150 50 cm /X0 Do Q');
    expect(content.match(/W n/g)).toHaveLength(3);
  });

  it('draws a faint layer as one, and a faint shape by itself', async () => {
    const node: Node = { kind: 'path', d: 'M0 0L9 9Z', fill: '#000000', opacity: 0.25 };
    const { objects, page, content } = await readPdf(
      await sceneToPdf(scene([layer([node], { opacity: 0.5, rotation: 90 })]), options),
    );
    const group = objects.find(({ dictionary }) => dictionary.includes('/Subtype/Form'));
    expect(group?.dictionary).toContain('/S/Transparency');
    expect(group?.dictionary).toContain('/ca 0.25/CA 0.25');
    expect(page).toContain('/ca 0.5/CA 0.5');
    // A quarter turn clockwise around the middle of the layer, with y down.
    expect(content).toContain('0 1 -1 0 100 0 cm');
  });

  it('writes gradients with all of their stops', async () => {
    const stops = ['#000000', '#ff0000', '#ffffff'].map((color, i) => ({ at: i / 2, color }));
    const fill = { from: [0, 0] as const, to: [0, 80] as const, stops };
    const { page } = await readPdf(
      await sceneToPdf(scene([layer([{ kind: 'path', d: 'M0 0L9 9Z', fill }])]), options),
    );
    expect(page).toContain('/Coords[0 0 0 80]');
    expect(page).toContain('/Bounds[0.5]/Encode[0 1 0 1]');
    expect(page).toContain('/C0[1 0 0]/C1[1 1 1]');
  });

  it('writes hard edges in a gradient with bounds that rise', async () => {
    const at = [0, 0.5, 0.5, 1];
    const stops = ['#000000', '#ff0000', '#ffffff', '#0000ff'].map((color, i) => ({
      ...{ at: at[i] as number, color },
    }));
    const fill = { from: [0, 0] as const, to: [0, 80] as const, stops };
    const { page } = await readPdf(
      await sceneToPdf(scene([layer([{ kind: 'path', d: 'M0 0L9 9Z', fill }])]), options),
    );
    expect(page).toContain('/Bounds[0.5]/Encode[0 1 0 1]');
    expect(page).toContain('/C0[0 0 0]/C1[1 0 0]');
    expect(page).toContain('/C0[1 1 1]/C1[0 0 1]');
    expect(page).not.toContain('/C0[1 0 0]/C1[1 1 1]');
  });

  it('keeps the colors of letters that bring their own', async () => {
    const text: Node = {
      ...{ kind: 'text', text: '🎬', x: 0, y: 0, size: 9, width: 9, color: '#102030' },
    };
    const drawText: PdfOptions['drawText'] = async (node) => ({
      ...(await options.drawText(node)),
      rgb: new Uint8Array([0, 0, 0, 250, 200, 10]),
    });
    const { objects } = await readPdf(
      await sceneToPdf(scene([layer([text])]), { ...options, drawText }),
    );
    const picture = objects.find(({ dictionary }) => dictionary.includes('/SMask'));
    expect(picture?.dictionary).toContain('/Width 2/Height 1/ColorSpace/DeviceRGB');
    expect(picture?.stream && [...picture.stream]).toEqual([0, 0, 0, 250, 200, 10]);
  });

  it('shows letters that only the system has as a picture of them', async () => {
    const text: Node = {
      ...{ kind: 'text', text: '漢', x: 0, y: 0, size: 9, width: 9, color: '#102030' },
    };
    const { objects, content } = await readPdf(await sceneToPdf(scene([layer([text])]), options));
    const mask = objects.find(({ dictionary }) => dictionary.includes('/DeviceGray'));
    expect(mask?.stream && [...mask.stream]).toEqual([0, 255]);
    expect(objects.some(({ stream }) => stream && latin(stream) === '102030>')).toBe(true);
    expect(content).toContain('q 3 0 0 -4 1 6 cm');
  });

  it('leaves the paper out on request', async () => {
    const solid = await readPdf(await sceneToPdf(scene([]), options));
    const clear = await readPdf(await sceneToPdf(scene([]), { ...options, isTransparent: true }));
    expect(solid.content).toContain(' rg');
    expect(clear.content).not.toContain(' rg');
  });
});

describe('paletteFile', () => {
  const colors = ['#c81e1e', '#000000'].map((hex, i) => ({
    ...{ hex, raw: hex, at: i, lab: toLab(parseHex(hex) as Rgb), share: 0.75 - i / 2 },
    isFixed: false,
  }));
  const text = (kind: 'css' | 'json' | 'gpl', title = 'Heat') =>
    paletteFile(kind, colors, title).text();

  it('writes text that other programs read', async () => {
    expect(await text('css')).toBe(
      '/* Heat */\n:root {\n  --film-1: #c81e1e;\n  --film-2: #000000;\n}\n',
    );
    expect(await text('gpl')).toContain('\n200  30  30\t#C81E1E\n  0   0   0\t#000000\n');
    const read = JSON.parse(await text('json'));
    expect(read.colors[0]).toMatchObject({ rgb: [200, 30, 30], share: 0.75 });
    expect(oklchText(colors[1]?.lab as Lab)).toBe('oklch(0.0% 0.000 0.0)');
  });

  it('lets no title end a comment or start a line', async () => {
    expect((await text('css', 'a */ b\n{}')).split('*/')).toHaveLength(2);
    expect((await text('gpl', 'a\nb')).split('\n')[1]).toBe('Name: a b');
  });

  it('writes swatches for Adobe programs', async () => {
    const data = new DataView(await paletteFile('ase', colors, '').arrayBuffer());
    const at = (from: number, to: number) => latin(new Uint8Array(data.buffer.slice(from, to)));
    expect(at(0, 4)).toBe('ASEF');
    expect(data.getUint32(8)).toBe(2);
    expect(data.getUint16(12)).toBe(1);
    const length = data.getUint32(14);
    // The name with its closing zero, the model, three numbers and the kind.
    expect(length).toBe(2 + 8 * 2 + 4 + 12 + 2);
    expect(at(18 + 2 + 16, 18 + 2 + 20)).toBe('RGB ');
    expect(data.getFloat32(18 + 2 + 20)).toBeCloseTo(200 / 255);
    expect(data.byteLength).toBe(12 + 2 * (6 + length));
  });
});
