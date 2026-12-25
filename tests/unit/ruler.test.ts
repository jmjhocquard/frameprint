import { describe, expect, it } from 'vitest';
import type { Scene } from '../../src/core/scan.ts';
import { sceneAt, sceneBeside, spread, timeMarks } from '../../src/editor/ruler.ts';

describe('times along the film', () => {
  it('are round, and as many as there is room for', () => {
    expect(timeMarks(0, 60, 6)).toEqual([0, 10, 20, 30, 40, 50, 60]);
    expect(timeMarks(0, 7200, 5)).toEqual([0, 1800, 3600, 5400, 7200]);
  });
  it('stay with their moments when the view moves', () => {
    expect(timeMarks(12.3, 42.3, 3)).toEqual([20, 30, 40]);
    expect(timeMarks(18, 48, 3)).toEqual([20, 30, 40]);
  });
  it('do not drift in short stretches', () => {
    expect(timeMarks(0.25, 0.95, 8)).toEqual([0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]);
  });
  it('are few even in a film longer than any step', () => {
    expect(timeMarks(0, 86_400, 4)).toEqual([0, 21_600, 43_200, 64_800, 86_400]);
  });
  it('are none without a length or room', () => {
    expect(timeMarks(5, 5, 4)).toEqual([]);
    expect(timeMarks(0, 5, 0)).toEqual([]);
  });
});

describe('scenes around a moment', () => {
  const frames = [1, 3, 5, 7, 9, 11].map((time) => ({ time }));
  const scenes: Scene[] = [
    { from: 0, to: 2, start: 1, end: 4 },
    { from: 2, to: 5, start: 4, end: 10 },
    { from: 5, to: 6, start: 10, end: 12 },
  ];
  it('finds the one on screen, also before the first and after the last', () => {
    expect([0, 1, 3.9, 4, 9, 50].map((time) => sceneAt(scenes, time))).toEqual([0, 0, 0, 1, 1, 2]);
    expect(sceneAt([], 3)).toBe(-1);
  });
  it('goes on to the first frame of the next one', () => {
    expect(sceneBeside(scenes, frames, 3, 1)).toBe(5);
    expect(sceneBeside(scenes, frames, 11, 1)).toBeNull();
  });
  it('goes back to the start of this one first, then to the one before', () => {
    expect(sceneBeside(scenes, frames, 9, -1)).toBe(5);
    expect(sceneBeside(scenes, frames, 5, -1)).toBe(1);
    expect(sceneBeside(scenes, frames, 1, -1)).toBeNull();
  });
  it('has nowhere to go without scenes', () => {
    expect(sceneBeside([], [], 3, 1)).toBeNull();
    expect(sceneBeside([], [], 3, -1)).toBeNull();
  });
});

describe('a few of many', () => {
  it('go from the first to the last, each once', () => {
    const items = Array.from({ length: 72 }, (_, i) => i);
    expect(spread(items, 8)).toEqual([0, 10, 20, 30, 41, 51, 61, 71]);
    expect(new Set(spread(items.slice(0, 9), 8)).size).toBe(8);
  });
  it('are all of them if there are not that many', () => {
    expect(spread([1, 2, 3], 8)).toEqual([1, 2, 3]);
    expect(spread([], 8)).toEqual([]);
    expect(spread([1, 2, 3], 1)).toEqual([1]);
  });
});
