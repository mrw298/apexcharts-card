import { describe, expect, it } from 'vitest';
import { fetchPoints, H, M, NOW, series } from './helpers';

// Smoke test for the unit harness. Feature tests live in their own *.test.ts files.
describe('GraphEntry smoke', () => {
  it('fetches raw history for the window', async () => {
    const { points } = await fetchPoints(
      { 'sensor.t': { history: series(NOW - 2 * H, NOW, 30 * M, (_t, i) => i) } },
      { entity: 'sensor.t' },
      { start: NOW - 2 * H, end: NOW },
    );
    expect(points).toEqual([
      [NOW - 2 * H, 0],
      [NOW - 90 * M, 1],
      [NOW - H, 2],
      [NOW - 30 * M, 3],
      [NOW, 4],
    ]);
  });

  it('group_by avg buckets into 1h averages', async () => {
    const { points } = await fetchPoints(
      { 'sensor.t': { history: series(NOW - 2 * H, NOW, 30 * M, (_t, i) => i) } },
      { entity: 'sensor.t', group_by: { duration: '1h', func: 'avg', fill: 'last' } },
      { start: NOW - 2 * H, end: NOW },
    );
    expect(points).toMatchInlineSnapshot(`
      [
        [
          1768471200000,
          0.5,
        ],
        [
          1768474800000,
          2.5,
        ],
      ]
    `);
  });
});
