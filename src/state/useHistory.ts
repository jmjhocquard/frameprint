import { useCallback, useEffect, useRef, useState } from 'react';

/** Each film in the history holds a few megabytes of small pictures. */
const LIMIT = 30;
/** Changes to one continuous field closer together than this undo as one step. */
const MERGE_WINDOW = 700;

const changedKeys = <T extends object>(a: T, b: T) =>
  (Object.keys(b) as (keyof T & string)[]).filter((key) => a[key] !== b[key]);

/**
 * Undo and redo for a set of immutable values. It records whatever `current` settles on, and
 * ignores everything that happens while `paused`, so a sampling job counts as a single step.
 * `continuous` names the fields that change in a stream, such as typed text; keep it stable.
 */
export function useHistory<T extends object>(
  current: T,
  paused: boolean,
  continuous: readonly (keyof T & string)[],
  restore: (snapshot: T) => void,
) {
  const settled = useRef(current);
  const lastChange = useRef({ keys: '', at: 0 });
  const [past, setPast] = useState<T[]>([]);
  const [future, setFuture] = useState<T[]>([]);

  useEffect(() => {
    if (paused) return;
    const before = settled.current;
    const keys = changedKeys(before, current).join();
    if (!keys) return;
    settled.current = current;
    const now = performance.now();
    const merges =
      continuous.some((key) => key === keys) &&
      lastChange.current.keys === keys &&
      now - lastChange.current.at < MERGE_WINDOW;
    lastChange.current = { keys, at: now };
    if (!merges) setPast((steps) => [...steps, before].slice(-LIMIT));
    setFuture([]);
  });

  const travel = useCallback(
    (from: T[], setFrom: typeof setPast, setTo: typeof setPast) => {
      const target = from.at(-1);
      if (!target || paused) return [];
      const present = settled.current;
      settled.current = target;
      lastChange.current = { keys: '', at: 0 };
      setFrom(from.slice(0, -1));
      setTo((steps) => [...steps, present]);
      restore(target);
      return changedKeys(present, target);
    },
    [paused, restore],
  );

  return {
    canUndo: past.length > 0 && !paused,
    canRedo: future.length > 0 && !paused,
    /** Both return the names of the values that changed. */
    undo: () => travel(past, setPast, setFuture),
    redo: () => travel(future, setFuture, setPast),
  };
}
