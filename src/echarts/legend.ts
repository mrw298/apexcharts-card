// Legend, tooltip and data labels.
import type { EChart } from './chart';
import { isPolar, opts, perSeries, seriesKey } from './util';
import { apexDate, esc, plain, rich } from './format';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Legend text for series i, through the ApexCharts legend formatter when there is one. */
export function legendText(a: EChart, i: number): any {
  const f = a.w.config.legend?.formatter;
  const name = a.w.globals.seriesNames[i];
  return typeof f === 'function' ? f(name, opts(a, i)) : name;
}

/** ApexCharts only draws an axis chart's legend for several series (unless showForSingleSeries). */
export function legendVisible(a: EChart): boolean {
  const cfg = a.w.config;
  if (cfg.legend?.show === false) return false;
  return isPolar(cfg.chart?.type) || a.w.globals.seriesNames.length > 1 || !!cfg.legend?.showForSingleSeries;
}

let measure: CanvasRenderingContext2D | null = null;
/** Drawn width of `text` in the legend's font (bold, as the card bolds the value part). */
function textWidth(text: string): number {
  measure = measure || document.createElement('canvas').getContext('2d');
  if (!measure) return 0;
  measure.font = 'bold 12px sans-serif';
  return measure.measureText(text).width;
}

export function applyLegend(a: EChart, option: any): void {
  const cfg = a.w.config;
  const names = a.w.globals.seriesNames;
  const keys = a.isTimeseries ? names.map((_, i) => seriesKey(names, i)) : names;
  const sizes = cfg.legend?.markers?.size;
  // Colour thresholds: the card gives the legend markers the plain series colours.
  const fills = cfg.legend?.markers?.fillColors;
  const position = cfg.legend?.position || 'bottom';
  const fg = a.color(cfg.chart?.foreColor || 'var(--primary-text-color)');
  // As ApexCharts' HTML legend: an item too long for one line wraps (padding 5 + marker 12 + gap 5, each side).
  const room = a.el.getBoundingClientRect().width - 44;
  option.legend = {
    show: legendVisible(a),
    type: 'plain',
    data: keys.map((name, i) => {
      const size = perSeries(sizes, i);
      const fill = perSeries(fills, i);
      const long = room > 0 && textWidth(plain(legendText(a, i))) > room;
      return {
        name,
        icon: size === 0 ? 'none' : 'circle',
        ...(fill ? { itemStyle: { color: a.color(fill) } } : {}),
        ...(long ? { textStyle: { width: room, overflow: 'break' } } : {}),
      };
    }),
    selected: Object.fromEntries(keys.map((n) => [n, !a.hidden.has(n)])),
    formatter: (name: string) => rich(legendText(a, keys.indexOf(name))),
    textStyle: { color: fg, rich: { b: { fontWeight: 'bold', color: fg } } },
    itemWidth: 12,
    itemHeight: 12,
    ...(position === 'top' ? { top: 0 } : position === 'left' ? { left: 0, orient: 'vertical' } : position === 'right' ? { right: 0, orient: 'vertical' } : { bottom: 0 }),
  };
  // The grid makes room for a top or bottom legend once it is drawn and its height known (EChart.fitLegend).
}

/** The tooltip's x header, as ApexCharts would show it. */
export function formatTooltipX(a: EChart, x: number, seriesIndex = 0, dataPointIndex = 0): string {
  const t = a.w.config.tooltip?.x || {};
  if (typeof t.formatter === 'function') return plain(t.formatter(x, opts(a, seriesIndex, dataPointIndex)));
  return apexDate(x, t.format || 'dd MMM', a.w.config.chart?.defaultLocale || 'en', a.w.config.xaxis?.labels?.datetimeUTC !== false);
}

/** One tooltip value, as ApexCharts would show it. */
export function formatTooltipY(a: EChart, seriesIndex: number, y: any, dataPointIndex = 0): string {
  const f = perSeries(a.w.config.tooltip?.y, seriesIndex)?.formatter;
  return plain(typeof f === 'function' ? f(y, opts(a, seriesIndex, dataPointIndex)) : y);
}

export function applyTooltip(a: EChart, option: any): void {
  const cfg = a.w.config;
  if (cfg.tooltip?.enabled === false) {
    option.tooltip = { show: false };
    return;
  }
  // radialBar has no ApexCharts tooltip; polar.ts pins the hovered bar's name and value to the centre instead.
  if (cfg.chart?.type === 'radialBar') return;
  const polar = isPolar(cfg.chart?.type);
  option.tooltip = {
    trigger: polar ? 'item' : 'axis',
    confine: true,
    formatter: (params: any) => {
      const list = Array.isArray(params) ? params : [params];
      if (polar) {
        const p = list[0];
        return `${p.marker}${esc(p.name)}: <b>${esc(formatTooltipY(a, p.dataIndex, p.value))}</b>`;
      }
      const x = list[0]?.value?.[0];
      const head = x === undefined ? '' : `<div>${esc(formatTooltipX(a, x, list[0].seriesIndex, list[0].dataIndex))}</div>`;
      const rows = list
        .filter((p: any) => !String(p.seriesId).startsWith('__'))
        .map((p: any) => `<div>${p.marker}${esc(a.w.globals.seriesNames[p.seriesIndex])}: <b>${esc(formatTooltipY(a, p.seriesIndex, p.value?.[1], p.dataIndex))}</b></div>`);
      return head + rows.join('');
    },
  };
}

/** Time-series data labels (pie/donut/radialBar labels are drawn by polar.ts). */
export function applyDataLabels(a: EChart, option: any): void {
  const dl = a.w.config.dataLabels || {};
  if (!a.isTimeseries || !dl.enabled) return;
  const on: number[] | undefined = dl.enabledOnSeries;
  option.series.forEach((s: any, i: number) => {
    if (Array.isArray(on) && !on.includes(i)) return;
    const formatter = (p: any) => {
      // The value ApexCharts' formatter gets is its parsed series value, not the raw data.
      const y = a.w.globals.series[i]?.[p.dataIndex];
      if (y === null || y === undefined) return '';
      const t = typeof dl.formatter === 'function' ? dl.formatter(y, opts(a, i, p.dataIndex)) : y;
      return t === null || t === undefined ? '' : plain(t);
    };
    const bg = s.itemStyle?.color;
    // ApexCharts' look: white text inside columns; elsewhere white text on a box of the series colour.
    const box = { backgroundColor: bg, borderColor: '#fff', borderWidth: 1, borderRadius: 2, padding: [2, 4] };
    s.label = { show: true, formatter, fontSize: 12, fontWeight: 600, color: '#fff' };
    if (s.type !== 'bar') Object.assign(s.label, typeof bg === 'string' ? box : { color: 'inherit' });
    // ECharts draws line labels on the point symbols, so keep them but at size 0 (ApexCharts markers.size 0).
    if (s.type === 'line') Object.assign(s, { showSymbol: true, symbolSize: 0 });
  });
}
