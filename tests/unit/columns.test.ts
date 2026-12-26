import { expect, test } from 'vitest';
import { columnsFor } from '../../src/ui/columns.ts';

test('fits all pictures of a film on a sheet, as large as can be', () => {
  for (const [count, aspect, width, height] of [
    [240, 16 / 9, 460, 640],
    [240, 2.4, 460, 640],
    [240, 9 / 16, 640, 460],
    [6, 1, 100, 100],
    [1, 1, 100, 100],
  ] as const) {
    const heightWith = (columns: number) => Math.ceil(count / columns) * (width / columns / aspect);
    const columns = columnsFor(count, aspect, width, height);
    expect(heightWith(columns)).toBeLessThanOrEqual(height);
    if (columns > 1) expect(heightWith(columns - 1)).toBeGreaterThan(height);
  }
});
