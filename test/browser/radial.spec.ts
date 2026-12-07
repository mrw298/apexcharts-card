import { test, expect, HassSpec } from './fixture';

// chart_type: radialBar. One bar per series, valued at the last state converted to a percentage
// of [min, max] (series `min` default 0, `max` default 100).

const hass = (a: number | string = 25, b: number | string = 60): HassSpec => ({
  entities: {
    'sensor.a': { state: a, attributes: { unit_of_measurement: 'kWh' } },
    'sensor.b': { state: b, attributes: { unit_of_measurement: 'W' } },
  },
});

const card = (seriesExtra: object[] = [{}, {}], extra: object = {}) => ({
  type: 'custom:apexcharts-card',
  chart_type: 'radialBar',
  header: { show: true, show_states: true },
  series: seriesExtra.map((s, i) => ({ entity: i === 0 ? 'sensor.a' : 'sensor.b', ...s })),
  ...extra,
});

test.describe('chart_type: radialBar', () => {
  test('without min/max the value is drawn as-is (0..100)', async ({ cards }) => {
    const [c] = await cards.mount(card(), { hass: hass() });
    const snap = await c.snapshot();
    expect(snap.kind).toBe('radialBar');
    expect(snap.xaxis).toBeNull();
    expect(snap.yaxes).toEqual([]);
    expect(snap.series.map((s) => [s.name, s.type, s.data])).toEqual([
      ['a', 'radialBar', [[0, 25]]],
      ['b', 'radialBar', [[1, 60]]],
    ]);
    expect(await cards.calls()).toEqual([]);
  });

  test('min/max map the value to a percentage: (value - min) * 100 / (max - min)', async ({ cards }) => {
    // a: (25 - 10) * 100 / (50 - 10) = 37.5. b: (60 - 0) * 100 / (200 - 0) = 30.
    const [c] = await cards.mount(card([{ min: 10, max: 50 }, { max: 200 }]), { hass: hass() });
    expect((await c.snapshot()).series.map((s) => s.data)).toEqual([[[0, 37.5]], [[1, 30]]]);
  });

  test('values outside min/max are not clamped', async ({ cards }) => {
    // QUIRK: 150 on a 0..100 scale gives 150 %, and -5 gives -5 %; the chart library decides how to draw it.
    const [c] = await cards.mount(card(), { hass: hass(150, -5) });
    expect((await c.snapshot()).series.map((s) => s.data)).toEqual([[[0, 150]], [[1, -5]]]);
  });

  test("legend shows the percentage with a '%' unit, not the entity unit", async ({ cards }) => {
    const [c] = await cards.mount(card([{ min: 10, max: 50 }, {}]), { hass: hass() });
    expect((await c.snapshot()).legend.items.map((i) => i.text)).toEqual(['a: 37.5 %', 'b: 60 %']);
  });

  test('the header shows the raw state and entity unit, not the percentage', async ({ cards }) => {
    const [c] = await cards.mount(card([{ min: 10, max: 50 }, {}]), { hass: hass() });
    expect((await c.header()).states.map((s) => [s.value, s.uom, s.name])).toEqual([
      ['25', 'kWh', 'a'],
      ['60', 'W', 'b'],
    ]);
  });

  test('float_precision rounds the legend percentage (default 1)', async ({ cards }) => {
    // a: (1 - 0) * 100 / 3 = 33.333...; b: 60.
    const [c] = await cards.mount(card([{ max: 3 }, { max: 3 * 60, float_precision: 3 }]), { hass: hass(1, 1) });
    const snap = await c.snapshot();
    expect(snap.series[0].data[0][1]).toBeCloseTo(33.333, 3);
    expect(snap.legend.items.map((i) => i.text)).toEqual(['a: 33.3 %', 'b: 0.556 %']);
  });

  test('colours follow the default list, then series color', async ({ cards }) => {
    const [c] = await cards.mount(card([{}, { color: 'green' }]), { hass: hass() });
    expect((await c.snapshot()).series.map((s) => s.color)).toEqual(['#ff9800', '#008000']);
  });

  test('data labels are enabled for every bar', async ({ cards }) => {
    const [c] = await cards.mount(card(), { hass: hass() });
    const snap = await c.snapshot();
    expect(snap.series.map((s) => s.dataLabelsEnabled)).toEqual([true, true]);
    // LIBRARY DEFAULT: with several bars nothing is labelled until a bar is hovered (the card only supplies
    // the value formatter; name/total label visibility are ApexCharts defaults).
    expect(snap.dataLabels).toEqual([]);
  });

  test('a single bar is labelled with its name and percentage', async ({ cards }) => {
    // LIBRARY DEFAULT: the name label is an ApexCharts default; the '37.5%' text is the card's formatter.
    const [c] = await cards.mount(card([{ min: 10, max: 50 }]), { hass: hass() });
    expect((await c.snapshot()).dataLabels).toEqual(['a', '37.5%']);
  });

  test('show.in_chart: false removes the bar but keeps the header state', async ({ cards }) => {
    const [c] = await cards.mount(card([{ show: { in_chart: false } }, {}]), { hass: hass() });
    const snap = await c.snapshot();
    expect(snap.series.map((s) => [s.name, s.data])).toEqual([['b', [[0, 60]]]]);
    expect((await c.header()).states.map((s) => s.name)).toEqual(['a', 'b']);
  });

  test('a state change updates the bar, legend and header', async ({ cards }) => {
    const [c] = await cards.mount(card([{ min: 0, max: 50 }, {}]), { hass: hass() });
    await cards.setStates({ 'sensor.a': { state: 40 } });
    const snap = await c.snapshot();
    expect(snap.series[0].data).toEqual([[0, 80]]);
    expect(snap.legend.items[0].text).toBe('a: 80 %');
    expect((await c.header()).states[0].value).toBe('40');
  });

  test('a non-numeric state is treated as 0 before the min/max conversion', async ({ cards }) => {
    // QUIRK: the missing value is replaced by 0 before the min/max conversion, so with min 10 / max 50
    // the bar shows (0 - 10) * 100 / 40 = -25 %.
    const [c] = await cards.mount(card([{ min: 10, max: 50 }, {}]), { hass: hass('unknown') });
    expect((await c.snapshot()).series[0].data).toEqual([[0, -25]]);
    expect((await c.header()).states[0].value).toBe('N/A');
  });
});
