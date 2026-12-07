import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPoints, H, M, NOW, Value } from './helpers';

// Characterisation of group_by in GraphEntry (_updateHistory + _dataBucketer).
//
// How buckets are laid out today, for a window [start, end] and duration d:
//   n = ceil((end - start) / d); history is fetched from end - (n + 1) * d (no "- 1 ms" unlike raw);
//   bucket starts are end - (n + 1) * d, ..., end - d, end (aligned to the window END, not the clock);
//   a point goes in bucket [b, b + d); the first (pre-window) and last (starting at `end`) buckets are dropped.
// The bucketer also reads the wall clock (new Date()) to decide whether an empty bucket is "in the future",
// so Date is faked to NOW here.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

const B1 = NOW - 4 * H;
const B2 = NOW - 3 * H;
const B3 = NOW - 2 * H;
const B4 = NOW - H;

// Window [NOW - 4h, NOW], 1h buckets B1..B4.
//   B1: 2, 6, 1      B2: empty      B3: 5, 9, null      B4: empty      at NOW (window end): 100
const funcData: [number, Value][] = [
  [B1 + 10 * M, 2],
  [B1 + 20 * M, 6],
  [B1 + 40 * M, 1],
  [B3 + 10 * M, 5],
  [B3 + 20 * M, 9],
  [B3 + 40 * M, null],
  [NOW, 100],
];

type Fill = 'last' | 'zero' | 'null';
const N = null;
// Expected [B1, B2, B3, B4] per func; '-' means the bucket is absent from the output.
// fill: last  -> B2 holds B1's last value (1); B4 holds B3's last value, which is null, so B4 is dropped.
// QUIRK: fill: last carries the previous bucket's last RAW value, even when that value is null.
// fill: zero  -> B2 and B4 hold 0.
// fill: null  -> B2 holds null; trailing null-only B4 is dropped.
const table: Record<string, Record<Fill, (number | null | '-')[]>> = {
  avg: { last: [3, 1, 7, '-'], zero: [3, 0, 7, 0], null: [3, N, 7, '-'] },
  min: { last: [1, 1, 5, '-'], zero: [1, 0, 5, 0], null: [1, N, 5, '-'] },
  max: { last: [6, 1, 9, '-'], zero: [6, 0, 9, 0], null: [6, N, 9, '-'] },
  // QUIRK: last returns the last raw value even when it is null (B3 -> null) rather than the last non-null.
  last: { last: [1, 1, N, '-'], zero: [1, 0, N, 0], null: [1, N, N, '-'] },
  first: { last: [2, 1, 5, '-'], zero: [2, 0, 5, 0], null: [2, N, 5, '-'] },
  // QUIRK: sum counts a null as the previous value (B3 = 5 + 9 + 9 = 23), and a null-filled bucket sums to 0.
  sum: { last: [9, 1, 23, '-'], zero: [9, 0, 23, 0], null: [9, 0, 23, '-'] },
  median: { last: [2, 1, 7, '-'], zero: [2, 0, 7, 0], null: [2, N, 7, '-'] },
  delta: { last: [5, 0, 4, '-'], zero: [5, 0, 4, 0], null: [5, N, 4, '-'] },
  diff: { last: [-1, 0, 4, '-'], zero: [-1, 0, 4, 0], null: [-1, N, 4, '-'] },
};

describe('group_by func x fill', () => {
  const cases = Object.entries(table).flatMap(([func, byFill]) =>
    (Object.keys(byFill) as Fill[]).map((fill) => ({ func, fill, expected: byFill[fill] })),
  );
  it.each(cases)('$func with fill: $fill', async ({ func, fill, expected }) => {
    const { points } = await fetchPoints(
      { 'sensor.t': { history: funcData } },
      { entity: 'sensor.t', group_by: { func: func as any, fill, duration: '1h' } },
      { start: NOW - 4 * H, end: NOW },
    );
    const want = [B1, B2, B3, B4].flatMap((t, i) => (expected[i] === '-' ? [] : [[t, expected[i]]]));
    expect(points).toEqual(want);
  });
});

describe('group_by buckets', () => {
  const hourly = (history: [number, Value][], start = NOW - 2 * H, end = NOW, extra = {}) =>
    fetchPoints(
      { 'sensor.t': { history } },
      { entity: 'sensor.t', group_by: { func: 'max', fill: 'null', duration: '1h' }, ...extra },
      { start, end },
    );

  it('ignores a point exactly at the window end (it falls in the dropped bucket that starts at end)', async () => {
    // QUIRK: the newest state, at exactly `end`, never reaches a grouped series.
    const { points } = await hourly([
      [NOW - 90 * M, 1],
      [NOW - 30 * M, 2],
      [NOW, 50],
    ]);
    expect(points).toEqual([
      [NOW - 2 * H, 1],
      [NOW - H, 2],
    ]);
  });

  it('puts a point on a bucket boundary into the bucket that starts there', async () => {
    const { points } = await hourly([
      [NOW - 2 * H, 1],
      [NOW - H, 2],
    ]);
    expect(points).toEqual([
      [NOW - 2 * H, 1],
      [NOW - H, 2],
    ]);
  });

  it('aligns buckets to the window end, not to the clock', async () => {
    const end = NOW + 10 * M;
    const { points } = await hourly([[NOW - 30 * M, 3]], end - 2 * H, end);
    // Buckets start at 10:10 and 11:10 UTC. 11:30 falls in the 11:10 bucket.
    expect(points).toEqual([[NOW - 50 * M, 3]]);
  });

  it('rounds the bucket count up, so the first bucket can start before the window start', async () => {
    const { points, hass } = await hourly([[NOW - 100 * M, 4]], NOW - 90 * M, NOW);
    expect(points).toEqual([[NOW - 2 * H, 4]]);
    expect(hass.__calls[0].path).toContain(`history/period/${new Date(NOW - 3 * H).toISOString()}?`);
  });

  it('uses the pre-window bucket only as the source for fill: last', async () => {
    // History before the fetch start arrives as an initial state at NOW - 3h, inside the dropped pre-window bucket.
    const { points } = await fetchPoints(
      { 'sensor.t': { history: [[NOW - 6 * H, 42], [NOW - 30 * M, 5]] } },
      { entity: 'sensor.t', group_by: { func: 'avg', fill: 'last', duration: '1h' } },
      { start: NOW - 2 * H, end: NOW },
    );
    expect(points).toEqual([
      [NOW - 2 * H, 42],
      [NOW - H, 5],
    ]);
  });

  it('drops leading null buckets for line charts (type undefined, line or area)', async () => {
    const history: [number, Value][] = [[NOW - 30 * M, 5]];
    for (const type of [undefined, 'line', 'area']) {
      const { points } = await hourly(history, NOW - 3 * H, NOW, { type });
      expect(points).toEqual([[NOW - H, 5]]);
    }
  });

  it('keeps leading null buckets for column charts', async () => {
    const { points } = await hourly([[NOW - 30 * M, 5]], NOW - 3 * H, NOW, { type: 'column' });
    expect(points).toEqual([
      [NOW - 3 * H, null],
      [NOW - 2 * H, null],
      [NOW - H, 5],
    ]);
  });

  it('drops trailing null buckets for every chart type', async () => {
    const { points } = await hourly([[NOW - 150 * M, 5]], NOW - 3 * H, NOW, { type: 'column' });
    expect(points).toEqual([[NOW - 3 * H, 5]]);
  });

  it('gives an empty history when HA returns no rows in the window', async () => {
    const { points } = await hourly([[NOW + H, 5]]);
    expect(points).toEqual([]);
  });
});

describe('group_by fill and the wall clock', () => {
  // Window [NOW - 4h, NOW] with data only in the first bucket; the clock is at NOW - 90 min,
  // so the last bucket (NOW - 1h) starts in the future.
  const history: [number, Value][] = [[NOW - 4 * H + 10 * M, 3]];
  const run = (fill: Fill) =>
    fetchPoints(
      { 'sensor.t': { history } },
      { entity: 'sensor.t', group_by: { func: 'avg', fill, duration: '1h' } },
      { start: NOW - 4 * H, end: NOW },
    );

  it.each([
    ['zero', [3, 0, 0]],
    ['last', [3, 3, 3]],
  ] as const)('fill: %s does not fill buckets that start after the current time', async (fill, values) => {
    vi.setSystemTime(NOW - 90 * M);
    const { points } = await run(fill);
    expect(points).toEqual([
      [NOW - 4 * H, values[0]],
      [NOW - 3 * H, values[1]],
      [NOW - 2 * H, values[2]],
    ]);
  });

  it('fill: zero fills every bucket when the current time is past the window', async () => {
    const { points } = await run('zero');
    expect(points.map((p) => p[1])).toEqual([3, 0, 0, 0]);
  });
});

describe('group_by duration', () => {
  // One point every 10 min across [NOW - 3h, NOW), value = minutes since NOW - 3h (0, 10, ..., 170).
  const history: [number, Value][] = Array.from({ length: 18 }, (_, i) => [NOW - 3 * H + i * 10 * M, i * 10]);
  const run = (duration: string, start = NOW - 3 * H) =>
    fetchPoints(
      { 'sensor.t': { history } },
      { entity: 'sensor.t', group_by: { func: 'first', fill: 'null', duration } },
      { start, end: NOW },
    );

  it.each([
    ['30min', 30 * M],
    ['1h', H],
    ['1h30', 90 * M],
    ['3h', 3 * H],
  ])('%s gives buckets of that length ending at the window end', async (duration, d) => {
    const { points } = await run(duration);
    const n = (3 * H) / d;
    const starts = Array.from({ length: n }, (_, i) => NOW - (n - i) * d);
    expect(points).toEqual(starts.map((t) => [t, (t - (NOW - 3 * H)) / M]));
  });

  it('1d over a 3h window gives one bucket starting 1d before the end', async () => {
    const { points } = await run('1d');
    expect(points).toEqual([[NOW - 24 * H, 0]]);
  });

  it('10s gives one bucket per 10 s; empty ones are filled with null', async () => {
    const { points } = await run('10s', NOW - 20 * M);
    // 120 buckets; only the buckets at NOW - 20 min and NOW - 10 min hold data.
    expect(points).toHaveLength(61);
    expect(points[0]).toEqual([NOW - 20 * M, 160]);
    expect(points[60]).toEqual([NOW - 10 * M, 170]);
    expect(points.slice(1, 60).every((p) => p[1] === null)).toBe(true);
  });
});

describe('group_by start_with_last', () => {
  // Points at :15 and :45 of each hour in [NOW - 2h, NOW): 0, 1 | 2, 3
  const history: [number, Value][] = [
    [NOW - 105 * M, 0],
    [NOW - 75 * M, 1],
    [NOW - 45 * M, 2],
    [NOW - 15 * M, 3],
  ];
  const run = (start_with_last: boolean, h = history) =>
    fetchPoints(
      { 'sensor.t': { history: h } },
      { entity: 'sensor.t', group_by: { func: 'diff', fill: 'last', duration: '1h', start_with_last } },
      { start: NOW - 2 * H, end: NOW },
    );

  it('without it, diff is last - first inside each bucket', async () => {
    const { points } = await run(false);
    expect(points).toEqual([
      [NOW - 2 * H, 1],
      [NOW - H, 1],
    ]);
  });

  it('with it, each bucket starts with the previous bucket last value', async () => {
    // Bucket NOW - 1h becomes [1, 2, 3] -> 3 - 1 = 2. The first bucket gets null from the empty pre-window bucket.
    const { points } = await run(true);
    expect(points).toEqual([
      [NOW - 2 * H, 1],
      [NOW - H, 2],
    ]);
  });

  it('with it, the first bucket starts with the value carried from before the window', async () => {
    const { points } = await run(true, [[NOW - 150 * M, 10], ...history]);
    expect(points).toEqual([
      [NOW - 2 * H, -9],
      [NOW - H, 2],
    ]);
  });

  it('does not add a value when a point already sits on the bucket start', async () => {
    const { points } = await run(true, [
      [NOW - 2 * H, 0],
      [NOW - 90 * M, 1],
      [NOW - H, 2],
      [NOW - 30 * M, 3],
    ]);
    expect(points).toEqual([
      [NOW - 2 * H, 1],
      [NOW - H, 1],
    ]);
  });
});
