import { describe, expect, it } from 'vitest';
import { defaultDoc } from '../../src/doc/document.ts';
import { setIn } from '../../src/doc/edit.ts';
import type { Node, Scene } from '../../src/poster/scene.ts';
import {
  DEFAULT_EXPORT,
  exportProblem,
  exportSize,
  fileName,
  posterName,
  stillsFor,
  withStills,
} from '../../src/state/exports.ts';
import { completeFilm, DEMO_FACTS } from '../../src/state/film.ts';
import { projectFile, readProject } from '../../src/state/projects.ts';
import { frame, JPEG } from './support.ts';

const doc = defaultDoc('Night Ferry');
const film = completeFilm(
  'a',
  { ...DEMO_FACTS, name: 'ferry.mp4' },
  Array.from({ length: 5 }, (_, i) => frame(i, { picture: JPEG })),
);

describe('project files', () => {
  it('come back with the same design and film, as a film of their own', async () => {
    const read = readProject(await projectFile('Ferry', doc, film).text());
    expect(read.name).toBe('Ferry');
    expect(read.doc).toEqual(doc);
    expect(read.film).toEqual({ ...film, id: read.film.id });
    expect(read.film.id).not.toBe('a');
  });
  it.each([
    ['text', 'hello'],
    ['another file', '{"type":"x"}'],
    ['a list', '[]'],
    ['a newer version', '{"type":"frameprint-project","version":9}'],
    ['no film', JSON.stringify({ type: 'frameprint-project', version: 1, doc })],
  ])('are refused with %s', (_, source) => {
    expect(() => readProject(source)).toThrow();
  });
});

describe('file names', () => {
  it.each([
    ['Night Ferry', 'Night Ferry.png'],
    ['', 'Frameprint poster.png'],
    [' .. ', 'Frameprint poster.png'],
    ['AC/DC: Live?', 'AC DC Live.png'],
    ['a\nb\u0000c', 'a b c.png'],
    ['夜の船', '夜の船.png'],
    ['x'.repeat(300), `${'x'.repeat(80)}.png`],
    // Read from right to left, this one would seem to end in `.svg`.
    ['Ferry\u202egvs', 'Ferrygvs.png'],
    ['🎞'.repeat(90), `${'🎞'.repeat(80)}.png`],
  ])('%j becomes %j', (title, name) => {
    expect(fileName(title, 'png')).toBe(name);
  });
  it('have the usual ending', () => {
    expect(posterName(doc, 'jpeg')).toBe('Night Ferry.jpg');
  });
});

const image = (time: number, w: number, crop = { x: 0, y: 0, w: 1, h: 1 }): Node => ({
  ...{ kind: 'image', time, href: JPEG, crop, x: 0, y: 0, w, h: w / 2 },
});
const scene: Scene = {
  ...{ width: 2000, height: 3000, bleed: 30, paper: '#ffffff', zones: [] },
  layers: [
    {
      ...{ id: 'art', box: { x: 0, y: 0, w: 2000, h: 3000 }, rotation: 0, opacity: 1 },
      nodes: [
        image(1, 200),
        image(2, 1000),
        {
          kind: 'clip',
          d: 'M0 0L1 0L1 1Z',
          nodes: [image(3, 200, { x: 0, y: 0, w: 0.1, h: 0.1 })],
        },
        image(2, 1500),
      ],
    },
  ],
};

describe('exports', () => {
  const a4 = setIn('format', { width: 200, height: 300, unit: 'mm', dpi: 300 })(doc).format;
  it('have the pixels of the format, and more with bleed', () => {
    expect(exportSize(a4, scene, false)).toMatchObject({ width: 2362, height: 3543 });
    expect(exportSize(a4, scene, true)).toMatchObject({ width: 2432, height: 3613 });
  });
  it('ask for larger pictures only where the small ones would look soft', () => {
    expect(stillsFor(scene, 1, 1920)).toEqual([
      { time: 2, side: 1500 },
      { time: 3, side: 1920 },
    ]);
    expect(stillsFor(scene, 0.3, 1920)).toEqual([{ time: 3, side: 600 }]);
    expect(stillsFor(scene, 1, 320)).toEqual([]);
  });
  it('put the larger pictures in, also inside a clip', () => {
    const text = JSON.stringify(withStills(scene, new Map([[3, 'data:large']])));
    expect(text.match(/data:large/g)).toHaveLength(1);
    expect(withStills(scene, new Map())).toBe(scene);
  });
  it('say so if a format cannot be that large', () => {
    const huge = { ...a4, width: 20_000, height: 20_000, unit: 'px' as const };
    expect(exportProblem(huge, scene, { ...DEFAULT_EXPORT, kind: 'jpeg' })).toContain('PNG or PDF');
    expect(exportProblem(huge, scene, DEFAULT_EXPORT)).toBeNull();
    expect(exportProblem(a4, scene, { ...DEFAULT_EXPORT, kind: 'webp' })).toBeNull();
  });
});
