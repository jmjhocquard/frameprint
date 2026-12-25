import type { PosterDoc } from '../doc/document.ts';
import type { StoredFilm } from './film.ts';

export interface StoredProject {
  id: string;
  name: string | null;
  createdAt: number;
  savedAt: number;
  filmId: string;
  doc: PosterDoc;
  /** A small picture of the poster for the list of projects, as a data URL. */
  thumb: string;
  /** What the list shows without opening the film. */
  about: { title: string; film: string | null; count: number };
}
export interface StoredFont {
  id: string;
  name: string;
  /** An unpacked TrueType or OpenType font. */
  data: Uint8Array;
}
export interface StoredPreset {
  id: string;
  name: string;
  createdAt: number;
  /** Checked again whenever it is used. */
  preset: unknown;
}

interface Stores {
  projects: StoredProject;
  films: StoredFilm & { id: string };
  fonts: StoredFont;
  presets: StoredPreset;
  settings: { id: string; value: unknown };
}
type Store = keyof Stores;
const STORES: readonly Store[] = ['projects', 'films', 'fonts', 'presets', 'settings'];

const NAME = 'frameprint';
const VERSION = 1;

/** Why something could not be kept, in words for the user. */
export class StorageError extends Error {
  readonly isFull: boolean;
  constructor(cause: unknown) {
    const isFull = (cause as DOMException | null)?.name === 'QuotaExceededError';
    super(
      isFull
        ? 'The browser has no room left for this project. Delete old projects, or save it as a file.'
        : 'This browser does not keep projects for this page. Save the project as a file.',
      { cause },
    );
    this.name = 'StorageError';
    this.isFull = isFull;
  }
}

let database: Promise<IDBDatabase> | null = null;

function connect(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => {
      for (const store of STORES) {
        if (!request.result.objectStoreNames.contains(store)) {
          request.result.createObjectStore(store, { keyPath: 'id' });
        }
      }
    };
    request.onsuccess = () => {
      const { result } = request;
      const forget = () => {
        database = null;
      };
      // Another tab with a newer version of the app must be able to update the database.
      result.onversionchange = () => {
        result.close();
        forget();
      };
      result.onclose = forget;
      resolve(result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Another tab holds an older version open.'));
  }).catch((error) => {
    database = null;
    throw error;
  });
  return database;
}

type Work<T> = (
  stores: <K extends Store>(name: K) => IDBObjectStore,
  done: (value: T) => void,
) => void;

/** Runs one transaction. Its value counts only once everything in it has been written. */
async function transact<T>(names: readonly Store[], mode: IDBTransactionMode, work: Work<T>) {
  try {
    const db = await connect();
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(names, mode);
      let result: T | undefined;
      transaction.oncomplete = () => resolve(result as T);
      // An error of a request ends in this as well, and only here is it known what it was.
      transaction.onabort = () => reject(transaction.error);
      work(
        (name) => transaction.objectStore(name),
        (value) => {
          result = value;
        },
      );
    });
  } catch (error) {
    throw new StorageError(error);
  }
}

export const readOne = <K extends Store>(store: K, id: string): Promise<Stores[K] | undefined> =>
  transact<Stores[K] | undefined>([store], 'readonly', (stores, done) => {
    const request = stores(store).get(id);
    request.onsuccess = () => done(request.result as Stores[K] | undefined);
  });

export const readAll = <K extends Store>(store: K): Promise<Stores[K][]> =>
  transact<Stores[K][]>([store], 'readonly', (stores, done) => {
    const request = stores(store).getAll();
    request.onsuccess = () => done(request.result as Stores[K][]);
  });

export const write = <K extends Store>(store: K, value: Stores[K]): Promise<void> =>
  transact<void>([store], 'readwrite', (stores) => {
    stores(store).put(value);
  });

export const erase = (store: Exclude<Store, 'projects' | 'films'>, id: string): Promise<void> =>
  transact<void>([store], 'readwrite', (stores) => {
    stores(store).delete(id);
  });

export type SaveResult = 'saved' | 'conflict';

/**
 * Keeps a project, and its film if the store lacks it: a film never changes under its id, and
 * another tab may have deleted it. If the stored project is not the one this page saw last
 * (`seen`), another tab has changed it, and nothing is written.
 */
export const saveProject = (
  project: StoredProject,
  film: StoredFilm & { id: string },
  seen: number | null,
): Promise<SaveResult> =>
  transact<SaveResult>(['projects', 'films'], 'readwrite', (stores, done) => {
    const known = stores('projects').get(project.id);
    known.onsuccess = () => {
      const stored = known.result as StoredProject | undefined;
      if (stored && stored.savedAt !== seen) return done('conflict');
      stores('projects').put(project);
      const kept = stores('films').getKey(film.id);
      kept.onsuccess = () => {
        if (kept.result === undefined) stores('films').put(film);
      };
      if (stored && stored.filmId !== project.filmId) dropUnusedFilms(stores);
      done('saved');
    };
  });

/** Films are kept once, however many projects use them, and go with the last of those. */
function dropUnusedFilms(stores: (name: 'projects' | 'films') => IDBObjectStore) {
  const projects = stores('projects').getAll();
  projects.onsuccess = () => {
    const used = new Set((projects.result as StoredProject[]).map(({ filmId }) => filmId));
    const films = stores('films').getAllKeys();
    films.onsuccess = () => {
      for (const id of films.result) if (!used.has(id as string)) stores('films').delete(id);
    };
  };
}

export const deleteProject = (id: string): Promise<void> =>
  transact<void>(['projects', 'films'], 'readwrite', (stores) => {
    stores('projects').delete(id).onsuccess = () => dropUnusedFilms(stores);
  });

/** Changes what is kept beside a stored project, such as its picture. Other tabs do not notice. */
export const updateProject = (id: string, change: Partial<StoredProject>): Promise<void> =>
  transact<void>(['projects'], 'readwrite', (stores) => {
    const request = stores('projects').get(id);
    request.onsuccess = () => {
      if (request.result) stores('projects').put({ ...request.result, ...change });
    };
  });

/**
 * Names a stored project without opening it. This counts as a change of the project: another tab
 * that has it open would otherwise put the old name back.
 */
export const renameProject = (id: string, name: string | null): Promise<void> =>
  transact<void>(['projects'], 'readwrite', (stores) => {
    const request = stores('projects').get(id);
    request.onsuccess = () => {
      const known = request.result as StoredProject | undefined;
      if (!known) return;
      const savedAt = Math.max(Date.now(), known.savedAt + 1);
      stores('projects').put({ ...known, name, savedAt });
    };
  });

export async function readSetting(id: string): Promise<unknown> {
  // Without a store the app works as on the first visit.
  return (await readOne('settings', id).catch(() => undefined))?.value;
}
export const writeSetting = (id: string, value: unknown): Promise<void> =>
  write('settings', { id, value }).catch(() => undefined);
