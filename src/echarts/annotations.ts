// ApexCharts annotations (xaxis lines, yaxis lines, points) → ECharts markLine / markPoint.
//
// They live on hidden helper series (ids starting with `__`, no data) so they can sit on any y axis. A point
// that belongs to a series (seriesIndex) goes on a helper named like that series, so the legend hides it with
// the series, as ApexCharts does for collapsed series.
import type { EChart } from './chart';
import { dashType } from './timeseries';
import { isPolar } from './util';

/* eslint-disable @typescript-eslint/no-explicit-any */

const px = (v: any): number | undefined => (v === undefined || v === null ? undefined : parseFloat(v) || 0);

/** An ApexCharts annotation label → ECharts label, with ApexCharts' defaults (white box, grey text). */
function label(a: EChart, l: any, position: string): any {
  if (!l || l.text === undefined || l.text === null) return { show: false };
  const s = l.style || {};
  return {
    show: true,
    position,
    formatter: String(l.text),
    color: a.color(s.color ?? '#777'),
    backgroundColor: a.color(s.background ?? '#fff'),
    borderColor: a.color(l.borderColor ?? '#c2c2c2'),
    borderWidth: l.borderWidth ?? 1,
    borderRadius: l.borderRadius ?? 2,
    padding: [2, 5],
    fontSize: px(s.fontSize) ?? 11,
    fontWeight: s.fontWeight,
    fontFamily: s.fontFamily,
    offset: [l.offsetX ?? 0, l.offsetY ?? 0],
  };
}

const ALIGN: Record<string, string> = { start: 'left', middle: 'center', end: 'right' };
const Y_POSITION: Record<string, string> = { left: 'insideStartTop', center: 'insideMiddleTop', right: 'insideEndTop' };

/**
 * A y line's label as ApexCharts places it: its textAnchor (default 'end') at the plot's left, centre or right
 * (default) edge, shifted by offsetX, and 3 px above the line plus offsetY (the label's offset).
 */
function yLabel(a: EChart, l: any): any {
  const base = label(a, l, Y_POSITION[l?.position] || 'insideEndTop');
  return base.show ? { ...base, align: ALIGN[l.textAnchor] || 'right', distance: [0, 3] } : base;
}

const line = (a: EChart, an: any) => ({
  lineStyle: {
    color: an.borderColor === undefined ? undefined : a.color(an.borderColor),
    width: an.borderWidth ?? 1,
    type: dashType(an.strokeDashArray ?? 1),
  },
  label: an.x === undefined ? yLabel(a, an.label) : label(a, an.label, 'insideEndBottom'),
});

export function applyAnnotations(a: EChart, option: any): void {
  const cfg = a.w.config;
  const ann = cfg.annotations || {};
  if (isPolar(cfg.chart?.type) || !option.series) return;
  const lastAxis = Math.max(0, (option.yAxis?.length || 1) - 1);
  const axis = (k: any) => Math.min(Math.max(0, Number(k) || 0), lastAxis);
  const helpers = new Map<string, any>();
  const helper = (k: number, seriesIndex?: number) => {
    const key = `${k}_${seriesIndex ?? ''}`;
    if (!helpers.has(key)) {
      helpers.set(key, {
        id: `__ann${key}`,
        name: seriesIndex === undefined ? undefined : a.w.globals.seriesNames[seriesIndex],
        type: 'line',
        data: [],
        yAxisIndex: k,
        markLine: { silent: true, symbol: 'none', data: [] },
        markPoint: { silent: true, data: [] },
      });
    }
    return helpers.get(key);
  };

  (ann.xaxis || []).forEach((an: any) => helper(0).markLine.data.push({ xAxis: an.x, ...line(a, an) }));
  (ann.yaxis || []).forEach((an: any) =>
    helper(axis(an.yAxisIndex)).markLine.data.push({ yAxis: an.y, ...line(a, an) }),
  );
  (ann.points || []).forEach((p: any) => {
    const m = p.marker || {};
    const size = m.size ?? 4;
    helper(axis(p.yAxisIndex), p.seriesIndex).markPoint.data.push({
      coord: [p.x, p.y],
      // Read back by the test probe; ECharts ignores it.
      seriesIndex: p.seriesIndex,
      symbol: 'circle',
      symbolSize: size * 2,
      itemStyle: {
        color: a.color(m.fillColor ?? '#fff'),
        borderColor: a.color(m.strokeColor ?? '#333'),
        borderWidth: m.strokeWidth ?? 2,
      },
      label: label(a, p.label, 'top'),
    });
  });
  option.series.push(...helpers.values());
}
