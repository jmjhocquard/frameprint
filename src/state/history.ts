/** One state that undo can go back to, and what led to it. */
export interface Step<T> {
  /** Such as `Move title`: names the change that made this state from the one before. */
  label: string;
  state: T;
}

export interface History<T> {
  past: readonly Step<T>[];
  present: Step<T>;
  /** What has been undone, the next one first. */
  future: readonly Step<T>[];
  /** What the latest change was about, and when, so that the next one like it joins it. */
  open: { key: string; at: number } | null;
}

export const MAX_STEPS = 200;
/** Changes of the same thing that follow each other this closely are one step, in milliseconds. */
export const JOIN = 900;

export const begin = <T>(state: T, label = ''): History<T> => ({
  ...{ past: [], present: { label, state }, future: [], open: null },
});

/**
 * Adds a change. With a `key`, changes in quick succession that share it become one step, as when a
 * slider is dragged. A state that is the same as the present one changes nothing.
 */
export function commit<T>(
  history: History<T>,
  state: T,
  { label, key = null, at }: { label: string; key?: string | null; at: number },
): History<T> {
  const { past, present, open } = history;
  if (Object.is(state, present.state)) return history;
  const joins = key !== null && open?.key === key && at - open.at <= JOIN && past.length > 0;
  return {
    past: joins ? past : [...past, present].slice(-MAX_STEPS),
    present: { label, state },
    future: [],
    open: key === null ? null : { key, at },
  };
}

/** Ends a group of joined changes, as when the pointer is let go. */
export const settle = <T>(history: History<T>): History<T> =>
  history.open ? { ...history, open: null } : history;

export function undo<T>(history: History<T>): History<T> {
  const { past, present, future } = history;
  const before = past.at(-1);
  if (!before) return history;
  return { past: past.slice(0, -1), present: before, future: [present, ...future], open: null };
}

export function redo<T>(history: History<T>): History<T> {
  const { past, present, future } = history;
  const [next, ...rest] = future;
  if (!next) return history;
  return { past: [...past, present], present: next, future: rest, open: null };
}

/** What undo and redo would take back or bring back, or `null` if there is nothing. */
export const undoLabel = <T>(history: History<T>): string | null =>
  history.past.length > 0 ? history.present.label : null;
export const redoLabel = <T>(history: History<T>): string | null =>
  history.future[0]?.label ?? null;

/** Every state that can still be reached. */
export const states = <T>({ past, present, future }: History<T>): T[] =>
  [...past, present, ...future].map(({ state }) => state);
