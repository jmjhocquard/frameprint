import { readSetting, writeSetting } from '../state/storage.ts';
import { type Atom, atom } from './ui.ts';

export interface Kept<T> {
  value: Atom<T>;
  /** Reads what was stored, once. */
  load(): Promise<void>;
  change(edit: (value: T) => T): Promise<void>;
}

/**
 * A list of the user that is kept in this browser. A change shows at once, and is then made to what
 * is stored at that time: another tab may have changed that, or it has not been read here yet.
 */
export function kept<T>(id: string, initial: T, read: (stored: unknown) => T): Kept<T> {
  const value = atom(initial);
  let hasAsked = false;
  let waiting = 0;
  let last = Promise.resolve();
  return {
    value,
    async load() {
      if (hasAsked) return;
      hasAsked = true;
      const stored = await readSetting(id);
      // A change in the meantime brings what was stored with it.
      if (value.get() === initial && waiting === 0) value.set(read(stored));
    },
    change(edit) {
      value.set(edit(value.get()));
      waiting++;
      last = last.then(async () => {
        const stored = await readSetting(id);
        // Without a store, changes last until the page is closed.
        const next = stored === undefined ? value.get() : edit(read(stored));
        await writeSetting(id, next);
        waiting--;
        if (waiting === 0) value.set(next);
      });
      return last;
    },
  };
}
