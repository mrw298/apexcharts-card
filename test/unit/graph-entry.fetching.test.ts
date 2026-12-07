import localforage from 'localforage';
import { beforeEach, describe, expect, it } from 'vitest';
import GraphEntry from '../../src/graphEntry';
import type { ChartCardSeriesConfig } from '../../src/types';
import { fakeHass, FakeEntity, H, M, NOW, series, seriesConfig } from './helpers';

// Characterisation of what GraphEntry asks HA for across successive _updateHistory calls, with and without the
// card-level `cache` option. Under happy-dom there is no IndexedDB; localforage falls back to its localStorage
// driver, which is enough to exercise the cache path.
const iso = (t: number) => new Date(t).toISOString();
const url = (start: number, end: number, skip = false) =>
  `history/period/${iso(start)}?filter_entity_id=sensor.t&end_time=${iso(end)}${skip ? '&skip_initial_state' : ''}&significant_changes_only=0`;

function setup(entities: Record<string, FakeEntity>, cache: boolean, conf: Partial<ChartCardSeriesConfig> = {}) {
  const hass = fakeHass(entities);
  const entry = new GraphEntry(0, 2 * H, cache, seriesConfig({ entity: 'sensor.t', ...conf }), undefined);
  entry.hass = hass;
  const update = (start: number, end: number) => entry._updateHistory(new Date(start), new Date(end));
  const paths = () => hass.__calls.map((c: any) => c.path);
  return { hass, entry, update, paths };
}

// 0, 1, ..., 10 every 30 min from NOW - 5h to NOW.
const tenPoints = { 'sensor.t': { history: series(NOW - 5 * H, NOW, 30 * M, (_t, i) => i) } };

beforeEach(async () => {
  await localforage.clear();
});

describe('history requests with cache: false', () => {
  it('asks for [start - 1 ms, end] with the initial state on every call', async () => {
    const { update, paths } = setup(tenPoints, false);
    await update(NOW - 3 * H, NOW - H);
    await update(NOW - 2 * H, NOW);
    expect(paths()).toEqual([url(NOW - 3 * H - 1, NOW - H), url(NOW - 2 * H - 1, NOW)]);
  });

  it('with group_by, asks from the start of the pre-window bucket, without the 1 ms', async () => {
    const { update, paths } = setup(tenPoints, false, { group_by: { func: 'avg', duration: '1h', fill: 'last' } });
    await update(NOW - 2 * H, NOW);
    expect(paths()).toEqual([url(NOW - 3 * H, NOW)]);
  });

  it('sets the start and end getters to the window', async () => {
    const { entry, update } = setup(tenPoints, false);
    await update(NOW - 2 * H, NOW);
    expect([entry.start.getTime(), entry.end.getTime()]).toEqual([NOW - 2 * H, NOW]);
  });

  it('returns false for a call made while another is still running, and makes one request', async () => {
    const { update, paths } = setup(tenPoints, false);
    expect(await Promise.all([update(NOW - 2 * H, NOW), update(NOW - 2 * H, NOW)])).toEqual([true, false]);
    expect(paths()).toHaveLength(1);
  });

  it('returns false before hass is set', async () => {
    const entry = new GraphEntry(0, 2 * H, false, seriesConfig({ entity: 'sensor.t' }), undefined);
    expect(await entry._updateHistory(new Date(NOW - 2 * H), new Date(NOW))).toBe(false);
  });
});

describe('history requests with cache: true', () => {
  it('first call is the same as without cache and stores the points under <entity>_<md5>-raw', async () => {
    const { update, paths, entry } = setup(tenPoints, true);
    await update(NOW - 2 * H, NOW - H);
    expect(paths()).toEqual([url(NOW - 2 * H - 1, NOW - H)]);
    const keys = await localforage.keys();
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^sensor\.t_[0-9a-f]{32}-raw$/);
    const stored: any = await localforage.getItem(keys[0]);
    expect(stored.span).toBe(2 * H);
    expect(stored.data).toEqual(entry.history);
  });

  it('later calls ask only for data after the last cached point, skipping the initial state', async () => {
    const { update, paths, entry } = setup(tenPoints, true);
    await update(NOW - 2 * H, NOW - H);
    await update(NOW - 90 * M, NOW);
    expect(paths()[1]).toBe(url(NOW - H + 1, NOW, true));
    // QUIRK: cached points from before the new window (including the initial state stamped at the first
    // window's start - 1 ms) stay in the history, because fewer than 5 of them precede the new window.
    expect(entry.history).toEqual([
      [NOW - 2 * H - 1, 5],
      [NOW - 2 * H, 6],
      [NOW - 90 * M, 7],
      [NOW - H, 8],
      [NOW - 30 * M, 9],
      [NOW, 10],
    ]);
  });

  it('keeps at most 4 cached points from before the new window', async () => {
    const { update, entry } = setup(tenPoints, true);
    await update(NOW - 5 * H, NOW - 30 * M);
    await update(NOW - 90 * M, NOW);
    // Points 0..9 were cached. The first cached point strictly after the window start is 8 (at NOW - 1h), so the
    // 4 points before it (4..7, including 7 exactly at the window start) are kept and 0..3 are dropped.
    expect(entry.history.map((p) => p[1])).toEqual([4, 5, 6, 7, 8, 9, 10]);
  });

  it('drops the cache and asks with the initial state when no cached point is inside the new window', async () => {
    const { update, paths, entry } = setup(tenPoints, true);
    await update(NOW - 5 * H, NOW - 4 * H);
    await update(NOW - H, NOW);
    expect(paths()[1]).toBe(url(NOW - H - 1, NOW));
    expect(entry.history.map((p) => p[1])).toEqual([7, 8, 9, 10]);
  });

  it('with an attribute, asks with the initial state and drops the first returned row', async () => {
    const attrs: Record<string, FakeEntity> = {
      'sensor.t': { history: Array.from({ length: 5 }, (_, i) => [NOW - 2 * H + i * 30 * M, 'x', { v: i }]) },
    };
    const { update, paths, entry } = setup(attrs, true, { attribute: 'v' });
    await update(NOW - 2 * H, NOW - H);
    await update(NOW - 2 * H, NOW);
    expect(paths()[1]).toBe(url(NOW - H + 1, NOW));
    expect(entry.history).toEqual([
      [NOW - 2 * H, 0],
      [NOW - 90 * M, 1],
      [NOW - H, 2],
      [NOW - 30 * M, 3],
      [NOW, 4],
    ]);
  });

  it('with a transform, also asks with the initial state', async () => {
    const { update, paths } = setup(tenPoints, true, { transform: 'return x;' });
    await update(NOW - 2 * H, NOW - H);
    await update(NOW - 2 * H, NOW);
    expect(paths()[1]).toBe(url(NOW - H + 1, NOW));
  });

  it('uses the cached points when HA has nothing new', async () => {
    const { update, entry } = setup(tenPoints, true);
    await update(NOW - H, NOW);
    await update(NOW - H, NOW);
    // 7 is the initial state, stamped NOW - 1h - 1 ms.
    expect(entry.history.map((p) => p[1])).toEqual([7, 8, 9, 10]);
  });

  it('is shared between entries with the same span and config', async () => {
    await setup(tenPoints, true).update(NOW - H, NOW);
    const second = setup(tenPoints, true);
    await second.update(NOW - H, NOW);
    expect(second.paths()).toEqual([url(NOW + 1, NOW, true)]);
  });
});
