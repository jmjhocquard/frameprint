import { describe, expect, it } from 'vitest';
import { defaultDoc, type PosterDoc } from '../../src/doc/document.ts';
import {
  duplicate,
  elementOf,
  setField,
  setIn,
  setPlaces,
  setStyle,
  setVoice,
} from '../../src/doc/edit.ts';
import {
  applyParts,
  FAMILIES,
  isInUse,
  LOOKS,
  PAIRINGS,
  PARTS,
  type Preset,
  partsOf,
  presetFile,
  readPresetFile,
  usualVoice,
} from '../../src/doc/presets.ts';
import { readDoc } from '../../src/doc/validate.ts';
import { COMPOSITIONS, compositionOf } from '../../src/poster/compositions/index.ts';
import { controlsOf, paramOf } from '../../src/poster/compositions/kit.ts';
import { SCHEMES } from '../../src/poster/schemes.ts';
import fonts from '../../src/type/fonts.json' with { type: 'json' };

const slugs = new Set(fonts.map(({ slug }) => slug));
const place = { x: 0.1, y: 0.1, w: 0.5, h: 0.2 };
const doc: PosterDoc = [
  setField('director', 'A. Person'),
  setPlaces([{ id: 'title', place }]),
  setIn('palette', { fixed: [null, '#ff0000'] }),
  setIn('format', { width: 210, height: 297 }),
].reduce((d, change) => change(d), defaultDoc('Night Ferry'));

describe('curated looks', () => {
  it.each(LOOKS.map((look) => [look.name, look] as const))(
    '%s uses only what exists',
    (_, look) => {
      const { art, type, layout } = look.parts;
      expect(COMPOSITIONS.map(({ id }) => id)).toContain(art?.composition);
      const { controls } = compositionOf(art?.composition ?? '');
      for (const [id, value] of Object.entries(art?.params ?? {})) {
        const control = controls.find((c) => c.id === id);
        expect(control, id).toBeDefined();
        if (control) expect(paramOf(control, { [id]: value })).toBe(value);
      }
      expect(SCHEMES.map(({ id }) => id)).toContain(layout?.scheme);
      expect(slugs).toContain(type?.display.font);
      expect(slugs).toContain(type?.text.font);
      const next = applyParts(doc, look.parts);
      expect(readDoc(JSON.parse(JSON.stringify(next)))).toEqual(next);
    },
  );

  it.each(LOOKS.map((look) => [look.name, look.parts] as const))(
    '%s is known again in what it made, and only there',
    (_, parts) => {
      const made = applyParts(doc, parts);
      expect(isInUse(made, parts)).toBe(true);
      expect(LOOKS.filter((look) => isInUse(made, look.parts))).toHaveLength(1);
      // A file keeps nothing of the order in which things were written.
      const turned = JSON.parse(JSON.stringify(made), (_key, value) =>
        value && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(Object.entries(value).reverse())
          : value,
      );
      expect(isInUse(turned, parts)).toBe(true);
      expect(isInUse(setField('title', 'Another')(made), parts)).toBe(true);
      expect(isInUse(setIn('layout', { margin: 0.011 })(made), parts)).toBe(false);
      expect(isInUse(setStyle('title', { size: 0.09 })(made), parts)).toBe(false);
    },
  );

  it('are different from each other', () => {
    const of = (pick: (look: Preset) => unknown) => new Set(LOOKS.map(pick)).size;
    expect(of(({ id }) => id)).toBe(LOOKS.length);
    expect(of(({ parts }) => parts.art?.composition)).toBe(LOOKS.length);
    expect(of(({ note }) => note)).toBe(LOOKS.length);
  });
  it('say what they are in one short line, and can be found by family', () => {
    for (const { note, name } of LOOKS) expect(note.length, name).toBeLessThanOrEqual(45);
    for (const family of FAMILIES) {
      expect(LOOKS.filter((own) => own.family === family).length, family).toBeGreaterThan(1);
    }
  });
  it('have pairings whose fonts are there', () => {
    expect(PAIRINGS).toHaveLength(19);
    for (const { type } of PAIRINGS) {
      expect(slugs).toContain(type.display.font);
      expect(slugs).toContain(type.text.font);
    }
  });
});

describe('what resetting type goes back to', () => {
  it('is what an untouched poster has', () => {
    const { type } = defaultDoc();
    expect(usualVoice(type, 'display')).toEqual(type.display);
    expect(usualVoice(type, 'text')).toEqual(type.text);
  });
  it('is the pairing whose fonts are in use', () => {
    for (const { type } of PAIRINGS) {
      const changed = setVoice('display', { tracking: 77, weight: 555 })({ ...doc, type });
      expect(usualVoice(changed.type, 'display').font).toBe(type.display.font);
      expect(usualVoice(changed.type, 'display').tracking).not.toBe(77);
    }
  });
});

describe('settings that count something', () => {
  it('have no parts', () => {
    const columns = compositionOf('contact').controls.find(({ id }) => id === 'columns');
    if (!columns) throw new Error('There is no such control.');
    expect(paramOf(columns, { columns: 4.5 })).toBe(5);
    expect(paramOf(columns, { columns: 4 })).toBe(4);
  });
});

describe('applying a preset', () => {
  const look = LOOKS[4] as Preset;
  it('leaves words, format, locked colors and places alone', () => {
    const next = applyParts(doc, look.parts);
    expect(next.fields).toBe(doc.fields);
    expect(next.format).toBe(doc.format);
    expect(next.selection).toBe(doc.selection);
    expect(next.palette.fixed).toEqual([null, '#ff0000']);
    expect(elementOf(next, 'title')?.place).toEqual(place);
  });
  it.each(PARTS)('changes only the part %s if that is asked for', (part) => {
    const next = applyParts(doc, look.parts, [part]);
    const own = partsOf(next);
    const before = partsOf(doc);
    for (const other of PARTS) {
      expect(own[other]).toEqual(
        other === part ? partsOf(applyParts(doc, look.parts))[part] : before[other],
      );
    }
  });
  it('neither takes the style of a copy nor changes it', () => {
    const copied = duplicate(setStyle('title', { size: 0.2 })(doc), ['title'], () => place);
    const [copy] = copied.ids as [string];
    const styled = setStyle(copy, { size: 0.05 })(copied.doc);
    expect(partsOf(styled).type?.styles.title).toMatchObject({ size: 0.2 });
    const next = applyParts(styled, look.parts);
    expect(elementOf(next, copy)).toEqual(elementOf(styled, copy));
  });
  it('ends an order of one’s own, but not colors set by hand', () => {
    const palette = { fixed: ['#111111', '#ff0000'], arranged: [0], order: 'custom' } as const;
    const own = setIn('palette', palette)(doc);
    const next = applyParts(own, look.parts).palette;
    expect(next).toMatchObject({ fixed: [null, '#ff0000'], arranged: [] });
    expect(next.order).not.toBe('custom');
    expect(partsOf(own).color?.palette).toMatchObject({ fixed: [], arranged: [], order: 'light' });
  });
  it('gives the same design again', () => {
    const styled = setStyle('title', { size: 0.2 })(doc);
    const saved = partsOf(styled);
    const back = applyParts(applyParts(styled, look.parts), saved);
    expect(partsOf(back)).toEqual(saved);
  });
});

describe('the edition of a poster', () => {
  const look = LOOKS[0] as Preset;
  const old: PosterDoc = { ...doc, edition: 1 };
  it('comes with a complete design, and only with that', () => {
    expect(applyParts(old, look.parts).edition).toBe(2);
    for (const part of PARTS) {
      expect(applyParts(old, look.parts, [part]).edition).toBe(1);
      const others = PARTS.filter((other) => other !== part);
      expect(applyParts(old, look.parts, others).edition).toBe(1);
      expect(applyParts(old, partsOf(doc, others)).edition).toBe(1);
    }
    expect(applyParts(doc, partsOf(old)).edition).toBe(1);
  });
  it('is the first one for presets that were kept before there were any', async () => {
    const file = JSON.parse(await presetFile([look]).text());
    delete file.presets[0].parts.edition;
    const [read] = readPresetFile(JSON.stringify(file));
    expect(read?.parts).toEqual({ ...look.parts, edition: 1 });
  });
  it('makes no difference to the settings that a single part brings', () => {
    const editions = [1, 2] as const;
    for (const { id: composition } of COMPOSITIONS) {
      for (const from of editions) {
        const art = { composition, method: 'vivid' as const, params: {} };
        for (const to of editions) {
          const next = applyParts({ ...doc, edition: to }, { edition: from, art }, ['art']);
          const values = (edition: 1 | 2, params = {}) =>
            controlsOf(compositionOf(composition), edition).map((c) => paramOf(c, params));
          const own = next.art.params[composition];
          expect(values(to, own), composition).toEqual(values(from));
          if (from === to) expect(own).toEqual({});
        }
      }
    }
  });
});

describe('preset files', () => {
  it('come back as they were', async () => {
    const presets = LOOKS.map(({ id, name, parts }) => ({ id, name, parts }));
    const read = readPresetFile(await presetFile(presets).text());
    expect(read).toEqual(presets.map(({ name, parts }) => ({ name, parts })));
  });
  const wrap = (presets: unknown, over = {}) =>
    JSON.stringify({ type: 'frameprint-presets', version: 1, presets, ...over });
  it.each([
    ['no JSON', 'hello'],
    ['something else', '{"type":"other"}'],
    ['a newer version', wrap([], { version: 2 })],
    ['an empty design', wrap([{ name: 'a', parts: {} }])],
    ['a wrong value', wrap([{ name: 'a', parts: { layout: { scheme: 'foot', margin: 9 } } }])],
    [
      'a name that is a trap',
      wrap([{ name: 'a', parts: JSON.parse('{"art":{"composition":"__proto__"}}') }]),
    ],
    ['too many', wrap(Array.from({ length: 201 }, () => ({})))],
  ])('are refused with %s', (_, source) => {
    expect(() => readPresetFile(source)).toThrow();
  });
});
