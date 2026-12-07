import { afterEach, describe, expect, it } from 'vitest';
import { version } from '../../package.json';
import '../../src/apexcharts-card';
import { minmax_type } from '../../src/types';

// Characterisation tests for setConfig() in src/apexcharts-card.ts and the card's static/size helpers.
// Results are read from the element's private fields. See test/README.md for the rules.

const T = 'custom:apexcharts-card';
const PREFIX = `/// apexcharts-card version ${version} /// `;

function card(config: Record<string, unknown>): any {
  const el: any = document.createElement('apexcharts-card');
  el.setConfig({ type: T, ...config });
  return el;
}

function configError(config: Record<string, unknown>): string {
  try {
    card(config);
  } catch (e: any) {
    return e.message;
  }
  return 'no error';
}

/** Builds the DOM chain getLovelace() (src/utils.ts) walks. Tests clear document.body afterwards. */
function mountFakeLovelace(lovelace: any): void {
  const ha = document.createElement('home-assistant');
  const main = document.createElement('home-assistant-main');
  ha.attachShadow({ mode: 'open' }).appendChild(main);
  const drawer = document.createElement('ha-drawer');
  main.attachShadow({ mode: 'open' }).appendChild(drawer);
  const resolver = document.createElement('partial-panel-resolver');
  drawer.appendChild(resolver);
  const panel = document.createElement('ha-panel-lovelace');
  resolver.appendChild(panel);
  const huiRoot: any = document.createElement('hui-root');
  huiRoot.lovelace = lovelace;
  panel.attachShadow({ mode: 'open' }).appendChild(huiRoot);
  document.body.appendChild(ha);
}

const SHOW_DEFAULTS = {
  in_legend: true,
  legend_value: true,
  in_header: true,
  in_chart: true,
  name_in_header: true,
  null_in_header: true,
  zero_in_header: true,
  offset_in_name: true,
};

describe('custom element', () => {
  it("registers as 'apexcharts-card' when the module is imported", () => {
    expect(customElements.get('apexcharts-card')).toBeDefined();
  });

  it('adds itself to window.customCards for the card picker', () => {
    expect((window as any).customCards).toContainEqual({
      type: 'apexcharts-card',
      name: 'ApexCharts Card',
      preview: true,
      description: 'A graph card based on ApexCharts',
    });
  });
});

describe('Main Options defaults', () => {
  it('applies card-level defaults', () => {
    const c = card({ series: [{ entity: 'sensor.a' }] });
    expect(c._config.graph_span).toBe('24h');
    expect(c._config.cache).toBe(true);
    expect(c._config.useCompress).toBe(false);
    expect(c._config.show).toEqual({ loading: true });
    expect(c._graphSpan).toBe(86_400_000);
    expect(c._interval).toBeUndefined();
    expect(c._updateDelay).toBe(1500);
    expect(c._offset).toBe(0);
  });

  it('applies every series default', () => {
    const c = card({ series: [{ entity: 'sensor.a' }] });
    expect(c._config.series[0]).toEqual({
      entity: 'sensor.a',
      index: 0,
      ignore_history: false,
      fill_raw: 'null',
      extend_to: 'end',
      type: 'line',
      group_by: { duration: '1h', func: 'raw', fill: 'last' },
      show: SHOW_DEFAULTS,
    });
  });

  it('does not set curve, stroke_width, opacity or float_precision in the config', () => {
    // README defaults for these (smooth, 5, 0.7/1, 1) are applied later, when building the chart options.
    const s = card({ series: [{ entity: 'sensor.a' }] })._config.series[0];
    expect(s.curve).toBeUndefined();
    expect(s.stroke_width).toBeUndefined();
    expect(s.opacity).toBeUndefined();
    expect(s.float_precision).toBeUndefined();
  });

  it('keeps user values over card-level defaults', () => {
    const c = card({ series: [{ entity: 'sensor.a' }], cache: false, show: { last_updated: true } });
    expect(c._config.cache).toBe(false);
    expect(c._config.show).toEqual({ loading: true, last_updated: true });
  });

  it("accepts 'entities' as an alias of 'series'", () => {
    const c = card({ entities: [{ entity: 'sensor.a' }] });
    expect(c._config.series.map((s: any) => s.entity)).toEqual(['sensor.a']);
    expect(c._config.entities).toBeUndefined();
  });

  it('does not mutate the config object passed in', () => {
    const conf = { type: T, series: [{ entity: 'sensor.a', color_threshold: [{ value: 5 }, { value: 1 }] }] };
    const copy = JSON.parse(JSON.stringify(conf));
    card(conf);
    expect(conf).toEqual(copy);
  });

  it('builds one GraphEntry per series', () => {
    const c = card({ series: [{ entity: 'sensor.a' }, { entity: 'sensor.b' }] });
    expect(c._graphs).toHaveLength(2);
    expect(c._graphs[1]._entityID).toBe('sensor.b');
    expect(c._graphs[1]._index).toBe(1);
    expect(c._graphs[0]._cache).toBe(true);
    expect(c._graphs[0]._graphSpan).toBe(86_400_000);
  });

  it('series without an entity get no GraphEntry (only possible with validation disabled)', () => {
    const c = card({ series: [{}], experimental: { disable_config_validation: true } });
    expect(c._graphs).toEqual([undefined]);
  });

  it('cache: false is passed to each GraphEntry', () => {
    expect(card({ series: [{ entity: 'sensor.a' }], cache: false })._graphs[0]._cache).toBe(false);
  });
});

describe('series options defaults', () => {
  it('assigns index in order', () => {
    const c = card({ series: [{ entity: 'a' }, { entity: 'b' }, { entity: 'c' }] });
    expect(c._config.series.map((s: any) => s.index)).toEqual([0, 1, 2]);
  });

  it('keeps explicit fill_raw, extend_to and type', () => {
    const s = card({ series: [{ entity: 'a', fill_raw: 'zero', extend_to: false, type: 'column' }] })._config.series[0];
    expect(s.fill_raw).toBe('zero');
    expect(s.extend_to).toBe(false);
    expect(s.type).toBe('column');
  });

  it('extend_to: now is kept', () => {
    expect(card({ series: [{ entity: 'a', extend_to: 'now' }] })._config.series[0].extend_to).toBe('now');
  });

  it('removes series type whenever chart_type is set, even chart_type: line', () => {
    // QUIRK: an explicit chart_type: line discards series type: column/area.
    const c = card({ chart_type: 'line', series: [{ entity: 'a', type: 'column' }] });
    expect(c._config.series[0].type).toBeUndefined();
  });
});

describe('group_by', () => {
  it('fills missing group_by fields with defaults', () => {
    const s = card({ series: [{ entity: 'a', group_by: { func: 'avg' } }] })._config.series[0];
    expect(s.group_by).toEqual({ func: 'avg', duration: '1h', fill: 'last' });
  });

  it('keeps start_with_last and explicit values', () => {
    const s = card({
      series: [{ entity: 'a', group_by: { func: 'diff', duration: '30min', fill: 'zero', start_with_last: true } }],
    })._config.series[0];
    expect(s.group_by).toEqual({ func: 'diff', duration: '30min', fill: 'zero', start_with_last: true });
  });

  it('rejects an invalid duration', () => {
    expect(configError({ series: [{ entity: 'a', group_by: { duration: 'abc' } }] })).toBe(
      `${PREFIX}'series[0].group_by.duration: abc' is not a valid range of time`,
    );
  });

  it('rejects an unknown func through config validation', () => {
    expect(configError({ series: [{ entity: 'a', group_by: { func: 'mean' } }] })).toBe(
      `${PREFIX}value.series[0] is not a ChartCardSeriesExternalConfig; value.series[0].group_by.func is not a GroupByFunc; value.series[0].group_by.func is none of "raw", "avg", "min", "max", "last", "first", "sum", "median", "delta", "diff"`,
    );
  });
});

describe("series' show Options", () => {
  it('fills missing show fields with defaults', () => {
    const s = card({ series: [{ entity: 'a', show: { legend_value: false, extremas: true } }] })._config.series[0];
    expect(s.show).toEqual({ ...SHOW_DEFAULTS, legend_value: false, extremas: true });
  });

  it('in_header defaults to false when in_chart is false and in_brush is true', () => {
    const s = card({ series: [{ entity: 'a', show: { in_chart: false, in_brush: true } }] })._config.series[0];
    expect(s.show.in_header).toBe(false);
  });

  it('in_header defaults to true when only in_chart is false', () => {
    const s = card({ series: [{ entity: 'a', show: { in_chart: false } }] })._config.series[0];
    expect(s.show.in_header).toBe(true);
  });

  it("keeps in_header: 'raw'", () => {
    expect(card({ series: [{ entity: 'a', show: { in_header: 'raw' } }] })._config.series[0].show.in_header).toBe(
      'raw',
    );
  });
});

describe('chart_type', () => {
  it.each(['pie', 'donut', 'radialBar'])('%s sets ignore_history for raw series', (chart_type) => {
    expect(card({ chart_type, series: [{ entity: 'a' }] })._config.series[0].ignore_history).toBe(true);
  });

  it('pie with an explicit raw group_by still ignores history', () => {
    const c = card({ chart_type: 'pie', series: [{ entity: 'a', group_by: { func: 'raw' } }] });
    expect(c._config.series[0].ignore_history).toBe(true);
  });

  it('pie does not ignore history for group_by, data_generator, statistics or offset series', () => {
    const c = card({
      chart_type: 'pie',
      series: [
        { entity: 'a', group_by: { func: 'avg' } },
        { entity: 'b', data_generator: 'return [];' },
        { entity: 'c', statistics: { type: 'mean' } },
        { entity: 'd', offset: '-1d' },
      ],
    });
    expect(c._config.series.map((s: any) => s.ignore_history)).toEqual([false, false, false, false]);
  });

  it.each(['line', 'scatter'])('%s never ignores history', (chart_type) => {
    expect(card({ chart_type, series: [{ entity: 'a' }] })._config.series[0].ignore_history).toBe(false);
  });

  it('rejects an unknown chart_type', () => {
    expect(configError({ chart_type: 'bar', series: [{ entity: 'a' }] })).toBe(
      `${PREFIX}value.chart_type is not a ChartCardChartType; value.chart_type is none of "line", "scatter", "pie", "donut", "radialBar"`,
    );
  });
});

describe('color_threshold', () => {
  it('sorts thresholds by ascending value', () => {
    const s = card({
      series: [
        { entity: 'a', color_threshold: [{ value: 50, color: 'red' }, { value: 0, color: 'blue' }, { value: 20 }] },
      ],
    })._config.series[0];
    expect(s.color_threshold).toEqual([{ value: 0, color: 'blue' }, { value: 20 }, { value: 50, color: 'red' }]);
  });
});

describe('all_series_config', () => {
  it('applies to every series, series values win', () => {
    const c = card({
      all_series_config: { type: 'area', stroke_width: 2, show: { in_legend: false }, group_by: { func: 'avg' } },
      series: [{ entity: 'a' }, { entity: 'b', type: 'column', group_by: { duration: '2h' } }],
    });
    const [a, b] = c._config.series;
    expect(a.type).toBe('area');
    expect(a.stroke_width).toBe(2);
    expect(a.show.in_legend).toBe(false);
    expect(a.group_by).toEqual({ func: 'avg', duration: '1h', fill: 'last' });
    expect(b.type).toBe('column');
    expect(b.stroke_width).toBe(2);
    expect(b.group_by).toEqual({ func: 'avg', duration: '2h', fill: 'last' });
  });

  it('merges arrays such as color_threshold by index', () => {
    // QUIRK: per-series color_threshold does not replace the shared one; entries are merged index by index.
    const c = card({
      all_series_config: {
        color_threshold: [
          { value: 0, color: 'red' },
          { value: 10, color: 'blue' },
        ],
      },
      series: [{ entity: 'a', color_threshold: [{ value: 5 }] }],
    });
    expect(c._config.series[0].color_threshold).toEqual([
      { value: 5, color: 'red' },
      { value: 10, color: 'blue' },
    ]);
  });

  it('is kept on the final config', () => {
    expect(card({ all_series_config: { unit: 'W' }, series: [{ entity: 'a' }] })._config.all_series_config).toEqual({
      unit: 'W',
    });
  });

  it('can supply the entity itself', () => {
    expect(
      card({ all_series_config: { entity: 'sensor.x' }, series: [{ entity: 'a' }] })._config.series[0].entity,
    ).toBe('a');
  });
});

describe('config_templates', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  const withTemplates = (apexcharts_card_templates: Record<string, unknown>, editMode = false) =>
    mountFakeLovelace({ config: { apexcharts_card_templates }, editMode });

  it('applies a single template given as a string and stores it as a list', () => {
    withTemplates({ t: { graph_span: '1h', header: { show: true, title: 'Tpl' } } });
    const c = card({ config_templates: 't', header: { title: 'Mine' }, series: [{ entity: 'a' }] });
    expect(c._config.config_templates).toEqual(['t']);
    expect(c._config.graph_span).toBe('1h');
    expect(c._graphSpan).toBe(3_600_000);
    expect(c._config.header).toEqual({ show: true, title: 'Mine' });
  });

  it('applies a list of templates in order', () => {
    withTemplates({ a: { graph_span: '1h', color_list: ['red'] }, b: { graph_span: '2h' } });
    const c = card({ config_templates: ['a', 'b'], series: [{ entity: 'x' }] });
    expect(c._config.graph_span).toBe('2h');
    expect(c._config.color_list).toEqual(['red']);
  });

  it('follows templates nested inside templates', () => {
    withTemplates({ base: { color_list: ['red', 'green'] }, child: { config_templates: 'base', cache: false } });
    const c = card({ config_templates: 'child', series: [{ entity: 'a' }, { entity: 'b' }] });
    expect(c._config.cache).toBe(false);
    expect(c._headerColors).toEqual(['red', 'green']);
  });

  it('merges a nested template list into the local list by index', () => {
    // QUIRK: config_templates itself is an array merged by index, so a template's own list can leak entries.
    withTemplates({ base: {}, other: {}, child: { config_templates: ['base', 'other'] } });
    expect(card({ config_templates: 'child', series: [{ entity: 'a' }] })._config.config_templates).toEqual([
      'child',
      'other',
    ]);
  });

  it('template series are merged with local series by index', () => {
    withTemplates({ t: { series: [{ entity: 'sensor.tpl', color: 'red' }] } });
    const c = card({ config_templates: 't', series: [{ entity: 'sensor.a' }, { entity: 'sensor.b' }] });
    expect(c._config.series.map((s: any) => [s.entity, s.color])).toEqual([
      ['sensor.a', 'red'],
      ['sensor.b', undefined],
    ]);
  });

  it('a template can provide the series', () => {
    withTemplates({ t: { series: [{ entity: 'sensor.tpl' }] } });
    const el: any = document.createElement('apexcharts-card');
    el.setConfig({ type: T, config_templates: 't' });
    expect(el._config.series[0].entity).toBe('sensor.tpl');
  });

  it('throws without the version prefix when a template is missing', () => {
    // QUIRK: template errors are raised before the try block, so they lack the version prefix.
    withTemplates({});
    expect(configError({ config_templates: 'nope', series: [{ entity: 'a' }] })).toBe(
      "apexchart-card template 'nope' is missing from your config!",
    );
  });

  it('throws a TypeError when no Lovelace is found', () => {
    // QUIRK: outside a dashboard (no hui-root) the user sees a raw TypeError.
    expect(configError({ config_templates: 'x', series: [{ entity: 'a' }] })).toBe(
      "Cannot read properties of null (reading 'config')",
    );
  });

  it('disables GraphEntry caching while the dashboard is in edit mode', () => {
    withTemplates({}, true);
    expect(card({ series: [{ entity: 'a' }] })._graphs[0]._cache).toBe(false);
  });
});

describe('series_in_graph / series_in_brush (show.in_chart, show.in_brush, experimental.brush)', () => {
  it('series_in_graph only holds series with in_chart', () => {
    const c = card({ series: [{ entity: 'a' }, { entity: 'b', show: { in_chart: false } }, { entity: 'c' }] });
    expect(c._config.series_in_graph.map((s: any) => s.entity)).toEqual(['a', 'c']);
    expect(c._config.series_in_brush).toEqual([]);
  });

  it('series_in_graph entries are the same objects as in series', () => {
    const c = card({ series: [{ entity: 'a' }] });
    expect(c._config.series_in_graph[0]).toBe(c._config.series[0]);
  });

  it('in_brush is ignored unless experimental.brush is set', () => {
    const c = card({ series: [{ entity: 'a', show: { in_brush: true } }] });
    expect(c._config.series_in_brush).toEqual([]);
    expect(c._brushColors).toEqual([]);
  });

  it('with experimental.brush, in_brush series go to series_in_brush with their colours', () => {
    const c = card({
      experimental: { brush: true },
      series: [
        { entity: 'a', color: 'red' },
        { entity: 'b', color: 'blue', show: { in_chart: false, in_brush: true } },
        { entity: 'c', color: 'green', show: { in_brush: true } },
      ],
    });
    expect(c._config.series_in_graph.map((s: any) => s.entity)).toEqual(['a', 'c']);
    expect(c._config.series_in_brush.map((s: any) => s.entity)).toEqual(['b', 'c']);
    expect(c._colors).toEqual(['red', 'green']);
    expect(c._brushColors).toEqual(['blue', 'green']);
  });
});

describe('color_list and series color', () => {
  it('uses the default palette, starting with var(--accent-color), unresolved', () => {
    const c = card({ series: [{ entity: 'a' }, { entity: 'b' }, { entity: 'c' }] });
    expect(c._headerColors).toEqual(['var(--accent-color)', '#3498db', '#e74c3c']);
    expect(c._colors).toEqual(['var(--accent-color)', '#3498db', '#e74c3c']);
  });

  it('wraps the 13-colour default palette', () => {
    const series = Array.from({ length: 14 }, (_, i) => ({ entity: `sensor.s${i}` }));
    const c = card({ series });
    expect(c._headerColors[12]).toBe('#8e44ad');
    expect(c._headerColors[13]).toBe('var(--accent-color)');
  });

  it('color_list replaces the palette and wraps', () => {
    const c = card({ color_list: ['red', 'green'], series: [{ entity: 'a' }, { entity: 'b' }, { entity: 'c' }] });
    expect(c._headerColors).toEqual(['red', 'green', 'red']);
  });

  it('series color overrides the palette and keeps its index', () => {
    const c = card({ color_list: ['red', 'green'], series: [{ entity: 'a' }, { entity: 'b', color: '#123456' }] });
    expect(c._headerColors).toEqual(['red', '#123456']);
  });

  it('_colors only has colours of series shown in the chart', () => {
    const c = card({ series: [{ entity: 'a', show: { in_chart: false } }, { entity: 'b' }] });
    expect(c._headerColors).toEqual(['var(--accent-color)', '#3498db']);
    expect(c._colors).toEqual(['#3498db']);
  });

  it('calling setConfig twice accumulates _colors and keeps the first palette for the header', () => {
    // QUIRK: _colors is appended to on every setConfig, and _headerColors entries are only set when empty,
    // so a second config with a new color_list keeps the old header colours.
    const el: any = document.createElement('apexcharts-card');
    el.setConfig({ type: T, series: [{ entity: 'a' }] });
    el.setConfig({ type: T, color_list: ['red'], series: [{ entity: 'a' }] });
    expect(el._colors).toEqual(['var(--accent-color)', 'var(--accent-color)']);
    expect(el._headerColors).toEqual(['var(--accent-color)']);
  });

  it('a second setConfig with fewer series trims _headerColors', () => {
    const el: any = document.createElement('apexcharts-card');
    el.setConfig({ type: T, series: [{ entity: 'a' }, { entity: 'b' }] });
    el.setConfig({ type: T, series: [{ entity: 'a' }] });
    expect(el._headerColors).toEqual(['var(--accent-color)']);
  });
});

describe('graph_span', () => {
  it('parses the time string into _graphSpan and keeps the string', () => {
    const c = card({ graph_span: '2d', series: [{ entity: 'a' }] });
    expect(c._graphSpan).toBe(172_800_000);
    expect(c._config.graph_span).toBe('2d');
    expect(c._graphs[0]._graphSpan).toBe(172_800_000);
  });

  it('rejects an invalid time string', () => {
    expect(configError({ graph_span: 'forever', series: [{ entity: 'a' }] })).toBe(
      `${PREFIX}'graph_span: forever' is not a valid range of time`,
    );
  });

  it('rejects a number', () => {
    expect(configError({ graph_span: 5, series: [{ entity: 'a' }] })).toBe(`${PREFIX}value.graph_span is not a string`);
  });
});

describe('span Options', () => {
  it('parses offset into _offset', () => {
    expect(card({ span: { offset: '-1d' }, series: [{ entity: 'a' }] })._offset).toBe(-86_400_000);
    expect(card({ span: { offset: '+2h' }, series: [{ entity: 'a' }] })._offset).toBe(7_200_000);
  });

  it('requires offset to start with + or -', () => {
    expect(configError({ span: { offset: '1d' }, series: [{ entity: 'a' }] })).toBe(
      `${PREFIX}'span.offset: 1d' should start with a '+' or a '-'`,
    );
  });

  it('rejects start and end together', () => {
    expect(configError({ span: { start: 'day', end: 'day' }, series: [{ entity: 'a' }] })).toBe(
      `${PREFIX}span: Only one of 'start' or 'end' is allowed.`,
    );
  });

  it('rejects an unknown start unit', () => {
    expect(configError({ span: { start: 'fortnight' }, series: [{ entity: 'a' }] })).toBe(
      `${PREFIX}value.span is not a ChartCardSpanExtConfig; value.span.start is not a ChartCardStartEnd; value.span.start is none of "minute", "hour", "day", "week", "month", "year", "isoWeek"`,
    );
  });

  it('is kept on the config and feeds the GraphEntry cache key', () => {
    const c = card({ span: { start: 'day' }, series: [{ entity: 'a' }] });
    expect(c._config.span).toEqual({ start: 'day' });
    expect(c._graphs[0]._md5Config).not.toBe(card({ series: [{ entity: 'a' }] })._graphs[0]._md5Config);
  });
});

describe('update_interval / update_delay', () => {
  it('update_interval is parsed into _interval', () => {
    expect(card({ update_interval: '5min', series: [{ entity: 'a' }] })._interval).toBe(300_000);
  });

  it('update_interval rejects invalid strings', () => {
    expect(configError({ update_interval: 'often', series: [{ entity: 'a' }] })).toBe(
      `${PREFIX}'update_interval: often' is not a valid range of time`,
    );
  });

  it('update_delay is parsed into _updateDelay', () => {
    expect(card({ update_delay: '3s', series: [{ entity: 'a' }] })._updateDelay).toBe(3000);
  });

  it('update_delay rejects invalid strings', () => {
    expect(configError({ update_delay: 'soon', series: [{ entity: 'a' }] })).toBe(
      `${PREFIX}'update_delay: soon' is not a valid range of time`,
    );
  });
});

describe('brush selection_span', () => {
  it('is parsed into _brushSelectionSpan', () => {
    expect(card({ brush: { selection_span: '6h' }, series: [{ entity: 'a' }] })._brushSelectionSpan).toBe(21_600_000);
  });

  it('defaults to 0', () => {
    expect(card({ series: [{ entity: 'a' }] })._brushSelectionSpan).toBe(0);
  });
});

describe('series offset / time_delta', () => {
  it('parses per-series offset and time_delta into sparse arrays', () => {
    const c = card({ series: [{ entity: 'a' }, { entity: 'b', offset: '-1d', time_delta: '+30min' }] });
    expect(c._seriesOffset).toEqual([undefined, -86_400_000]);
    expect(c._seriesTimeDelta).toEqual([undefined, 1_800_000]);
    expect(0 in c._seriesOffset).toBe(false);
  });

  it('offset must start with + or -', () => {
    expect(configError({ series: [{ entity: 'a' }, { entity: 'b', offset: '1d' }] })).toBe(
      `${PREFIX}'series[1].offset: 1d' should start with a '+' or a '-'`,
    );
  });

  it('time_delta must start with + or -', () => {
    expect(configError({ series: [{ entity: 'a', time_delta: '2h' }] })).toBe(
      `${PREFIX}'series[0].time_delta: 2h' should start with a '+' or a '-'`,
    );
  });

  it('a positive offset is accepted', () => {
    // QUIRK: the README says offset must be negative, but '+1d' is accepted.
    expect(card({ series: [{ entity: 'a', offset: '+1d' }] })._seriesOffset).toEqual([86_400_000]);
  });
});

describe('yaxis Options', () => {
  it('a single yaxis serves every series without yaxis_id', () => {
    const c = card({ yaxis: [{ min: 0, max: 'auto' }], series: [{ entity: 'a' }, { entity: 'b' }] });
    expect(c._yAxisConfig).toEqual([
      { min: 0, min_type: minmax_type.FIXED, max: undefined, max_type: minmax_type.AUTO, series_id: [0, 1] },
    ]);
    // APEX OUTPUT: ApexCharts yaxis option shape; rewrite for the port.
    expect(c._config.apex_config.yaxis).toEqual([
      { min: 0, decimalsInFloat: 1, show: true },
      { min: 0, decimalsInFloat: 1, show: false },
    ]);
  });

  it('a single yaxis ignores a non-matching yaxis_id', () => {
    // QUIRK: with exactly one yaxis, yaxis_id is not checked at all.
    const c = card({ yaxis: [{ id: 'one' }], series: [{ entity: 'a', yaxis_id: 'other' }] });
    expect(c._yAxisConfig[0].series_id).toEqual([0]);
  });

  it('maps series to axes by yaxis_id and shows each axis once', () => {
    const c = card({
      yaxis: [
        { id: 'temp', min: '~10', max: '|+5|', decimals: 0, opposite: true },
        { id: 'hum', min: 'auto', max: 100, show: false, apex_config: { tickAmount: 4 } },
      ],
      series: [
        { entity: 'a', yaxis_id: 'hum' },
        { entity: 'b', yaxis_id: 'temp' },
        { entity: 'c', yaxis_id: 'temp' },
      ],
    });
    expect(c._yAxisConfig).toEqual([
      {
        id: 'temp',
        min: 10,
        min_type: minmax_type.SOFT,
        max: 5,
        max_type: minmax_type.ABSOLUTE,
        decimals: 0,
        opposite: true,
        series_id: [1, 2],
      },
      {
        id: 'hum',
        min: undefined,
        min_type: minmax_type.AUTO,
        max: 100,
        max_type: minmax_type.FIXED,
        show: false,
        apex_config: { tickAmount: 4 },
        series_id: [0],
      },
    ]);
    // APEX OUTPUT: ApexCharts yaxis option shape; rewrite for the port.
    expect(c._config.apex_config.yaxis).toEqual([
      { id: 'hum', max: 100, show: false, decimalsInFloat: 1, tickAmount: 4 },
      { id: 'temp', opposite: true, decimalsInFloat: 0, show: true },
      { id: 'temp', opposite: true, decimalsInFloat: 0, show: false },
    ]);
  });

  it('only series shown in the chart are mapped', () => {
    const c = card({
      yaxis: [{ id: 'a' }, { id: 'b' }],
      series: [
        { entity: 'x', yaxis_id: 'a' },
        { entity: 'y', show: { in_chart: false } },
      ],
    });
    // APEX OUTPUT: ApexCharts yaxis option shape; rewrite for the port.
    expect(c._config.apex_config.yaxis).toHaveLength(1);
    expect(c._yAxisConfig[1].series_id).toBeUndefined();
  });

  it('replaces apex_config.yaxis but keeps the rest of apex_config', () => {
    // QUIRK: a user apex_config.yaxis is silently overwritten when yaxis is used.
    const c = card({
      yaxis: [{}],
      apex_config: { chart: { height: 300 }, yaxis: { min: 99 } },
      series: [{ entity: 'a' }],
    });
    // APEX OUTPUT: ApexCharts yaxis option shape; rewrite for the port.
    expect(c._config.apex_config).toEqual({ chart: { height: 300 }, yaxis: [{ decimalsInFloat: 1, show: true }] });
  });

  it('leaves apex_config untouched without yaxis', () => {
    const c = card({ series: [{ entity: 'a' }] });
    expect(c._config.apex_config).toBeUndefined();
    expect(c._yAxisConfig).toBeUndefined();
  });

  it('errors when several yaxis are used and a series has no yaxis_id', () => {
    expect(configError({ yaxis: [{ id: 'a' }, { id: 'b' }], series: [{ entity: 'x' }] })).toBe(
      `${PREFIX}Multiple yaxis detected: Some series are missing the 'yaxis_id' configuration.`,
    );
  });

  it('errors when several yaxis are used and one has no id', () => {
    expect(configError({ yaxis: [{ id: 'a' }, {}], series: [{ entity: 'x', yaxis_id: 'a' }] })).toBe(
      `${PREFIX}Multiple yaxis detected: Some yaxis are missing an 'id'.`,
    );
  });

  it('errors on an unknown yaxis_id', () => {
    expect(configError({ yaxis: [{ id: 'a' }, { id: 'b' }], series: [{ entity: 'x', yaxis_id: 'c' }] })).toBe(
      `${PREFIX}yaxis_id: c doesn't exist.`,
    );
  });

  it.each([
    ['~10', 10, minmax_type.SOFT],
    ['~-2.5', -2.5, minmax_type.SOFT],
    ['|+5|', 5, minmax_type.ABSOLUTE],
    ['|-20|', -20, minmax_type.ABSOLUTE],
    ['auto', undefined, minmax_type.AUTO],
    [42, 42, minmax_type.FIXED],
  ])('min %s parses to %s (type %s)', (min, value, type) => {
    const c = card({ yaxis: [{ min }], series: [{ entity: 'a' }] });
    expect(c._yAxisConfig[0].min).toBe(value);
    expect(c._yAxisConfig[0].min_type).toBe(type);
  });

  it.each(['5', 'abc', '~', '|5', '~1~2', '5~'])('rejects min/max format %s', (max) => {
    expect(configError({ yaxis: [{ max }], series: [{ entity: 'a' }] })).toBe(
      `${PREFIX}Bad yaxis min/max format: ${max}`,
    );
  });

  it("accepts a soft bound with trailing text ('~10abc')", () => {
    // QUIRK: only the leading '~' and a single number are checked.
    const c = card({ yaxis: [{ min: '~10abc' }], series: [{ entity: 'a' }] });
    expect(c._yAxisConfig[0].min).toBe(10);
  });
});

describe('experimental', () => {
  it('accepts color_threshold, disable_config_validation, hidden_by_default and brush', () => {
    const experimental = {
      color_threshold: true,
      disable_config_validation: false,
      hidden_by_default: true,
      brush: true,
    };
    expect(card({ experimental, series: [{ entity: 'a' }] })._config.experimental).toEqual(experimental);
  });

  it('rejects unknown experimental flags', () => {
    expect(configError({ experimental: { nope: true }, series: [{ entity: 'a' }] })).toBe(
      `${PREFIX}value.experimental.nope is extraneous`,
    );
  });

  it('disable_config_validation lets unknown keys and wrong types through', () => {
    const c = card({
      experimental: { disable_config_validation: true },
      foo: 1,
      hours_12: 'yes',
      series: [{ entity: 'a', bar: 2 }],
    });
    expect(c._config.foo).toBe(1);
    expect(c._config.hours_12).toBe('yes');
    expect(c._config.series[0].bar).toBe(2);
  });

  it('disable_config_validation does not skip the time string checks', () => {
    expect(
      configError({ experimental: { disable_config_validation: true }, graph_span: 'x', series: [{ entity: 'a' }] }),
    ).toBe(`${PREFIX}'graph_span: x' is not a valid range of time`);
  });
});

describe('locale / hours_12', () => {
  it('are kept as given', () => {
    const c = card({ locale: 'fr', hours_12: true, series: [{ entity: 'a' }] });
    expect(c._config.locale).toBe('fr');
    expect(c._config.hours_12).toBe(true);
  });

  it('hours_12 must be a boolean', () => {
    expect(configError({ hours_12: 'yes', series: [{ entity: 'a' }] })).toBe(
      `${PREFIX}value.hours_12 is not a boolean`,
    );
  });

  it('locale must be a string', () => {
    expect(configError({ locale: 1, series: [{ entity: 'a' }] })).toBe(`${PREFIX}value.locale is not a string`);
  });
});

describe('config validation', () => {
  it('reports unknown top-level keys', () => {
    expect(configError({ foo: 1, series: [{ entity: 'a' }] })).toBe(`${PREFIX}value.foo is extraneous`);
  });

  it('requires series', () => {
    expect(configError({})).toBe(`${PREFIX}value.series is missing`);
  });

  it('requires type to be custom:apexcharts-card', () => {
    expect(configError({ type: 'other', series: [{ entity: 'a' }] })).toBe(
      `${PREFIX}value.type is not "custom:apexcharts-card"`,
    );
    const el: any = document.createElement('apexcharts-card');
    expect(() => el.setConfig({ series: [{ entity: 'a' }] })).toThrow(`${PREFIX}value.type is missing`);
  });

  it('requires entity in each series', () => {
    expect(configError({ series: [{}] })).toBe(
      `${PREFIX}value.series[0] is not a ChartCardSeriesExternalConfig; value.series[0].entity is missing`,
    );
  });

  it('reports an unknown series key on indented lines, twice', () => {
    // QUIRK: the offending key is reported twice.
    expect(configError({ series: [{ entity: 'a', bar: 1 }] })).toBe(
      `${PREFIX}value.series[0] is not a ChartCardSeriesExternalConfig\n` +
        '    value.series[0].bar is extraneous\n' +
        '    value.series[0].bar is extraneous',
    );
  });

  it('accepts the Lovelace layout keys', () => {
    const c = card({
      series: [{ entity: 'a' }],
      view_layout: { position: 'main' },
      grid_options: { rows: 4 },
      visibility: [],
      card_mod: { style: '' },
      style: '',
      index: 0,
      view_index: 1,
    });
    expect(c._config.view_layout).toEqual({ position: 'main' });
  });
});

describe('getCardSize / getGridOptions (section_mode)', () => {
  it('getCardSize is always 3', () => {
    expect(card({ series: [{ entity: 'a' }] }).getCardSize()).toBe(3);
    expect((document.createElement('apexcharts-card') as any).getCardSize()).toBe(3);
  });

  it('getGridOptions is empty without section_mode', () => {
    expect(card({ series: [{ entity: 'a' }] }).getGridOptions()).toEqual({});
    expect((document.createElement('apexcharts-card') as any).getGridOptions()).toEqual({});
  });

  it('getGridOptions gives a 12x6 grid with section_mode', () => {
    expect(card({ section_mode: true, series: [{ entity: 'a' }] }).getGridOptions()).toEqual({
      rows: 6,
      columns: 12,
      min_rows: 2,
      min_columns: 6,
    });
  });
});

describe('getStubConfig', () => {
  const Card: any = customElements.get('apexcharts-card');
  const hass = (states: Record<string, string>) =>
    ({
      states: Object.fromEntries(Object.entries(states).map(([id, state]) => [id, { entity_id: id, state }])),
    }) as any;

  it('picks the first two numeric sensors, the second as a column', () => {
    const h = hass({
      'light.x': '1',
      'sensor.text': 'abc',
      'sensor.one': '1',
      'sensor.two': '2.5',
      'sensor.three': '3',
    });
    const stub = Card.getStubConfig(h, Object.keys(h.states), []);
    expect(stub.header).toEqual({ show: true, title: 'ApexCharts-Card', show_states: true, colorize_states: true });
    expect(stub.series.map((s: any) => [s.entity, s.type])).toEqual([
      ['sensor.one', undefined],
      ['sensor.two', 'column'],
    ]);
    expect(stub.series[0].data_generator).toContain('// REMOVE ME');
  });

  it('falls back to entitiesFallback', () => {
    const h = hass({ 'sensor.a': '1', 'sensor.b': '2' });
    const stub = Card.getStubConfig(h, ['sensor.a'], ['sensor.b']);
    expect(stub.series.map((s: any) => s.entity)).toEqual(['sensor.a', 'sensor.b']);
  });

  it('returns no series when nothing matches', () => {
    expect(Card.getStubConfig(hass({ 'light.x': '1' }), ['light.x'], []).series).toEqual([]);
  });

  it("treats an empty state as numeric (Number('') is 0)", () => {
    // QUIRK: a sensor with state '' passes the numeric filter.
    expect(Card.getStubConfig(hass({ 'sensor.e': '' }), ['sensor.e'], []).series[0].entity).toBe('sensor.e');
  });
});
