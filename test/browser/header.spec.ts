import { test, expect, NOW, H, M, D, HassSpec, Value } from './fixture';

// header options and per-series header display (show.in_header, name_in_header, ...), on a line chart.
// sensor.temp: 10 at now-1h, then 12.3456 at now-30min. Last state 12.3456.

const temp = (last: Value = 12.3456, extra: Record<string, unknown> = {}) => ({
  attributes: { unit_of_measurement: '°C', ...extra },
  history: [
    [NOW - H, 10],
    [NOW - 30 * M, last],
  ] as [number, Value][],
});

const hass = (): HassSpec => ({
  entities: {
    'sensor.temp': temp(),
    'sensor.hum': { attributes: { unit_of_measurement: '%' }, history: [[NOW - H, 40]] },
  },
});

const card = (header: object | undefined, series: object[] = [{ entity: 'sensor.temp' }], extra: object = {}) => ({
  type: 'custom:apexcharts-card',
  graph_span: '2h',
  ...(header ? { header } : {}),
  series,
  ...extra,
});

const STATES = { show: true, show_states: true };

test.describe('header', () => {
  test('header.show defaults to false: no title and no states', async ({ cards }) => {
    const [c] = await cards.mount(card(undefined), { hass: hass() });
    const h = await c.header();
    expect(h.title).toBeNull();
    expect(h.states).toEqual([]);
  });

  test('header.show: false hides title and states even when configured', async ({ cards }) => {
    const [c] = await cards.mount(card({ show: false, title: 'T', show_states: true }), { hass: hass() });
    const h = await c.header();
    expect(h.title).toBeNull();
    expect(h.states).toEqual([]);
  });

  test('header.title is shown above the chart', async ({ cards }) => {
    const [c] = await cards.mount(card({ show: true, title: 'Living room' }), { hass: hass() });
    const h = await c.header();
    expect(h.title).toBe('Living room');
    // show_states defaults to false.
    expect(h.states).toEqual([]);
  });

  test('header.show_states: one state per series with value, unit and name', async ({ cards }) => {
    const [c] = await cards.mount(card(STATES, [{ entity: 'sensor.temp' }, { entity: 'sensor.hum' }]), { hass: hass() });
    expect((await c.header()).states).toEqual([
      { value: '12.3', uom: '°C', name: 'temp', color: null, clickable: true },
      { value: '40', uom: '%', name: 'hum', color: null, clickable: true },
    ]);
  });

  test('header.colorize_states uses the series colours', async ({ cards }) => {
    const [c] = await cards.mount(
      card({ ...STATES, colorize_states: true }, [
        { entity: 'sensor.temp' },
        { entity: 'sensor.hum' },
        { entity: 'sensor.hum', color: 'red' },
      ]),
      { hass: hass() },
    );
    // The default first colour is passed through as a CSS variable; hex colours read back as rgb().
    expect((await c.header()).states.map((s) => s.color)).toEqual(['var(--accent-color)', 'rgb(52, 152, 219)', 'red']);
  });

  test('header.floating takes the header out of the layout, over the chart', async ({ cards }) => {
    const [normal, floating] = await cards.mount(
      [card({ ...STATES, title: 'T' }), card({ ...STATES, title: 'T', floating: true })],
      { hass: hass() },
    );
    const n = (await normal.locator.boundingBox())!;
    const f = (await floating.locator.boundingBox())!;
    const fTitle = (await floating.headerTitle().boundingBox())!;
    // Same chart, but the floating card is shorter by (at least) the header height.
    expect(n.height - f.height).toBeGreaterThan(fTitle.height);
    expect((await floating.header()).title).toBe('T');
  });

  test('header.standard_format renders the title as the standard card header', async ({ cards }) => {
    const [c] = await cards.mount(card({ show: true, title: 'Std', standard_format: true }), { hass: hass() });
    // The title is read from the card's standard header, not the custom title element.
    expect((await c.header()).title).toBe('Std');
    await expect(c.headerTitle()).toHaveCount(0);
  });

  test('header.standard_format with show_states still shows the states', async ({ cards }) => {
    const [c] = await cards.mount(card({ ...STATES, title: 'Std', standard_format: true }), { hass: hass() });
    const h = await c.header();
    expect(h.title).toBe('Std');
    expect(h.states.map((s) => s.value)).toEqual(['12.3']);
    await expect(c.headerTitle()).toHaveCount(0);
  });

  test('float_precision rounds the header value (default 1)', async ({ cards }) => {
    const [c] = await cards.mount(
      card(STATES, [
        { entity: 'sensor.temp' },
        { entity: 'sensor.temp', float_precision: 2 },
        { entity: 'sensor.temp', float_precision: 0 },
      ]),
      { hass: hass() },
    );
    expect((await c.header()).states.map((s) => s.value)).toEqual(['12.3', '12.35', '12']);
  });

  test('unit overrides the entity unit', async ({ cards }) => {
    const [c] = await cards.mount(card(STATES, [{ entity: 'sensor.temp', unit: 'K' }]), { hass: hass() });
    expect((await c.header()).states[0].uom).toBe('K');
  });

  test('show.as_duration pretty-prints the value and hides the unit', async ({ cards }) => {
    const h = hass();
    h.entities['sensor.temp'] = temp(345);
    const [c] = await cards.mount(card(STATES, [{ entity: 'sensor.temp', show: { as_duration: 'minute' } }]), { hass: h });
    expect((await c.header()).states[0]).toMatchObject({ value: '5h 45m', uom: null });
  });

  test('attribute series show the attribute value', async ({ cards }) => {
    const h = hass();
    h.entities['sensor.pump'] = {
      state: 'on',
      attributes: { power: 55 },
      history: [
        [NOW - H, 'on', { power: 40 }],
        [NOW - 30 * M, 'on', { power: 55 }],
      ],
    };
    const [c] = await cards.mount(card(STATES, [{ entity: 'sensor.pump', attribute: 'power' }]), { hass: h });
    expect((await c.header()).states[0]).toMatchObject({ value: '55', name: 'pump' });
  });

  test('offset series show the last value inside the offset window, with the offset in the name', async ({ cards }) => {
    const h = hass();
    // Yesterday: 5 then 6. Today: 99 (outside the -1d window).
    h.entities['sensor.temp'] = {
      attributes: { unit_of_measurement: '°C' },
      history: [
        [NOW - D - H, 5],
        [NOW - D - 30 * M, 6],
        [NOW - 10 * M, 99],
      ],
    };
    const [c] = await cards.mount(card(STATES, [{ entity: 'sensor.temp', offset: '-1d' }]), { hass: h });
    expect((await c.header()).states[0]).toMatchObject({ value: '6', name: 'temp (-1d)' });
  });

  test('offset series with show.offset_in_name: false keep the plain name', async ({ cards }) => {
    const h = hass();
    h.entities['sensor.temp'] = { attributes: { unit_of_measurement: '°C' }, history: [[NOW - D - H, 5]] };
    const [c] = await cards.mount(
      card(STATES, [{ entity: 'sensor.temp', offset: '-1d', show: { offset_in_name: false } }]),
      { hass: h },
    );
    expect((await c.header()).states[0]).toMatchObject({ value: '5', name: 'temp' });
  });
});

test.describe('series show.in_header', () => {
  test('in_header: false hides that series only', async ({ cards }) => {
    const [c] = await cards.mount(
      card(STATES, [{ entity: 'sensor.temp', show: { in_header: false } }, { entity: 'sensor.hum' }]),
      { hass: hass() },
    );
    expect((await c.header()).states.map((s) => s.name)).toEqual(['hum']);
  });

  test("in_header: true shows the last value after the card's processing (transform)", async ({ cards }) => {
    const [c] = await cards.mount(card(STATES, [{ entity: 'sensor.temp', transform: 'return x * 2;' }]), {
      hass: hass(),
    });
    // 12.3456 * 2 = 24.6912
    expect((await c.header()).states[0].value).toBe('24.7');
  });

  test("in_header: 'raw' shows the entity state, bypassing the card's processing", async ({ cards }) => {
    const [c] = await cards.mount(
      card(STATES, [{ entity: 'sensor.temp', transform: 'return x * 2;', show: { in_header: 'raw' } }]),
      { hass: hass() },
    );
    expect((await c.header()).states[0].value).toBe('12.3');
  });

  test("in_header: 'raw' updates as soon as the state changes, before the chart refreshes", async ({ cards }) => {
    const [c] = await cards.mount(
      card(STATES, [
        { entity: 'sensor.temp', show: { in_header: 'raw' } },
        { entity: 'sensor.temp', name: 'processed' },
      ]),
      { hass: hass() },
    );
    await cards.setStates({ 'sensor.temp': { state: 20 } }, { wait: false });
    await expect.poll(async () => (await c.header()).states[0].value).toBe('20');
    // The processed state still shows the old value until the update_delay has passed.
    expect((await c.header()).states[1].value).toBe('12.3');
    await cards.settle();
    expect((await c.header()).states[1].value).toBe('20');
  });

  test("in_header: 'before_now' / 'after_now' show the values either side of now", async ({ cards }) => {
    const gen = `return [[${NOW - 2 * H}, 1], [${NOW - H}, 2], [${NOW + H}, 3], [${NOW + 2 * H}, 4]];`;
    const [c] = await cards.mount(
      card(STATES, [
        { entity: 'sensor.temp', name: 'before', data_generator: gen, show: { in_header: 'before_now' } },
        { entity: 'sensor.temp', name: 'after', data_generator: gen, show: { in_header: 'after_now' } },
        { entity: 'sensor.temp', name: 'last', data_generator: gen },
      ]),
      { hass: hass() },
    );
    expect((await c.header()).states.map((s) => [s.name, s.value])).toEqual([
      ['before', '2'],
      ['after', '3'],
      ['last', '4'],
    ]);
  });

  test("in_header: 'after_now' with no future value shows N/A", async ({ cards }) => {
    const [c] = await cards.mount(card(STATES, [{ entity: 'sensor.temp', show: { in_header: 'after_now' } }]), {
      hass: hass(),
    });
    expect((await c.header()).states[0].value).toBe('N/A');
  });
});

test.describe('series show.name_in_header / null_in_header / zero_in_header', () => {
  test('name_in_header: false hides the name under the value', async ({ cards }) => {
    const [c] = await cards.mount(card(STATES, [{ entity: 'sensor.temp', show: { name_in_header: false } }]), {
      hass: hass(),
    });
    expect((await c.header()).states[0]).toMatchObject({ value: '12.3', name: null });
  });

  test('a null last value shows N/A by default', async ({ cards }) => {
    const h = hass();
    h.entities['sensor.temp'] = temp(null);
    const [c] = await cards.mount(card(STATES), { hass: h });
    expect((await c.header()).states[0]).toMatchObject({ value: 'N/A', uom: '°C' });
  });

  test('null_in_header: false hides the state when the value is null', async ({ cards }) => {
    const h = hass();
    h.entities['sensor.temp'] = temp(null);
    const [c] = await cards.mount(
      card(STATES, [{ entity: 'sensor.temp', show: { null_in_header: false } }, { entity: 'sensor.hum' }]),
      { hass: h },
    );
    expect((await c.header()).states.map((s) => s.name)).toEqual(['hum']);
  });

  test('a zero value shows 0 by default', async ({ cards }) => {
    const h = hass();
    h.entities['sensor.temp'] = temp(0);
    const [c] = await cards.mount(card(STATES), { hass: h });
    expect((await c.header()).states[0].value).toBe('0');
  });

  test('zero_in_header: false hides the state when the value is 0', async ({ cards }) => {
    const h = hass();
    h.entities['sensor.temp'] = temp(0);
    const [c] = await cards.mount(
      card(STATES, [{ entity: 'sensor.temp', show: { zero_in_header: false } }, { entity: 'sensor.hum' }]),
      { hass: h },
    );
    expect((await c.header()).states.map((s) => s.name)).toEqual(['hum']);
  });
});

test.describe('series show.header_color_threshold', () => {
  const thresholds = [
    { value: 0, color: '#0000ff' },
    { value: 20, color: '#ff0000' },
  ];
  const mountWith = async (cards: any, value: number, opts: { experimental?: boolean; flag?: boolean; type?: string } = {}) => {
    const h = hass();
    h.entities['sensor.temp'] = temp(value);
    const [c] = await cards.mount(
      card(
        { ...STATES, colorize_states: true },
        [
          {
            entity: 'sensor.temp',
            color: '#00ff00',
            ...(opts.type ? { type: opts.type } : {}),
            color_threshold: thresholds,
            show: { header_color_threshold: opts.flag ?? true },
          },
        ],
        opts.experimental === false ? {} : { experimental: { color_threshold: true } },
      ),
      { hass: h },
    );
    return (await c.header()).states[0].color;
  };

  test('between two thresholds the colour is interpolated', async ({ cards }) => {
    // 10 is halfway from blue (0) to red (20): #7f007f.
    expect(await mountWith(cards, 10)).toBe('rgb(127, 0, 127)');
  });

  test('below the first threshold the first colour is used', async ({ cards }) => {
    expect(await mountWith(cards, -5)).toBe('rgb(0, 0, 255)');
  });

  test('above the last threshold the last colour is used', async ({ cards }) => {
    expect(await mountWith(cards, 30)).toBe('rgb(255, 0, 0)');
  });

  test('column series are not interpolated: the lower threshold colour is used', async ({ cards }) => {
    expect(await mountWith(cards, 10, { type: 'column' })).toBe('rgb(0, 0, 255)');
  });

  test('without header_color_threshold the series colour is used', async ({ cards }) => {
    expect(await mountWith(cards, 10, { flag: false })).toBe('rgb(0, 255, 0)');
  });

  test('without experimental.color_threshold the series colour is used', async ({ cards }) => {
    expect(await mountWith(cards, 10, { experimental: false })).toBe('rgb(0, 255, 0)');
  });
});
