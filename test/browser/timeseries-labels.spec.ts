import { test, expect, NOW, H, M } from './fixture';

// Text the user reads on a time-series chart: data labels, legend items and tooltips.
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
    'sensor.power': {
      attributes: { unit_of_measurement: 'W', friendly_name: 'Power' },
      history: three(1.25, 2.5, 3.75),
    },
    'sensor.big': { history: three(90, 3600, 3725.5) },
    'sensor.neg': { attributes: { unit_of_measurement: 'x' }, history: three(-1, 0, 3) },
    'sensor.g1a': { history: three(20, 30, 40) },
    'sensor.g1b': { history: three(1, 2, 3) },
    'sensor.g2': { history: three(4, 5, 6) },
    'sensor.empty': { state: 'unknown' },
  },
};
const card = (series: object[], extra: object = {}) => ({
  type: 'custom:apexcharts-card',
  graph_span: '1h',
  ...extra,
  series,
});

test.describe('show.datalabels', () => {
  test('off by default', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.power' }, { entity: 'sensor.big' }]), { hass: HASS });
    const snap = await c.snapshot();
    expect(snap.series.map((s) => s.dataLabelsEnabled)).toEqual([false, false]);
    expect(snap.dataLabels).toEqual([]);
  });

  test('true labels every point of that series only, with float_precision (default 1) and locale grouping', async ({
    cards,
  }) => {
    const [c] = await cards.mount(
      card([
        { entity: 'sensor.big', show: { datalabels: true } },
        { entity: 'sensor.big', float_precision: 0, show: { datalabels: true } },
        { entity: 'sensor.power' },
      ]),
      { hass: HASS },
    );
    const snap = await c.snapshot();
    expect(snap.series.map((s) => s.dataLabelsEnabled)).toEqual([true, true, false]);
    // extend_to adds no extra point here (last point is at the window end).
    expect(snap.dataLabels).toEqual(['90', '3,600', '3,725.5', '90', '3,600', '3,726']);
  });

  test('inverted series are labelled with the original (un-inverted) value', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.neg', invert: true, show: { datalabels: true } }]), {
      hass: HASS,
    });
    const snap = await c.snapshot();
    expect(snap.series[0].data.map(([, v]) => v)).toEqual([1, -0, -3]);
    expect(snap.dataLabels).toEqual(['-1', '0', '3']);
  });

  test("'total' on a stacked chart labels each stack with the sum of all series", async ({ cards }) => {
    const [c] = await cards.mount(
      card(
        [
          { entity: 'sensor.g1a', type: 'column', stack_group: 'g1', show: { datalabels: 'total' } },
          { entity: 'sensor.g1b', type: 'column', stack_group: 'g1' },
          { entity: 'sensor.g2', type: 'column', stack_group: 'g2' },
        ],
        { stacked: true },
      ),
      { hass: HASS, width: 800 },
    );
    const snap = await c.snapshot();
    expect(snap.series.map((s) => s.dataLabelsEnabled)).toEqual([true, false, false]);
    // QUIRK + LIBRARY DEFAULT: the total adds every series at that x, including stack group g2 (20+1+4,
    // 30+2+5, 40+3+6), not just the labelled series' own group (21, 32, 43). The card reads the library's
    // all-series stacked totals, so the port must compute this sum itself.
    expect(snap.dataLabels).toEqual(['25', '37', '49']);
  });
});

test.describe('legend', () => {
  test('a single series chart shows no legend items', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.power' }]), { hass: HASS });
    // LIBRARY DEFAULT: ApexCharts hides the legend for a single series (legend.showForSingleSeries: false);
    // the card does not set it, even though legend_value defaults to true.
    expect((await c.snapshot()).legend.items).toEqual([]);
  });

  test('items show name, last value with float_precision and unit; position bottom', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.power' }, { entity: 'sensor.big', float_precision: 0 }, { entity: 'sensor.big' }]),
      { hass: HASS },
    );
    const { legend } = await c.snapshot();
    expect(legend.show).toBe(true);
    expect(legend.position).toBe('bottom');
    // 3.75 with the default precision 1 is shown as 3.8.
    expect(legend.items).toEqual([
      { text: 'Power: 3.8 W', markerVisible: true, active: true },
      { text: 'big: 3,726', markerVisible: true, active: true },
      { text: 'big: 3,725.5', markerVisible: true, active: true },
    ]);
  });

  test('legend_value: false shows the name only', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.power', show: { legend_value: false } }, { entity: 'sensor.big' }]),
      { hass: HASS },
    );
    expect((await c.snapshot()).legend.items.map((i) => i.text)).toEqual(['Power', 'big: 3,725.5']);
  });

  test('in_legend: false leaves an empty legend item in place', async ({ cards }) => {
    const [c] = await cards.mount(
      card([
        { entity: 'sensor.power' },
        { entity: 'sensor.big', show: { in_legend: false } },
        { entity: 'sensor.neg' },
      ]),
      { hass: HASS },
    );
    expect((await c.snapshot()).legend.items.map((i) => i.text)).toEqual(['Power: 3.8 W', '', 'neg: 3 x']);
  });

  test('in_legend: false hides the legend marker', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.power' }, { entity: 'sensor.big', show: { in_legend: false } }]),
      { hass: HASS },
    );
    expect((await c.snapshot()).legend.items[1].markerVisible).toBe(false);
  });

  test('a series with no data shows N/A', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.empty' }, { entity: 'sensor.power' }]), { hass: HASS });
    const snap = await c.snapshot();
    expect(snap.series[0].data).toEqual([]);
    expect(snap.legend.items.map((i) => i.text)).toEqual(['empty: N/A', 'Power: 3.8 W']);
  });

  test('inverted series show the original (un-inverted) last value', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.neg', invert: true }, { entity: 'sensor.power' }]), {
      hass: HASS,
    });
    expect((await c.snapshot()).legend.items[0].text).toBe('neg: 3 x');
  });

  test('as_duration pretty-prints the value and drops the unit', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.big', show: { as_duration: 'second' } }, { entity: 'sensor.power' }]),
      { hass: HASS },
    );
    expect((await c.snapshot()).legend.items[0].text).toBe('big: 1h 2m 5s 500ms');
  });
});

test.describe('tooltip x', () => {
  test('span under 24h: time only, 12-hour clock for language en', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.power' }]), { hass: HASS });
    expect((await c.formatTooltip(0, NOW + 3 * H + 5 * 1000, 1)).x).toBe('3:00:05 PM');
  });

  test('span under 24h with hours_12: false: 24-hour time only', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.power' }], { hours_12: false }), { hass: HASS });
    expect((await c.formatTooltip(0, NOW + 3 * H + 5 * 1000, 1)).x).toBe('15:00:05');
  });

  test('span of 24h or more: date and time', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.power' }], { graph_span: '24h' }), { hass: HASS });
    expect((await c.formatTooltip(0, NOW + 3 * H, 1)).x).toBe('Jan 15, 2026, 3:00:00 PM');
  });

  test('span of 24h or more with hours_12: false', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.power' }], { graph_span: '2d', hours_12: false }), {
      hass: HASS,
    });
    expect((await c.formatTooltip(0, NOW + 3 * H, 1)).x).toBe('Jan 15, 2026, 15:00:00');
  });

  test('span.offset always uses date and time, even for a short span', async ({ cards }) => {
    // QUIRK: any span.offset switches to the long format, regardless of graph_span.
    const [c] = await cards.mount(card([{ entity: 'sensor.power' }], { span: { offset: '-1h' } }), { hass: HASS });
    expect((await c.formatTooltip(0, NOW, 1)).x).toBe('Jan 15, 2026, 12:00:00 PM');
  });

  test('locale changes the date language but not the 12/24-hour choice', async ({ cards }) => {
    // QUIRK: the 12-hour decision follows Home Assistant's language (en), not the card locale, so French
    // dates come out with AM/PM.
    const [c] = await cards.mount(card([{ entity: 'sensor.power' }], { graph_span: '2d', locale: 'fr' }), {
      hass: HASS,
    });
    expect((await c.formatTooltip(0, NOW, 1)).x).toBe('15 janv. 2026, 12:00:00 PM');
  });
});

test.describe('tooltip y', () => {
  test('value with float_precision (default 1) and unit', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.power' }, { entity: 'sensor.power', float_precision: 3 }, { entity: 'sensor.big' }]),
      { hass: HASS },
    );
    expect((await c.formatTooltip(0, NOW, 2.36)).y).toBe('2.4 W');
    expect((await c.formatTooltip(1, NOW, 2.34567)).y).toBe('2.346 W');
    expect((await c.formatTooltip(0, NOW, 1234.56)).y).toBe('1,234.6 W');
    // No unit: the trailing space is collapsed.
    expect((await c.formatTooltip(2, NOW, 7)).y).toBe('7');
  });

  test('locale does not change number formatting', async ({ cards }) => {
    // QUIRK: numbers follow Home Assistant's locale (en), not the card `locale`.
    const [c] = await cards.mount(card([{ entity: 'sensor.power' }], { locale: 'fr' }), { hass: HASS });
    expect((await c.formatTooltip(0, NOW, 1234.56)).y).toBe('1,234.6 W');
  });

  test('invert shows the original (un-inverted) value', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.neg', invert: true }]), { hass: HASS });
    expect((await c.formatTooltip(0, NOW, -3)).y).toBe('3 x');
    expect((await c.formatTooltip(0, NOW, 0)).y).toBe('0 x');
  });

  test('as_duration pretty-prints without unit', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.big', show: { as_duration: 'second' } }]), { hass: HASS });
    expect((await c.formatTooltip(0, NOW, 3725.5)).y).toBe('1h 2m 5s 500ms');
    expect((await c.formatTooltip(0, NOW, 90)).y).toBe('1m 30s');
    expect((await c.formatTooltip(0, NOW, 0)).y).toBe('0ms');
  });
});
