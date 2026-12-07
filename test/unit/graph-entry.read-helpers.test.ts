import { describe, expect, it } from 'vitest';
import GraphEntry from '../../src/graphEntry';
import { fakeHass, seriesConfig } from './helpers';

// Characterisation of GraphEntry's read-side helpers: lastState, nowValue, min, max, minMaxWithTimestamp and
// minMaxWithTimestampForYAxis. The computed history is set through a data_generator, which GraphEntry
// returns unchanged for group_by.func raw (see graph-entry.data-generator.test.ts). Timestamps are tiny on purpose.
type P = [number, number | null];

async function entryWith(points: P[]) {
  const entry = new GraphEntry(
    0,
    100,
    false,
    seriesConfig({ entity: 'sensor.t', data_generator: `return ${JSON.stringify(points)};` }),
    undefined,
  );
  entry.hass = fakeHass({ 'sensor.t': { state: 0 } });
  await entry._updateHistory(new Date(0), new Date(100));
  return entry;
}

describe('lastState', () => {
  it('is the value of the last point', async () => {
    expect((await entryWith([[10, 1], [20, 2]])).lastState).toBe(2);
  });

  it('is null when the last point is null, even if earlier points are not', async () => {
    expect((await entryWith([[10, 1], [20, null]])).lastState).toBeNull();
  });

  it('is null when there is no history', async () => {
    expect((await entryWith([])).lastState).toBeNull();
  });
});

describe('nowValue', () => {
  const pts: P[] = [
    [10, 1],
    [20, 2],
    [30, 3],
  ];

  it.each([
    [5, 1],
    [15, 2],
    [20, 3],
    [30, null],
  ])('before = false returns the first point strictly after now (now = %i -> %s)', async (now, want) => {
    expect((await entryWith(pts)).nowValue(now, false)).toBe(want);
  });

  it.each([
    [15, 1],
    [25, 2],
    [5, null],
  ])('before = true returns the point before now when the next point is after now (now = %i -> %s)', async (now, want) => {
    expect((await entryWith(pts)).nowValue(now, true)).toBe(want);
  });

  it('before = true returns null when now is exactly on a point', async () => {
    // QUIRK: neither the point at now nor the one before it qualifies (both comparisons are strict).
    expect((await entryWith(pts)).nowValue(20, true)).toBeNull();
  });

  it('before = true returns null when now is after the last point', async () => {
    // QUIRK: the last point has no successor, so it is never chosen.
    expect((await entryWith(pts)).nowValue(35, true)).toBeNull();
  });

  it('returns null when there is no history', async () => {
    expect((await entryWith([])).nowValue(15, false)).toBeNull();
  });
});

describe('min and max', () => {
  it('ignore null values', async () => {
    const entry = await entryWith([
      [10, 3],
      [20, null],
      [30, -1],
    ]);
    expect([entry.min, entry.max]).toEqual([-1, 3]);
  });

  it('are undefined when there is no history', async () => {
    const entry = await entryWith([]);
    expect([entry.min, entry.max]).toEqual([undefined, undefined]);
  });

  it('are Infinity and -Infinity when every value is null', async () => {
    // QUIRK: Math.min() / Math.max() of nothing, rather than undefined or null.
    const entry = await entryWith([
      [10, null],
      [20, null],
    ]);
    expect([entry.min, entry.max]).toEqual([Infinity, -Infinity]);
  });
});

describe('minMaxWithTimestamp', () => {
  const pts: P[] = [
    [10, 3],
    [20, 7],
    [30, 7],
    [40, 1],
    [50, null],
  ];

  it('returns the first point holding the min and the first holding the max', async () => {
    expect((await entryWith(pts)).minMaxWithTimestamp(0, 100, 0)).toEqual({ min: [40, 1], max: [20, 7] });
  });

  it('only considers points within [start, end], inclusive', async () => {
    expect((await entryWith(pts)).minMaxWithTimestamp(20, 30, 0)).toEqual({ min: [20, 7], max: [20, 7] });
  });

  it('subtracts offset from the returned timestamps', async () => {
    expect((await entryWith(pts)).minMaxWithTimestamp(0, 100, 5)).toEqual({ min: [35, 1], max: [15, 7] });
  });

  it('returns [0, null] for both when no point is in range, even with an offset', async () => {
    expect((await entryWith(pts)).minMaxWithTimestamp(60, 70, 5)).toEqual({ min: [0, null], max: [0, null] });
  });

  it('with a single point, returns it at start (min) and end (max) whatever the range', async () => {
    // QUIRK: the range check and the offset are skipped when there is only one point.
    expect((await entryWith([[10, 4]])).minMaxWithTimestamp(60, 70, 5)).toEqual({ min: [60, 4], max: [70, 4] });
  });

  it('is undefined when there is no history', async () => {
    expect((await entryWith([])).minMaxWithTimestamp(0, 100, 0)).toBeUndefined();
  });
});

describe('minMaxWithTimestampForYAxis', () => {
  const pts: P[] = [
    [10, 5],
    [20, 1],
    [30, 9],
    [40, 3],
  ];

  it('also considers the last point before start', async () => {
    const entry = await entryWith(pts);
    expect(entry.minMaxWithTimestampForYAxis(25, 40)).toEqual({ min: [20, 1], max: [30, 9] });
    expect(entry.minMaxWithTimestamp(25, 40, 0)).toEqual({ min: [40, 3], max: [30, 9] });
  });

  it('uses start as is when the first point is at or after start', async () => {
    expect((await entryWith(pts)).minMaxWithTimestampForYAxis(5, 35)).toEqual({ min: [20, 1], max: [30, 9] });
  });

  it('finds nothing when every point is before start', async () => {
    // QUIRK: the "last point before start" is only used if some point is at or after start.
    expect((await entryWith(pts)).minMaxWithTimestampForYAxis(50, 60)).toEqual({ min: [0, null], max: [0, null] });
  });

  it('is undefined when there is no history', async () => {
    expect((await entryWith([])).minMaxWithTimestampForYAxis(0, 100)).toBeUndefined();
  });
});
