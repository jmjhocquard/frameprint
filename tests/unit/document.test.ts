import { describe, expect, it } from 'vitest';
import { defaultDoc, type PosterDoc } from '../../src/doc/document.ts';
import { FIRST_SELECTION } from '../../src/doc/first.ts';
import {
  convert,
  formatProblem,
  PRESETS,
  pixelSize,
  presetOf,
  sceneSize,
} from '../../src/doc/format.ts';
import { DocError, LIMITS, readDoc } from '../../src/doc/validate.ts';

const copy = () => JSON.parse(JSON.stringify(defaultDoc('Night Ferry')));
/** A document with one value changed, as it might come out of a damaged file. */
function withValue(path: string, value: unknown) {
  const doc = copy();
  const keys = path.split('.');
  const last = keys.pop() as string;
  keys.reduce((at, key) => at[key], doc)[last] = value;
  return doc;
}

describe('readDoc', () => {
  it('gives back what was saved', () => {
    expect(readDoc(copy())).toEqual(defaultDoc('Night Ferry'));
  });

  it('keeps every kind of element, and only fields it knows', () => {
    const common = { visible: true, locked: false, rotation: 12, opacity: 0.5 };
    const at = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
    const extra = [
      { ...common, id: 'p1', kind: 'picture', place: at, time: 4.2, focus: [0.2, 0.8], zoom: 2 },
      { ...common, id: 's1', kind: 'swatches', place: at, direction: 'down', labels: true },
      {
        ...common,
        id: 'f1',
        kind: 'figure',
        place: at,
        figure: 'rule',
        color: 'ink',
        stroke: 0.01,
      },
      {
        ...{ ...common, id: 't1', kind: 'text', place: at, source: 'free', text: 'a\nb' },
        style: { size: null, axes: { wdth: 120 } },
      },
    ];
    const doc = copy();
    doc.elements.push(...extra.map((element) => ({ ...element, onload: 'alert(1)' })));
    doc.script = '<script>';
    const read = readDoc(doc);
    expect(read.elements.slice(-4)).toEqual(extra);
    expect(JSON.stringify(read)).not.toMatch(/onload|script/);
  });

  it.each<[path: string, value: unknown]>([
    ['paper', 'url(https://example.com/x)'],
    ['paper', '#fff"/><script>'],
    ['art.composition', '../x'],
    ['art.method', 'mean'],
    ['format.width', Number.NaN],
    ['format.width', 1e9],
    ['format.width', '500'],
    ['format.dpi', 1],
    ['selection.count', 1e6],
    ['selection.excluded', Array(LIMITS.times + 1).fill(1)],
    ['palette.fixed', ['red']],
    ['fields.title', 'x'.repeat(LIMITS.text + 1)],
    ['fields', null],
    ['elements', []],
    ['elements', {}],
    ['elements.0.kind', 'iframe'],
    ['elements.0.opacity', 2],
    ['elements.0.place', { x: 0, y: 0, w: 0, h: 1 }],
    ['elements.1.id', 'art'],
    ['elements.1.kind', 'art'],
    ['elements.1.style', { font: 'https://example.com/a.woff2' }],
    ['elements.1.style', { color: 'url(#x)' }],
    ['art.params', { strata: { 'a b': 1 } }],
  ])('refuses %s of %j, and says where', (path, value) => {
    const read = () => readDoc(withValue(path, value));
    expect(read).toThrow(DocError);
    const top = path.split('.')[0] as string;
    expect(read).toThrow(new RegExp(`^${top}`));
  });

  it.each([null, undefined, 3, 'x', [], {}, { version: 0 }, { version: 'x' }])(
    'refuses %j',
    (value) => {
      expect(() => readDoc(value)).toThrow(DocError);
    },
  );

  it('does not let a file reach the prototype of objects', () => {
    const doc = JSON.parse(
      JSON.stringify(copy()).replace('"params":{}', '"params":{"__proto__":{"polluted":true}}'),
    );
    expect(() => readDoc(doc)).toThrow(DocError);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('opens projects from before light areas had a weight, but not a wrong one', () => {
    const { lightWeight: _, ...palette } = copy().palette;
    expect(readDoc({ ...copy(), palette }).palette.lightWeight).toBe(0);
    expect(() => readDoc(withValue('palette.lightWeight', 'much'))).toThrow(DocError);
  });

  it('takes a project without an edition for one of the first', () => {
    const { edition, ...old } = copy();
    expect(edition).toBe(2);
    expect(readDoc(old).edition).toBe(1);
    expect(readDoc({ ...old, edition: 1 }).edition).toBe(1);
    expect(() => readDoc({ ...old, edition: 'x' })).toThrow(DocError);
    // Drawn in a way that this app does not know it would come out wrong without a word.
    expect(() => readDoc({ ...old, edition: 3 })).toThrow(/newer version/);
  });

  it('drops characters that XML and PDF cannot hold', () => {
    const read = readDoc(withValue('fields.title', 'a\u0000b\uFFFEc\nd'));
    expect(read.fields.title).toBe('abc\nd');
  });

  it('leaves nothing more out of posters from before that was a rule', () => {
    const { skipCredits: _, least: _l, ...selection } = copy().selection;
    expect(readDoc({ ...copy(), selection }).selection).toEqual({
      ...{ ...selection, skipCredits: false, least: 0 },
    });
    expect(() => readDoc(withValue('selection.skipCredits', 1))).toThrow(DocError);
  });

  it('keeps the small print of posters from before there was a choice', () => {
    const { facts: _, ...layout } = copy().layout;
    expect(readDoc({ ...copy(), layout }).layout.facts).toBe('full');
    expect(readDoc(copy()).layout.facts).toBe('short');
    expect(() => readDoc(withValue('layout.facts', 'long'))).toThrow(DocError);
  });

  it('says so when a file is newer than the app', () => {
    expect(() => readDoc({ version: 99 })).toThrow(/newer version/);
  });

  it('brings settings of version 1 up to date', () => {
    const old = {
      ...{ version: 1, layout: 'rings', ratio: '16:9', method: 'average', samples: 48 },
      ...{ background: '#1b1b1c', title: 'Old' },
    };
    const doc: PosterDoc = readDoc(old);
    expect(doc.art).toMatchObject({ composition: 'rings', method: 'average' });
    expect(doc.selection.count).toBe(48);
    expect(doc.fields.title).toBe('Old');
    // Everything it did not know is as version 2.0 had it, and stays so.
    expect(doc.edition).toBe(1);
    expect(doc.selection).toEqual({ ...FIRST_SELECTION, count: 48 });
    expect(doc.layout).toMatchObject({ scheme: 'foot', margin: 0.05, gap: 0.04, artShare: 0.8 });
    expect(doc.type.text).toMatchObject({ font: 'archivo', axes: { wdth: 88 }, leading: 1.28 });
    expect(pixelSize(doc.format)).toEqual({ width: 3000, height: 1688 });
    expect(() => readDoc({ ...old, layout: 'spiral' })).toThrow(DocError);
  });
});

describe('formats', () => {
  it('gives exact pixels for printed sizes', () => {
    const a4 = { width: 210, height: 297, unit: 'mm', dpi: 300, bleed: 0 } as const;
    expect(pixelSize(a4)).toEqual({ width: 2480, height: 3508 });
    expect(pixelSize({ ...a4, width: 24, height: 18, unit: 'in' })).toEqual({
      width: 7200,
      height: 5400,
    });
    expect(presetOf({ ...a4, width: 297, height: 210 })?.id).toBe('a4');
  });

  it('has only presets that can be made at 300 dpi, on either side', () => {
    for (const { width, height, unit } of PRESETS) {
      expect(formatProblem({ width, height, unit, dpi: 300, bleed: 3 })).toBeNull();
      expect(formatProblem({ width: height, height: width, unit, dpi: 300, bleed: 3 })).toBeNull();
      expect(
        Math.max(...Object.values(sceneSize({ width, height, unit, dpi: 300, bleed: 0 }))),
      ).toBe(3000);
    }
  });

  it('gives scenes the proportions of the sheet, to less than a pixel of the largest one', () => {
    for (const { width, height, unit } of PRESETS) {
      const size = sceneSize({ width, height, unit, dpi: 300, bleed: 0 });
      const off = Math.abs((size.width * height) / width - size.height);
      expect((off / 3000) * 20_000, `${width} × ${height}`).toBeLessThan(0.2);
    }
  });

  it('explains sizes that cannot be made', () => {
    const sheet = { unit: 'mm', dpi: 300, bleed: 0 } as const;
    expect(formatProblem({ ...sheet, width: 10, height: 10 })).toMatch(/at least 200/);
    expect(formatProblem({ ...sheet, width: 2000, height: 2000 })).toMatch(/more than 20000/);
    expect(formatProblem({ ...sheet, width: 100, height: 600 })).toMatch(/5 times/);
    expect(formatProblem({ ...sheet, width: 0, height: 600 })).toMatch(/Enter/);
  });

  it('converts lengths between units', () => {
    expect(convert(210, 'mm', 'in', 300)).toBe(8.27);
    expect(convert(8.5, 'in', 'mm', 300)).toBe(215.9);
    expect(convert(210, 'mm', 'px', 300)).toBe(2480);
    expect(convert(2480, 'px', 'mm', 300)).toBe(210);
  });
});
