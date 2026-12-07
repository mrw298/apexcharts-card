import { test, expect, NOW, M } from './fixture';

// experimental.color_threshold on time-series charts.
// sensor.t has values 1, 3, 5 (min 1, max 5, so 1 unit = 25 % of the gradient height).
// Gradient offsets are measured from the top (max) down: offset = (max - value) * 100 / (max - min).

const at = (min: number) => NOW + min * M;
const HASS = {
  entities: {
    'sensor.t': {
      history: [
        [at(-40), 1],
        [at(-20), 3],
        [at(0), 5],
      ] as [number, number][],
    },
  },
};
const BLUE_RED = [
  { value: 0, color: '#0000ff' },
  { value: 3, color: '#ff0000' },
];
const card = (series: object[], extra: object = {}) => ({
  type: 'custom:apexcharts-card',
  graph_span: '1h',
  experimental: { color_threshold: true },
  ...extra,
  series,
});

test.describe('color_threshold: line and area (gradient)', () => {
  test('line: stops from the top, colours carry the opacity as alpha', async ({ cards }) => {
    const [c] = await cards.mount(
      card([
        { entity: 'sensor.t', color_threshold: BLUE_RED },
        { entity: 'sensor.t', opacity: 0.5, color_threshold: BLUE_RED },
      ]),
      { hass: HASS },
    );
    const [s0, s1] = (await c.snapshot()).series;
    expect(s0.fill).toBe('gradient');
    expect(s0.color).toBe('#ff9800');
    // Threshold 3 sits at (5-3)*25 = 50 %. Threshold 0 is below min, so its colour is interpolated towards
    // the next threshold at min: factor (3-1)/(3-0) = 2/3 from red to blue = #5500aa.
    // QUIRK: its offset is still computed from 0, giving 125 % (outside 0..100).
    expect(s0.gradientStops).toEqual([
      { offset: 50, color: '#ff0000ff', opacity: 1 },
      { offset: 125, color: '#5500aaff', opacity: 1 },
    ]);
    expect(s1.gradientStops).toEqual([
      { offset: 50, color: '#ff000080', opacity: 0.5 },
      { offset: 125, color: '#5500aa80', opacity: 0.5 },
    ]);
  });

  test('area: default opacity 0.7, threshold opacity is used and interpolated for out-of-range stops', async ({
    cards,
  }) => {
    const [c] = await cards.mount(
      card([
        {
          entity: 'sensor.t',
          type: 'area',
          color_threshold: [
            { value: 0, color: '#0000ff', opacity: 0.2 },
            { value: 3, color: '#ff0000' },
          ],
        },
      ]),
      { hass: HASS },
    );
    const s = (await c.snapshot()).series[0];
    expect(s.fill).toBe('gradient');
    expect(s.gradientStops).toHaveLength(2);
    // Area colours have no alpha suffix; opacity is separate.
    expect(s.gradientStops![0]).toEqual({ offset: 50, color: '#ff0000', opacity: 0.7 });
    expect(s.gradientStops![1]).toMatchObject({ offset: 125, color: '#5500aa' });
    // 0.2 at threshold 0 and 0.7 at threshold 3, interpolated at min (factor 2/3 from 0.7): 0.2 + 0.5 / 3.
    expect(s.gradientStops![1].opacity).toBeCloseTo(0.3667, 4);
  });

  test('area: thresholds exactly at min and max map to 100 % and 0 %', async ({ cards }) => {
    const [c] = await cards.mount(
      card([
        {
          entity: 'sensor.t',
          type: 'area',
          color_threshold: [
            { value: 1, color: '#0000ff' },
            { value: 5, color: '#ff0000', opacity: 0.1 },
          ],
        },
      ]),
      { hass: HASS },
    );
    expect((await c.snapshot()).series[0].gradientStops).toEqual([
      { offset: 0, color: '#ff0000', opacity: 0.1 },
      { offset: 100, color: '#0000ff', opacity: 0.7 },
    ]);
  });

  test('invert: offsets are mirrored and the stop order is not reversed', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.t', invert: true, color_threshold: BLUE_RED }]), {
      hass: HASS,
    });
    const s = (await c.snapshot()).series[0];
    expect(s.data.map(([, v]) => v)).toEqual([-1, -3, -5]);
    // offset = 100 - (max - value) * 25 with min/max of the un-inverted data. QUIRK: -25 is outside 0..100.
    expect(s.gradientStops).toEqual([
      { offset: -25, color: '#5500aaff', opacity: 1 },
      { offset: 50, color: '#ff0000ff', opacity: 1 },
    ]);
  });

  test('ignored without experimental.color_threshold', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.t', color_threshold: BLUE_RED }], { experimental: {} }), {
      hass: HASS,
    });
    const s = (await c.snapshot()).series[0];
    expect(s.fill).toBe('solid');
    expect(s.gradientStops).toBeNull();
    expect(s.color).toBe('#ff9800');
  });
});

test.describe('color_threshold: column and scatter (colour per value)', () => {
  test('column: colour of the highest threshold strictly below the value, else the first threshold', async ({
    cards,
  }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.t', type: 'column', color_threshold: BLUE_RED }, { entity: 'sensor.t' }]),
      { hass: HASS },
    );
    const [col, line] = (await c.snapshot()).series;
    expect(col.color).toBe('threshold');
    expect(col.fill).toBe('solid');
    expect(col.gradientStops).toBeNull();
    expect(line.color).toBe('#3498db');
    expect(await c.colorFor(0, -5)).toBe('#0000ff');
    expect(await c.colorFor(0, 2)).toBe('#0000ff');
    // QUIRK: the comparison is strict, so a value equal to a threshold keeps the previous colour.
    expect(await c.colorFor(0, 3)).toBe('#0000ff');
    expect(await c.colorFor(0, 3.1)).toBe('#ff0000');
  });

  test('scatter: thresholds are sorted by value; a threshold without colour uses the series colour', async ({
    cards,
  }) => {
    const [c] = await cards.mount(
      card(
        [
          {
            entity: 'sensor.t',
            color_threshold: [
              { value: 3, color: '#ff0000' },
              { value: 0, color: '#0000ff' },
            ],
          },
          { entity: 'sensor.t', color_threshold: [{ value: 2 }] },
        ],
        { chart_type: 'scatter' },
      ),
      { hass: HASS },
    );
    const snap = await c.snapshot();
    expect(snap.series.map((s) => s.color)).toEqual(['threshold', 'threshold']);
    expect(snap.series.map((s) => s.fill)).toEqual(['solid', 'solid']);
    expect(await c.colorFor(0, 1)).toBe('#0000ff');
    expect(await c.colorFor(0, 4)).toBe('#ff0000');
    expect(await c.colorFor(1, 1)).toBe('#3498db');
    expect(await c.colorFor(1, 5)).toBe('#3498db');
  });
});
