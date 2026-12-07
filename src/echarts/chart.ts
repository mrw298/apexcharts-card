// An ApexCharts-shaped chart drawn by Apache ECharts.
//
// The card (and users, through `apex_config`) still describe the chart with ApexCharts options. This class keeps
// those options merged exactly as ApexCharts' updateOptions() did, derives the handful of ApexCharts "globals" that
// formatters read (`opts.w.globals.*`), and hands both to translate.ts, which builds the ECharts option.
import { echarts, ECharts } from './lib';
import { toECharts } from './translate';
import { isPolar, seriesKey } from './util';
import { formatTooltipX, formatTooltipY } from './legend';
import { linkBrush, onBrush, registerChart } from './brush';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface Globals {
  /** Time-series: y values per series. pie/donut/radialBar: one number per slice. */
  series: any[];
  seriesNames: string[];
  collapsedSeriesIndices: number[];
  /** Per data point index, the sum of every series' y. */
  stackedSeriesTotals: number[];
  minX?: number;
  maxX?: number;
  /** Most decimals seen in any y value (drives ApexCharts' default y label formatter). */
  yValueDecimal: number;
}

const isObj = (v: any) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** ApexCharts' merge (Utils.extend): plain objects merge deeply, arrays and everything else replace. */
export function extend(target: any, source: any): any {
  const out = isObj(target) ? { ...target } : {};
  Object.keys(source || {}).forEach((k) => {
    out[k] = isObj(source[k]) && isObj(out[k]) ? extend(out[k], source[k]) : source[k];
  });
  return out;
}

/** ApexCharts' Utils.parseNumber: parseFloat, so -0 becomes 0 (null stays null). */
const apexNumber = (v: any) => (v === null || v === undefined ? v : parseFloat(v));

const decimals = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || Number.isInteger(v)) return 0;
  const s = String(v);
  return s.includes('e-') ? Number(s.split('e-')[1]) : (s.split('.')[1] || '').length;
};

export class EChart {
  public w: { config: any; globals: Globals };

  public chart?: ECharts;

  /** Series hidden through the legend or hideSeries(), by name (as ApexCharts does). */
  public hidden = new Set<string>();

  private _ro?: ResizeObserver;

  private _height = 0;

  constructor(public el: HTMLElement, config: any) {
    this.w = { config, globals: this._globals(config) };
  }

  async render(): Promise<void> {
    this.chart = echarts.init(this.el, undefined, { renderer: 'svg' });
    this.chart.on('legendselectchanged', (e: any) => {
      Object.entries(e.selected as Record<string, boolean>).forEach(([name, on]) =>
        on ? this.hidden.delete(name) : this.hidden.add(name),
      );
      // Redraw, as ApexCharts does, so the legend formatter sees the collapsed series' emptied values.
      this._draw();
    });
    this.chart.on('brush', (e: any) => onBrush(this, e));
    this.chart.on('brushEnd', (e: any) => onBrush(this, e));
    registerChart(this, true);
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(this.el);
    // As ApexCharts: a '%' height follows the parent, so watch it too.
    if (this.el.parentElement) this._ro.observe(this.el.parentElement);
    this._draw();
  }

  async updateOptions(options: any, _redraw?: boolean, _animate?: boolean): Promise<void> {
    const series = options.series ? this._extendSeries(options.series) : undefined;
    this.w.config = extend(this.w.config, options);
    if (series) this.w.config.series = series;
    this._draw();
  }

  async updateSeries(series: any[], _animate?: boolean): Promise<void> {
    this.w.config = { ...this.w.config, series: this._extendSeries(series) };
    this._draw();
  }

  /** As ApexCharts' _extendSeries: new series objects keep the name, type, group... of the one they replace. */
  private _extendSeries(series: any[]): any[] {
    const old = this.w.config.series || [];
    return series.map((s, i) => (isObj(s) && isObj(old[i]) ? { ...old[i], ...s } : s));
  }

  hideSeries(name: string): void {
    this.hidden.add(name);
    this._draw();
  }

  showSeries(name: string): void {
    this.hidden.delete(name);
    this._draw();
  }

  toggleSeries(name: string): void {
    if (this.hidden.has(name)) this.showSeries(name);
    else this.hideSeries(name);
  }

  destroy(): void {
    registerChart(this, false);
    this._ro?.disconnect();
    this.chart?.dispose();
    this.chart = undefined;
  }

  /** The tooltip's x header and one series' value, exactly as the drawn tooltip shows them. */
  formatTooltipX(x: number, seriesIndex = 0): string {
    return formatTooltipX(this, x, seriesIndex);
  }

  formatTooltipY(seriesIndex: number, y: any): string {
    return formatTooltipY(this, seriesIndex, y);
  }

  /** Resolve a colour the card passed (hex, rgb(), CSS var) to one ECharts can paint. */
  color(c: string): string {
    if (typeof c !== 'string' || !c.startsWith('var(')) return c;
    const name = c.slice(4, -1).split(',')[0].trim();
    const fallback = c.slice(4, -1).split(',').slice(1).join(',').trim();
    return getComputedStyle(this.el).getPropertyValue(name).trim() || fallback || c;
  }

  get isTimeseries(): boolean {
    return !isPolar(this.w.config.chart?.type);
  }

  private _globals(cfg: any): Globals {
    const ts = !isPolar(cfg.chart?.type);
    const raw: any[] = cfg.series || [];
    const ys: any[] = ts
      ? raw.map((s) => (s?.data || []).map((p: any) => apexNumber(Array.isArray(p) ? p[1] : p?.y ?? p)))
      : raw.map((v) => v);
    const xs: number[] = ts
      ? raw.flatMap((s) => (s?.data || []).map((p: any) => (Array.isArray(p) ? p[0] : p?.x))).filter((x) => typeof x === 'number')
      : [];
    const totals: number[] = [];
    if (ts) ys.forEach((s) => s.forEach((v: any, i: number) => (totals[i] = (totals[i] || 0) + (Number(v) || 0))));
    return {
      series: ys,
      seriesNames: ts ? raw.map((s, i) => s?.name ?? `series-${i + 1}`) : [...(cfg.labels || [])],
      collapsedSeriesIndices: [],
      stackedSeriesTotals: totals,
      minX: typeof cfg.xaxis?.min === 'number' ? cfg.xaxis.min : xs.length ? Math.min(...xs) : undefined,
      maxX: typeof cfg.xaxis?.max === 'number' ? cfg.xaxis.max : xs.length ? Math.max(...xs) : undefined,
      yValueDecimal: Math.max(0, ...ys.flat().map(decimals)),
    };
  }

  private _collapsed(): number[] {
    const names = this.w.globals.seriesNames;
    return names.flatMap((n, i) => (this.hidden.has(this.isTimeseries ? seriesKey(names, i) : n) ? [i] : []));
  }

  /**
   * ApexCharts sizing: no height → width / 1.61; 'NN%' → share of the parent's height. ApexCharts only adds
   * parentHeightOffset below fixed-height charts (as a min-height on its wrapper), never to '%' heights.
   */
  private _computeHeight(): number {
    const h = this.w.config.chart?.height;
    const width = this.el.getBoundingClientRect().width;
    if (h === undefined || h === null || h === 'auto') return Math.round(width / 1.61);
    if (typeof h === 'number') return h;
    if (String(h).trim().endsWith('%')) {
      const parent = this.el.parentElement?.getBoundingClientRect().height || 0;
      return Math.max(0, Math.round((parent * parseFloat(h)) / 100));
    }
    return parseFloat(h) || Math.round(width / 1.61);
  }

  private _resize(): void {
    if (!this.chart) return;
    const h = this._computeHeight();
    if (h !== this._height) {
      this._height = h;
      this.el.style.height = `${h}px`;
    }
    this.chart.resize();
  }

  private _draw(): void {
    if (!this.chart) return;
    this.w.globals = this._globals(this.w.config);
    this.w.globals.collapsedSeriesIndices = this._collapsed();
    // LIBRARY DEFAULT: ApexCharts empties a collapsed series' values, so the card's legend shows N/A for it.
    if (this.isTimeseries) this.w.globals.collapsedSeriesIndices.forEach((i) => (this.w.globals.series[i] = []));
    this._resize();
    const option = toECharts(this);
    this.chart.setOption(option, { notMerge: true });
    this._fitLegend(option);
    linkBrush(this);
  }

  /** ECharts lays a top or bottom legend over the grid: move the grid's edge clear of the legend as drawn. */
  private _fitLegend(option: any): void {
    const pos = option.legend?.bottom === 0 ? 'bottom' : option.legend?.top === 0 ? 'top' : undefined;
    if (!pos || !option.legend.show || !option.grid) return;
    const ec = this.chart as any;
    const view = ec.getViewOfComponentModel(ec.getModel().getComponent('legend'));
    const height = view?.group.getBoundingRect().height;
    if (height > 0) this.chart?.setOption({ grid: { [pos]: (option.grid[pos] || 0) + Math.ceil(height) + 8 } });
  }
}
