import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/apexcharts-card';
import { minmax_type } from '../../src/types';
import { H, M, NOW } from './helpers';

// Characterisation tests for the card's chart-independent computations (private methods, called via `any`).
// NOW is Thursday 2026-01-15 12:00:00 UTC; the test process runs in TZ=UTC.

const T = 'custom:apexcharts-card';
const iso = (d: Date) => d.toISOString();

function card(
  config: Record<string, unknown>,
  hass: any = { locale: { time_zone: 'local' }, config: { time_zone: 'UTC' } },
): any {
  const el: any = document.createElement('apexcharts-card');
  el.setConfig({ type: T, series: [{ entity: 'sensor.a' }], ...config });
  // Set the private field directly: the public hass setter would start data loading.
  el._hass = hass;
  return el;
}

describe('span Options (_getSpanDates)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const span = (config: Record<string, unknown>, hass?: any) => {
    const { start, end } = card(config, hass)._getSpanDates();
    return [iso(start), iso(end)];
  };

  it('without span ends now and starts graph_span - 1ms earlier', () => {
    const { start, end } = card({})._getSpanDates();
    expect(end.getTime()).toBe(NOW);
    expect(start.getTime()).toBe(NOW - 24 * H + 1);
  });

  it('graph_span sets the window length', () => {
    const { start, end } = card({ graph_span: '6h' })._getSpanDates();
    expect(end.getTime() - start.getTime()).toBe(6 * H - 1);
  });

  it('start: day starts at midnight and lasts graph_span', () => {
    expect(span({ span: { start: 'day' } })).toEqual(['2026-01-15T00:00:00.000Z', '2026-01-16T00:00:00.000Z']);
  });

  it('start: hour with graph_span 1h', () => {
    expect(span({ span: { start: 'hour' }, graph_span: '1h' })).toEqual([
      '2026-01-15T12:00:00.000Z',
      '2026-01-15T13:00:00.000Z',
    ]);
  });

  it('start: minute', () => {
    vi.setSystemTime(NOW + 90 * 1000);
    expect(span({ span: { start: 'minute' }, graph_span: '10min' })).toEqual([
      '2026-01-15T12:01:00.000Z',
      '2026-01-15T12:11:00.000Z',
    ]);
  });

  it('start: week uses the moment locale (Sunday for en)', () => {
    expect(span({ span: { start: 'week' }, graph_span: '7d' })).toEqual([
      '2026-01-11T00:00:00.000Z',
      '2026-01-18T00:00:00.000Z',
    ]);
  });

  it('start: isoWeek starts on Monday', () => {
    expect(span({ span: { start: 'isoWeek' }, graph_span: '7d' })).toEqual([
      '2026-01-12T00:00:00.000Z',
      '2026-01-19T00:00:00.000Z',
    ]);
  });

  it('start: month with graph_span 1month lasts 30.4375 days', () => {
    // QUIRK: the end is start + 365.25/12 days, not the end of the calendar month.
    expect(span({ span: { start: 'month' }, graph_span: '1month' })).toEqual([
      '2026-01-01T00:00:00.000Z',
      '2026-01-31T10:30:00.000Z',
    ]);
  });

  it('start: year', () => {
    expect(span({ span: { start: 'year' } })).toEqual(['2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z']);
  });

  it('end: day ends at the next midnight; start is 1ms after the previous midnight', () => {
    // QUIRK: with end, start is end - graph_span + 1ms; with start, end is exactly start + graph_span.
    expect(span({ span: { end: 'day' } })).toEqual(['2026-01-15T00:00:00.001Z', '2026-01-16T00:00:00.000Z']);
  });

  it('end: isoWeek ends next Monday', () => {
    expect(span({ span: { end: 'isoWeek' }, graph_span: '7d' })).toEqual([
      '2026-01-12T00:00:00.001Z',
      '2026-01-19T00:00:00.000Z',
    ]);
  });

  it('end: month', () => {
    expect(span({ span: { end: 'month' } })).toEqual(['2026-01-31T00:00:00.001Z', '2026-02-01T00:00:00.000Z']);
  });

  it('offset shifts a span start', () => {
    expect(span({ span: { start: 'day', offset: '-1d' } })).toEqual([
      '2026-01-14T00:00:00.000Z',
      '2026-01-15T00:00:00.000Z',
    ]);
  });

  it('offset shifts the default window', () => {
    const { start, end } = card({ span: { offset: '+1h' } })._getSpanDates();
    expect(end.getTime()).toBe(NOW + H);
    expect(start.getTime()).toBe(NOW + H - 24 * H + 1);
  });

  it('uses the server time zone when hass.locale.time_zone is server', () => {
    const hass = (tz: string) => ({ locale: { time_zone: 'server' }, config: { time_zone: tz } });
    expect(span({ span: { start: 'day' } }, hass('Europe/Paris'))).toEqual([
      '2026-01-14T23:00:00.000Z',
      '2026-01-15T23:00:00.000Z',
    ]);
    expect(span({ span: { start: 'day' } }, hass('America/New_York'))).toEqual([
      '2026-01-15T05:00:00.000Z',
      '2026-01-16T05:00:00.000Z',
    ]);
  });

  it('ignores the server time zone when time_zone is local', () => {
    expect(
      span({ span: { start: 'day' } }, { locale: { time_zone: 'local' }, config: { time_zone: 'Europe/Paris' } }),
    ).toEqual(['2026-01-15T00:00:00.000Z', '2026-01-16T00:00:00.000Z']);
  });

  it('throws before hass is set', () => {
    // QUIRK: hass.locale is dereferenced without a guard.
    const el: any = document.createElement('apexcharts-card');
    el.setConfig({ type: T, series: [{ entity: 'sensor.a' }] });
    expect(() => el._getSpanDates()).toThrow(TypeError);
  });
});

describe('yaxis min/max format (_getTypeOfMinMax / _getMinMaxBasedOnType)', () => {
  const c = card({});

  it('_getTypeOfMinMax classifies values', () => {
    expect(c._getTypeOfMinMax(undefined)).toEqual([undefined, minmax_type.AUTO]);
    expect(c._getTypeOfMinMax('auto')).toEqual([undefined, minmax_type.AUTO]);
    expect(c._getTypeOfMinMax(0)).toEqual([0, minmax_type.FIXED]);
    expect(c._getTypeOfMinMax('~90')).toEqual([90, minmax_type.SOFT]);
    expect(c._getTypeOfMinMax('|-20|')).toEqual([-20, minmax_type.ABSOLUTE]);
    expect(c._getTypeOfMinMax('|20|')).toEqual([20, minmax_type.ABSOLUTE]);
    expect(() => c._getTypeOfMinMax('|+5')).toThrow('Bad yaxis min/max format: |+5');
  });

  it('auto returns the data value', () => {
    expect(c._getMinMaxBasedOnType(true, 5, 99, minmax_type.AUTO)).toBe(5);
  });

  it('soft min (~90) keeps the lower of data min and 90', () => {
    expect(c._getMinMaxBasedOnType(true, 120, 90, minmax_type.SOFT)).toBe(90);
    expect(c._getMinMaxBasedOnType(true, 60, 90, minmax_type.SOFT)).toBe(60);
  });

  it('soft max (~50) keeps the higher of data max and 50', () => {
    expect(c._getMinMaxBasedOnType(false, 32, 50, minmax_type.SOFT)).toBe(50);
    expect(c._getMinMaxBasedOnType(false, 60, 50, minmax_type.SOFT)).toBe(60);
  });

  it('absolute adds the configured amount', () => {
    expect(c._getMinMaxBasedOnType(true, 32, -20, minmax_type.ABSOLUTE)).toBe(12);
    expect(c._getMinMaxBasedOnType(false, 32, 10, minmax_type.ABSOLUTE)).toBe(42);
  });

  it('fixed returns the data value (callers never pass FIXED)', () => {
    expect(c._getMinMaxBasedOnType(true, 5, 99, minmax_type.FIXED)).toBe(5);
  });
});

describe('color_threshold fill stops (_computeFillColorStops)', () => {
  const c = card({});
  const thresholds = [
    { value: 0, color: '#0000ff' },
    { value: 50, color: '#00ff00' },
    { value: 100, color: '#ff0000' },
  ];
  const stops = (serie: any, min: number, max: number, invert = false) =>
    c._computeFillColorStops(serie, min, max, '#ffffff', invert);

  it('returns undefined without color_threshold', () => {
    expect(stops({}, 0, 100)).toBeUndefined();
  });

  it('line: stops ordered top to bottom with alpha in the colour', () => {
    expect(stops({ type: 'line', color_threshold: thresholds }, 0, 100)).toEqual([
      { color: '#ff0000ff', offset: 0, opacity: 1 },
      { color: '#00ff00ff', offset: 50, opacity: 1 },
      { color: '#0000ffff', offset: 100, opacity: 1 },
    ]);
  });

  it('an undefined type is treated as line', () => {
    expect(stops({ color_threshold: [{ value: 0 }] }, 0, 100)).toEqual([
      { color: '#ffffffff', offset: 100, opacity: 1 },
    ]);
  });

  it('area: default opacity 0.7 and plain hex colours', () => {
    expect(stops({ type: 'area', color_threshold: thresholds }, 0, 100)).toEqual([
      { color: '#ff0000', offset: 0, opacity: 0.7 },
      { color: '#00ff00', offset: 50, opacity: 0.7 },
      { color: '#0000ff', offset: 100, opacity: 0.7 },
    ]);
  });

  it('series opacity and threshold opacity', () => {
    expect(
      stops(
        {
          type: 'line',
          opacity: 0.3,
          color_threshold: [
            { value: 0, color: 'red' },
            { value: 100, color: 'red', opacity: 1 },
          ],
        },
        0,
        100,
      ),
    ).toEqual([
      { color: '#ff0000ff', offset: 0, opacity: 1 },
      { color: '#ff00004d', offset: 100, opacity: 0.3 },
    ]);
  });

  it('invert: offsets measured from the bottom, order not reversed', () => {
    expect(stops({ type: 'line', color_threshold: thresholds }, 0, 100, true)).toEqual([
      { color: '#0000ffff', offset: 0, opacity: 1 },
      { color: '#00ff00ff', offset: 50, opacity: 1 },
      { color: '#ff0000ff', offset: 100, opacity: 1 },
    ]);
  });

  it('a threshold above max is interpolated to the colour at max', () => {
    // QUIRK: the colour is interpolated to the value at max, but the stop keeps its own offset (-100), outside 0..100.
    expect(
      stops(
        {
          type: 'area',
          color_threshold: [
            { value: 0, color: '#000000' },
            { value: 200, color: '#ffffff' },
          ],
        },
        0,
        100,
      ),
    ).toEqual([
      { color: '#7f7f7f', offset: -100, opacity: 0.7 },
      { color: '#000000', offset: 100, opacity: 0.7 },
    ]);
  });

  it('a threshold below min is interpolated to the colour at min', () => {
    expect(
      stops(
        {
          type: 'area',
          color_threshold: [
            { value: -100, color: '#000000' },
            { value: 100, color: '#ffffff' },
          ],
        },
        0,
        100,
      ),
    ).toEqual([
      { color: '#ffffff', offset: 0, opacity: 0.7 },
      { color: '#7f7f7f', offset: 200, opacity: 0.7 },
    ]);
  });

  it('opacity is interpolated with the colour', () => {
    expect(
      stops(
        {
          type: 'area',
          color_threshold: [
            { value: 0, color: '#000000', opacity: 1 },
            { value: 200, color: '#ffffff', opacity: 0 },
          ],
        },
        0,
        100,
      ),
    ).toEqual([
      { color: '#7f7f7f', offset: -100, opacity: 0.5 },
      { color: '#000000', offset: 100, opacity: 1 },
    ]);
  });

  it('drops thresholds when the previous one is also above max', () => {
    // factor 100/150, red channel 0 + (100/150) * 255 = 170 (0xaa)
    expect(
      stops(
        {
          type: 'area',
          color_threshold: [
            { value: 0, color: '#000000' },
            { value: 150, color: '#ff0000' },
            { value: 200, color: '#ffffff' },
          ],
        },
        0,
        100,
      ),
    ).toEqual([
      { color: '#aa0000', offset: -50, opacity: 0.7 },
      { color: '#000000', offset: 100, opacity: 0.7 },
    ]);
  });

  it('min equal to max puts every stop at offset 0', () => {
    expect(stops({ type: 'area', color_threshold: thresholds }, 50, 50).map((s: any) => s.offset)).toEqual([0, 0, 0]);
  });
});

describe('header colorize_states (_computeHeaderStateColor)', () => {
  afterEach(() => {
    document.documentElement.style.removeProperty('--accent-color');
  });

  const thresholdCard = (extra: Record<string, unknown> = {}, type?: string) =>
    card({
      header: { colorize_states: true },
      experimental: { color_threshold: true },
      series: [
        {
          entity: 'sensor.a',
          type,
          show: { header_color_threshold: true },
          color_threshold: [
            { value: 100, color: '#ffffff' },
            { value: 0, color: '#000000' },
          ],
          ...extra,
        },
      ],
    });
  const color = (c: any, value: number | null) => c._computeHeaderStateColor(c._config.series[0], value);

  it('is empty without colorize_states', () => {
    expect(color(card({}), 5)).toBe('');
  });

  it('uses the series colour (unresolved) with colorize_states', () => {
    expect(color(card({ header: { colorize_states: true } }), 5)).toBe('color: var(--accent-color);');
    expect(color(card({ header: { colorize_states: true }, series: [{ entity: 'a', color: 'red' }] }), 5)).toBe(
      'color: red;',
    );
  });

  it('ignores thresholds unless experimental.color_threshold is set', () => {
    const c = card({
      header: { colorize_states: true },
      series: [
        {
          entity: 'a',
          color: 'red',
          show: { header_color_threshold: true },
          color_threshold: [{ value: 0, color: 'blue' }],
        },
      ],
    });
    expect(color(c, 5)).toBe('color: red;');
  });

  it('below the first threshold uses the first colour', () => {
    expect(color(thresholdCard(), -5)).toBe('color: #000000;');
  });

  it('at or above the last threshold uses the last colour', () => {
    expect(color(thresholdCard(), 100)).toBe('color: #ffffff;');
    expect(color(thresholdCard(), 150)).toBe('color: #ffffff;');
  });

  it('between thresholds interpolates', () => {
    expect(color(thresholdCard(), 50)).toBe('color: #7f7f7f;');
    expect(color(thresholdCard(), 0)).toBe('color: #000000;');
  });

  it('column series use the lower threshold colour without interpolation', () => {
    expect(color(thresholdCard({}, 'column'), 50)).toBe('color: #000000;');
  });

  it('null falls back to the plain series colour', () => {
    expect(color(thresholdCard(), null)).toBe('color: var(--accent-color);');
  });

  it('a threshold without colour uses the resolved series colour', () => {
    document.documentElement.style.setProperty('--accent-color', '#ff9800');
    const c = thresholdCard({ color_threshold: [{ value: 0 }] });
    expect(color(c, 5)).toBe('color: #ff9800;');
  });
});

describe('header state value (_computeLastState)', () => {
  it('returns null for null', () => {
    expect(card({})._computeLastState(null, 0)).toBeNull();
  });

  it('formats with the hass locale and series float_precision', () => {
    const hass = { locale: { language: 'de', number_format: 'language', time_zone: 'local' } };
    expect(card({ series: [{ entity: 'a', float_precision: 2 }] }, hass)._computeLastState(1234.5678, 0)).toBe(
      '1.234,57',
    );
  });

  it('uses one decimal by default', () => {
    const hass = { locale: { language: 'en', number_format: 'language', time_zone: 'local' } };
    expect(card({}, hass)._computeLastState(1234.5678, 0)).toBe('1,234.6');
  });
});

describe('chart end for grouped series (_findEndOfChart)', () => {
  const end = new Date(NOW);

  it('subtracts the smallest group_by duration when every series is grouped', () => {
    const c = card({
      series: [
        { entity: 'a', group_by: { func: 'avg', duration: '1h' } },
        { entity: 'b', group_by: { func: 'max', duration: '30min' } },
      ],
    });
    expect(c._findEndOfChart(end, false)).toBe(NOW - 30 * M);
  });

  it('keeps the end when any series is raw', () => {
    const c = card({ series: [{ entity: 'a', group_by: { func: 'avg' } }, { entity: 'b' }] });
    expect(c._findEndOfChart(end, false)).toBe(NOW);
  });

  it('ignores series not shown in the chart', () => {
    const c = card({
      series: [
        { entity: 'a', group_by: { func: 'avg' } },
        { entity: 'b', show: { in_chart: false } },
      ],
    });
    expect(c._findEndOfChart(end, false)).toBe(NOW - H);
  });

  it('keeps the end when no series is in the chart', () => {
    const c = card({ series: [{ entity: 'a', group_by: { func: 'avg' }, show: { in_chart: false } }] });
    expect(c._findEndOfChart(end, false)).toBe(NOW);
  });

  it('brush uses series_in_brush', () => {
    const c = card({
      experimental: { brush: true },
      series: [
        { entity: 'a' },
        { entity: 'b', group_by: { func: 'avg', duration: '2h' }, show: { in_brush: true, in_chart: false } },
      ],
    });
    expect(c._findEndOfChart(end, false)).toBe(NOW);
    expect(c._findEndOfChart(end, true)).toBe(NOW - 2 * H);
  });
});

describe('invert (_invertData)', () => {
  it('negates values and keeps nulls', () => {
    const c = card({});
    const out = c._invertData([
      [1, 5],
      [2, null],
      [3, -2.5],
    ]);
    expect(out).toEqual([
      [1, -5],
      [2, null],
      [3, 2.5],
    ]);
  });

  it('turns 0 into -0', () => {
    // QUIRK: inverting 0 yields -0.
    const [[, v]] = card({})._invertData([[1, 0]]);
    expect(Object.is(v, -0)).toBe(true);
  });
});
