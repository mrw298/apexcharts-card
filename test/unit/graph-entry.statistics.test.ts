import localforage from 'localforage';
import { beforeEach, describe, expect, it } from 'vitest';
import { D, fetchPoints, FakeEntity, H, M, NOW } from './helpers';

// Characterisation of the series `statistics` option in GraphEntry. Window [NOW - 2h, NOW].
const START = NOW - 2 * H;
const win = { start: START, end: NOW };
const iso = (t: number) => new Date(t).toISOString();

const twoHours: Record<string, FakeEntity> = {
  'sensor.e': {
    statistics: [
      { start: NOW - 2 * H, mean: 1, min: 2, max: 3, sum: 4, state: 5, change: 6 },
      { start: NOW - H, mean: 11, min: 12, max: 13, sum: 14, state: 15, change: 16 },
    ],
  },
};

describe('statistics', () => {
  it('sends one recorder/statistics_during_period message from start - 1 ms to end', async () => {
    const { hass } = await fetchPoints(twoHours, { entity: 'sensor.e', statistics: {} }, win);
    expect(hass.__calls).toEqual([
      {
        kind: 'callWS',
        msg: {
          type: 'recorder/statistics_during_period',
          start_time: iso(START - 1),
          end_time: iso(NOW),
          statistic_ids: ['sensor.e'],
          period: 'hour',
        },
      },
    ]);
  });

  it('passes period through to the message', async () => {
    const { hass } = await fetchPoints(twoHours, { entity: 'sensor.e', statistics: { period: 'day' } }, win);
    expect(hass.__calls[0].msg.period).toBe('day');
  });

  it('defaults to type mean, period hour, align middle (start + 30 min)', async () => {
    const { points } = await fetchPoints(twoHours, { entity: 'sensor.e', statistics: {} }, win);
    expect(points).toEqual([
      [NOW - 90 * M, 1],
      [NOW - 30 * M, 11],
    ]);
  });

  it.each([
    ['mean', 1, 11],
    ['min', 2, 12],
    ['max', 3, 13],
    ['sum', 4, 14],
    ['state', 5, 15],
    ['change', 6, 16],
  ] as const)('type: %s reads that field', async (type, a, b) => {
    const { points } = await fetchPoints(twoHours, { entity: 'sensor.e', statistics: { type } }, win);
    expect(points.map((p) => p[1])).toEqual([a, b]);
  });

  it('returns an empty history when the statistic id is missing from the response', async () => {
    const { points } = await fetchPoints({ 'sensor.e': { state: 1 } }, { entity: 'sensor.e', statistics: {} }, win);
    expect(points).toEqual([]);
  });

  it('forces the cache off even when the card enables it', async () => {
    await localforage.clear();
    const { hass, entry } = await fetchPoints(twoHours, { entity: 'sensor.e', statistics: {} }, { ...win, cache: true });
    entry.cache = true;
    await entry._updateHistory(new Date(START), new Date(NOW));
    expect(await localforage.keys()).toEqual([]);
    expect(hass.__calls.map((c: any) => c.msg.start_time)).toEqual([iso(START - 1), iso(START - 1)]);
  });
});

describe('statistics align', () => {
  // One statistic starting at T. `end` is set explicitly so align: end is visible.
  const T = NOW - 2 * H + 1;
  const one = (end: number): Record<string, FakeEntity> => ({ 'sensor.e': { statistics: [{ start: T, end, mean: 1 }] } });

  it.each([
    ['5minute', 5 * M, 150 * 1000],
    ['hour', H, 30 * M],
    ['day', D, 12 * H],
    // QUIRK: the source comment says 3.5 days, but the shift is 259200000 ms = 3 days.
    ['week', 7 * D, 3 * D],
    // QUIRK: month uses a fixed 15 days whatever the month length.
    ['month', 31 * D, 15 * D],
  ] as const)('middle with period %s shifts the point from start by a fixed offset', async (period, len, shift) => {
    const { points } = await fetchPoints(one(T + len), { entity: 'sensor.e', statistics: { period } }, win);
    expect(points).toEqual([[T + shift, 1]]);
  });

  it('start puts the point at the statistic start', async () => {
    const { points } = await fetchPoints(one(T + D), { entity: 'sensor.e', statistics: { period: 'day', align: 'start' } }, win);
    expect(points).toEqual([[T, 1]]);
  });

  it('end puts the point at the statistic end as reported by HA', async () => {
    // The end is taken from the response, so an end that does not match the period is used as is.
    const { points } = await fetchPoints(one(T + 7 * M), { entity: 'sensor.e', statistics: { period: 'hour', align: 'end' } }, win);
    expect(points).toEqual([[T + 7 * M, 1]]);
  });
});

describe('statistics with fill_raw and transform', () => {
  const withNulls: Record<string, FakeEntity> = {
    'sensor.e': {
      statistics: [
        { start: NOW - 2 * H, mean: null },
        { start: NOW - 90 * M, mean: 4 },
        { start: NOW - H, mean: null },
      ],
    },
  };
  const conf = (fill_raw: 'null' | 'zero' | 'last') => ({
    entity: 'sensor.e',
    fill_raw,
    statistics: { period: '5minute' as const, align: 'start' as const },
  });

  it.each([
    ['null', [null, 4, null]],
    ['zero', [0, 4, 0]],
    ['last', [null, 4, 4]],
  ] as const)('null statistic values with fill_raw: %s', async (fill, values) => {
    const { points } = await fetchPoints(withNulls, conf(fill), win);
    expect(points).toEqual([
      [NOW - 2 * H, values[0]],
      [NOW - 90 * M, values[1]],
      [NOW - H, values[2]],
    ]);
  });

  it('transform receives the statistic value as x and the statistic row as entity', async () => {
    const { points } = await fetchPoints(
      twoHours,
      {
        entity: 'sensor.e',
        statistics: { type: 'max', align: 'start' },
        transform: 'return x * 100 + new Date(entity.start).getUTCHours();',
      },
      win,
    );
    expect(points).toEqual([
      [NOW - 2 * H, 310],
      [NOW - H, 1311],
    ]);
  });
});

describe('statistics with group_by', () => {
  it('buckets the shifted statistic points like history', async () => {
    // Hourly means 1 and 11 displayed at 10:30 and 11:30 fall into one 2h bucket starting at 10:00.
    const { points, hass } = await fetchPoints(
      twoHours,
      { entity: 'sensor.e', statistics: {}, group_by: { func: 'avg', duration: '2h', fill: 'last' } },
      win,
    );
    expect(points).toEqual([[NOW - 2 * H, 6]]);
    expect(hass.__calls[0].msg.start_time).toBe(iso(NOW - 4 * H));
  });
});

beforeEach(async () => {
  await localforage.clear();
});
