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
