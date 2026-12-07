import { test, expect, NOW, M } from './fixture';

// Time-series charts: which series are drawn and how they are styled.
// Every entity has three points at now-40 min, now-20 min and now, inside a 1 h window.

const at = (min: number) => NOW + min * M;
const three = (a: number, b: number, c: number) =>
  [
    [at(-40), a],
    [at(-20), b],
    [at(0), c],
  ] as [number, number][];
const HASS = {
  entities: {
    'sensor.power': { attributes: { unit_of_measurement: 'W', friendly_name: 'Power' }, history: three(1, 2, 3) },
    'sensor.b': { history: three(10, 20, 30) },
    'sensor.c': { history: three(100, 200, 300) },
  },
};
const card = (series: object[], extra: object = {}) => ({
  type: 'custom:apexcharts-card',
  graph_span: '1h',
  ...extra,
  series,
});

test.describe('type', () => {
  test('line is the default; line, area and column can be mixed in one chart', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.power' }, { entity: 'sensor.b', type: 'area' }, { entity: 'sensor.c', type: 'column' }]),
      { hass: HASS },
    );
    const snap = await c.snapshot();
    expect(snap.kind).toBe('line');
    expect(snap.stacked).toBe(false);
    expect(snap.series.map((s) => s.type)).toEqual(['line', 'area', 'column']);
    expect(snap.series.map((s) => s.data)).toEqual([three(1, 2, 3), three(10, 20, 30), three(100, 200, 300)]);
  });

  test('chart_type scatter draws every series as scatter and ignores the series type', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.power' }, { entity: 'sensor.b', type: 'column' }], { chart_type: 'scatter' }),
      { hass: HASS },
    );
    const snap = await c.snapshot();
    expect(snap.kind).toBe('scatter');
    expect(snap.series.map((s) => s.type)).toEqual(['scatter', 'scatter']);
    expect(snap.series[1].data).toEqual(three(10, 20, 30));
  });
});

test.describe('stroke_width', () => {
  test('defaults: 5 for line and area, 0 for column', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.power' }, { entity: 'sensor.b', type: 'area' }, { entity: 'sensor.c', type: 'column' }]),
      { hass: HASS },
    );
    expect((await c.snapshot()).series.map((s) => s.strokeWidth)).toEqual([5, 5, 0]);
  });

  test('per-series override applies to line, area and column', async ({ cards }) => {
    const [c] = await cards.mount(
      card([
        { entity: 'sensor.power', stroke_width: 2 },
        { entity: 'sensor.b', type: 'area', stroke_width: 1 },
        // QUIRK: README says stroke_width only works for line and area, but a column outline width is applied too.
        { entity: 'sensor.c', type: 'column', stroke_width: 7 },
      ]),
      { hass: HASS },
    );
    expect((await c.snapshot()).series.map((s) => s.strokeWidth)).toEqual([2, 1, 7]);
  });

  test('scatter: every series gets width 3 and stroke_width is ignored', async ({ cards }) => {
    // QUIRK: for any chart_type other than line, the per-series stroke_width is replaced by a fixed 3.
    const [c] = await cards.mount(
      card([{ entity: 'sensor.power', stroke_width: 9 }, { entity: 'sensor.b' }], { chart_type: 'scatter' }),
      { hass: HASS },
    );
    expect((await c.snapshot()).series.map((s) => s.strokeWidth)).toEqual([3, 3]);
  });
});

test.describe('curve', () => {
  test('defaults to smooth; straight, stepline and monotoneCubic are passed per series', async ({ cards }) => {
    const [c] = await cards.mount(
      card([
        { entity: 'sensor.power' },
        { entity: 'sensor.power', curve: 'straight' },
        { entity: 'sensor.power', type: 'area', curve: 'stepline' },
        { entity: 'sensor.power', curve: 'monotoneCubic' },
      ]),
      { hass: HASS },
    );
    expect((await c.snapshot()).series.map((s) => s.curve)).toEqual([
      'smooth',
      'straight',
      'stepline',
      'monotoneCubic',
    ]);
  });
});

test.describe('stroke_dash', () => {
  test('unset means no dash; a number or an array is passed through', async ({ cards }) => {
    const [c] = await cards.mount(
      card([
        { entity: 'sensor.power' },
        { entity: 'sensor.power', stroke_dash: 4 },
        { entity: 'sensor.power', type: 'area', stroke_dash: [2, 4] },
      ]),
      { hass: HASS },
    );
    // README documents a default of 0; the chart is given no dash at all, which draws the same solid line.
    expect((await c.snapshot()).series.map((s) => s.dash)).toEqual([null, 4, [2, 4]]);
  });
});

test.describe('opacity', () => {
  test('defaults: 0.7 for area, 1 for line and column', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.power' }, { entity: 'sensor.b', type: 'area' }, { entity: 'sensor.c', type: 'column' }]),
      { hass: HASS },
    );
    const snap = await c.snapshot();
    expect(snap.series.map((s) => s.opacity)).toEqual([1, 0.7, 1]);
    expect(snap.series.map((s) => s.fill)).toEqual(['solid', 'solid', 'solid']);
  });

  test('per-series override', async ({ cards }) => {
    const [c] = await cards.mount(
      card([
        { entity: 'sensor.power', opacity: 0.4 },
        { entity: 'sensor.b', type: 'area', opacity: 0.3 },
        { entity: 'sensor.c', type: 'column', opacity: 0.5 },
      ]),
      { hass: HASS },
    );
    expect((await c.snapshot()).series.map((s) => s.opacity)).toEqual([0.4, 0.3, 0.5]);
  });
});

test.describe('color', () => {
  test('default palette order, wrapping after 13 colours; the first is the theme accent colour resolved to hex', async ({
    cards,
  }) => {
    const series = Array.from({ length: 14 }, () => ({ entity: 'sensor.power' }));
    const [c] = await cards.mount(card(series), { hass: HASS });
    expect((await c.snapshot()).series.map((s) => s.color)).toEqual([
      '#ff9800', // var(--accent-color) on the test page
      '#3498db',
      '#e74c3c',
      '#9b59b6',
      '#f1c40f',
      '#2ecc71',
      '#1abc9c',
      '#34495e',
      '#e67e22',
      '#7f8c8d',
      '#27ae60',
      '#2980b9',
      '#8e44ad',
      '#ff9800',
    ]);
  });

  test('series color overrides the palette and is normalised to hex', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.power', color: 'red' }, { entity: 'sensor.b', color: '#ABC' }, { entity: 'sensor.c' }]),
      { hass: HASS },
    );
    expect((await c.snapshot()).series.map((s) => s.color)).toEqual(['#ff0000', '#aabbcc', '#e74c3c']);
  });

  test('color_list replaces the palette by series index and wraps; series color still wins', async ({ cards }) => {
    const [c] = await cards.mount(
      card(
        [
          { entity: 'sensor.power', color: 'red' },
          { entity: 'sensor.b' },
          { entity: 'sensor.c' },
          { entity: 'sensor.power' },
        ],
        { color_list: ['#111111', '#222222'] },
      ),
      { hass: HASS },
    );
    expect((await c.snapshot()).series.map((s) => s.color)).toEqual(['#ff0000', '#222222', '#111111', '#222222']);
  });
});

test.describe('name', () => {
  test('explicit name wins, otherwise the friendly_name', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.power', name: 'Mains' }, { entity: 'sensor.power' }]), {
      hass: HASS,
    });
    expect((await c.snapshot()).series.map((s) => s.name)).toEqual(['Mains', 'Power']);
  });
});

test.describe('unit', () => {
  test('legend shows unit_of_measurement; series unit overrides it', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.power' }, { entity: 'sensor.power', unit: 'kW' }, { entity: 'sensor.b' }]),
      { hass: HASS },
    );
    expect((await c.snapshot()).legend.items.map((i) => i.text)).toEqual(['Power: 3 W', 'Power: 3 kW', 'b: 30']);
    expect((await c.formatTooltip(1, NOW, 3)).y).toBe('3 kW');
  });
});

test.describe('show.in_chart', () => {
  test('false leaves the series out of the chart; the others keep their own palette colour', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.power' }, { entity: 'sensor.b', show: { in_chart: false } }, { entity: 'sensor.c' }]),
      { hass: HASS },
    );
    const snap = await c.snapshot();
    expect(snap.series.map((s) => s.name)).toEqual(['Power', 'c']);
    expect(snap.series.map((s) => s.color)).toEqual(['#ff9800', '#e74c3c']);
    expect(snap.series[1].data).toEqual(three(100, 200, 300));
    expect(snap.legend.items.map((i) => i.text)).toEqual(['Power: 3 W', 'c: 300']);
  });
});

test.describe('stacked', () => {
  test('stacked columns keep their own (not cumulative) data and report stack_group', async ({ cards }) => {
    const [c] = await cards.mount(
      card(
        [
          { entity: 'sensor.power', type: 'column', stack_group: 'g1' },
          { entity: 'sensor.b', type: 'column', stack_group: 'g1' },
          { entity: 'sensor.c', type: 'column', stack_group: 'g2' },
        ],
        { stacked: true },
      ),
      { hass: HASS },
    );
    const snap = await c.snapshot();
    expect(snap.stacked).toBe(true);
    expect(snap.series.map((s) => s.stackGroup)).toEqual(['g1', 'g1', 'g2']);
    expect(snap.series.map((s) => s.data)).toEqual([three(1, 2, 3), three(10, 20, 30), three(100, 200, 300)]);
  });

  test('stack_group is ignored when stacked is not set', async ({ cards }) => {
    const [c] = await cards.mount(
      card([
        { entity: 'sensor.power', type: 'column', stack_group: 'g1' },
        { entity: 'sensor.b', type: 'column', stack_group: 'g2' },
      ]),
      { hass: HASS },
    );
    const snap = await c.snapshot();
    expect(snap.stacked).toBe(false);
    expect(snap.series.map((s) => s.stackGroup)).toEqual([null, null]);
  });

  test('series without a stack_group report stackGroup null', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.power' }]), { hass: HASS });
    expect((await c.snapshot()).series[0].stackGroup).toBeNull();
  });
});
