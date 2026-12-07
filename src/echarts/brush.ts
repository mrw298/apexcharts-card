// ApexCharts' brush: a small chart (chart.brush.target = another chart's chart.id) whose selection window
// (chart.selection.xaxis) sets the x range of its target, initially and whenever the user drags it.
// ECharts has no such link: the brush component draws the window, and the range is copied to the target here.
import type { EChart } from './chart';
import { echarts } from './lib';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Charts by chart.id, as ApexCharts keeps them for chart.brush.target. */
const charts = new Map<string, EChart>();

export function registerChart(a: EChart, on: boolean): void {
  const id = a.w.config.chart?.id;
  if (id === undefined) return;
  if (on) charts.set(id, a);
  else if (charts.get(id) === a) charts.delete(id);
}

const selectionOf = (a: EChart) => {
  const c = a.w.config.chart;
  return c?.brush?.enabled && c.selection?.enabled !== false ? c.selection : undefined;
};

export function applyBrush(a: EChart, option: any): void {
  const sel = selectionOf(a);
  if (!sel?.xaxis) return;
  const fill = a.color(sel.fill?.color ?? '#24292e');
  option.brush = {
    xAxisIndex: 0,
    seriesIndex: [], // no in/out-of-brush recolouring of the series
    brushType: 'lineX',
    brushMode: 'single',
    removeOnClick: false,
    brushStyle: {
      color: echarts.color.modifyAlpha(fill, sel.fill?.opacity ?? 0.1),
      borderColor: a.color(sel.stroke?.color ?? fill),
      borderWidth: 1,
    },
  };
}

/** Draw the selection window and give its range to the target chart. Call after every setOption. */
export function linkBrush(a: EChart): void {
  const xa = selectionOf(a)?.xaxis;
  if (!a.chart || !xa) return;
  a.chart.dispatchAction({ type: 'takeGlobalCursor', key: 'brush', brushOption: { brushType: 'lineX', brushMode: 'single' } });
  a.chart.dispatchAction({ type: 'brush', areas: [{ brushType: 'lineX', xAxisIndex: 0, coordRange: [xa.min, xa.max] }] });
  setTargetRange(a, xa.min, xa.max);
}

/** The user moved, resized or redrew the window: keep it in the brush's config and re-range the target. */
export function onBrush(a: EChart, e: any): void {
  const range = e.areas?.[0]?.coordRange;
  if (!selectionOf(a) || !Array.isArray(range)) return;
  const [min, max] = range;
  a.w.config.chart.selection = { ...a.w.config.chart.selection, xaxis: { min, max } };
  setTargetRange(a, min, max);
}

function setTargetRange(a: EChart, min: number, max: number): void {
  const target = charts.get(a.w.config.chart.brush.target);
  const x = target?.w.config.xaxis;
  if (!target || (x?.min === min && x?.max === max)) return;
  target.updateOptions({ xaxis: { min, max } });
}
