import { test, expect, NOW, H, M, CardHarness } from './fixture';

// Values every 30 min, the last one at NOW. With graph_span 2h the window is (NOW - 2h, NOW].
const pts = (vals: number[], step = 30 * M, end = NOW): [number, number][] =>
  vals.map((v, i) => [end - (vals.length - 1 - i) * step, v]);

async function mountOne(cards: CardHarness, extra: object, vals: number[]) {
  const [card] = await cards.mount(
    { type: 'custom:apexcharts-card', graph_span: '2h', series: [{ entity: 'sensor.a' }], ...extra },
    { hass: { entities: { 'sensor.a': { history: pts(vals) } } } },
  );
  return card;
}

const axis = (over: object) => ({
  id: null,
  show: true,
  opposite: false,
  min: null,
  max: null,
  decimals: 1,
  series: [0],
  ...over,
});

test.describe('yaxis', () => {
  test('no yaxis config: one shared axis, library picks min/max, 1 decimal by default', async ({ cards }) => {
    const [card] = await cards.mount(
      { type: 'custom:apexcharts-card', graph_span: '2h', series: [{ entity: 'sensor.a' }, { entity: 'sensor.b' }] },
      { hass: { entities: { 'sensor.a': { history: pts([1, 2, 3]) }, 'sensor.b': { history: pts([7, 8, 9]) } } } },
    );
    const snap = await card.snapshot();
    expect(snap.yaxes).toEqual([axis({ series: [0, 1] })]);
    expect(snap.series.map((s) => s.yAxis)).toEqual([0, 0]);
  });

  test('no yaxis config: tick labels use 1 decimal for fractional data', async ({ cards }) => {
    const card = await mountOne(cards, {}, [1.25, 2.5, 3]);
    expect(await card.formatYAxis(0, 12.345)).toBe('12.3');
    expect(await card.formatYAxis(0, 12)).toBe('12.0');
  });

  test('single axis needs no id; fixed numeric min and max are passed through', async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ min: 0, max: 100 }] }, [10, 14, 8, 12, 11]);
    expect((await card.snapshot()).yaxes).toEqual([axis({ min: 0, max: 100 })]);
  });

  test("min/max 'auto' (or unset) use the data extremes of the axis' series", async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ min: 'auto' }] }, [10, 14, 8, 12, 11]);
    expect((await card.snapshot()).yaxes).toEqual([axis({ min: 8, max: 14 })]);
  });

  test('a fixed min with an auto max', async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ min: 0 }] }, [10, 14, 8, 12, 11]);
    expect((await card.snapshot()).yaxes).toEqual([axis({ min: 0, max: 14 })]);
  });

  test("soft bounds '~n': the bound wins when the data stays inside it", async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ min: '~5', max: '~20' }] }, [10, 14, 8, 12, 11]);
    expect((await card.snapshot()).yaxes).toEqual([axis({ min: 5, max: 20 })]);
  });

  test("soft bounds '~n': the data wins when it goes past the bound", async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ min: '~9', max: '~13' }] }, [10, 14, 8, 12, 11]);
    expect((await card.snapshot()).yaxes).toEqual([axis({ min: 8, max: 14 })]);
  });

  test("absolute offsets '|-n|' and '|+n|' are added to the data extremes", async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ min: '|-2|', max: '|+3|' }] }, [10, 14, 8, 12, 11]);
    expect((await card.snapshot()).yaxes).toEqual([axis({ min: 6, max: 17 })]);
  });

  test("absolute offset '|+n|' on min raises the min", async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ min: '|+1|' }] }, [10, 14, 8, 12, 11]);
    expect((await card.snapshot()).yaxes).toEqual([axis({ min: 9, max: 14 })]);
  });

  test('align_to rounds auto min down and auto max up to a multiple', async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ align_to: 10 }] }, [12, 37, 20, 25, 30]);
    expect((await card.snapshot()).yaxes).toEqual([axis({ min: 10, max: 40 })]);
  });

  test('align_to leaves a fixed min alone', async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ min: 3, align_to: 10 }] }, [12, 37, 20, 25, 30]);
    expect((await card.snapshot()).yaxes).toEqual([axis({ min: 3, max: 40 })]);
  });

  test('align_to with negative data', async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ align_to: 5 }] }, [-13, -7, -10, -8, -9]);
    // min -13 -> -15 as expected.
    // QUIRK: a negative max of -7 is "aligned" to +5 (= (-7 % 5) - (-7)), not to -5.
    expect((await card.snapshot()).yaxes).toEqual([axis({ min: -15, max: 5 })]);
  });

  test('decimals sets the tick label precision', async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ decimals: 3 }] }, [1.25, 2.5, 3]);
    expect((await card.snapshot()).yaxes[0].decimals).toBe(3);
    expect(await card.formatYAxis(0, 2.71828)).toBe('2.718');
  });

  test('decimals: 0 rounds tick labels to integers', async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ decimals: 0 }] }, [1.25, 2.5, 3]);
    expect(await card.formatYAxis(0, 12.6)).toBe('13');
  });

  test('decimals is ignored when every plotted value is an integer', async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ decimals: 3 }] }, [1, 2, 3]);
    // LIBRARY DEFAULT: with integer-only data, ApexCharts' default label formatter ignores the requested
    // decimals: whole tick values print with none and fractional ones with exactly 1.
    expect(await card.formatYAxis(0, 2)).toBe('2');
    expect(await card.formatYAxis(0, 2.71828)).toBe('2.7');
  });

  test('show: false hides the axis', async ({ cards }) => {
    const card = await mountOne(cards, { yaxis: [{ show: false }] }, [1, 2, 3]);
    expect((await card.snapshot()).yaxes).toEqual([axis({ show: false, min: 1, max: 3 })]);
  });

  test('invert: the axis auto range follows the inverted data', async ({ cards }) => {
    const card = await mountOne(
      cards,
      { yaxis: [{}], series: [{ entity: 'sensor.a', invert: true }] },
      [10, 14, 8, 12, 11],
    );
    const snap = await card.snapshot();
    expect(snap.series[0].data.map((p) => p[1])).toEqual([-10, -14, -8, -12, -11]);
    expect(snap.yaxes).toEqual([axis({ min: -14, max: -8 })]);
  });

  test('series offset: the axis auto range is computed over the offset window', async ({ cards }) => {
    // 7 points NOW-3h..NOW; offset -1h shows NOW-3h..NOW-1h (values 1..5) shifted forward by 1h.
    const card = await mountOne(
      cards,
      { yaxis: [{}], series: [{ entity: 'sensor.a', offset: '-1h' }] },
      [1, 2, 3, 4, 5, 6, 7],
    );
    const snap = await card.snapshot();
    expect(snap.series[0].data).toEqual([
      [NOW - 2 * H, 1],
      [NOW - 90 * M, 2],
      [NOW - H, 3],
      [NOW - 30 * M, 4],
      [NOW, 5],
    ]);
    expect(snap.yaxes).toEqual([axis({ min: 1, max: 5 })]);
  });

  test('auto range when an earlier series is not in the chart', async ({ cards }) => {
    const [card] = await cards.mount(
      {
        type: 'custom:apexcharts-card',
        graph_span: '2h',
        yaxis: [{}],
        series: [{ entity: 'sensor.hidden', show: { in_chart: false } }, { entity: 'sensor.a' }],
      },
      {
        hass: {
          entities: { 'sensor.hidden': { history: pts([100, 104, 102]) }, 'sensor.a': { history: pts([1, 5, 3]) } },
        },
      },
    );
    const snap = await card.snapshot();
    expect(snap.series.map((s) => s.name)).toEqual(['a']);
    // QUIRK: the axis range is computed from the series at the same index in the full `series` list
    // (sensor.hidden, 100..104), not from the plotted series (sensor.a, 1..5).
    expect(snap.yaxes).toEqual([axis({ min: 100, max: 104 })]);
  });
});

test.describe('yaxis: Multi-Y axis', () => {
  const multi = {
    type: 'custom:apexcharts-card',
    graph_span: '2h',
    yaxis: [
      { id: 'first', decimals: 0 },
      { id: 'second', opposite: true, decimals: 2 },
    ],
    series: [
      { entity: 'sensor.a', yaxis_id: 'first' },
      { entity: 'sensor.b', yaxis_id: 'second' },
      { entity: 'sensor.c', yaxis_id: 'first' },
    ],
  };
  const hass = {
    entities: {
      'sensor.a': { history: pts([1, 2, 3, 4, 5]) },
      'sensor.b': { history: pts([100, 200, 300, 400, 500.5]) },
      'sensor.c': { history: pts([-3, 0, 9, 1, 1.5]) },
    },
  };

  test('series map to axes by yaxis_id; each axis auto-ranges over its own series', async ({ cards }) => {
    const [card] = await cards.mount(multi, { hass });
    const snap = await card.snapshot();
    expect(snap.yaxes).toEqual([
      { id: 'first', show: true, opposite: false, min: -3, max: 9, decimals: 0, series: [0, 2] },
      { id: 'second', show: true, opposite: true, min: 100, max: 500.5, decimals: 2, series: [1] },
    ]);
    expect(snap.series.map((s) => s.yAxis)).toEqual([0, 1, 0]);
  });

  test('each axis formats its tick labels with its own decimals', async ({ cards }) => {
    const [card] = await cards.mount(multi, { hass });
    expect(await card.formatYAxis(0, 3.456)).toBe('3');
    expect(await card.formatYAxis(1, 3.456)).toBe('3.46');
  });

  test('show: false on one axis hides only that axis', async ({ cards }) => {
    const conf = { ...multi, yaxis: [{ id: 'first' }, { id: 'second', show: false }] };
    const [card] = await cards.mount(conf, { hass });
    expect((await card.snapshot()).yaxes.map((a) => a.show)).toEqual([true, false]);
  });

  test('fixed and auto bounds can be mixed across axes', async ({ cards }) => {
    const conf = {
      ...multi,
      yaxis: [
        { id: 'first', min: 0, max: 10 },
        { id: 'second', min: '~0' },
      ],
    };
    const [card] = await cards.mount(conf, { hass });
    expect((await card.snapshot()).yaxes.map((a) => [a.min, a.max])).toEqual([
      [0, 10],
      [0, 500.5],
    ]);
  });
});

test.describe('yaxis: configuration errors', () => {
  const errorOf = async (cards: CardHarness, conf: object) => {
    const [card] = await cards.mount(
      { type: 'custom:apexcharts-card', graph_span: '2h', ...conf },
      {
        hass: { entities: { 'sensor.a': { history: pts([1]) }, 'sensor.b': { history: pts([1]) } } },
        waitReady: false,
      },
    );
    return card.configError();
  };

  test('multiple axes: every series needs a yaxis_id', async ({ cards }) => {
    const err = await errorOf(cards, {
      yaxis: [{ id: 'a' }, { id: 'b' }],
      series: [{ entity: 'sensor.a', yaxis_id: 'a' }, { entity: 'sensor.b' }],
    });
    expect(err).toContain("Multiple yaxis detected: Some series are missing the 'yaxis_id' configuration.");
  });

  test('multiple axes: every axis needs an id', async ({ cards }) => {
    const err = await errorOf(cards, {
      yaxis: [{ id: 'a' }, {}],
      series: [
        { entity: 'sensor.a', yaxis_id: 'a' },
        { entity: 'sensor.b', yaxis_id: 'a' },
      ],
    });
    expect(err).toContain("Multiple yaxis detected: Some yaxis are missing an 'id'.");
  });

  test('an unknown yaxis_id is rejected', async ({ cards }) => {
    const err = await errorOf(cards, {
      yaxis: [{ id: 'a' }, { id: 'b' }],
      series: [
        { entity: 'sensor.a', yaxis_id: 'a' },
        { entity: 'sensor.b', yaxis_id: 'nope' },
      ],
    });
    expect(err).toContain("yaxis_id: nope doesn't exist.");
  });

  test('a malformed min/max string is rejected', async ({ cards }) => {
    const err = await errorOf(cards, { yaxis: [{ max: 'abc' }], series: [{ entity: 'sensor.a' }] });
    expect(err).toContain('Bad yaxis min/max format: abc');
  });
});
