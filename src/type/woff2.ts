/**
 * Unpacks the WOFF2 files that come with the app. They are written without the optional table
 * transforms, so what is left is a list of tables in one Brotli stream:
 * https://www.w3.org/TR/WOFF2/
 */

const SIGNATURE = 0x774f4632; // wOF2
const COLLECTION = 0x74746366; // ttcf
/** Fonts larger than this are refused, so a small file cannot unpack into all of the memory. */
export const MAX_FONT_BYTES = 40_000_000;

/** Tags that are stored as a number from 0 to 62. */
const KNOWN_TAGS = (
  'cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx ' +
  'kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix ' +
  'acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak ' +
  'Zapf Silf Glat Gloc Feat Sill'
).match(/.{4} ?/g) as string[];

export type FontProblem = 'not-a-font' | 'transformed' | 'too-large';
export class FontError extends Error {
  readonly problem: FontProblem;
  constructor(problem: FontProblem) {
    super(
      {
        'not-a-font': "This file isn't a font. Choose a TTF, OTF or WOFF2 file.",
        transformed: 'This WOFF2 file is packed in a way the app cannot read. Use its TTF or OTF.',
        'too-large': 'This font is too large. Use one below 40 MB.',
      }[problem],
    );
    this.name = 'FontError';
    this.problem = problem;
  }
}

export type Decompress = (data: Uint8Array, size: number) => Uint8Array;

export function isWoff2(data: Uint8Array): boolean {
  return data.length > 48 && new DataView(data.buffer, data.byteOffset).getUint32(0) === SIGNATURE;
}

/** Whether the bytes start like a TrueType or OpenType font. */
export function isSfnt(data: Uint8Array): boolean {
  if (data.length < 12) return false;
  const kind = new DataView(data.buffer, data.byteOffset).getUint32(0);
  // 1.0, `OTTO` and `true`
  return kind === 0x00010000 || kind === 0x4f54544f || kind === 0x74727565;
}

export function unpackWoff2(data: Uint8Array, decompress: Decompress): Uint8Array {
  if (!isWoff2(data)) throw new FontError('not-a-font');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const flavor = view.getUint32(4);
  const count = view.getUint16(12);
  const packed = view.getUint32(20);
  if (flavor === COLLECTION || count === 0) throw new FontError('not-a-font');

  let at = 48;
  /** Numbers of seven bits a byte, where the top bit says that another one follows. */
  const readNumber = () => {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = data[at++];
      if (byte === undefined) break;
      value = value * 128 + (byte & 127);
      if (byte < 128) return value;
    }
    throw new FontError('not-a-font');
  };
  const tables: { tag: string; length: number; offset: number }[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    const flags = data[at++] ?? 0;
    let tag = KNOWN_TAGS[flags & 63]?.slice(0, 4);
    if ((flags & 63) === 63) {
      tag = String.fromCharCode(...data.subarray(at, at + 4));
      at += 4;
    }
    if (!tag) throw new FontError('not-a-font');
    const version = flags >> 6;
    const length = readNumber();
    // For these two, version 3 means untouched. For all others it is version 0.
    const isPlain = tag === 'glyf' || tag === 'loca' ? version === 3 : version === 0;
    if (!isPlain) throw new FontError('transformed');
    tables.push({ tag, length, offset: total });
    total += length;
  }
  if (total > MAX_FONT_BYTES) throw new FontError('too-large');
  const body = decompress(data.subarray(at, at + packed), total);
  if (body.length < total) throw new FontError('not-a-font');

  const padded = (length: number) => (length + 3) & ~3;
  const head = 12 + 16 * count;
  const size = tables.reduce((sum, { length }) => sum + padded(length), head);
  const font = new Uint8Array(size);
  const out = new DataView(font.buffer);
  const power = Math.floor(Math.log2(count));
  out.setUint32(0, flavor);
  out.setUint16(4, count);
  out.setUint16(6, 2 ** power * 16);
  out.setUint16(8, power);
  out.setUint16(10, count * 16 - 2 ** power * 16);
  let place = head;
  tables
    .toSorted((p, q) => (p.tag < q.tag ? -1 : 1))
    .forEach(({ tag, length, offset }, i) => {
      const entry = 12 + i * 16;
      for (let k = 0; k < 4; k++) out.setUint8(entry + k, tag.charCodeAt(k));
      // The checksums stay zero. Nothing that reads these fonts looks at them.
      out.setUint32(entry + 8, place);
      out.setUint32(entry + 12, length);
      font.set(body.subarray(offset, offset + length), place);
      place += padded(length);
    });
  return font;
}
