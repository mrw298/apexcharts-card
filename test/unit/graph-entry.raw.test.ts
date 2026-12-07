import { describe, expect, it } from 'vitest';
import GraphEntry from '../../src/graphEntry';
import type { ChartCardSeriesConfig } from '../../src/types';
import { fakeHass, fetchPoints, FakeEntity, H, M, NOW, seriesConfig } from './helpers';

// Characterisation of GraphEntry for raw history (group_by.func: raw, the default), the series `attribute`,
// `fill_raw`, `transform` and `ignore_history` options. Window is [NOW - 2h, NOW] unless stated.
const START = NOW - 2 * H;
const win = { start: START, end: NOW };

/** Like fetchPoints, but lets the test rewrite each history row the fake API returns. */
async function fetchWithRows(
  entities: Record<string, FakeEntity>,
  conf: Partial<ChartCardSeriesConfig> & { entity: string },
  rewrite: (row: any) => void,
) {
  const hass = fakeHass(entities);
  const callApi = hass.callApi;
  hass.callApi = async (...args: any[]) => {
    const res = await callApi.apply(hass, args);
    res[0].forEach(rewrite);
    return res;
  };
  const entry = new GraphEntry(0, 2 * H, false, seriesConfig(conf), undefined);
  entry.hass = hass;
  await entry._updateHistory(new Date(START), new Date(NOW));
  return entry.history;
}

describe('series raw history', () => {
  it('parses numeric states into numbers', async () => {
    const { points } = await fetchPoints(
      { 'sensor.t': { history: [[NOW - H, '1.5'], [NOW - 30 * M, -2], [NOW - 10 * M, '1e3']] } },
      { entity: 'sensor.t' },
      win,
    );
    expect(points).toEqual([
      [NOW - H, 1.5],
      [NOW - 30 * M, -2],
      [NOW - 10 * M, 1000],
    ]);
  });

  it('turns non-numeric, unknown and unavailable states into null', async () => {
    const { points } = await fetchPoints(
      { 'sensor.t': { history: [[NOW - H, 'on'], [NOW - 40 * M, 'unknown'], [NOW - 20 * M, null], [NOW - 10 * M, 4]] } },
      { entity: 'sensor.t' },
      win,
    );
    expect(points).toEqual([
      [NOW - H, null],
      [NOW - 40 * M, null],
      [NOW - 20 * M, null],
      [NOW - 10 * M, 4],
    ]);
  });

  it('keeps the numeric prefix of a state such as "12 kWh"', async () => {
    // QUIRK: parseFloat is used, so "12 kWh" becomes 12 and "3,5" becomes 3 rather than null.
    const { points } = await fetchPoints(
      { 'sensor.t': { history: [[NOW - H, '12 kWh'], [NOW - 30 * M, '3,5']] } },
      { entity: 'sensor.t' },
      win,
    );
    expect(points).toEqual([
      [NOW - H, 12],
      [NOW - 30 * M, 3],
    ]);
  });

  it('reports the state at window start as a point 1 ms before the start', async () => {
    // QUIRK: raw history is fetched from start - 1 ms, so the initial state HA reports carries that timestamp
    // and lies just outside the window.
    const { points } = await fetchPoints(
      { 'sensor.t': { history: [[NOW - 3 * H, 7], [NOW - H, 8]] } },
      { entity: 'sensor.t' },
      win,
    );
    expect(points).toEqual([
      [START - 1, 7],
      [NOW - H, 8],
    ]);
  });

  it('keeps a point exactly at the window start as its own point', async () => {
    const { points } = await fetchPoints(
      { 'sensor.t': { history: [[NOW - 3 * H, 7], [START, 5]] } },
      { entity: 'sensor.t' },
      win,
    );
    expect(points).toEqual([
      [START - 1, 7],
      [START, 5],
    ]);
  });

  it('keeps a point exactly at the window end', async () => {
    const { points } = await fetchPoints(
      { 'sensor.t': { history: [[NOW - H, 1], [NOW, 2], [NOW + M, 3]] } },
      { entity: 'sensor.t' },
      win,
    );
    expect(points).toEqual([
      [NOW - H, 1],
      [NOW, 2],
    ]);
  });

  it('gives an empty history when HA returns no rows', async () => {
    const { entry, points } = await fetchPoints({ 'sensor.t': { history: [] } }, { entity: 'sensor.t' }, win);
    expect(points).toEqual([]);
    expect(entry.lastState).toBeNull();
  });

  it('returns false without calling HA when the entity is not in hass.states', async () => {
    const hass = fakeHass({});
    const entry = new GraphEntry(0, 2 * H, false, seriesConfig({ entity: 'sensor.missing' }), undefined);
    entry.hass = hass;
    expect(await entry._updateHistory(new Date(START), new Date(NOW))).toBe(false);
    expect(hass.__calls).toEqual([]);
  });

  it('uses last_changed as the timestamp of a state', async () => {
    const points = await fetchWithRows(
      { 'sensor.t': { history: [[NOW - H, 1]] } },
      { entity: 'sensor.t' },
      (row) => (row.last_changed = new Date(NOW - 90 * M).toISOString()),
    );
    expect(points).toEqual([[NOW - 90 * M, 1]]);
  });
});

describe('series attribute', () => {
  const entities = {
    'climate.c': {
      history: [
        [NOW - H, 'heat', { temp: 20 }],
        [NOW - 30 * M, 'heat', { temp: '21.5' }],
        [NOW - 20 * M, 'off', { other: 1 }],
        [NOW - 10 * M, 'off', { temp: 'n/a' }],
      ] as [number, string, Record<string, unknown>][],
    },
  };

  it('reads the attribute value instead of the state; missing or non-numeric attributes become null', async () => {
    const { points } = await fetchPoints(entities, { entity: 'climate.c', attribute: 'temp' }, win);
    expect(points).toEqual([
      [NOW - H, 20],
      [NOW - 30 * M, 21.5],
      [NOW - 20 * M, null],
      [NOW - 10 * M, null],
    ]);
  });

  it('uses last_updated (not last_changed) as the timestamp', async () => {
    const points = await fetchWithRows(entities, { entity: 'climate.c', attribute: 'temp' }, (row) => {
      row.last_changed = new Date(NOW - 2 * H + M).toISOString();
    });
    expect(points.map((p) => p[0])).toEqual([NOW - H, NOW - 30 * M, NOW - 20 * M, NOW - 10 * M]);
  });
});

describe('series fill_raw', () => {
  const entities = {
    'sensor.t': {
      history: [
        [NOW - 2 * H, null],
        [NOW - 90 * M, 1],
        [NOW - H, null],
        [NOW - 30 * M, 'x'],
        [NOW, 3],
      ] as [number, number | string | null][],
    },
  };

  it("'null' (default) keeps null", async () => {
    const { points } = await fetchPoints(entities, { entity: 'sensor.t', fill_raw: 'null' }, win);
    expect(points.map((p) => p[1])).toEqual([null, 1, null, null, 3]);
  });

  it("'zero' replaces null with 0", async () => {
    const { points } = await fetchPoints(entities, { entity: 'sensor.t', fill_raw: 'zero' }, win);
    expect(points.map((p) => p[1])).toEqual([0, 1, 0, 0, 3]);
  });

  it("'last' replaces null with the last non-null value; leading nulls stay null", async () => {
    const { points } = await fetchPoints(entities, { entity: 'sensor.t', fill_raw: 'last' }, win);
    expect(points.map((p) => p[1])).toEqual([null, 1, 1, 1, 3]);
  });

  it('keeps the timestamps of filled points', async () => {
    const { points } = await fetchPoints(entities, { entity: 'sensor.t', fill_raw: 'zero' }, win);
    expect(points.map((p) => p[0])).toEqual([NOW - 2 * H, NOW - 90 * M, NOW - H, NOW - 30 * M, NOW]);
  });
});

describe('series transform', () => {
  const one = { 'sensor.t': { history: [[NOW - H, '1']] as [number, string][] } };

  it('receives x as the state string', async () => {
    const { points } = await fetchPoints(one, { entity: 'sensor.t', transform: "return x + '0';" }, win);
    expect(points).toEqual([[NOW - H, 10]]);
  });

  it('receives x with its original type when an attribute is used', async () => {
    const { points } = await fetchPoints(
      { 'sensor.t': { history: [[NOW - H, 'on', { n: 4 }]] } },
      { entity: 'sensor.t', attribute: 'n', transform: "return typeof x === 'number' ? 1 : 0;" },
      win,
    );
    expect(points).toEqual([[NOW - H, 1]]);
  });

  it('receives hass, the full hass object', async () => {
    const { points } = await fetchPoints(
      { ...one, 'sensor.other': { state: 5 } },
      { entity: 'sensor.t', transform: "return x * hass.states['sensor.other'].state;" },
      win,
    );
    expect(points).toEqual([[NOW - H, 5]]);
  });

  it('receives entity, the history row being transformed', async () => {
    const { points } = await fetchPoints(
      { 'sensor.t': { history: [[NOW - H, 1], [NOW - 30 * M, 2]] } },
      { entity: 'sensor.t', transform: 'return new Date(entity.last_changed).getUTCMinutes();' },
      win,
    );
    expect(points).toEqual([
      [NOW - H, 0],
      [NOW - 30 * M, 30],
    ]);
  });

  it('maps a binary sensor to numbers (README example)', async () => {
    const { points } = await fetchPoints(
      { 'binary_sensor.b': { history: [[NOW - H, 'on'], [NOW - 30 * M, 'off']] } },
      { entity: 'binary_sensor.b', transform: "return x === 'on' ? 1 : 0;" },
      win,
    );
    expect(points).toEqual([
      [NOW - H, 1],
      [NOW - 30 * M, 0],
    ]);
  });

  it('returning null gives null, and fill_raw is applied after the transform', async () => {
    const entities = { 'sensor.t': { history: [[NOW - H, 1], [NOW - 30 * M, 2]] as [number, number][] } };
    const transform = 'return x == 2 ? null : x;';
    const plain = await fetchPoints(entities, { entity: 'sensor.t', transform }, win);
    expect(plain.points).toEqual([
      [NOW - H, 1],
      [NOW - 30 * M, null],
    ]);
    const filled = await fetchPoints(entities, { entity: 'sensor.t', transform, fill_raw: 'last' }, win);
    expect(filled.points).toEqual([
      [NOW - H, 1],
      [NOW - 30 * M, 1],
    ]);
  });

  it('parses non-numeric results with parseFloat', async () => {
    // QUIRK: a boolean result becomes null (parseFloat(true) is NaN) while "7 apples" becomes 7.
    const results = ["'abc'", "'7 apples'", "'2.5'", 'true', 'undefined'];
    const values = [];
    for (const r of results) {
      const { points } = await fetchPoints(one, { entity: 'sensor.t', transform: `return ${r};` }, win);
      values.push(points[0][1]);
    }
    expect(values).toEqual([null, 7, 2.5, null, null]);
  });

  it('rejects _updateHistory when the transform throws', async () => {
    const hass = fakeHass(one);
    const entry = new GraphEntry(0, 2 * H, false, seriesConfig({ entity: 'sensor.t', transform: 'throw new Error("bad transform");' }), undefined);
    entry.hass = hass;
    await expect(entry._updateHistory(new Date(START), new Date(NOW))).rejects.toThrow('bad transform');
    // QUIRK: the internal "updating" flag is never reset after the error, so every later update is skipped.
    expect(await entry._updateHistory(new Date(START), new Date(NOW))).toBe(false);
    expect(hass.__calls).toHaveLength(1);
  });
});

describe('series ignore_history', () => {
  // setConfig (src/apexcharts-card.ts) sets ignore_history only for chart_type donut/pie/radialBar series with
  // group_by.func raw, no data_generator, no statistics and no offset. Here it is set directly.
  it('returns one point: the current state at its last_updated time, without calling HA', async () => {
    const { points, hass } = await fetchPoints(
      { 'sensor.t': { history: [[NOW - H, 1], [NOW - 30 * M, 2]], state: '7.5' } },
      { entity: 'sensor.t', ignore_history: true },
      win,
    );
    expect(points).toEqual([[NOW - 30 * M, 7.5]]);
    expect(hass.__calls).toEqual([]);
  });

  it('uses the current attribute value and passes the current state object to transform', async () => {
    const { points } = await fetchPoints(
      { 'sensor.t': { history: [[NOW - H, 1]], attributes: { power: 3 } } },
      {
        entity: 'sensor.t',
        ignore_history: true,
        attribute: 'power',
        transform: 'return x * 10 + Number(entity.state);',
      },
      win,
    );
    expect(points).toEqual([[NOW - H, 31]]);
  });

  it('gives null for a non-numeric state and ignores fill_raw', async () => {
    // QUIRK: fill_raw is not applied on this path.
    const { points } = await fetchPoints(
      { 'sensor.t': { history: [[NOW - H, 'unavailable']] } },
      { entity: 'sensor.t', ignore_history: true, fill_raw: 'zero' },
      win,
    );
    expect(points).toEqual([[NOW - H, null]]);
  });
});
