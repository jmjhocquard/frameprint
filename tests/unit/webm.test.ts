/// <reference types="node" />
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { indexWebm } from '../../src/engine/webm.ts';

type Bytes = number[];
const signal = new AbortController().signal;

const big = (value: number, length: number): Bytes =>
  Array.from({ length }, (_, i) => Math.floor(value / 256 ** (length - 1 - i)) % 256);
const hex = (id: string): Bytes => (id.match(/../g) ?? []).map((v) => Number.parseInt(v, 16));
/** An element with an eight-byte length. */
const el = (id: string, ...body: Bytes[]): Bytes => {
  const content = body.flat();
  return [...hex(id), 0x01, ...big(content.length, 7), ...content];
};
/** One that was opened before its length was known. */
const open = (id: string, ...body: Bytes[]): Bytes => [
  ...hex(id),
  0x01,
  ...Array(7).fill(0xff),
  ...body.flat(),
];

const HEADER = el('1a45dfa3', el('4282', [...Buffer.from('webm')]));
const INFO = el('1549a966', el('2ad7b1', big(1_000_000, 4)));
const track = (number: number, type: number) => el('ae', el('d7', [number]), el('83', [type]));
/** Sound first, so the picture is the second track. */
const TRACKS = el('1654ae6b', track(1, 2), track(2, 1));

const simple = (of: number, at: number, key: boolean) =>
  el('a3', [0x80 | of, ...big((at + 65536) % 65536, 2), key ? 0x80 : 0, 1, 2, 3]);
const group = (of: number, at: number, key: boolean) =>
  el('a0', el('a1', [0x80 | of, ...big(at, 2), 0, 1, 2, 3]), ...(key ? [] : [el('fb', [1])]));

const cluster = (make: typeof el, time: number, ...blocks: Bytes[]) =>
  make('1f43b675', el('e7', big(time, 3)), ...blocks);
const media = (make: typeof el) => [
  cluster(make, 0, simple(1, 0, true), simple(2, 7, true), simple(2, 40, false)),
  cluster(make, 5000, simple(1, 0, true), simple(2, 10, false)),
  cluster(make, 70_000, group(2, 0, false), group(1, 5, true), group(2, 90, true)),
];

const file = (...parts: Bytes[]) =>
  new Blob([new Uint8Array(parts.flat())], { type: 'video/webm' });

/** The times and tracks in the new index, and what lies at the positions it gives. */
async function readIndex(blob: Blob) {
  const bytes = Buffer.from(await blob.arrayBuffer());
  const at = bytes.indexOf(Buffer.from('1c53bb6b', 'hex'));
  expect(at).toBeGreaterThan(0);
  // After the header come the id of the segment and eight bytes of length.
  const segment = HEADER.length + 12;
  const points: { time: number; track: number; target: string }[] = [];
  const end = at + 9 + bytes.readUInt32BE(at + 5);
  // Each point: 6 bytes of its own, 12 of time, 6, 7 of track and 12 of position.
  for (let p = at + 9; p < end; p += 43) {
    const position = bytes.readUIntBE(p + 6 + 12 + 6 + 7 + 6, 6);
    points.push({
      time: bytes.readUIntBE(p + 12, 6),
      track: bytes[p + 30] as number,
      target: bytes.subarray(segment + position, segment + position + 4).toString('hex'),
    });
  }
  expect(points.length * 43).toBe(end - at - 9);
  return points;
}

/** The length in the header, in the units of the file, and how many lengths there are. */
async function readLength(blob: Blob | null) {
  const bytes = Buffer.from(await (blob as Blob).arrayBuffer());
  const at = bytes.indexOf(Buffer.from('4489', 'hex'));
  const count = bytes.toString('hex').split('448988').length - 1;
  return { count, length: at < 0 ? null : bytes.readDoubleBE(at + 3) };
}

describe('indexWebm', () => {
  const expected = [
    { time: 7, track: 2, target: '1f43b675' },
    { time: 70_090, track: 2, target: '1f43b675' },
  ];

  it.each([
    ['clusters of known length', el],
    ['clusters of unknown length', open],
  ] as const)('indexes %s by the keyframes of the picture', async (_, make) => {
    const indexed = await indexWebm(
      file(HEADER, open('18538067', INFO, TRACKS, ...media(make))),
      signal,
    );
    expect(await readIndex(indexed as Blob)).toEqual(expected);
    expect(indexed?.type).toBe('video/webm');
  });

  it('keeps every byte of the media, and drops a table of contents that no longer fits', async () => {
    const clusters = media(el);
    const seekHead = el('114d9b74', el('4dbb', el('53ab', hex('1549a966')), el('53ac', [40])));
    const source = file(
      HEADER,
      el('18538067', seekHead, el('ec', [0, 0]), INFO, TRACKS, ...clusters),
    );
    const indexed = (await indexWebm(source, signal)) as Blob;
    const bytes = Buffer.from(await indexed.arrayBuffer());
    const tail = Buffer.from(clusters.flat());
    expect(bytes.subarray(-tail.length).equals(tail)).toBe(true);
    expect(bytes.indexOf(Buffer.from('114d9b74', 'hex'))).toBe(-1);
    expect(bytes.indexOf(Buffer.from(TRACKS))).toBeGreaterThan(0);
    // The time scale is still there.
    expect(bytes.indexOf(Buffer.from(el('2ad7b1', big(1_000_000, 4))))).toBeGreaterThan(0);
    expect(await readIndex(indexed)).toEqual(expected);
  });

  it('leaves a file alone that has an index, wherever that is', async () => {
    const cues = el('1c53bb6b', [1, 2, 3]);
    const body = [INFO, TRACKS, ...media(el)];
    const seekTo = (position: number) =>
      el('114d9b74', el('4dbb', el('53ab', hex('1c53bb6b')), el('53ac', big(position, 4))));
    const length = seekTo(0).length + body.flat().length;
    const known = file(HEADER, el('18538067', seekTo(length), ...body, cues));
    expect(await indexWebm(known, signal)).toBeNull();
    expect(await indexWebm(file(HEADER, el('18538067', cues, ...body)), signal)).toBeNull();
    expect(await indexWebm(file(HEADER, el('18538067', ...body, cues)), signal)).toBeNull();
    // A download that stopped early names an index that never arrived.
    const cut = file(HEADER, el('18538067', seekTo(length + 9000), ...body));
    expect(await readIndex((await indexWebm(cut, signal)) as Blob)).toEqual(expected);
  });

  it.each([
    ['clusters of known length', el],
    ['clusters of unknown length', open],
  ] as const)('adds the length that a recording in %s does not give', async (_, make) => {
    const length = async (...parts: Bytes[]) =>
      readLength(await indexWebm(file(HEADER, open('18538067', INFO, TRACKS, ...parts)), signal));
    const steady = [0, 40, 80, 120].map((at) => simple(2, at, at === 0));
    expect(await length(cluster(make, 0, ...steady))).toEqual({ count: 1, length: 160 });
    // The last picture lasts as long as the one before it, also across clusters.
    const next = cluster(make, 160, simple(2, 0, true));
    expect(await length(cluster(make, 0, ...steady), next)).toEqual({ count: 1, length: 200 });
    // Sound that goes on longer counts, as it does in a file with a length.
    const sound = cluster(make, 160, simple(1, 0, true), simple(1, 100, true));
    expect(await length(cluster(make, 0, ...steady), sound)).toEqual({ count: 1, length: 360 });
  });

  it('keeps a length that is there, and replaces one that was never filled in', async () => {
    const lengthOf = async (value: number, ...more: Bytes[]) => {
      const bytes = Buffer.alloc(8);
      bytes.writeDoubleBE(value);
      const info = el('1549a966', ...more, el('2ad7b1', big(1_000_000, 4)), [
        ...hex('448988'),
        ...bytes,
      ]);
      const blocks = cluster(el, 0, simple(2, 0, true), simple(2, 40, false));
      return readLength(
        await indexWebm(file(HEADER, open('18538067', info, TRACKS, blocks)), signal),
      );
    };
    expect(await lengthOf(12_345)).toEqual({ count: 1, length: 12_345 });
    expect(await lengthOf(0)).toEqual({ count: 1, length: 80 });
    // A checksum would no longer be right.
    const checksum = el('bf', [1, 2, 3, 4]);
    expect(await lengthOf(0, checksum)).toEqual({ count: 1, length: 80 });
  });

  /** The length given to a recording with these parts after its header. */
  const lengthWith = async (info: Bytes, ...parts: Bytes[]) =>
    readLength(await indexWebm(file(HEADER, open('18538067', info, TRACKS, ...parts)), signal));

  it('gives the last picture no more than a tenth of a second', async () => {
    // Recordings of a still screen hold a picture now and then.
    const sparse = [0, 10_000, 20_000].map((at) => cluster(el, at, simple(2, 0, true)));
    expect((await lengthWith(INFO, ...sparse)).length).toBe(20_100);
    const sound = cluster(el, 20_980, simple(1, 0, true), simple(1, 20, true));
    expect((await lengthWith(INFO, ...sparse, sound)).length).toBe(21_020);
    // In a file that counts in tenths of a millisecond.
    const fine = el('1549a966', el('2ad7b1', big(100_000, 4)));
    expect((await lengthWith(fine, ...sparse)).length).toBe(21_000);
  });

  it('is not misled by pictures that are stored out of order', async () => {
    const stored = [0, 120, 40, 80, 240, 160, 200].map((at) => simple(2, at, at === 0));
    expect((await lengthWith(INFO, cluster(open, 0, ...stored))).length).toBe(280);
  });

  it.each([
    ['clusters of known length', el],
    ['clusters of unknown length', open],
  ] as const)('gives no length to a file in %s that is damaged on the way', async (_, make) => {
    const second = (at: number) =>
      cluster(make, at * 1000, simple(2, 0, true), simple(2, 500, false));
    const parts = [0, 1, 2, 3, 4, 5].map(second);
    expect((await lengthWith(INFO, ...parts)).length).toBe(5600);
    const damaged = parts.with(2, second(2).with(0, 0));
    expect(await lengthWith(INFO, ...damaged)).toEqual({ count: 0, length: null });
    // The size of the first block in the last cluster.
    const at = make('1f43b675').length + el('e7', big(0, 3)).length + 1;
    const last = parts.with(5, second(5).with(at, 0));
    expect(await lengthWith(INFO, ...last)).toEqual({ count: 0, length: null });
  });

  it('keeps general information that it does not understand as it is', async () => {
    const scale = el('2ad7b1', big(1_000_000, 4));
    const blocks = cluster(el, 0, simple(2, 0, true), simple(2, 40, false));
    const large = el('1549a966', el('ec', Array<number>(300_000).fill(0)), scale);
    expect((await lengthWith(large, blocks)).length).toBe(80);
    for (const odd of [
      el('1549a966', scale, open('ec', [1, 2, 3])),
      el('1549a966', [0, 0, 0], scale),
    ]) {
      const source = file(HEADER, open('18538067', odd, TRACKS, blocks));
      const indexed = (await indexWebm(source, signal)) as Blob;
      const bytes = Buffer.from(await indexed.arrayBuffer());
      expect(bytes.indexOf(Buffer.from([...odd, ...TRACKS]))).toBeGreaterThan(0);
      expect(await readIndex(indexed)).toHaveLength(1);
    }
  });

  it('indexes what there is of a recording that was cut off at any byte', async () => {
    const whole = [HEADER, open('18538067', INFO, TRACKS, ...media(open))].flat();
    const head = HEADER.length + 12 + INFO.length + TRACKS.length;
    for (let length = 0; length < whole.length; length++) {
      const indexed = await indexWebm(file(whole.slice(0, length)), signal);
      const points = indexed ? await readIndex(indexed) : [];
      expect(points).toEqual(expected.slice(0, points.length));
      if (length < head) expect(indexed).toBeNull();
      if (length > whole.length - 5) expect(points).toHaveLength(1);
    }
  });

  it('answers anything else with null, whatever the bytes', async () => {
    expect(await indexWebm(file([]), signal)).toBeNull();
    expect(await indexWebm(file([...Buffer.from('\0\0\0\x18ftypmp42')]), signal)).toBeNull();
    expect(await indexWebm(file(HEADER, open('18538067', INFO, ...media(el))), signal)).toBeNull();
    // Every byte in turn is replaced; none may hang the reader or make it throw.
    const whole = [HEADER, open('18538067', INFO, TRACKS, ...media(open))].flat();
    for (let i = 0; i < whole.length; i++) {
      for (const byte of [0, 1, 0x7f, 0xff]) {
        const damaged = await indexWebm(file(whole.with(i, byte)), signal);
        expect(damaged === null || damaged.size > 0).toBe(true);
      }
    }
  });

  it('reads real files, and stops when asked to', async () => {
    const fixture = async (name: string) =>
      new Blob([await readFile(new URL(`../fixtures/${name}`, import.meta.url))]);
    const live = await fixture('no-index.webm');
    const indexed = (await indexWebm(live, signal)) as Blob;
    const bytes = Buffer.from(await indexed.arrayBuffer());
    const cues = bytes.indexOf(Buffer.from('1c53bb6b', 'hex'));
    // Four keyframes, 43 bytes for each.
    expect(bytes.readUInt32BE(cues + 5)).toBe(4 * 43);
    // 290 pictures at 24 per second, in whole milliseconds.
    expect((await readLength(indexed)).length).toBeCloseTo(12_083, -1);
    // Its six seconds have an index, but no length.
    expect(
      (await readLength(await indexWebm(await fixture('no-duration.webm'), signal))).length,
    ).toBeCloseTo(6000, -2);
    expect(await indexWebm(await fixture('numbered.webm'), signal)).toBeNull();
    expect(await indexWebm(await fixture('numbered.mp4'), signal)).toBeNull();
    await expect(indexWebm(live, AbortSignal.abort())).rejects.toThrow();
  });
});
