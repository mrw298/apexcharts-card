import { test, expect, NOW, H, M, CardHarness } from './fixture';

const pts = (vals: number[], step = 30 * M, end = NOW): [number, number][] =>
  vals.map((v, i) => [end - (vals.length - 1 - i) * step, v]);

const HASS = {
  entities: {
    'sensor.a': { history: pts([1, 2, 3, 4, 5]) },
    'sensor.b': { history: pts([10, 20, 30, 40, 50]) },
  },
};

async function mountBrush(cards: CardHarness, extra: object, series?: object[]) {
  const [card] = await cards.mount(
    {
      type: 'custom:apexcharts-card',
      graph_span: '2h',
      experimental: { brush: true },
      series: series ?? [{ entity: 'sensor.a' }, { entity: 'sensor.b', show: { in_brush: true, in_chart: false } }],
      ...extra,
    },
    { hass: HASS },
  );
  return card;
}

test.describe('brush experimental feature', () => {
  test('the brush shows only in_brush series; in_chart: false keeps a series out of the main chart', async ({
    cards,
  }) => {
    const snap = await (await mountBrush(cards, {})).snapshot();
    expect(snap.series.map((s) => s.name)).toEqual(['a']);
    expect(snap.brush!.series.map(({ name, data }) => ({ name, data }))).toEqual([{ name: 'b', data: pts([10, 20, 30, 40, 50]) }]);
  });

  test('the brush spans graph_span; the default selection is the last quarter of it', async ({ cards }) => {
    const snap = await (await mountBrush(cards, {})).snapshot();
    expect(snap.brush!.xaxis).toEqual({ min: NOW - 2 * H + 1, max: NOW });
    expect(snap.brush!.selection).toEqual({ min: NOW - 30 * M, max: NOW });
  });

  test('the main chart x range follows the brush selection', async ({ cards }) => {
    const snap = await (await mountBrush(cards, {})).snapshot();
    expect(snap.xaxis).toEqual({ min: NOW - 30 * M, max: NOW });
  });

  test('brush.selection_span sets the initial selection', async ({ cards }) => {
    const snap = await (await mountBrush(cards, { brush: { selection_span: '1h' } })).snapshot();
    expect(snap.brush!.selection).toEqual({ min: NOW - H, max: NOW });
    expect(snap.xaxis).toEqual({ min: NOW - H, max: NOW });
  });

  test('in_brush with in_chart left at its default shows the series in both charts', async ({ cards }) => {
    const snap = await (
      await mountBrush(cards, {}, [{ entity: 'sensor.a', show: { in_brush: true } }, { entity: 'sensor.b' }])
    ).snapshot();
    expect(snap.series.map((s) => s.name)).toEqual(['a', 'b']);
    expect(snap.brush!.series.map((s) => s.name)).toEqual(['a']);
  });

  test('a selection at the end of the window follows new data', async ({ cards }) => {
    const card = await mountBrush(cards, {});
    await cards.setStates({ 'sensor.a': { state: '6' } }, { at: NOW + 10 * M });
    const snap = await card.snapshot();
    expect(snap.brush!.xaxis).toEqual({ min: NOW + 10 * M - 2 * H + 1, max: NOW + 10 * M });
    expect(snap.brush!.selection).toEqual({ min: NOW + 10 * M - 30 * M, max: NOW + 10 * M });
  });

  test('experimental.brush without any in_brush series draws no brush and a full-width main chart', async ({
    cards,
  }) => {
    const snap = await (await mountBrush(cards, {}, [{ entity: 'sensor.a' }])).snapshot();
    expect(snap.brush).toBeNull();
    expect(snap.xaxis).toEqual({ min: NOW - 2 * H + 1, max: NOW });
  });

  test('show.in_brush without experimental.brush draws no brush', async ({ cards }) => {
    const snap = await (
      await mountBrush(cards, { experimental: {} }, [
        { entity: 'sensor.a' },
        { entity: 'sensor.b', show: { in_brush: true } },
      ])
    ).snapshot();
    expect(snap.brush).toBeNull();
    expect(snap.series.map((s) => s.name)).toEqual(['a', 'b']);
  });

  test('the brush is 120 px high by default @shim', async ({ cards }) => {
    const snap = await (await mountBrush(cards, {})).snapshot();
    expect(snap.brush!.size.height).toBe(120);
  });

  test('brush.apex_config is applied to the brush chart only @shim', async ({ cards }) => {
    const snap = await (
      await mountBrush(cards, { brush: { apex_config: { chart: { height: '200px' }, stroke: { width: 1 } } } })
    ).snapshot();
    expect(snap.brush!.size.height).toBe(200);
    expect(snap.brush!.series.map((s) => s.strokeWidth)).toEqual([1]);
    expect(snap.series.map((s) => s.strokeWidth)).toEqual([5]);
  });
});
