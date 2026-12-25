import { describe, expect, it } from 'vitest';
import {
  begin,
  commit,
  type History,
  JOIN,
  MAX_STEPS,
  redo,
  redoLabel,
  settle,
  states,
  undo,
  undoLabel,
} from '../../src/state/history.ts';

const add = (h: History<number>, state: number, at = 0, key: string | null = null) =>
  commit(h, state, { label: `to ${state}`, key, at });

describe('history', () => {
  it('goes back and forth through every state', () => {
    let h = add(add(add(begin(0), 1), 2), 3);
    expect(undoLabel(h)).toBe('to 3');
    h = undo(undo(h));
    expect(h.present.state).toBe(1);
    expect(undoLabel(h)).toBe('to 1');
    expect(redoLabel(h)).toBe('to 2');
    h = redo(redo(h));
    expect(h.present.state).toBe(3);
    expect(redoLabel(h)).toBeNull();
  });

  it('stays as it is at either end', () => {
    const h = begin(0);
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
    expect(undoLabel(h)).toBeNull();
  });

  it('drops what was undone once something else is done', () => {
    const h = add(undo(add(add(begin(0), 1), 2)), 5);
    expect(redo(h)).toBe(h);
    expect(states(h)).toEqual([0, 1, 5]);
  });

  it('makes one step of a drag', () => {
    let h = begin(0);
    for (let i = 1; i <= 20; i++) h = add(h, i, i * 100, 'move');
    expect(states(h)).toEqual([0, 20]);
    expect(undo(h).present.state).toBe(0);
  });

  it.each([
    ['another key', (h: History<number>) => add(h, 2, 10, 'size')],
    ['a pause', (h: History<number>) => add(h, 2, JOIN + 1, 'move')],
    ['the end of the drag', (h: History<number>) => add(settle(h), 2, 10, 'move')],
    ['undo and redo', (h: History<number>) => add(redo(undo(h)), 2, 10, 'move')],
  ])('starts a new step after %s', (_, then) => {
    expect(states(then(add(begin(0), 1, 0, 'move')))).toEqual([0, 1, 2]);
  });

  it('ignores a change that changes nothing', () => {
    const h = add(begin(0), 1);
    expect(add(h, 1)).toBe(h);
  });

  it('keeps a limited number of steps', () => {
    let h = begin(0);
    for (let i = 1; i <= MAX_STEPS + 50; i++) h = add(h, i);
    expect(h.past).toHaveLength(MAX_STEPS);
    expect(h.past[0]?.state).toBe(50);
  });
});
