import { readFile } from 'node:fs/promises';
import { decompress } from 'brotli/decompress.js';
import * as hb from 'harfbuzzjs';
import { beforeAll, describe, expect, it } from 'vitest';
import { type FontSpec, Typesetter } from '../../src/type/typesetter.ts';
import { FontError, isSfnt, isWoff2, unpackWoff2 } from '../../src/type/woff2.ts';

const load = async (name: string) =>
  new Uint8Array(await readFile(new URL(`../fixtures/${name}`, import.meta.url)));
const unpack = (data: Uint8Array) => unpackWoff2(data, (packed, size) => decompress(packed, size));

const type = new Typesetter(hb, (text) => [...text].length * 0.6);
const SPARTAN: FontSpec = { face: 'spartan', axes: { wght: 400 } };
const BLACK: FontSpec = { face: 'spartan', axes: { wght: 900 } };
const SARABUN: FontSpec = { face: 'sarabun', axes: {} };

beforeAll(async () => {
  type.add('spartan', unpack(await load('fonts/league-spartan.woff2')));
  type.add('sarabun', unpack(await load('fonts/sarabun.woff2')));
});

describe('unpackWoff2', () => {
  it('returns an ordinary font', async () => {
    const packed = await load('fonts/sarabun.woff2');
    expect(isWoff2(packed)).toBe(true);
    const font = unpack(packed);
    expect(isSfnt(font)).toBe(true);
    expect(new hb.Face(new hb.Blob(font)).upem).toBe(1000);
  });

  it('refuses what it cannot read, and says why', async () => {
    const packed = await load('fonts/sarabun.woff2');
    expect(() => unpack(new Uint8Array(100))).toThrow(FontError);
    expect(() => unpack(packed.slice(0, 60))).toThrow(FontError);
    // Packed for size, as most fonts on the web are.
    const web = new Uint8Array(
      await readFile(new URL('../../src/assets/fonts/archivo-title.woff2', import.meta.url)),
    );
    expect(() => unpack(web)).toThrow(/TTF or OTF/);
  });
});

describe('Typesetter', () => {
  it('sets text as outlines at any size, with the baseline where it was asked for', () => {
    const line = type.set('Hill', [SPARTAN]);
    const { capital } = type.metrics(SPARTAN);
    expect(capital).toBeGreaterThan(0.6);
    expect(capital).toBeLessThan(0.8);
    expect(line.ink?.bottom).toBeCloseTo(0, 1);
    expect(line.live).toEqual([]);
    const numbers = (d: string) => (d.match(/-?[\d.]+/g) ?? []).map(Number);
    const small = numbers(line.outline(0, 0, 100));
    const large = numbers(line.outline(500, 800, 200));
    small.forEach((v, i) => {
      expect(large[i]).toBeCloseTo(v * 2 + (i % 2 ? 800 : 500), 1);
    });
    expect(line.outline(0, 0, 100)).toMatch(/^M[-\d. MLQCZ]+Z$/);
  });

  it('applies the axes of a variable font', () => {
    expect(type.axesOf('spartan')).toHaveProperty('wght');
    expect(type.set('Night', [BLACK]).advance).toBeGreaterThan(
      type.set('Night', [SPARTAN]).advance,
    );
  });

  it('kerns, and adds tracking between letters but not after the last', () => {
    const plain = type.set('AVA', [SPARTAN]).advance;
    const apart = ['A', 'V', 'A'].reduce((sum, c) => sum + type.set(c, [SPARTAN]).advance, 0);
    expect(plain).toBeLessThan(apart);
    expect(type.set('AVA', [SPARTAN], 100).advance).toBeCloseTo(plain + 0.2, 3);
  });

  it('takes letters that a font lacks from the next one, and leaves the rest to the system', () => {
    expect(type.missing('spartan', 'Aก 雪')).toEqual(['ก', '雪']);
    const mixed = type.set('Aก雪', [SPARTAN, SARABUN]);
    expect(mixed.live).toMatchObject([{ text: '雪', width: 0.6 }]);
    expect(mixed.live[0]?.x).toBeCloseTo(
      type.set('A', [SPARTAN]).advance + type.set('ก', [SARABUN]).advance,
      3,
    );
  });

  it('puts Thai marks on their letters', () => {
    const bare = type.set('ก', [SARABUN]);
    const marked = type.set('กี่', [SARABUN]);
    expect(marked.advance).toBeCloseTo(bare.advance, 2);
    expect(marked.ink?.top).toBeLessThan((bare.ink?.top ?? 0) - 0.1);
  });

  it('sets nothing for an empty line', () => {
    expect(type.set('', [SPARTAN])).toMatchObject({ advance: 0, ink: null });
    expect(type.set('  ', [SPARTAN]).ink).toBeNull();
    expect(type.set('  ', [SPARTAN]).outline(0, 0, 10)).toBe('');
  });

  it('orders right-to-left words from the right', () => {
    const { live } = type.set('אב AV גד', [SPARTAN]);
    expect(live.map(({ text }) => text.trim())).toEqual(['גד', 'אב']);
  });
});
