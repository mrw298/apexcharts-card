// ApexCharts options (as merged by EChart) → one ECharts option. Each feature area lives in its own module.
import type { EChart } from './chart';
import { timeseriesOption } from './timeseries';
import { polarOption } from './polar';
import { applyLegend, applyTooltip, applyDataLabels } from './legend';
import { applyAnnotations } from './annotations';
import { applyBrush } from './brush';
import { isPolar } from './util';

/* eslint-disable @typescript-eslint/no-explicit-any */

export function toECharts(a: EChart): any {
  const option = isPolar(a.w.config.chart?.type) ? polarOption(a) : timeseriesOption(a);
  applyLegend(a, option);
  applyTooltip(a, option);
  applyDataLabels(a, option);
  applyAnnotations(a, option);
  applyBrush(a, option);
  return option;
}
