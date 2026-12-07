// Legend, tooltip and data labels.
import type { EChart } from './chart';
import { isPolar, opts, perSeries } from './util';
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

export function applyLegend(a: EChart, option: any): void {
  const cfg = a.w.config;
  const names = a.w.globals.seriesNames;
  const sizes = cfg.legend?.markers?.size;
  const position = cfg.legend?.position || 'bottom';
  const fg = a.color(cfg.chart?.foreColor || 'var(--primary-text-color)');
  option.legend = {
    show: legendVisible(a),
    type: 'plain',
    data: names.map((name, i) => {
      const size = perSeries(sizes, i);
      return { name, icon: size === 0 ? 'none' : 'circle' };
    }),
    selected: Object.fromEntries(names.map((n) => [n, !a.hidden.has(n)])),
    formatter: (name: string) => rich(legendText(a, names.indexOf(name))),
    textStyle: { color: fg, rich: { b: { fontWeight: 'bold', color: fg } } },
    itemWidth: 12,
    itemHeight: 12,
    ...(position === 'top' ? { top: 0 } : position === 'left' ? { left: 0, orient: 'vertical' } : position === 'right' ? { right: 0, orient: 'vertical' } : { bottom: 0 }),
  };
  if (option.legend.show && option.grid && (position === 'top' || position === 'bottom')) {
    option.grid[position] = (option.grid[position] || 0) + 28;
  }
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
        .map((p: any) => `<div>${p.marker}${esc(p.seriesName)}: <b>${esc(formatTooltipY(a, p.seriesIndex, p.value?.[1], p.dataIndex))}</b></div>`);
      return head + rows.join('');
    },
  };
}

export function applyDataLabels(_a: EChart, _option: any): void {
  // Not yet ported.
}
