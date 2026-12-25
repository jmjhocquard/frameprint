const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

export function crc32(...parts: readonly Uint8Array[]): number {
  let c = 0xffffffff;
  for (const part of parts) {
    for (const byte of part) c = (CRC[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

const latin = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

function chunk(name: string, body: Uint8Array): Uint8Array {
  const type = latin(name);
  const out = new Uint8Array(body.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  out.set(type, 4);
  out.set(body, 8);
  view.setUint32(body.length + 8, crc32(type, body));
  return out;
}

const SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface PngOptions {
  width: number;
  height: number;
  /** Pixels per inch, for programs that place the picture on a page. */
  dpi: number;
  hasAlpha: boolean;
}

/**
 * Writes a PNG row by row. A canvas for a whole poster in print quality is more than some browsers
 * allow; this way only a strip of it is in memory at a time.
 */
export class PngWriter {
  private readonly channels: number;
  private readonly width: number;
  private before: Uint8Array;
  private readonly writer: WritableStreamDefaultWriter<BufferSource>;
  private readonly compressed: Promise<Uint8Array[]>;
  private readonly head: Uint8Array[];

  constructor({ width, height, dpi, hasAlpha }: PngOptions) {
    this.width = width;
    this.channels = hasAlpha ? 4 : 3;
    this.before = new Uint8Array(width * this.channels);
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    header.set([8, hasAlpha ? 6 : 2, 0, 0, 0], 8);
    const density = new Uint8Array(9);
    const perMeter = Math.round(dpi / 0.0254);
    new DataView(density.buffer).setUint32(0, perMeter);
    new DataView(density.buffer).setUint32(4, perMeter);
    density[8] = 1;
    this.head = [
      SIGNATURE,
      chunk('IHDR', header),
      chunk('sRGB', new Uint8Array([0])),
      chunk('pHYs', density),
    ];
    const { readable, writable } = new CompressionStream('deflate');
    this.writer = writable.getWriter();
    this.compressed = (async () => {
      const parts: Uint8Array[] = [];
      const reader = readable.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return parts;
        parts.push(chunk('IDAT', value));
      }
    })();
    // A failure is reported by `write` or `finish`, whichever comes first.
    this.compressed.catch(() => undefined);
  }

  /** Adds whole rows of RGBA pixels. */
  async write(rgba: Uint8ClampedArray): Promise<void> {
    const { width, channels } = this;
    const stride = width * channels;
    const rows = rgba.length / (width * 4);
    const out = new Uint8Array(rows * (stride + 1));
    let row = new Uint8Array(stride);
    for (let y = 0; y < rows; y++) {
      let from = y * width * 4;
      if (channels === 4) row.set(rgba.subarray(from, from + stride));
      else {
        for (let to = 0; to < stride; from += 4) {
          row[to++] = rgba[from] as number;
          row[to++] = rgba[from + 1] as number;
          row[to++] = rgba[from + 2] as number;
        }
      }
      this.filter(row, out, y * (stride + 1));
      const spare = this.before;
      this.before = row;
      row = spare as Uint8Array<ArrayBuffer>;
    }
    await this.writer.write(out);
  }

  /** Stores the differences to the left or to the row above, whichever are smaller. */
  private filter(row: Uint8Array, out: Uint8Array, at: number) {
    const { before, channels } = this;
    let [left, above] = [0, 0];
    for (let i = 0; i < row.length; i++) {
      const value = row[i] as number;
      const a = (value - (i >= channels ? (row[i - channels] as number) : 0)) & 0xff;
      const b = (value - (before[i] as number)) & 0xff;
      left += a < 128 ? a : 256 - a;
      above += b < 128 ? b : 256 - b;
    }
    const isUp = above <= left;
    out[at] = isUp ? 2 : 1;
    for (let i = 0; i < row.length; i++) {
      const other = isUp ? before[i] : i >= channels ? row[i - channels] : 0;
      out[at + 1 + i] = (row[i] as number) - (other as number);
    }
  }

  async finish(): Promise<Blob> {
    await this.writer.close();
    const parts = [...this.head, ...(await this.compressed), chunk('IEND', new Uint8Array())];
    return new Blob(parts as BlobPart[], { type: 'image/png' });
  }

  abort(reason: unknown) {
    void this.writer.abort(reason).catch(() => undefined);
  }
}

/** Writes the resolution into the header of a JPEG that a browser made. */
export function withDensity(jpeg: Uint8Array, dpi: number): Uint8Array {
  const isJfif = jpeg[2] === 0xff && jpeg[3] === 0xe0 && jpeg[6] === 0x4a;
  if (!isJfif) return jpeg;
  const out = jpeg.slice();
  out[13] = 1;
  new DataView(out.buffer).setUint16(14, dpi);
  new DataView(out.buffer).setUint16(16, dpi);
  return out;
}
