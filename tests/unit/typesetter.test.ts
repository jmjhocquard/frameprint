import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decompress } from 'brotli/decompress.js';
import * as hb from 'harfbuzzjs';
import { beforeAll, describe, expect, it } from 'vitest';
import manifest from '../../src/type/fonts.json' with { type: 'json' };
import { FALLBACKS, type FontFamily } from '../../src/type/library.ts';
import pairings from '../../src/type/pairings.json' with { type: 'json' };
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
      await readFile(
        new URL(
          '../../node_modules/@fontsource-variable/special-gothic/files/special-gothic-latin-standard-normal.woff2',
          import.meta.url,
        ),
      ),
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

describe('the font library', () => {
  const root = new URL('../../public/fonts/', import.meta.url);
  const families = manifest as unknown as FontFamily[];

  it('lists every file that comes with the app, and nothing else', async () => {
    const files = await readdir(root, { recursive: true, withFileTypes: true });
    const found = files
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(fileURLToPath(root).length));
    const listed = families.flatMap((f) => [f.licenseFile, ...f.files.map(({ file }) => file)]);
    expect(found.sort()).toEqual(listed.sort());
    expect(new Set(families.map(({ slug }) => slug)).size).toBe(families.length);
  });

  it('is credited in full where the page and its readers find it', async () => {
    const read = (path: string) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8');
    // Both are written by scripts/font-credits.mjs, which has to run again when a font changes.
    const notices = await read('public/third-party-licenses.txt');
    // Tables are padded so that their columns line up.
    const page = (await read('docs/FONTS.md')).replace(/ +/g, ' ');
    for (const { family, copyright, licenseFile, designer, version, sourceUrl } of families) {
      expect(notices).toContain(`${family}\n  ${copyright}\n  OFL-1.1, fonts/${licenseFile}\n`);
      expect(page).toContain(`| [${family}](${sourceUrl}) |`);
      expect(page).toContain(`| ${designer} | ${version} |`);
    }
    // The wrapper around HarfBuzz names only its own authors.
    for (const part of ['HarfBuzz', 'Unicode data in HarfBuzz', 'Brotli decoder']) {
      expect(notices).toContain(`\n== ${part} ==\n`);
    }
    // Its license asks to say where the source is. The build lists no libraries of the worker.
    const { dependencies } = JSON.parse(await read('package.json'));
    expect(notices).toContain(`npmjs.com/package/mediabunny/v/${dependencies.mediabunny}.`);
  });

  it('comes with the license of each family, which allows passing it on', async () => {
    for (const { slug, license, licenseFile, copyright, designer, foundry } of families) {
      const data = await readFile(new URL(licenseFile, root));
      const text = new TextDecoder(data[0] === 0xff ? 'utf-16le' : 'utf-8').decode(data);
      expect(license, slug).toBe('OFL-1.1');
      expect(text, slug).toMatch(/SIL OPEN FONT LICENSE/i);
      expect(text.replace(/\s+/g, ' '), slug).toMatch(
        /Permission is hereby granted, free of charge/i,
      );
      expect([copyright, designer, foundry].every(Boolean), slug).toBe(true);
    }
  });

  it('can all be read, with letters for a title', async () => {
    const latin = 'The Quick Brown Fox 0123456789';
    const setter = new Typesetter(hb, () => 0.5);
    for (const { slug, files } of families) {
      for (const { file, axes } of files) {
        const data = unpack(new Uint8Array(await readFile(new URL(file, root))));
        setter.add(file, data);
        expect(setter.missing(file, latin), file).toEqual([]);
        const line = setter.set(latin, [{ face: file, axes: {} }]);
        expect(line.live, slug).toEqual([]);
        expect(line.outline(0, 0, 100).length, file).toBeGreaterThan(200);
        expect(Object.keys(setter.axesOf(file)).sort()).toEqual(axes.map(({ tag }) => tag).sort());
      }
    }
    // Hundreds of files, which takes longer on a busy machine.
  }, 30_000);

  it('has the fonts that pairings and fallbacks ask for', () => {
    const slugs = new Set(families.map(({ slug }) => slug));
    const wanted = pairings.flatMap(({ display, text }) => [display.slug, text.slug]);
    expect([...wanted, ...FALLBACKS].filter((slug) => !slugs.has(slug))).toEqual([]);
  });
});
