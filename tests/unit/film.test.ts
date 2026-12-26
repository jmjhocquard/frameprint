import { describe, expect, it } from 'vitest';
import { DEFAULT_SELECTION, select, timeWeights } from '../../src/core/selection.ts';
import { FIRST_SELECTION } from '../../src/doc/first.ts';
import { DocError } from '../../src/doc/read.ts';
import {
  completeFilm,
  DEMO_FACTS,
  type FilmFacts,
  MAX_FRAMES,
  mergeFrames,
  partialFilm,
  readFilm,
  samplesOf,
  storedFilm,
} from '../../src/state/film.ts';
import { frame, frames, JPEG } from './support.ts';

const facts: FilmFacts = { ...DEMO_FACTS, name: 'ferry.mp4', size: 1234, duration: 100 };
const real = (count: number) => frames(count).map((f) => ({ ...f, picture: JPEG }));
/** A JPEG header that gives another size, which stands in its bytes 25 to 28. */
const claiming = (width: number, height: number) => {
  const bytes = Buffer.from(JPEG.slice(JPEG.indexOf(',') + 1), 'base64');
  bytes.writeUInt16BE(height, 25);
  bytes.writeUInt16BE(width, 27);
  return `data:image/jpeg;base64,${bytes.toString('base64')}`;
};
const stored = (change: object = {}) =>
  JSON.parse(JSON.stringify({ ...storedFilm(completeFilm('a', facts, real(12))), ...change }));

describe('stored films', () => {
  it('come back as they were, with traits and scenes worked out again', () => {
    const film = completeFilm('a', facts, real(12));
    expect(readFilm(JSON.parse(JSON.stringify(storedFilm(film))), 'a')).toEqual(film);
    expect(storedFilm(film)).not.toHaveProperty('traits');
  });

  const change = (field: string, value: unknown) => {
    const data = stored();
    data.frames[3][field] = value;
    return data;
  };
  it.each<[string, unknown]>([
    ['nothing', null],
    ['no frames', stored({ frames: [] })],
    ['too many frames', stored({ frames: Array.from({ length: MAX_FRAMES + 1 }, () => 0) })],
    ['a time that goes back', change('time', 1)],
    ['the same time twice', change('time', 2)],
    ['a time that is no number', change('time', '3')],
    ['a picture from another place', change('picture', 'https://example.com/a.jpg')],
    ['a picture that is a document', change('picture', 'data:image/svg+xml;base64,/9j/AAAA')],
    ['a picture with markup in it', change('picture', `${JPEG}"/><script>`)],
    ['a picture without a size', change('picture', 'data:image/jpeg;base64,/9j/4AAQSkZJRg==')],
    ['a small file of a huge picture', change('picture', claiming(65_535, 65_535))],
    ['a picture of no pixels', change('picture', claiming(0, 288))],
    ['a picture that is too large', change('picture', `${JPEG}${'A'.repeat(1_500_000)}`)],
    ['a grid that is too short', change('grid', [1, 2, 3])],
    ['a color out of range', change('average', [1, 2, 300])],
    ['a color of two parts', change('average', [1, 2])],
    ['a frame without colors', change('palette', [])],
    ['an endless film', stored({ duration: 1e9 })],
    ['an accuracy nobody knows', stored({ accuracy: 'perfect' })],
  ])('are refused with %s', (_, data) => {
    expect(() => readFilm(data, 'a')).toThrow(DocError);
  });

  it('bring nothing along that is not known', () => {
    const film = readFilm(stored({ extra: 1, id: 'b' }), 'a');
    expect(film).not.toHaveProperty('extra');
    expect(film.id).toBe('a');
  });
});

describe('moments that are read later', () => {
  it('take their place in the order, once', () => {
    const again = frame(4, { time: 4.001 });
    const merged = mergeFrames(frames(6), [frame(9, { time: 2.5 }), again]);
    expect(merged.map(({ time }) => time)).toEqual([0, 1, 2, 2.5, 3, 4.001, 5]);
    expect(merged[5]).toBe(again);
  });

  const inside = (film: ReturnType<typeof completeFilm>, mode: 'even' | 'scenes') => {
    const taken = select(film, { ...FIRST_SELECTION, mode, count: 20 });
    expect(taken).toHaveLength(20);
    const times = taken.map((i) => film.frames[i]?.time ?? 0);
    return [0, 25, 50, 75].map((from) => times.filter((t) => t >= from && t < from + 25).length);
  };
  it('do not crowd out the rest of the film', () => {
    const close = Array.from({ length: 50 }, (_, i) => frame(i, { time: 40 + (i + 0.5) / 10 }));
    const film = completeFilm('a', facts, mergeFrames(frames(100), close));
    expect(inside(film, 'even')).toEqual([5, 5, 5, 5]);
  });

  it('do not give their scene a larger part than its length', () => {
    // Four scenes of one color each, and the second one was read more closely.
    const at = (time: number) => frame(1 + Math.floor(time / 25), { time });
    const close = Array.from({ length: 50 }, (_, i) => at(40 + (i + 0.5) / 10));
    const film = completeFilm(
      'a',
      facts,
      mergeFrames(
        frames(100).map(({ time }) => at(time)),
        close,
      ),
    );
    expect(film.scenes).toHaveLength(4);
    expect(inside(film, 'scenes')).toEqual([5, 5, 5, 5]);
  });

  it('weigh the same in an even scan, whatever its times are', () => {
    const uneven = frames(50).map((f) => ({ ...f, time: (f.time + 0.5) * 0.4133 }));
    expect(new Set(timeWeights(uneven))).toEqual(new Set([1]));
    expect(timeWeights(frames(1))).toEqual([1]);
    expect(timeWeights([])).toEqual([]);
  });
});

describe('samples', () => {
  it('leave room for moments that have not been read', () => {
    const film = partialFilm('a', facts, frames(50), 100);
    const samples = samplesOf(film, { ...DEFAULT_SELECTION, count: 10 }, 2);
    expect(samples).toHaveLength(10);
    expect(samples.map((s) => s?.time ?? null)).toEqual([
      4,
      14,
      24,
      34,
      44,
      ...Array(5).fill(null),
    ]);
  });
  it('are the same ones once everything has been read, unless a rule leaves them out', () => {
    const selection = { ...FIRST_SELECTION, count: 10 };
    const times = (film: Parameters<typeof samplesOf>[0]) =>
      samplesOf(film, selection, 2).map((s) => s?.time);
    expect(times(partialFilm('a', facts, frames(100), 100))).toEqual(
      times(completeFilm('a', facts, frames(100))),
    );
  });
});
