/**
 * Writes the color matrix into streams that leave it open. Decoders are told which one to use, but
 * Firefox goes by the stream alone, and takes what is not named there for high definition: a pure
 * red of an old film would come out as 255, 24, 0.
 */

class BitReader {
  at = 0;
  private readonly data: Uint8Array;
  constructor(data: Uint8Array) {
    this.data = data;
  }
  bits(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) {
      const byte = this.data[this.at >> 3];
      if (byte === undefined) throw new RangeError('The header ends too early.');
      value = value * 2 + ((byte >> (7 - (this.at & 7))) & 1);
      this.at++;
    }
    return value;
  }
  /** Exp-Golomb codes, as H.264 writes most of its numbers. */
  ue(): number {
    let zeros = 0;
    while (this.bits(1) === 0) if (++zeros > 32) throw new RangeError('Not a number.');
    return 2 ** zeros - 1 + this.bits(zeros);
  }
  se(): number {
    const code = this.ue();
    return code % 2 ? (code + 1) / 2 : -code / 2;
  }
}

class BitWriter {
  private readonly all: number[] = [];
  bits(value: number, count: number) {
    for (let i = count - 1; i >= 0; i--) this.all.push(Math.floor(value / 2 ** i) % 2);
  }
  copy(data: Uint8Array, from: number, to: number) {
    const reader = new BitReader(data);
    reader.at = from;
    for (let i = from; i < to; i++) this.all.push(reader.bits(1));
  }
  /** The bytes, with the bit that marks the end and zeros up to a whole byte. */
  finish(): Uint8Array {
    this.all.push(1);
    const bytes = new Uint8Array(Math.ceil(this.all.length / 8));
    this.all.forEach((bit, i) => {
      if (bit) bytes[i >> 3] = (bytes[i >> 3] as number) | (128 >> (i & 7));
    });
    return bytes;
  }
}

/* VP9 */

/** Names BT.601 in a key frame that names no matrix, in place. Says whether it did. */
export function nameVp9(data: Uint8Array): boolean {
  const reader = new BitReader(data);
  try {
    if (reader.bits(2) !== 2) return false;
    const profile = reader.bits(1) + reader.bits(1) * 2;
    if (profile === 3) reader.bits(1);
    const [isRepeated, isInter] = [reader.bits(1), reader.bits(1)];
    if (isRepeated || isInter) return false;
    reader.bits(2);
    if (reader.bits(24) !== 0x498342) return false;
    if (profile >= 2) reader.bits(1);
    const { at } = reader;
    if (reader.bits(3) !== 0) return false;
    // 0 is unknown and 1 is BT.601, so only the last of the three bits changes.
    data[(at + 2) >> 3] = (data[(at + 2) >> 3] as number) | (128 >> ((at + 2) & 7));
    return true;
  } catch {
    return false;
  }
}

/* H.264 */

/** Between bytes that could be taken for the start of a unit, H.264 puts a 3. */
function withoutGuards(data: Uint8Array): Uint8Array {
  const plain: number[] = [];
  let zeros = 0;
  for (const byte of data) {
    if (zeros >= 2 && byte === 3) {
      zeros = 0;
      continue;
    }
    plain.push(byte);
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return Uint8Array.from(plain);
}
function withGuards(data: Uint8Array): Uint8Array {
  const escaped: number[] = [];
  let zeros = 0;
  for (const byte of data) {
    if (zeros >= 2 && byte <= 3) {
      escaped.push(3);
      zeros = 0;
    }
    escaped.push(byte);
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return Uint8Array.from(escaped);
}

/** Profiles whose headers say more about the picture. */
const HIGH = new Set([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135]);
const [UNNAMED, BT709, BT470BG, BT601] = [2, 1, 5, 6];

/** Reads up to the part about how the picture is shown, which may be missing. */
function skipToUsability(reader: BitReader) {
  reader.bits(8);
  const profile = reader.bits(8);
  reader.bits(16);
  reader.ue();
  if (HIGH.has(profile)) {
    const chroma = reader.ue();
    if (chroma === 3) reader.bits(1);
    reader.ue();
    reader.ue();
    reader.bits(1);
    if (reader.bits(1)) {
      for (let i = 0; i < (chroma === 3 ? 12 : 8); i++) {
        if (!reader.bits(1)) continue;
        let [last, next] = [8, 8];
        for (let k = 0; k < (i < 6 ? 16 : 64); k++) {
          if (next !== 0) next = (last + reader.se() + 256) % 256;
          last = next === 0 ? last : next;
        }
      }
    }
  }
  reader.ue();
  const order = reader.ue();
  if (order === 0) reader.ue();
  else if (order === 1) {
    reader.bits(1);
    reader.se();
    reader.se();
    for (let left = reader.ue(); left > 0; left--) reader.se();
  }
  reader.ue();
  reader.bits(1);
  reader.ue();
  reader.ue();
  if (!reader.bits(1)) reader.bits(1);
  reader.bits(1);
  if (reader.bits(1)) for (let i = 0; i < 4; i++) reader.ue();
}

/** The sequence header with BT.601 named in it, or `null` if it names another matrix itself. */
export function nameSps(unit: Uint8Array, isFullRange: boolean): Uint8Array | null {
  const data = withoutGuards(unit);
  let end = data.length * 8 - 1;
  const isSet = (bit: number) => ((data[bit >> 3] as number) >> (7 - (bit & 7))) & 1;
  while (end > 0 && !isSet(end)) end--;
  const reader = new BitReader(data);
  skipToUsability(reader);
  const writer = new BitWriter();
  const name = (primaries = BT709, transfer = BT709) => {
    for (const code of [primaries, transfer, BT601]) writer.bits(code, 8);
  };
  const usability = reader.at;
  if (!reader.bits(1)) {
    writer.copy(data, 0, usability);
    // It is there now. No aspect ratio, no overscan, then the kind of signal: not specified.
    writer.bits(0b1001, 4);
    writer.bits(0b101, 3);
    writer.bits(isFullRange ? 0b11 : 0b01, 2);
    name();
    // Where chroma lies, timing, two buffers, picture structure and limits: nothing about them.
    writer.bits(0, 6);
    return joined(writer);
  }
  if (reader.bits(1) && reader.bits(8) === 255) reader.bits(32);
  if (reader.bits(1)) reader.bits(1);
  const signal = reader.at;
  if (!reader.bits(1)) {
    writer.copy(data, 0, signal);
    writer.bits(0b1101, 4);
    writer.bits(isFullRange ? 0b11 : 0b01, 2);
    name();
  } else {
    reader.bits(4);
    const description = reader.at;
    writer.copy(data, 0, description);
    writer.bits(1, 1);
    if (reader.bits(1)) {
      const [primaries, transfer, matrix] = [reader.bits(8), reader.bits(8), reader.bits(8)];
      // The matrix of BT.470 is the same one under another name, which Firefox does not know.
      if (matrix !== UNNAMED && matrix !== BT470BG) return null;
      const known = (code: number) => (code === UNNAMED ? BT709 : code);
      name(known(primaries), known(transfer));
    } else name();
  }
  writer.copy(data, reader.at, end);
  return joined(writer);
}
const joined = (writer: BitWriter) => withGuards(writer.finish());

/** The same for the record in which MP4 and Matroska keep these headers. */
export function nameAvc(
  record: Uint8Array<ArrayBuffer>,
  isFullRange: boolean,
): Uint8Array<ArrayBuffer> {
  try {
    const count = (record[5] as number) & 31;
    const parts: Uint8Array[] = [record.slice(0, 6)];
    let at = 6;
    for (let i = 0; i < count; i++) {
      const length = ((record[at] as number) << 8) | (record[at + 1] as number);
      const unit = record.slice(at + 2, at + 2 + length);
      if (unit.length < length) return record;
      const next = nameSps(unit, isFullRange) ?? unit;
      parts.push(Uint8Array.of(next.length >> 8, next.length & 255), next);
      at += 2 + length;
    }
    parts.push(record.slice(at));
    const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let to = 0;
    for (const part of parts) {
      whole.set(part, to);
      to += part.length;
    }
    return whole;
  } catch {
    // A header that cannot be read stays as it is. The decoder may still know what to do with it.
    return record;
  }
}

/** A decoder that names the matrix in the frames of VP9 as well, whose headers come with them. */
export const namingDecoder = (Base: typeof VideoDecoder): typeof VideoDecoder =>
  class extends Base {
    private isOpen = false;
    override configure(config: VideoDecoderConfig) {
      this.isOpen = config.codec.startsWith('vp09') && config.colorSpace?.matrix === 'smpte170m';
      super.configure(config);
    }
    override decode(chunk: EncodedVideoChunk) {
      if (this.isOpen && chunk.type === 'key') {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        if (nameVp9(data)) {
          const { type, timestamp, duration } = chunk;
          super.decode(
            new EncodedVideoChunk({ type, timestamp, ...(duration && { duration }), data }),
          );
          return;
        }
      }
      super.decode(chunk);
    }
  };
