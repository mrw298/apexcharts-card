// Time-series charts: line / area / column / scatter series, x (time) axis, y axes, grid.
import type { EChart } from './chart';
import { perSeries, num, opts } from './util';
import { apexDefaultY, apexToEChartsTimeTemplate } from './format';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** ApexCharts curve → ECharts line options. */
export function curveOptions(curve: string | undefined): any {
  switch (curve) {
    case 'straight':
    case 'linestep':
      return curve === 'linestep' ? { step: 'end' } : { smooth: false };
    case 'stepline':
      return { step: 'end' };
    case 'monotoneCubic':
      return { smooth: true, smoothMonotone: 'x' };
    case 'smooth':
    default:
      return { smooth: true };
  }
}

/** ApexCharts stroke.dashArray (one number) → ECharts lineStyle.type. */
export const dashType = (dash: any): any => (typeof dash === 'number' && dash > 0 ? [dash, dash] : 'solid');

/** Series colour: a fixed colour, or ApexCharts' colour function evaluated per point. */
export function seriesColor(a: EChart, i: number): any {
  const colors: any[] = a.w.config.colors || [];
  const c = colors.length ? colors[i % colors.length] : undefined;
  if (typeof c === 'function') {
    return (p: any) =>
      a.color(c({ value: Array.isArray(p.value) ? p.value[1] : p.value, seriesIndex: i, dataPointIndex: p.dataIndex, w: a.w }));
  }
  return c === undefined ? undefined : a.color(c);
}

/** The y axes ApexCharts would draw: one per entry of `yaxis` (an object means one shared axis). */
export const yAxesOf = (cfg: any): any[] => (Array.isArray(cfg.yaxis) ? cfg.yaxis : [cfg.yaxis || {}]);

export function timeseriesOption(a: EChart): any {
  const cfg = a.w.config;
  const g = a.w.globals;
  const chartType = cfg.chart?.type || 'line';
  const yaxes = yAxesOf(cfg);
  const yIndexOf = (i: number) => (yaxes.length > 1 ? Math.min(i, yaxes.length - 1) : 0);
  const fg = a.color(cfg.chart?.foreColor || 'var(--primary-text-color)');
  const fmt = cfg.xaxis?.labels?.datetimeFormatter || {};

  const series = (cfg.series || []).map((s: any, i: number) => {
    const t = s.type || (chartType === 'scatter' ? 'scatter' : 'line');
    const color = seriesColor(a, i);
    const width = num(perSeries(cfg.stroke?.width, i));
    const opacity = num(perSeries(cfg.fill?.opacity, i));
    const common = {
      id: `s${i}`,
      name: g.seriesNames[i],
      data: (s.data || []).map((p: any) => (Array.isArray(p) ? [p[0], p[1]] : [p.x, p.y])),
      yAxisIndex: yIndexOf(i),
    };
    if (t === 'column' || t === 'bar') {
      return {
        ...common,
        type: 'bar',
        stack: cfg.chart?.stacked ? s.group ?? 'stacked' : undefined,
        itemStyle: { color, opacity },
      };
    }
    if (t === 'scatter') {
      return { ...common, type: 'scatter', symbolSize: 6, itemStyle: { color, opacity } };
    }
    return {
      ...common,
      type: 'line',
      showSymbol: false,
      connectNulls: false,
      stack: cfg.chart?.stacked ? 'stacked' : undefined,
      ...curveOptions(perSeries(cfg.stroke?.curve, i)),
      lineStyle: { width: width ?? 5, type: dashType(perSeries(cfg.stroke?.dashArray, i)), color },
      itemStyle: { color },
      areaStyle: t === 'area' ? { opacity: opacity ?? 1, color } : undefined,
    };
  });

  return {
    animation: false,
    textStyle: { color: fg },
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    xAxis: {
      type: 'time',
      min: num(cfg.xaxis?.min),
      max: num(cfg.xaxis?.max),
      show: cfg.xaxis?.labels?.show !== false || cfg.xaxis?.axisBorder?.show !== false,
      axisLabel: {
        show: cfg.xaxis?.labels?.show !== false,
        color: fg,
        hideOverlap: true,
        formatter: {
          year: apexToEChartsTimeTemplate(fmt.year || 'yyyy'),
          month: apexToEChartsTimeTemplate(fmt.month || "MMM 'yy"),
          day: apexToEChartsTimeTemplate(fmt.day || 'dd MMM'),
          hour: apexToEChartsTimeTemplate(fmt.hour || 'HH:mm'),
          minute: apexToEChartsTimeTemplate(fmt.minute || 'HH:mm:ss'),
          second: apexToEChartsTimeTemplate(fmt.minute || 'HH:mm:ss'),
        },
      },
      axisTick: { show: cfg.xaxis?.axisTicks?.show !== false },
      axisLine: { show: cfg.xaxis?.axisBorder?.show !== false },
      splitLine: { show: false },
    },
    yAxis: yaxes.map((y: any, k: number) => ({
      type: 'value',
      show: y.show !== false && cfg.yaxis?.show !== false,
      position: y.opposite ? 'right' : 'left',
      scale: true,
      min: typeof y.min === 'function' ? (e: any) => y.min(e.min) : num(y.min),
      max: typeof y.max === 'function' ? (e: any) => y.max(e.max) : num(y.max),
      axisLabel: {
        color: fg,
        formatter: (v: number) =>
          typeof y.labels?.formatter === 'function'
            ? String(y.labels.formatter(v, opts(a, k)))
            : apexDefaultY(v, y.decimalsInFloat, g.yValueDecimal),
      },
      splitLine: { show: cfg.grid?.show !== false && k === 0, lineStyle: { type: 'dashed', opacity: 0.4 } },
    })),
    series,
  };
}
