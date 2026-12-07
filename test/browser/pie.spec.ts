import { test, expect, NOW, H, HassSpec } from './fixture';

// chart_type: pie and donut. Both draw one slice per series, valued at the series' last state.
// pie and donut behave identically in the card, so every test runs for both.

const hass = (): HassSpec => ({
  entities: {
    'sensor.a': { attributes: { unit_of_measurement: 'kWh' }, history: [[NOW - H, 9], [NOW - 60000, 1]] },
    'sensor.b': { attributes: { unit_of_measurement: 'kWh' }, history: [[NOW - H, 9], [NOW - 60000, 3]] },
  },
});

const card = (chart_type: string, extra: object = {}, seriesExtra: object[] = [{}, {}]) => ({
  type: 'custom:apexcharts-card',
  chart_type,
  header: { show: true, show_states: true },
  series: [
    { entity: 'sensor.a', ...seriesExtra[0] },
    { entity: 'sensor.b', ...seriesExtra[1] },
  ],
  ...extra,
});

for (const kind of ['pie', 'donut'] as const) {
  test.describe(`chart_type: ${kind}`, () => {
    test('one slice per series, valued at the last state and named after the entity', async ({ cards }) => {
      const [c] = await cards.mount(card(kind), { hass: hass() });
      const snap = await c.snapshot();
      expect(snap.kind).toBe(kind);
      expect(snap.xaxis).toBeNull();
      expect(snap.yaxes).toEqual([]);
      expect(snap.series.map((s) => [s.name, s.type, s.data])).toEqual([
        ['a', kind, [[0, 1]]],
        ['b', kind, [[1, 3]]],
      ]);
    });

    test('the current entity state is used and no history is fetched', async ({ cards }) => {
      const h = hass();
      // The state differs from the last history point: the state wins.
      h.entities['sensor.a'].state = 7;
      const [c] = await cards.mount(card(kind), { hass: h });
      expect((await c.snapshot()).series[0].data).toEqual([[0, 7]]);
      expect(await cards.calls()).toEqual([]);
    });

    test('legend shows "name: value unit" for each slice', async ({ cards }) => {
      const [c] = await cards.mount(card(kind), { hass: hass() });
      const snap = await c.snapshot();
      expect(snap.legend.show).toBe(true);
      expect(snap.legend.position).toBe('bottom');
      expect(snap.legend.items.map((i) => i.text)).toEqual(['a: 1 kWh', 'b: 3 kWh']);
    });

    test('series name and unit override the entity ones', async ({ cards }) => {
      const [c] = await cards.mount(card(kind, {}, [{ name: 'Solar', unit: 'Wh' }, {}]), { hass: hass() });
      const snap = await c.snapshot();
      expect(snap.series[0].name).toBe('Solar');
      expect(snap.legend.items[0].text).toBe('Solar: 1 Wh');
    });

    test('colours: default colour list, then color_list, then series color', async ({ cards }) => {
      const [def] = await cards.mount(card(kind), { hass: hass() });
      // Default list starts with var(--accent-color) (resolved to the page value) then #3498db.
      expect((await def.snapshot()).series.map((s) => s.color)).toEqual(['#ff9800', '#3498db']);

      const [custom] = await cards.mount(card(kind, { color_list: ['#00ff00', 'blue'] }, [{}, { color: 'red' }]), {
        hass: hass(),
      });
      expect((await custom.snapshot()).series.map((s) => s.color)).toEqual(['#00ff00', '#ff0000']);
    });

    test('show.datalabels unset: slices are labelled with their value', async ({ cards }) => {
      const [c] = await cards.mount(card(kind), { hass: hass() });
      const snap = await c.snapshot();
      // QUIRK: README says datalabels defaults to false, but pie/donut label every slice unless it is
      // explicitly false.
      expect(snap.series.map((s) => s.dataLabelsEnabled)).toEqual([true, true]);
      expect(snap.dataLabels).toEqual(['1', '3']);
    });

    test('show.datalabels: true labels the slice with its value', async ({ cards }) => {
      const [c] = await cards.mount(card(kind, {}, [{ show: { datalabels: true } }, { show: { datalabels: true } }]), {
        hass: hass(),
      });
      expect((await c.snapshot()).dataLabels).toEqual(['1', '3']);
    });

    test("show.datalabels: 'percent' labels the slice with its share of the total", async ({ cards }) => {
      const [c] = await cards.mount(
        card(kind, {}, [{ show: { datalabels: 'percent' } }, { show: { datalabels: 'percent' } }]),
        { hass: hass() },
      );
      // 1 / (1 + 3) = 25 %, 3 / 4 = 75 %. No % sign is added.
      expect((await c.snapshot()).dataLabels).toEqual(['25', '75']);
    });

    test('show.datalabels: false hides the label of that slice only', async ({ cards }) => {
      const [c] = await cards.mount(card(kind, {}, [{ show: { datalabels: false } }, {}]), { hass: hass() });
      expect((await c.snapshot()).dataLabels).toEqual(['3']);
    });

    test('float_precision rounds the legend, value label, percent label and header', async ({ cards }) => {
      const h = hass();
      h.entities['sensor.a'].state = 1.256;
      h.entities['sensor.b'].state = 2;
      const [c] = await cards.mount(
        card(kind, {}, [{ float_precision: 2 }, { show: { datalabels: 'percent' }, float_precision: 0 }]),
        { hass: h },
      );
      const snap = await c.snapshot();
      // The slice keeps the full value; only the display is rounded.
      expect(snap.series[0].data).toEqual([[0, 1.256]]);
      expect(snap.legend.items.map((i) => i.text)).toEqual(['a: 1.26 kWh', 'b: 2 kWh']);
      // 2 / 3.256 = 61.4 % rounded to 0 decimals.
      expect(snap.dataLabels).toEqual(['1.26', '61']);
      expect((await c.header()).states.map((s) => s.value)).toEqual(['1.26', '2']);
    });

    test('default float_precision is 1', async ({ cards }) => {
      const h = hass();
      h.entities['sensor.a'].state = 1.256;
      const [c] = await cards.mount(card(kind), { hass: h });
      const snap = await c.snapshot();
      expect(snap.legend.items[0].text).toBe('a: 1.3 kWh');
      expect(snap.dataLabels[0]).toBe('1.3');
      expect((await c.header()).states[0].value).toBe('1.3');
    });

    test('show.in_chart: false removes the slice but keeps the header state', async ({ cards }) => {
      const [c] = await cards.mount(card(kind, {}, [{ show: { in_chart: false } }, {}]), { hass: hass() });
      const snap = await c.snapshot();
      expect(snap.series.map((s) => [s.name, s.data, s.color])).toEqual([['b', [[0, 3]], '#3498db']]);
      expect(snap.legend.items.map((i) => i.text)).toEqual(['b: 3 kWh']);
      expect((await c.header()).states.map((s) => [s.name, s.value])).toEqual([
        ['a', '1'],
        ['b', '3'],
      ]);
    });

    test('a state change updates the slice, legend and header', async ({ cards }) => {
      const [c] = await cards.mount(card(kind), { hass: hass() });
      await cards.setStates({ 'sensor.a': { state: 5 } });
      const snap = await c.snapshot();
      expect(snap.series.map((s) => s.data)).toEqual([[[0, 5]], [[1, 3]]]);
      expect(snap.legend.items[0].text).toBe('a: 5 kWh');
      expect(snap.dataLabels).toEqual(['5', '3']);
      expect((await c.header()).states[0].value).toBe('5');
    });

    test('a non-numeric state draws a 0 slice and N/A in the header', async ({ cards }) => {
      const h = hass();
      h.entities['sensor.a'].state = 'unavailable';
      const [c] = await cards.mount(card(kind), { hass: h });
      const snap = await c.snapshot();
      // QUIRK: a missing value becomes a 0 slice rather than being left out.
      expect(snap.series[0].data).toEqual([[0, 0]]);
      expect(snap.legend.items[0].text).toBe('a: 0 kWh');
      expect((await c.header()).states[0]).toMatchObject({ value: 'N/A', uom: 'kWh' });
    });

    test('with group_by, history is fetched; an entity without history draws 0 and N/A', async ({ cards }) => {
      const h = hass();
      // sensor.b has a state but no recorder history.
      h.entities['sensor.b'] = { state: 4, attributes: { unit_of_measurement: 'kWh' } };
      const groupBy = { group_by: { func: 'last', duration: '1h' } };
      const [c] = await cards.mount(card(kind, {}, [groupBy, groupBy]), { hass: h });
      const calls = await cards.calls();
      expect(calls.map((x) => x.kind)).toEqual(['callApi', 'callApi']);
      const snap = await c.snapshot();
      // sensor.a: last bucket holds the last history value (1). sensor.b: nothing fetched.
      // QUIRK: the current state (4) of an entity without history is ignored once group_by is set.
      expect(snap.series.map((s) => s.data)).toEqual([[[0, 1]], [[1, 0]]]);
      expect((await c.header()).states.map((s) => s.value)).toEqual(['1', 'N/A']);
    });
  });
}

test.describe('experimental.color_threshold on pie, donut and radialBar', () => {
  for (const kind of ['pie', 'donut', 'radialBar'] as const) {
    test(`${kind}: slice colour follows the thresholds (strictly above each value)`, async ({ cards }) => {
      const thresholds = [
        { value: 0, color: '#0000ff' },
        { value: 2, color: '#ff0000' },
      ];
      const [c] = await cards.mount(
        card(kind, { experimental: { color_threshold: true } }, [{ color_threshold: thresholds }, {}]),
        { hass: hass() },
      );
      const snap = await c.snapshot();
      expect(snap.series[0].color).toBe('threshold');
      expect(snap.series[1].color).not.toBe('threshold');
      expect(await c.colorFor(0, 1)).toBe('#0000ff');
      expect(await c.colorFor(0, 2)).toBe('#0000ff');
      expect(await c.colorFor(0, 3)).toBe('#ff0000');
    });
  }
});
