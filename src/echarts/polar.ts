// pie / donut / radialBar, drawn as ApexCharts draws them (defaults from its Options.js, Pie.js and Radial.js).
import type { EChart } from './chart';
import { esc } from './format';
import { opts, perSeries } from './util';

/* eslint-disable @typescript-eslint/no-explicit-any */

// ApexCharts centres the plot above the bottom legend; ECharts measures radii from half the smaller side.
const CENTRE = ['50%', '45%'];

/** Fill colour of slice / bar i: the card's colour list cycles, colour functions (thresholds) get the value. */
function colorAt(a: EChart, i: number): string | undefined {
  const colors: any[] = a.w.config.colors || [];
  const c = colors.length ? colors[i % colors.length] : undefined;
  if (typeof c === 'function') return a.color(c({ value: a.w.globals.series[i], seriesIndex: i, dataPointIndex: 0, w: a.w }));
  return typeof c === 'string' ? a.color(c) : undefined;
}

export function polarOption(a: EChart): any {
  return a.w.config.chart?.type === 'radialBar' ? radialOption(a) : pieOption(a);
}

function pieOption(a: EChart): any {
  const cfg = a.w.config;
  const fmt = cfg.dataLabels?.formatter;
  const minAngle = cfg.plotOptions?.pie?.dataLabels?.minAngleToShowLabel ?? 10;
  const stroke = cfg.stroke?.colors;
  const hole = parseFloat(cfg.plotOptions?.pie?.donut?.size ?? '65%') / 100;
  return {
    animation: false,
    series: [
      {
        id: 'polar',
        type: 'pie',
        center: CENTRE,
        radius: cfg.chart?.type === 'donut' ? [`${75 * hole}%`, '75%'] : [0, '75%'],
        // ApexCharts hands the label formatter the unrounded percentage.
        percentPrecision: 10,
        label: {
          show: cfg.dataLabels?.enabled !== false,
          position: 'inside',
          color: '#fff',
          fontSize: 12,
          fontWeight: 600,
          textShadowColor: 'rgba(0, 0, 0, 0.45)',
          textShadowBlur: 1,
          textShadowOffsetX: 1,
          textShadowOffsetY: 1,
          formatter: (p: any) => {
            // ApexCharts leaves out the labels of slices narrower than minAngleToShowLabel (and of empty ones).
            if (!(p.percent * 3.6 > minAngle)) return '';
            return String((typeof fmt === 'function' ? fmt(p.percent, opts(a, p.dataIndex)) : `${p.percent}%`) ?? '');
          },
        },
        labelLine: { show: false },
        data: a.w.globals.series.map((v, i) => ({
          name: a.w.globals.seriesNames[i] ?? String(i),
          value: v,
          itemStyle: {
            color: colorAt(a, i),
            borderColor: stroke ? a.color(perSeries(stroke, i) ?? stroke[0]) : undefined,
            borderWidth: perSeries(cfg.stroke?.width, i) ?? 2,
          },
        })),
      },
    ],
  };
}

function radialOption(a: EChart): any {
  const cfg = a.w.config;
  const rb = cfg.plotOptions?.radialBar || {};
  const values: number[] = a.w.globals.series;
  const names = a.w.globals.seriesNames;
  const n = values.length;
  const fg = a.color(cfg.chart?.foreColor || 'var(--primary-text-color)');
  const labels = rb.dataLabels || {};
  const showLabels = labels.show !== false;
  const valueText = (i: number): string => {
    const f = labels.value?.formatter;
    return String(typeof f === 'function' ? f(values[i], opts(a, i)) : `${values[i]}%`);
  };
  const nameText = (i: number): string => {
    const f = labels.name?.formatter;
    return String(typeof f === 'function' ? f(names[i], !!labels.total?.show, a.w) : names[i]);
  };
  const text = (id: string, s: string, y: number, style: any) => ({
    id,
    type: 'text',
    y,
    style: { text: s, align: 'center', verticalAlign: 'bottom', ...style },
  });
  // Radial.js: the rings share the outer half of the radius, each one (n + 1) times thinner than that half.
  const outer = 85 * (1 - 0.5 / (n + 1));
  const inner = (85 * parseFloat(rb.hollow?.size ?? '50%')) / 100;
  return {
    animation: false,
    polar: { center: CENTRE, radius: [`${inner}%`, `${outer}%`] },
    // ApexCharts' startAngle 0 is 12 o'clock, clockwise, 100 % being a full turn.
    angleAxis: { show: false, min: 0, max: 100, startAngle: 90, clockwise: true },
    // The first series is the outermost ring.
    radiusAxis: { show: false, type: 'category', data: names, inverse: true },
    series: values.map((v, i) => ({
      id: `radial-${i}`,
      name: names[i],
      type: 'bar',
      coordinateSystem: 'polar',
      roundCap: cfg.stroke?.lineCap === 'round',
      barGap: '-100%',
      barCategoryGap: rb.track?.margin ?? 5,
      showBackground: rb.track?.show !== false,
      backgroundStyle: { color: a.color(rb.track?.background ?? '#f2f2f2'), opacity: rb.track?.opacity ?? 1 },
      itemStyle: { color: colorAt(a, i) },
      data: [{ name: names[i], value: [i, v] }],
    })),
    // With one bar ApexCharts always shows its name, and 32 px lower its value, in the middle. Centred as a block
    // on the chart, which lands within a few px of ApexCharts' placement.
    graphic: [
      {
        id: 'radial-labels',
        type: 'group',
        left: 'center',
        top: 'middle',
        children:
          showLabels && n === 1
            ? [
                text('radial-label-name', nameText(0), 0, { fill: colorAt(a, 0), fontSize: 16, fontWeight: 600 }),
                text('radial-label-value', valueText(0), 32, { fill: fg, fontSize: 14, fontWeight: 400 }),
              ]
            : [],
      },
    ],
    // With several bars ApexCharts shows the hovered one's name and value in the middle instead (it has no
    // radialBar tooltip): a borderless tooltip pinned to the centre.
    tooltip: {
      show: showLabels && n > 1,
      trigger: 'item',
      backgroundColor: 'transparent',
      borderWidth: 0,
      padding: 0,
      extraCssText: 'box-shadow: none; text-align: center;',
      position: (_p: any, _params: any, _dom: any, _rect: any, size: any) => [
        size.viewSize[0] * 0.5 - size.contentSize[0] / 2,
        size.viewSize[1] * 0.45 - size.contentSize[1] / 2,
      ],
      formatter: (p: any) =>
        `<div style="font-size:16px;font-weight:600;color:${colorAt(a, p.seriesIndex)}">${esc(nameText(p.seriesIndex))}</div>` +
        `<div style="font-size:14px;color:${fg}">${esc(valueText(p.seriesIndex))}</div>`,
    },
  };
}
