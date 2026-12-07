import { afterEach, describe, expect, it, vi } from 'vitest';
import GraphEntry from '../../src/graphEntry';
import type { ChartCardSeriesConfig } from '../../src/types';
import { D, fakeHass, fetchPoints, H, M, NOW, seriesConfig } from './helpers';

// Characterisation of the series `data_generator` option in GraphEntry. Window [NOW - 2h, NOW].
const START = NOW - 2 * H;
const win = { start: START, end: NOW };
const entities = { 'sensor.g': { state: 4, attributes: { peaks: [1, 2] } }, 'sensor.other': { state: 9 } };

const gen = (data_generator: string, extra: Partial<ChartCardSeriesConfig> = {}) =>
  fetchPoints(entities, { entity: 'sensor.g', data_generator, ...extra }, win);

function entryFor(data_generator: string) {
  const entry = new GraphEntry(0, 2 * H, false, seriesConfig({ entity: 'sensor.g', data_generator }), undefined);
  entry.hass = fakeHass(entities);
  return entry;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('data_generator', () => {
  it('receives start and end as the window Dates (no 1 ms adjustment)', async () => {
    const { points } = await gen('return [[start.getTime(), 1], [end.getTime(), 2]];');
    expect(points).toEqual([
      [START, 1],
      [NOW, 2],
    ]);
  });

  it('receives entity as the current state object', async () => {
    const { points } = await gen('return entity.attributes.peaks.map((p, i) => [i, p * Number(entity.state)]);');
    expect(points).toEqual([
      [0, 4],
      [1, 8],
    ]);
  });

  it('receives hass and moment', async () => {
    const { points } = await gen(
      "return [[moment(start).add(1, 'hour').valueOf(), Number(hass.states['sensor.other'].state)]];",
    );
    expect(points).toEqual([[START + H, 9]]);
  });

  it('can be asynchronous', async () => {
    const { points } = await gen('await new Promise((r) => setTimeout(r, 1)); return [[1, 2]];');
    expect(points).toEqual([[1, 2]]);
  });

  it('does not call the history API', async () => {
    const { hass } = await gen('return [[1, 2]];');
    expect(hass.__calls).toEqual([]);
  });

  it('returns its data unchanged: no sorting, transform or fill_raw', async () => {
    // QUIRK: transform and fill_raw are silently ignored for data_generator series, and strings are not parsed.
    const { points } = await gen("return [[20, '5'], [10, null]];", { transform: 'return x * 10;', fill_raw: 'zero' });
    expect(points).toEqual([
      [20, '5'],
      [10, null],
    ]);
  });

  it('gives an empty history when it returns an empty array', async () => {
    const entry = entryFor('return [];');
    expect(await entry._updateHistory(new Date(START), new Date(NOW))).toBe(false);
    expect(entry.history).toEqual([]);
  });

  it('rejects with a TypeError when it returns nothing', async () => {
    // QUIRK: no guard for a missing return value.
    const entry = entryFor('const x = 1;');
    await expect(entry._updateHistory(new Date(START), new Date(NOW))).rejects.toThrow(TypeError);
  });

  it('does not update the start and end getters', async () => {
    // QUIRK: start/end stay at the construction time instead of the window, unlike history series.
    vi.useFakeTimers({ toFake: ['Date'], now: NOW + D });
    const entry = entryFor('return [[1, 2]];');
    await entry._updateHistory(new Date(START), new Date(NOW));
    expect([entry.start.getTime(), entry.end.getTime()]).toEqual([NOW + D, NOW + D]);
  });

  it('with group_by, fills buckets that start after the current time', async () => {
    // History series leave such buckets empty (see graph-entry.group-by.test.ts).
    vi.useFakeTimers({ toFake: ['Date'], now: NOW - 90 * M });
    const { points } = await fetchPoints(
      entities,
      {
        entity: 'sensor.g',
        data_generator: `return [[${NOW - 4 * H + 10 * M}, 3]];`,
        group_by: { func: 'avg', fill: 'zero', duration: '1h' },
      },
      { start: NOW - 4 * H, end: NOW },
    );
    expect(points).toEqual([
      [NOW - 4 * H, 3],
      [NOW - 3 * H, 0],
      [NOW - 2 * H, 0],
      [NOW - H, 0],
    ]);
  });
});

describe('data_generator errors', () => {
  it("rejects with message '<name>: <message> in '<code>'' and name 'Error'", async () => {
    const entry = entryFor('  throw new RangeError("boom");  ');
    const err = await entry._updateHistory(new Date(START), new Date(NOW)).catch((e) => e);
    expect(err).toBeInstanceOf(RangeError);
    expect(err.name).toBe('Error');
    expect(err.message).toBe(`RangeError: boom in 'throw new RangeError("boom");'`);
  });

  it('reports syntax errors the same way', async () => {
    const err = await entryFor('return [')._updateHistory(new Date(START), new Date(NOW)).catch((e) => e);
    expect(err.message).toMatch(/^SyntaxError: .+ in 'return \['$/);
  });

  it('cuts code longer than 100 characters to its first 98 characters plus "..."', async () => {
    const code = `throw new Error('x'); // ${'a'.repeat(80)}`;
    expect(code.length).toBe(105);
    const err = await entryFor(code)._updateHistory(new Date(START), new Date(NOW)).catch((e) => e);
    expect(err.message).toBe(`Error: x in '${code.substring(0, 98)}...'`);
  });

  it('keeps code of exactly 100 characters whole', async () => {
    const code = `throw new Error('x'); // ${'a'.repeat(75)}`;
    expect(code.length).toBe(100);
    const err = await entryFor(code)._updateHistory(new Date(START), new Date(NOW)).catch((e) => e);
    expect(err.message).toBe(`Error: x in '${code}'`);
  });

  it('skips every later update after an error', async () => {
    // QUIRK: the internal "updating" flag is not reset when the generator throws.
    const entry = entryFor('throw new Error("once");');
    await expect(entry._updateHistory(new Date(START), new Date(NOW))).rejects.toThrow();
    expect(await entry._updateHistory(new Date(START), new Date(NOW))).toBe(false);
  });
});
