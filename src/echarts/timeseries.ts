// Time-series charts: line / area / column / scatter series, x (time) axis, y axes, grid.
import type { EChart } from './chart';
import { perSeries, num, opts, seriesKey } from './util';
import { echarts } from './lib';
import { apexDate, apexDefaultY } from './format';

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

/** `c` with its alpha multiplied by `opacity`, as an SVG stop-color plus stop-opacity would paint it. */
function withOpacity(a: EChart, c: string, opacity = 1): string {
  const rgba = echarts.color.parse(a.color(c));
  return rgba ? echarts.color.stringify([rgba[0], rgba[1], rgba[2], rgba[3] * opacity], 'rgba') : c;
}

/** ApexCharts gradient.type → ECharts LinearGradient direction (fractions of the series' bounding box). */
const GRADIENT_DIRECTION: Record<string, number[]> = {
  vertical: [0, 0, 0, 1],
  horizontal: [0, 1, 1, 1],
  diagonal: [0, 0, 1, 1],
  diagonal2: [1, 0, 0, 1],
};

/**
 * Series i's fill when ApexCharts' fill.type is 'gradient': the card's colour-threshold stops when it sent some
 * (fill.gradient.colorStops), else ApexCharts' default gradient (shade 'dark', intensity 0.5, inverseColors,
 * stops 0/50/100) from the series colour.
 */
export function gradientFill(a: EChart, i: number, color: any): any {
  const cfg = a.w.config;
  if (perSeries(cfg.fill?.type, i) !== 'gradient') return undefined;
  const g = cfg.fill?.gradient || {};
  const all: any[] = g.colorStops || [];
  let stops: any[];
  if (all.length) {
    stops = (Array.isArray(all[i]) ? all[i] : all).map((st: any) => ({
      offset: st.offset / 100,
      color: withOpacity(a, st.color, st.opacity),
    }));
  } else {
    const rgba = typeof color === 'string' && echarts.color.parse(color);
    if (!rgba) return undefined;
    // ApexCharts shadeColor(-0.5): each channel halved towards black.
    const dark = echarts.color.stringify([...rgba.slice(0, 3).map((v) => v - Math.round(v / 2)), rgba[3]], 'rgba');
    stops = [
      { offset: 0, color: dark },
      { offset: 0.5, color },
      { offset: 1, color },
    ];
  }
  const [x, y, x2, y2] = GRADIENT_DIRECTION[g.type || 'horizontal'] || GRADIENT_DIRECTION.horizontal;
  return { type: 'linear', x, y, x2, y2, colorStops: stops, global: false };
}

/** The y axes ApexCharts would draw: one per entry of `yaxis` (an object means one shared axis). */
export const yAxesOf = (cfg: any): any[] => (Array.isArray(cfg.yaxis) ? cfg.yaxis : [cfg.yaxis || {}]);

/** ApexCharts' default xaxis.labels.datetimeFormatter. */
const APEX_TIME_FORMATS: Record<string, string> = {
  year: 'yyyy',
  month: "MMM 'yy",
  day: 'dd MMM',
  hour: 'HH:mm',
  minute: 'HH:mm:ss',
  second: 'HH:mm:ss',
};

/** The coarsest unit a tick falls exactly on, as both libraries decide which label format to use. */
function tickUnit(t: number, utc: boolean): string {
  const d = new Date(t);
  const [mo, day, h, m, s, ms] = utc
    ? [d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()]
    : [d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()];
  if (ms || s) return 'second';
  if (m) return 'minute';
  if (h) return 'hour';
  if (day !== 1) return 'day';
  return mo ? 'month' : 'year';
}

/**
 * ApexCharts fits each y axis to the points inside the x window (it matters when the brush zooms in); ECharts
 * scales to all the data. The y range of what the window shows, counting segments that cross its edges,
 * rounded out to a tidy step. Undefined when there is nothing to fit or the chart is stacked.
 */
function windowRange(series: any[], xMin: number, xMax: number): [number, number] | undefined {
  let lo = Infinity;
  let hi = -Infinity;
  const take = (p: any) => {
    const y = p?.[1];
    if (typeof y === 'number' && Number.isFinite(y)) [lo, hi] = [Math.min(lo, y), Math.max(hi, y)];
  };
  series.forEach((s) => {
    const d: any[] = s.data || [];
    d.forEach((p, i) => {
      if (p[0] >= xMin && p[0] <= xMax) take(p);
      else if (p[0] < xMin && d[i + 1]?.[0] >= xMin) take(p);
      else if (p[0] > xMax && d[i - 1]?.[0] <= xMax) take(p);
    });
  });
  if (lo === Infinity) return undefined;
  if (lo === hi) [lo, hi] = [lo - 1, hi + 1];
  const raw = (hi - lo) / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= raw) as number;
  return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step];
}

/** An ApexCharts axis title → ECharts axis name options (ApexCharts' defaults: bold, 11 px y, 12 px x). */
function axisTitle(a: EChart, title: any, fg: string, fontSize: number, rotate?: number): any {
  if (!title?.text) return {};
  const st = title.style || {};
  return {
    name: String(title.text),
    nameLocation: 'middle',
    nameRotate: rotate,
    nameMoveOverlap: true,
    nameTextStyle: {
      color: a.color(st.color ?? fg),
      fontSize: parseFloat(st.fontSize) || fontSize,
      fontWeight: st.fontWeight ?? 900,
      fontFamily: st.fontFamily,
    },
  };
}

/**
 * ApexCharts' yaxis stepSize / tickAmount → ECharts tick options. With a fixed min and max, ApexCharts keeps
 * stepSize only when it divides the range, else splits it into tickAmount equal steps; ticks start at min.
 */
function yTicks(y: any): any {
  const min = num(y.min);
  const max = num(y.max);
  const step = num(y.stepSize);
  const amount = num(y.tickAmount);
  if (min === undefined || max === undefined || max <= min) {
    return { interval: step, splitNumber: amount };
  }
  const range = max - min;
  const fits = step !== undefined && Math.abs(range / step - Math.round(range / step)) < 1e-9;
  // ponytail: ApexCharts' gcd fallback for a stepSize that conflicts with tickAmount is not ported.
  const interval = fits ? step : amount ? range / amount : undefined;
  if (interval === undefined) return {};
  const values = Array.from({ length: Math.round(range / interval) + 1 }, (_, k) => min + k * interval);
  return { interval, axisTick: { customValues: values }, axisLabel: { customValues: values } };
}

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
    const gradient = gradientFill(a, i, color);
    const common = {
      id: `s${i}`,
      name: seriesKey(g.seriesNames, i),
      data: (s.data || []).map((p: any) => (Array.isArray(p) ? [p[0], p[1]] : [p.x, p.y])),
      yAxisIndex: yIndexOf(i),
    };
    if (t === 'column' || t === 'bar') {
      return {
        ...common,
        type: 'bar',
        stack: cfg.chart?.stacked ? s.group ?? 'stacked' : undefined,
        itemStyle: { color: gradient ?? color, opacity },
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
      // As ApexCharts: a line's gradient colours its stroke; an area's colours the fill under a solid stroke.
      lineStyle: {
        width: width ?? 5,
        type: dashType(perSeries(cfg.stroke?.dashArray, i)),
        color: (t !== 'area' && gradient) || color,
      },
      itemStyle: { color },
      // A gradient carries its own opacity (ApexCharts draws it with fill-opacity 1).
      areaStyle: t === 'area' ? { opacity: gradient ? 1 : (opacity ?? 1), color: gradient ?? color } : undefined,
    };
  });

  const xMin = num(cfg.xaxis?.min);
  const xMax = num(cfg.xaxis?.max);
  /** Axis k's window range as a function, so the option still reads as "auto" (ECharts calls it). */
  const fitted = (k: number, end: 0 | 1) => {
    if (cfg.chart?.stacked || xMin === undefined || xMax === undefined) return undefined;
    const onAxis = series.filter((s: any, i: number) => s.yAxisIndex === k && !g.collapsedSeriesIndices.includes(i));
    const r = windowRange(onAxis, xMin, xMax);
    return r ? () => r[end] : undefined;
  };
  // As ApexCharts with no data at all: a 0 to 6 y scale (its default tick count at card sizes) under noData.text.
  const empty = series.every((s: any) => !s.data.length);
  return {
    animation: false,
    textStyle: { color: fg },
    // The grid's box holds the axis labels and titles too.
    grid: { left: 16, right: 16, top: 16, bottom: 8, outerBoundsMode: 'same', outerBoundsContain: 'all' },
    graphic:
      empty && cfg.noData?.text
        ? [{ type: 'text', left: 'center', top: 'middle', style: { text: cfg.noData.text, fontSize: 14, fill: fg } }]
        : [],
    xAxis: {
      type: 'time',
      min: num(cfg.xaxis?.min),
      max: num(cfg.xaxis?.max),
      show: cfg.xaxis?.labels?.show !== false || cfg.xaxis?.axisBorder?.show !== false,
      ...axisTitle(a, cfg.xaxis?.title, fg, 12),
      // About one label per 110 px, as ApexCharts spaces them; ECharts then picks round intervals.
      splitNumber: Math.max(2, Math.floor(a.el.getBoundingClientRect().width / 110)),
      axisLabel: {
        show: cfg.xaxis?.labels?.show !== false,
        color: fg,
        hideOverlap: true,
        // As ApexCharts: xaxis.labels.format if set, else the datetimeFormatter of the tick's own unit,
        // with month and day names from the chart locale.
        formatter: (t: number) => {
          const utc = cfg.xaxis?.labels?.datetimeUTC !== false;
          const f = cfg.xaxis?.labels?.format ?? fmt[tickUnit(t, utc)] ?? APEX_TIME_FORMATS[tickUnit(t, utc)];
          return apexDate(t, f, cfg.chart?.defaultLocale || 'en', utc);
        },
      },
      axisTick: { show: cfg.xaxis?.axisTicks?.show !== false },
      axisLine: { show: cfg.xaxis?.axisBorder?.show !== false },
      splitLine: { show: false },
    },
    yAxis: yaxes.map((y: any, k: number) => {
      const ticks = yTicks(y);
      return {
      type: 'value',
      show: y.show !== false && cfg.yaxis?.show !== false,
      position: y.opposite ? 'right' : 'left',
      scale: true,
      min: typeof y.min === 'function' ? (e: any) => y.min(e.min) : num(y.min) ?? fitted(k, 0) ?? (empty ? 0 : undefined),
      max: typeof y.max === 'function' ? (e: any) => y.max(e.max) : num(y.max) ?? fitted(k, 1) ?? (empty ? 6 : undefined),
      ...axisTitle(a, y.title, fg, 11, y.opposite ? -90 : 90),
      interval: ticks.interval,
      splitNumber: ticks.splitNumber,
      axisTick: ticks.axisTick,
      axisLabel: {
        ...ticks.axisLabel,
        color: fg,
        formatter: (v: number) =>
          typeof y.labels?.formatter === 'function'
            ? String(y.labels.formatter(v, opts(a, k)))
            : apexDefaultY(v, y.decimalsInFloat, g.yValueDecimal),
      },
      splitLine: { show: cfg.grid?.show !== false && k === 0, lineStyle: { type: 'dashed', opacity: 0.4 } },
      };
    }),
    series,
  };
}
