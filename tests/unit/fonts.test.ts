import { readFile } from 'node:fs/promises';
import { decompress } from 'brotli/decompress.js';
import * as hb from 'harfbuzzjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultDoc } from '../../src/doc/document.ts';
import { setField, setStyle, setVoice } from '../../src/doc/edit.ts';
import { axesOf, FontLibrary, hasItalic, weightsOf } from '../../src/state/fonts.ts';
import type { FontFamily } from '../../src/type/library.ts';
import { Typesetter } from '../../src/type/typesetter.ts';

const root = new URL('../../public/fonts/', import.meta.url);
let asked: string[];
let broken: Set<string>;
let library: FontLibrary;
beforeEach(() => {
  asked = [];
  broken = new Set();
  library = new FontLibrary({
    async load(file) {
      asked.push(file);
      if (broken.has(file.split('/')[0] as string)) throw new Error('offline');
      return new Uint8Array(await readFile(new URL(file, root)));
    },
    start: async () => ({
      typesetter: new Typesetter(hb, (text) => [...text].length * 0.6),
      decompress: (data, size) => decompress(data, size),
    }),
  });
});
const families = () => new Set(asked.map((file) => file.split('/')[0]));
const doc = defaultDoc('Night Ferry');
const family = (slug: string) => library.getState().families.get(slug) as FontFamily;

describe('the font library', () => {
  it('loads one file for the usual poster, and only once', async () => {
    expect(library.isReady(doc)).toBe(false);
    await Promise.all([library.prepare(doc), library.prepare(doc)]);
    expect(asked).toHaveLength(1);
    expect([...families()]).toEqual(['archivo']);
    expect(library.isReady(doc)).toBe(true);
    await library.prepare(doc);
    expect(asked).toHaveLength(1);
  });

  it('gives a new book with every font, so that no line stays in a stand-in', async () => {
    await library.prepare(doc);
    const first = library.getState().book;
    const gothic = setVoice('display', { font: 'league-gothic', weight: 400, axes: {} })(doc);
    const style = gothic.type.display;
    const before = first?.set('Ferry', style).advance;
    expect(library.isReady(gothic)).toBe(false);
    await library.prepare(gothic);
    const { book } = library.getState();
    expect(book).not.toBe(first);
    expect(book?.set('Ferry', style).advance).not.toBe(before);
  });

  it('brings stand-ins only for letters that need them', async () => {
    await library.prepare(setField('title', 'Паром')(doc));
    expect(families()).toEqual(new Set(['archivo', 'ibm-plex-sans']));
    const hebrew = setField('title', 'לילה')(doc);
    await library.prepare(hebrew);
    expect(families()).toContain('frank-ruhl-libre');
    expect(library.isReady(hebrew)).toBe(true);
    expect(library.getState().book?.set('לילה', doc.type.display).live).toHaveLength(0);
  });

  it('is ready for letters that no font has', async () => {
    const kanji = setField('title', '夜の船')(doc);
    await library.prepare(kanji);
    expect(library.isReady(kanji)).toBe(true);
  });

  it('goes on without a font that does not come, and can try again', async () => {
    broken.add('anton');
    const anton = setStyle('title', { font: 'anton' })(doc);
    await library.prepare(anton);
    expect(library.getState().failed.size).toBe(1);
    expect(library.isReady(anton)).toBe(true);
    broken.clear();
    await library.retry(anton);
    expect(library.getState().failed.size).toBe(0);
    expect(families()).toContain('anton');
  });

  it('counts only the missing fonts of the poster itself', async () => {
    await library.prepare(doc);
    const other = setVoice('display', { font: 'anton', weight: 400, axes: {} })(doc);
    broken.add('anton');
    await library.prepare(other);
    expect(library.getState().failed.size).toBe(1);
    expect(library.failuresOf(doc)).toBe(0);
    expect(library.failuresOf(other)).toBe(1);
    broken.clear();
    await library.retry(other);
    expect(library.failuresOf(other)).toBe(0);
    expect(library.getState().retries).toBe(1);
  });

  it('takes a font of the user, and refuses other files', async () => {
    const data = await readFile(new URL(family('anton').files[0]?.file as string, root));
    const mine = await library.importFont(new File([data], 'My Anton.woff2'));
    expect(mine).toMatchObject({ family: 'My Anton', class: 'local' });
    expect(library.getState().families.get(mine.slug)).toBe(mine);
    const own = setStyle('title', { font: mine.slug })(doc);
    await library.prepare(own);
    expect(library.isReady(own)).toBe(true);
    expect(library.missingFamilies(own)).toEqual([]);
    expect(library.usesOf(own, mine.slug)).toBe(1);
    const before = library.getState().book;
    const bringBack = await library.removeLocal(mine.slug);
    expect(library.missingFamilies(own)).toEqual([mine.slug]);
    expect(library.getState().book).not.toBe(before);
    await bringBack();
    expect(library.missingFamilies(own)).toEqual([]);
    expect(library.getState().families.get(mine.slug)?.family).toBe('My Anton');
    for (const content of ['hello', 'wOF2'.padEnd(200, 'x'), 'OTTO'.padEnd(200, 'x')]) {
      await expect(library.importFont(new File([content], 'a.ttf'))).rejects.toThrow(/font|TTF/i);
    }
  });

  it('knows what a family can do', () => {
    expect(weightsOf(family('anton'), false)).toEqual({ kind: 'steps', weights: [400] });
    expect(weightsOf(family('archivo'), false)).toMatchObject({ kind: 'axis' });
    expect(hasItalic(family('archivo'))).toBe(true);
    expect(hasItalic(family('anton'))).toBe(false);
    const axes = axesOf(family('archivo'), { ...doc.type.text });
    expect(axes.find(({ axis }) => axis.tag === 'wdth')?.value).toBe(88);
  });
});
