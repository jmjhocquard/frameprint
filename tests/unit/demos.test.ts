import { readdir, readFile, stat } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { isForTrying, OPEN_FILMS, openFilmOf } from '../../src/app/demos.ts';
import { isInUse, LOOKS } from '../../src/doc/presets.ts';
import { DEMO_FACTS } from '../../src/state/film.ts';
import { readProject } from '../../src/state/projects.ts';

const folder = new URL('../../public/demos/', import.meta.url);

describe('the films to try', () => {
  it('are all there, and nothing else is', async () => {
    const expected = OPEN_FILMS.flatMap(({ id }) => [`${id}.jpg`, `${id}.json`]);
    expect((await readdir(folder)).sort()).toEqual(expected.sort());
  });

  it.each(OPEN_FILMS)('opens $title with its credit', async (film) => {
    const path = new URL(`${film.id}.json`, folder);
    const { name, doc, film: scan } = readProject(await readFile(path, 'utf8'));
    expect(name).toBeNull();
    // A new poster, not one that is kept as an earlier version drew it.
    expect(doc.edition).toBe(2);
    expect(doc.fields).toMatchObject({ title: film.title, year: String(film.year) });
    expect(doc.fields.credits).toBe(film.credit);
    const credits = doc.elements.find(({ id }) => id === 'credits');
    expect(credits).toMatchObject({ visible: true });
    expect(openFilmOf(scan)?.id).toBe(film.id);
    // It is made with a look of the library as it is now, which the panel then marks.
    expect(LOOKS.filter(({ parts }) => isInUse(doc, parts))).toHaveLength(1);
    expect(scan.frames.length).toBeGreaterThanOrEqual(100);
    // The posters that come with them have enough to choose from.
    expect(scan.traits.filter(({ dark, flat }) => !dark && !flat).length).toBeGreaterThan(72);
  });

  it.each(OPEN_FILMS)('keeps $title small', async ({ id }) => {
    expect((await stat(new URL(`${id}.json`, folder))).size).toBeLessThan(4_200_000);
    expect((await stat(new URL(`${id}.jpg`, folder))).size).toBeLessThan(50_000);
  });

  it('are credited in the notices', async () => {
    const path = new URL('../../public/third-party-licenses.txt', import.meta.url);
    const notices = await readFile(path, 'utf8');
    for (const { title, year, credit, terms } of OPEN_FILMS) {
      expect(notices).toContain(`${title} (${year})\n  ${credit}\n  ${terms}\n`);
    }
  });

  it('are told apart from films of the user', () => {
    const [{ video }] = OPEN_FILMS as [(typeof OPEN_FILMS)[0]];
    expect(isForTrying(DEMO_FACTS)).toBe(true);
    expect(isForTrying({ ...DEMO_FACTS, name: video.name, size: video.size })).toBe(true);
    expect(isForTrying({ ...DEMO_FACTS, name: video.name, size: video.size + 1 })).toBe(false);
  });
});
