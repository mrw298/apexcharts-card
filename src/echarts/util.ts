// Small helpers shared by the translator modules.
import type { EChart } from './chart';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const POLAR_TYPES = ['pie', 'donut', 'radialBar'];
export const isPolar = (type: string | undefined): boolean => POLAR_TYPES.includes(type as string);

/** `v` itself, or its i-th entry when ApexCharts allowed a per-series array. */
export const perSeries = (v: any, i: number): any => (Array.isArray(v) ? v[i] : v);

export const num = (v: any): number | undefined => (typeof v === 'number' && !Number.isNaN(v) ? v : undefined);

/** The context ApexCharts passes to formatters as their second argument. */
export const opts = (a: EChart, seriesIndex: number, dataPointIndex = 0): any => ({
  seriesIndex,
  dataPointIndex,
  w: a.w,
  config: a.w.config,
  globals: a.w.globals,
});

/**
 * The ECharts name of time-series series i. ECharts keys legend items (and their on/off state) by name and draws
 * one item per name, whereas ApexCharts draws one per series, so a repeated name gets zero-width-space suffixes.
 */
export const seriesKey = (names: string[], i: number): string =>
  names[i] + '\u200b'.repeat(names.slice(0, i).filter((n) => n === names[i]).length);
