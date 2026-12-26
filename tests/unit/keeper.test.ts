import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Frame } from '../../src/core/film.ts';
import { defaultDoc } from '../../src/doc/document.ts';
import { setField, setIn } from '../../src/doc/edit.ts';
import { completeFilm, DEMO_FACTS, type FilmFacts } from '../../src/state/film.ts';
import {
  filmKey,
  Keeper,
  projectFile,
  readProject,
  UNSOUND,
  UnkeptError,
} from '../../src/state/projects.ts';
import type { FilmReader, WholeOptions } from '../../src/state/reader.ts';
import type { StoredProject } from '../../src/state/storage.ts';
import { docOf, filmOf, Studio } from '../../src/state/studio.ts';
import { frame, frames, JPEG } from './support.ts';

/**
 * A stand-in for the store of the browser. It repeats the rules of `storage.ts`, so these tests say
 * nothing about that file itself: only the browser tests do.
 */
const store = vi.hoisted(() => ({
  projects: new Map<string, unknown>(),
  films: new Map<string, unknown>(),
  settings: new Map<string, unknown>(),
  isFull: false,
  /** Runs while a project is being written. */
  meanwhile: null as (() => void) | null,
}));
vi.mock('../../src/state/storage.ts', () => {
  class StorageError extends Error {}
  const read = (name: 'projects' | 'films', id: string) => structuredClone(store[name].get(id));
  return {
    StorageError,
    readOne: async (name: 'projects' | 'films', id: string) => read(name, id),
    readAll: async (name: 'projects' | 'films') => [...store[name].values()],
    readSetting: async (id: string) => store.settings.get(id),
    writeSetting: async (id: string, value: unknown) => void store.settings.set(id, value),
    updateProject: async (id: string, change: object) => {
      const known = store.projects.get(id);
      if (known) store.projects.set(id, { ...known, ...change });
    },
    renameProject: async (id: string, name: string | null) => {
      const known = store.projects.get(id) as StoredProject | undefined;
      if (known) store.projects.set(id, { ...known, name, savedAt: known.savedAt + 1 });
    },
    deleteProject: async (id: string) => void store.projects.delete(id),
    saveProject: async (project: StoredProject, film: { id: string }, seen: number | null) => {
      store.meanwhile?.();
      await Promise.resolve();
      if (store.isFull) throw new StorageError('full');
      const known = store.projects.get(project.id) as StoredProject | undefined;
      if (known && known.savedAt !== seen) return 'conflict';
      store.projects.set(project.id, structuredClone(project));
      if (!store.films.has(film.id)) store.films.set(film.id, structuredClone(film));
      const used = [...store.projects.values()].map((p) => (p as StoredProject).filmId);
      for (const id of store.films.keys()) if (!used.includes(id)) store.films.delete(id);
      return 'saved';
    },
  };
});

const shown = (count: number): Frame[] => frames(count).map((f) => ({ ...f, picture: JPEG }));

/** Films are there at once. One called `slow.mp4` opens and then never ends, `stuck.mp4` never opens. */
const reader: FilmReader = {
  async whole(file: File | null, options: WholeOptions) {
    const facts: FilmFacts = { ...DEMO_FACTS, ...(file && { name: file.name, size: file.size }) };
    if (file?.name === 'stuck.mp4') await new Promise(() => undefined);
    options.onOpen(facts, 12);
    if (file?.name === 'slow.mp4') await new Promise(() => undefined);
    return { facts, frames: shown(12) };
  },
  more: async (_film, _file, wanted) =>
    'times' in wanted ? wanted.times.map((time) => frame(1, { time, picture: JPEG })) : [],
  stills: async () => new Map(),
};

async function openPage(draw = async () => 'data:thumb') {
  const studio = new Studio(reader);
  const keeper = new Keeper(studio, draw);
  await keeper.resume();
  await studio.start();
  return { studio, keeper };
}
const video = (name: string) => new File(['12345'], name);
const title = (studio: Studio) => docOf(studio.getState()).fields.title;
const rename = (studio: Studio, text: string) => studio.edit('Title', setField('title', text));
const status = (studio: Studio) => studio.getState().project.status;

beforeEach(() => {
  for (const map of [store.projects, store.films, store.settings]) map.clear();
  Object.assign(store, { isFull: false, meanwhile: null });
  // A save that one test has planned must not come in the middle of another.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => void vi.useRealTimers());

describe('the keeper', () => {
  it('opens what was open last, and keeps nothing before something has changed', async () => {
    const first = await openPage();
    expect(await first.keeper.save()).toBe(true);
    expect(store.projects.size).toBe(0);
    rename(first.studio, 'Night Ferry');
    expect(first.keeper.isAtRisk()).toBe(true);
    expect(await first.keeper.save()).toBe(true);
    expect(first.keeper.isAtRisk()).toBe(false);
    expect(title((await openPage()).studio)).toBe('Night Ferry');
  });

  it('keeps the film of a project that undo left and came back to', async () => {
    const { studio, keeper } = await openPage();
    await studio.importFile(video('ferry.mp4'));
    await keeper.save();
    studio.undo();
    await keeper.save();
    studio.redo();
    await keeper.save();
    expect(filmOf((await openPage()).studio.getState()).name).toBe('ferry.mp4');
  });

  it('begins another project for another film, and keeps the last one as it was', async () => {
    const { studio, keeper } = await openPage();
    await studio.importFile(video('ferry.mp4'));
    rename(studio, 'First poster');
    const { id } = studio.getState().project;
    // Not stored yet: the import has to see to that itself.
    expect(status(studio)).toBe('unsaved');
    await studio.importFile(video('tide.mp4'));
    expect(studio.getState().project.id).not.toBe(id);
    expect(studio.getState().notice?.text).toContain('First poster');
    await keeper.save();
    expect(store.projects.size).toBe(2);
    expect(await keeper.open(id)).toBe(true);
    expect([title(studio), filmOf(studio.getState()).name]).toEqual(['First poster', 'ferry.mp4']);
    await studio.closeFilm();
    await keeper.save();
    expect(store.projects.get(id)).toMatchObject({ doc: { fields: { title: 'First poster' } } });
  });

  it('goes on with the last project if the next film is canceled', async () => {
    const { studio, keeper } = await openPage();
    await studio.importFile(video('ferry.mp4'));
    await keeper.save();
    const { project } = studio.getState();
    void studio.importFile(video('slow.mp4'));
    expect(studio.getState().project.id).not.toBe(project.id);
    studio.cancel();
    expect(studio.getState().project).toEqual(project);
    rename(studio, 'Still the first');
    expect(await keeper.save()).toBe(true);
    expect([...store.projects.keys()]).toEqual([project.id]);
  });

  it('says so instead of storing what it could not open again', async () => {
    const { studio, keeper } = await openPage();
    rename(studio, 'Sound');
    await keeper.save();
    studio.edit('Fault', setIn('layout', { margin: Number.NaN }));
    expect(await keeper.save()).toBe(false);
    expect(status(studio)).toBe('failed');
    expect(studio.getState().notice).toMatchObject({ tone: 'error', text: UNSOUND });
    const { project } = studio.getState();
    expect(store.projects.get(project.id)).toMatchObject({ doc: { fields: { title: 'Sound' } } });
    studio.undo();
    expect(await keeper.save()).toBe(true);
  });

  it('puts a project back whole that another tab has deleted', async () => {
    const { studio, keeper } = await openPage();
    await studio.importFile(video('ferry.mp4'));
    await keeper.save();
    store.projects.clear();
    store.films.clear();
    rename(studio, 'Still here');
    await keeper.save();
    const next = await openPage();
    expect(title(next.studio)).toBe('Still here');
    expect(filmOf(next.studio.getState()).name).toBe('ferry.mp4');
  });

  it('does not give up a poster that could not be kept, unless it is told to', async () => {
    const { studio, keeper } = await openPage();
    rename(studio, 'Unkept');
    store.isFull = true;
    const film = completeFilm('x', DEMO_FACTS, shown(3));
    const other = { name: 'Other', doc: defaultDoc('Other'), film };
    await expect(keeper.create()).rejects.toThrow(UnkeptError);
    await expect(keeper.open('any')).rejects.toThrow(UnkeptError);
    await expect(keeper.take(other)).rejects.toThrow(UnkeptError);
    expect([title(studio), status(studio)]).toEqual(['Unkept', 'failed']);
    await keeper.take(other, true);
    expect(title(studio)).toBe('Other');
  });

  it('does not give up a poster whose film is still being read', async () => {
    const { studio, keeper } = await openPage();
    void studio.importFile(video('slow.mp4'));
    await expect(keeper.create()).rejects.toThrow(UnkeptError);
    expect(filmOf(studio.getState()).name).toBe('slow.mp4');
  });

  it('does not stop a video that is being opened or read further, unless it is told to', async () => {
    const { studio, keeper } = await openPage();
    void studio.importFile(video('stuck.mp4'));
    await expect(keeper.create()).rejects.toThrow(UnkeptError);
    expect(studio.getState().job).toMatchObject({ kind: 'import', name: 'stuck.mp4' });
    await keeper.create(true);
    expect(studio.getState().job).toBeNull();
  });

  it('leaves an import alone that began before the last project was found', async () => {
    const first = await openPage();
    rename(first.studio, 'Before');
    await first.keeper.save();
    const studio = new Studio(reader);
    const found = new Keeper(studio, async () => '').resume();
    await studio.importFile(video('ferry.mp4'));
    expect(await found).toBe(false);
    expect(filmOf(studio.getState()).name).toBe('ferry.mp4');
  });

  it('does not open the last project over one that was chosen meanwhile', async () => {
    const { studio: before, keeper } = await openPage();
    rename(before, 'Yesterday');
    await keeper.save();
    const studio = new Studio(reader);
    const found = new Keeper(studio, async () => '').resume();
    const doc = defaultDoc('To try');
    const film = completeFilm('try', { ...DEMO_FACTS, name: 'try.mp4' }, shown(12));
    studio.open({ id: 'try', name: null, createdAt: 1, status: 'new' }, doc, film);
    expect(await found).toBe(false);
    expect(title(studio)).toBe('To try');
  });

  it('keeps a name that was given while the project was being written', async () => {
    const { studio, keeper } = await openPage();
    rename(studio, 'Poster');
    store.meanwhile = () => {
      store.meanwhile = null;
      studio.setProject({ name: 'Given meanwhile', status: 'unsaved' });
    };
    expect(await keeper.save()).toBe(false);
    expect(status(studio)).toBe('unsaved');
    expect(await keeper.save()).toBe(true);
    expect((await openPage()).studio.getState().project.name).toBe('Given meanwhile');
  });

  it('stores at once for a page that goes, and lets the picture follow', async () => {
    let drawn = 0;
    const { studio, keeper } = await openPage(async () => `data:${++drawn}`);
    rename(studio, 'Going');
    expect(await keeper.flush()).toBe(true);
    expect(drawn).toBe(0);
    const { id } = studio.getState().project;
    const doc = { fields: { title: 'Going' } };
    expect(store.projects.get(id)).toMatchObject({ thumb: '', doc });
    await keeper.save();
    expect(store.projects.get(id)).toMatchObject({ thumb: 'data:1' });
  });

  it('makes a copy when another tab has changed the project', async () => {
    const { studio, keeper } = await openPage();
    rename(studio, 'Mine');
    await keeper.save();
    const { id } = studio.getState().project;
    store.projects.set(id, { ...(store.projects.get(id) as object), savedAt: 1 });
    rename(studio, 'Mine too');
    expect(await keeper.save()).toBe(true);
    expect(store.projects.size).toBe(2);
    expect(studio.getState().project).toMatchObject({ name: 'Mine too (copy)', status: 'saved' });
    expect(studio.getState().project.id).not.toBe(id);
  });

  it('does not put an old name back over one given in another tab', async () => {
    const [mine, theirs] = [await openPage(), await openPage()];
    rename(mine.studio, 'Poster');
    await mine.keeper.save();
    const { id } = mine.studio.getState().project;
    await theirs.keeper.rename(id, 'New name');
    rename(mine.studio, 'Poster, changed');
    await mine.keeper.save();
    expect(store.projects.get(id)).toMatchObject({ name: 'New name' });
    expect(store.projects.size).toBe(2);
  });

  it('still saves what is open after another project was deleted', async () => {
    const { studio, keeper } = await openPage();
    rename(studio, 'One');
    await keeper.save();
    const { id } = studio.getState().project;
    await keeper.create();
    rename(studio, 'Two');
    await keeper.remove(id);
    expect(status(studio)).toBe('unsaved');
    await vi.advanceTimersByTimeAsync(1000);
    expect(status(studio)).toBe('saved');
    expect(store.projects.size).toBe(1);
  });

  it('gives copies a name that a file can hold, and still tells them apart', async () => {
    const { studio, keeper } = await openPage();
    rename(studio, 'x'.repeat(900));
    await keeper.duplicate();
    const { name } = studio.getState().project;
    expect(name).toHaveLength(200);
    expect(name).toMatch(/x copy$/);
    const { history } = studio.getState();
    const saved = projectFile(name, history.present.state.doc, filmOf(studio.getState()));
    expect(readProject(await saved.text()).name).toBe(name);
  });
});

describe('stored films', () => {
  it('have a name of their own for every set of moments', () => {
    const facts = { ...DEMO_FACTS, name: 'a.mp4' };
    const key = (id: string, times: number[], isReal = true) =>
      filmKey(
        completeFilm(
          id,
          isReal ? facts : DEMO_FACTS,
          times.map((time) => frame(0, { time })),
        ),
      );
    expect(key('a', [1, 2, 3])).toBe(key('a', [1, 2, 3]));
    expect(key('a', [1, 2, 3])).not.toBe(key('a', [1, 2, 7]));
    expect(key('a', [1, 2, 3])).not.toBe(key('b', [1, 2, 3]));
    const repainted = [1, 2, 3].map((time) => frame(5, { time }));
    expect(filmKey(completeFilm('a', facts, repainted))).not.toBe(key('a', [1, 2, 3]));
    // Whatever the open demo is called, it is the same film.
    expect(key('demo', [1, 2], false)).toBe(key('demo~2-x', [1, 2], false));
  });

  it('keep the moments that each project has read of the demo', async () => {
    const times: number[][] = [];
    for (const extra of [3.5, 7.5]) {
      const { studio, keeper } = await openPage();
      await keeper.create(true);
      await studio.addMoment(extra);
      await keeper.save();
    }
    for (const id of store.projects.keys()) {
      const { studio, keeper } = await openPage();
      expect(await keeper.open(id)).toBe(true);
      times.push(filmOf(studio.getState()).frames.map(({ time }) => time % 1));
    }
    expect(times.map((all) => all.filter((t) => t > 0).length)).toEqual([1, 1]);
    expect(store.films.size).toBe(2);
  });
});
