/**
 * Shared helpers for unit characterisation tests. Node-side twin of test/browser/page/fake-hass.js.
 */
import GraphEntry from '../../src/graphEntry';
import type { ChartCardSeriesConfig } from '../../src/types';

export const S = 1000;
export const M = 60 * S;
export const H = 60 * M;
export const D = 24 * H;
/** Thursday 2026-01-15 12:00:00 UTC, same as the browser fixture. */
export const NOW = Date.parse('2026-01-15T12:00:00Z');

export type Value = number | string | null;
export interface FakeEntity {
  state?: Value;
  attributes?: Record<string, unknown>;
  history?: [number, Value, Record<string, unknown>?][];
  statistics?: { start: number; end?: number; mean?: number | null; min?: number | null; max?: number | null; sum?: number | null; state?: number | null; change?: number | null }[];
}

export function series(from: number, to: number, stepMs: number, fn: (t: number, i: number) => Value): [number, Value][] {
  const out: [number, Value][] = [];
  for (let t = from, i = 0; t <= to; t += stepMs, i++) out.push([t, fn(t, i)]);
  return out;
}

/** A hass-like object with recorded calls. History semantics match HA (initial state reported at `start`). */
export function fakeHass(entities: Record<string, FakeEntity>) {
  const iso = (t: number) => new Date(t).toISOString();
  const calls: any[] = [];
  const states: Record<string, any> = {};
  for (const [id, e] of Object.entries(entities)) {
    const hist = [...(e.history || [])].sort((a, b) => a[0] - b[0]);
    const last = hist[hist.length - 1];
    states[id] = {
      entity_id: id,
      state: e.state !== undefined ? String(e.state) : last ? String(last[1]) : 'unknown',
      attributes: { friendly_name: id.split('.')[1], ...(e.attributes || {}) },
      last_changed: iso(last ? last[0] : NOW),
      last_updated: iso(last ? last[0] : NOW),
    };
  }
  return {
    states,
    language: 'en',
    locale: { language: 'en', number_format: 'language', time_format: 'language', time_zone: 'local' },
    config: { time_zone: 'UTC' },
    __calls: calls,
    async callApi(method: string, path: string) {
      calls.push({ kind: 'callApi', method, path });
      const url = new URL('http://h/' + path);
      const startStr = decodeURIComponent(url.pathname.split('/')[3] || '');
      const start = startStr ? new Date(startStr).getTime() : -Infinity;
      const end = url.searchParams.get('end_time') ? new Date(url.searchParams.get('end_time')!).getTime() : Infinity;
      const id = url.searchParams.get('filter_entity_id')!;
      const e = entities[id];
      if (!e || !e.history) return [[]];
      const hist = [...e.history].sort((a, b) => a[0] - b[0]);
      const toState = ([t, v, attrs]: [number, Value, Record<string, unknown>?]) => ({
        entity_id: id,
        state: v === null ? 'unavailable' : String(v),
        attributes: { ...(e.attributes || {}), ...(attrs || {}) },
        last_changed: iso(t),
        last_updated: iso(t),
      });
      const out: any[] = [];
      if (!url.searchParams.has('skip_initial_state')) {
        const before = hist.filter((p) => p[0] <= start).pop();
        if (before) out.push(toState([start, before[1], before[2]]));
      }
      for (const p of hist) if (p[0] > start && p[0] <= end) out.push(toState(p));
      return [out];
    },
    async callWS(msg: any) {
      calls.push({ kind: 'callWS', msg });
      const start = new Date(msg.start_time).getTime();
      const end = msg.end_time ? new Date(msg.end_time).getTime() : Infinity;
      const out: Record<string, any[]> = {};
      for (const id of msg.statistic_ids) {
        const e = entities[id];
        if (!e || !e.statistics) continue;
        out[id] = e.statistics
          .filter((s) => s.start >= start && s.start < end)
          .map((s) => ({
            statistic_id: id,
            start: iso(s.start),
            end: iso(s.end ?? s.start + H),
            last_reset: null,
            mean: s.mean ?? null,
            min: s.min ?? null,
            max: s.max ?? null,
            sum: s.sum ?? null,
            state: s.state ?? null,
            change: s.change ?? null,
          }));
      }
      return out;
    },
  } as any;
}

/**
 * Series config with the defaults setConfig() applies (see src/apexcharts-card.ts setConfig).
 * Override anything per test.
 */
export function seriesConfig(over: Partial<ChartCardSeriesConfig> & { entity: string }): ChartCardSeriesConfig {
  const { group_by, show, ...rest } = over as any;
  return {
    index: 0,
    ignore_history: false,
    fill_raw: 'null',
    group_by: { duration: '1h', func: 'raw', fill: 'last', ...(group_by || {}) },
    show: {
      in_legend: true,
      legend_value: true,
      in_header: true,
      name_in_header: true,
      null_in_header: true,
      zero_in_header: true,
      in_chart: true,
      offset_in_name: true,
      ...(show || {}),
    },
    ...rest,
  } as ChartCardSeriesConfig;
}

/** Build a GraphEntry, attach hass, fetch [start, end] and return the processed points. */
export async function fetchPoints(
  entities: Record<string, FakeEntity>,
  conf: Partial<ChartCardSeriesConfig> & { entity: string },
  opts: { start: number; end: number; graphSpan?: number; cache?: boolean },
) {
  const hass = fakeHass(entities);
  const entry = new GraphEntry(0, opts.graphSpan ?? opts.end - opts.start, opts.cache ?? false, seriesConfig(conf), undefined);
  entry.hass = hass;
  await entry._updateHistory(new Date(opts.start), new Date(opts.end));
  return { entry, hass, points: entry.history };
}
