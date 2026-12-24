/**
 * Browsers record WebM without an index of its keyframes ("Cues") and without its length, because
 * they write the file before they know either. Firefox then answers a seek with whatever keyframe
 * comes next, up to several seconds late, and WebKit takes the part it has read so far for the
 * whole. This puts what is missing in front of the untouched media.
 *
 * Only the parts needed for that are read: https://www.matroska.org/technical/elements.html
 */

const EBML = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const SEEK_HEAD = 0x114d9b74;
const SEEK = 0x4dbb;
const SEEK_ID = 0x53ab;
const SEEK_POSITION = 0x53ac;
const CUES = 0x1c53bb6b;
const INFO = 0x1549a966;
const DURATION = 0x4489;
const TIMESTAMP_SCALE = 0x2ad7b1;
const CHECKSUM = 0xbf;
const TRACKS = 0x1654ae6b;
const TRACK_ENTRY = 0xae;
const TRACK_NUMBER = 0xd7;
const TRACK_TYPE = 0x83;
const CLUSTER = 0x1f43b675;
const TIMESTAMP = 0xe7;
const SIMPLE_BLOCK = 0xa3;
const BLOCK_GROUP = 0xa0;
const BLOCK = 0xa1;
const REFERENCE_BLOCK = 0xfb;
const VOID = 0xec;
/** What a segment is made of: Tags, Chapters and Attachments, and those above. */
const TOP_LEVEL = new Set([
  ...[SEEK_HEAD, INFO, CUES, TRACKS, CLUSTER],
  ...[0x1254c367, 0x1043a770, 0x1941a469],
]);

/** Read at once, so that no more than this is in memory, however long the recording. */
const CHUNK = 1 << 20;
/** The longest element header: four bytes of id and eight of length. */
const HEADER = 12;
/** A tenth of a second, in nanoseconds, as the time scale of a file is. */
const LONGEST_STEP = 1e8;

interface Element {
  id: number;
  /** Where the element starts, where its content starts, and where it ends. */
  at: number;
  body: number;
  /** Infinite if the length was not known when the element was written. */
  end: number;
}

const toNumber = (bytes: Uint8Array) => bytes.reduce((sum, byte) => sum * 256 + byte, 0);
/** Matroska allows both sizes of number. */
const toFloat = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length === 8) return view.getFloat64(0);
  return bytes.length === 4 ? view.getFloat32(0) : 0;
};
const toBytes = (value: number, length: number) =>
  Array.from({ length }, (_, i) => Math.floor(value / 256 ** (length - 1 - i)) % 256);

/** Reads the elements of a file, a chunk at a time. */
class Reader {
  readonly size: number;
  private readonly file: Blob;
  private readonly signal: AbortSignal;
  private start = 0;
  private chunk = new Uint8Array();

  constructor(file: Blob, signal: AbortSignal) {
    this.file = file;
    this.size = file.size;
    this.signal = signal;
  }

  async bytes(at: number, length: number): Promise<Uint8Array> {
    if (at < this.start || at + length > this.start + this.chunk.length) {
      this.signal.throwIfAborted();
      const part = this.file.slice(at, at + Math.max(length, CHUNK));
      this.chunk = new Uint8Array(await part.arrayBuffer());
      this.start = at;
    }
    return this.chunk.subarray(at - this.start, at - this.start + length);
  }

  /** The number an element holds. None that matter here take more than eight bytes. */
  async value({ body, end }: Element): Promise<number> {
    return end - body > 8 ? 0 : toNumber(await this.bytes(body, end - body));
  }

  /** The element that starts at `at`, or `null` if none can. */
  async element(at: number): Promise<Element | null> {
    if (at >= this.size) return null;
    const head = await this.bytes(at, Math.min(HEADER, this.size - at));
    // The zeros in front of the first bit that is set give the length of either number.
    const idLength = Math.clz32(head[0] as number) - 23;
    const first = head[idLength] ?? 0;
    const sizeLength = Math.clz32(first) - 23;
    if (idLength > 4 || sizeLength > 8 || head.length < idLength + sizeLength) return null;
    const rest = head.subarray(idLength + 1, idLength + sizeLength);
    const highest = 0xff >> sizeLength;
    const isUnknown = (first & highest) === highest && rest.every((byte) => byte === 0xff);
    const size = [first & highest, ...rest].reduce((sum, byte) => sum * 256 + byte, 0);
    const body = at + idLength + sizeLength;
    const end = isUnknown ? Number.POSITIVE_INFINITY : body + size;
    return { id: toNumber(head.subarray(0, idLength)), at, body, end };
  }

  /** The elements inside another one, up to the first that is damaged or cut off. */
  async *children({ body, end }: Pick<Element, 'body' | 'end'>): AsyncGenerator<Element> {
    for (let at = body; at < end; ) {
      const child = await this.element(at);
      if (!child) return;
      yield child;
      at = child.end;
    }
  }
}

/** Whether the table of contents names an index, and it is where the table says. */
async function namesCues(reader: Reader, seekHead: Element, segment: Element): Promise<boolean> {
  for await (const seek of reader.children(seekHead)) {
    if (seek.id !== SEEK) continue;
    let [id, position] = [0, 0];
    for await (const field of reader.children(seek)) {
      if (field.id === SEEK_ID) id = await reader.value(field);
      if (field.id === SEEK_POSITION) position = await reader.value(field);
    }
    if (id === CUES && (await reader.element(segment.body + position))?.id === CUES) return true;
  }
  return false;
}

/** The number of the first video track. */
async function videoTrack(reader: Reader, tracks: Element): Promise<number | null> {
  for await (const entry of reader.children(tracks)) {
    if (entry.id !== TRACK_ENTRY) continue;
    let [number, type] = [0, 0];
    for await (const field of reader.children(entry)) {
      if (field.id === TRACK_NUMBER) number = await reader.value(field);
      if (field.id === TRACK_TYPE) type = await reader.value(field);
    }
    if (type === 1) return number;
  }
  return null;
}

interface Block {
  track: number;
  /** How long after its cluster it starts. */
  offset: number;
  isKey: boolean;
}

/** What a part of a cluster says about the picture or sound in it, if it holds any. */
async function readBlock(reader: Reader, child: Element): Promise<Block | null> {
  let block = child;
  let isKey = true;
  if (child.id === BLOCK_GROUP) {
    for await (const field of reader.children(child)) {
      if (field.id === BLOCK) block = field;
      if (field.id === REFERENCE_BLOCK) isKey = false;
    }
  } else if (child.id !== SIMPLE_BLOCK) return null;
  // The track number, which takes one byte below 128, a signed 16-bit time, and the flags.
  const [number = 0, high = 0, low = 0, flags = 0] = await reader.bytes(block.body, 4);
  if (child.id === SIMPLE_BLOCK) isKey = (flags & 0x80) !== 0;
  if (number < 0x80) return null;
  return { track: number & 0x7f, offset: (((high << 8) | low) << 16) >> 16, isKey };
}

interface Cue {
  time: number;
  /** Where the cluster with the keyframe starts in the file. */
  cluster: number;
}

/** The first keyframe in a cluster, if it has one, and where the cluster ends. */
async function readCluster(
  reader: Reader,
  cluster: Element,
  track: number,
  limit: number,
): Promise<{ cue: Cue | null; end: number }> {
  let start = 0;
  let cue: Cue | null = null;
  let end = cluster.body;
  for await (const child of reader.children(cluster)) {
    const isNext = cluster.end === Number.POSITIVE_INFINITY && TOP_LEVEL.has(child.id);
    if (isNext) return { cue, end };
    // Cut off in the middle of a block, as after a crash.
    if (child.end > limit) return { cue, end: limit };
    end = child.end;
    if (child.id === TIMESTAMP) start = await reader.value(child);
    const block: Block | null = cue ? null : await readBlock(reader, child);
    if (!block?.isKey || block.track !== track) continue;
    cue = { time: start + block.offset, cluster: cluster.at };
    if (cluster.end <= limit) return { cue, end: cluster.end };
  }
  return { cue, end: Math.min(cluster.end, limit, Math.max(end, cluster.body)) };
}

/**
 * When the last picture or sound of a file ends, from its last clusters, or `null` if they are
 * damaged. Blocks do not say how long they last, so the last one is given the shortest time
 * between two others of its track, and no more than `longest`: a recording of a still screen may
 * have seconds between its pictures.
 */
async function readLength(
  reader: Reader,
  clusters: readonly Pick<Element, 'body' | 'end'>[],
  longest: number,
): Promise<number | null> {
  const tracks = new Map<number, number[]>();
  for (const cluster of clusters) {
    let start = 0;
    let reached = cluster.body;
    for await (const child of reader.children(cluster)) {
      reached = child.end;
      if (child.end > cluster.end) break;
      if (child.id === TIMESTAMP) start = await reader.value(child);
      const block = await readBlock(reader, child);
      if (!block) continue;
      // Some may be stored out of order, but not by more than a few.
      const times = tracks.get(block.track) ?? [];
      tracks.set(block.track, [...times.slice(-31), start + block.offset]);
    }
    if (cluster.end - reached >= HEADER) return null;
  }
  const ends = [...tracks.values()].map((times) => {
    const sorted = times.sort((x, y) => x - y);
    const steps = sorted.map((time, i) => time - (sorted[i - 1] ?? time)).filter((v) => v > 0);
    return (sorted.at(-1) as number) + (steps.length > 0 ? Math.min(longest, ...steps) : 0);
  });
  return Math.max(0, ...ends);
}

/** An element whose length takes five bytes, enough for four gigabytes. */
const write = (id: number, idLength: number, body: number[]) => [
  ...toBytes(id, idLength),
  0x08,
  ...toBytes(body.length, 4),
  ...body,
];

/** The index. Its length does not depend on `shift`, which is added to every position. */
function writeCues(cues: readonly Cue[], track: number, shift: number): Uint8Array<ArrayBuffer> {
  const points = cues.flatMap(({ time, cluster }) =>
    write(0xbb, 1, [
      ...write(0xb3, 1, toBytes(time, 6)),
      ...write(0xb7, 1, [
        ...write(0xf7, 1, [track]),
        ...write(0xf1, 1, toBytes(cluster + shift, 6)),
      ]),
    ]),
  );
  return new Uint8Array(write(CUES, 4, points));
}

/**
 * The general information of a file with its length added, or `null` if it is to stay as it is:
 * if it has a length, or something in it or in the last clusters cannot be read.
 */
async function writeInfo(
  reader: Reader,
  file: Blob,
  info: Element,
  clusters: readonly Pick<Element, 'body' | 'end'>[],
): Promise<Blob | null> {
  const fields: Blob[] = [];
  let scale = 1_000_000;
  let reached = info.body;
  for await (const field of reader.children(info)) {
    reached = field.end;
    if (reached > info.end) return null;
    if (field.id === TIMESTAMP_SCALE) scale = (await reader.value(field)) || scale;
    if (field.id === DURATION) {
      if (field.end - field.body > 8) return null;
      if (toFloat(await reader.bytes(field.body, field.end - field.body)) > 0) return null;
      // The checksum was made for the old content, and may be left out.
    } else if (field.id !== CHECKSUM) fields.push(file.slice(field.at, field.end));
  }
  if (reached !== info.end) return null;
  const length = await readLength(reader, clusters, LONGEST_STEP / scale);
  if (!length) return null;
  const added = new Uint8Array([...toBytes(DURATION, 2), 0x88, ...Array(8).fill(0)]);
  new DataView(added.buffer).setFloat64(3, length);
  const size = fields.reduce((sum, field) => sum + field.size, added.length);
  return new Blob([
    new Uint8Array([...toBytes(INFO, 4), 0x08, ...toBytes(size, 4)]),
    ...fields,
    added,
  ]);
}

/**
 * The same video with an index of its keyframes, and its length. The media itself is not copied,
 * only referred to. `null` if the file is not WebM, has an index already, or cannot be read as WebM.
 */
export async function indexWebm(file: Blob, signal: AbortSignal): Promise<Blob | null> {
  const reader = new Reader(file, signal);
  const header = await reader.element(0);
  if (header?.id !== EBML) return null;
  const segment = await reader.element(header.end);
  if (segment?.id !== SEGMENT) return null;

  const limit = Math.min(segment.end, reader.size);
  const kept: Element[] = [];
  const cues: Cue[] = [];
  let last: Pick<Element, 'body' | 'end'>[] = [];
  let track: number | null = null;
  let media = 0;
  let at = segment.body;
  while (at < limit) {
    const part = await reader.element(at);
    if (!part || !(TOP_LEVEL.has(part.id) || part.id === VOID)) break;
    if (part.id === CUES) return null;
    if (part.id === CLUSTER) {
      if (track === null) return null;
      media ||= part.at;
      const { cue, end } = await readCluster(reader, part, track, limit);
      if (cue) cues.push(cue);
      last = [...last.slice(-1), { body: part.body, end }];
      at = end;
      continue;
    }
    if (part.end > limit) break;
    if (part.id === SEEK_HEAD) {
      if (await namesCues(reader, part, segment)) return null;
    } else if (!media && part.id !== VOID) kept.push(part);
    if (part.id === TRACKS) track = await videoTrack(reader, part);
    at = part.end;
  }
  // The number of a track is written in one byte below.
  if (track === null || track > 126 || cues.length === 0) return null;

  // Behind a damaged spot there may be more, and nobody knows how much.
  const isWhole = limit - at < HEADER;
  const opened: Blob[] = [];
  for (const part of kept) {
    const info = isWhole && part.id === INFO ? await writeInfo(reader, file, part, last) : null;
    opened.push(info ?? file.slice(part.at, part.end));
  }
  // Positions count from the start of the segment's content.
  const keptSize = opened.reduce((sum, { size }) => sum + size, 0);
  const indexSize = writeCues(cues, track, 0).length;
  const index = writeCues(cues, track, keptSize + indexSize - media);
  // A length of all ones means "unknown", so the segment runs to the end of the file.
  const opening = new Uint8Array([...toBytes(SEGMENT, 4), 0x01, ...Array(7).fill(0xff)]);
  return new Blob(
    [file.slice(0, header.end), opening, ...opened, index, file.slice(media, limit)],
    { type: file.type },
  );
}
