import { test, expect, NOW, H, M } from './fixture';

// Series visibility toggling and live updates on time-series charts.

const at = (min: number) => NOW + min * M;
const three = (a: number, b: number, c: number) =>
  [
    [at(-40), a],
    [at(-20), b],
    [at(0), c],
  ] as [number, number][];
const hass = () => ({
  entities: {
    'sensor.a': { attributes: { unit_of_measurement: 'W' }, history: three(1, 2, 3) },
    'sensor.b': { history: three(10, 20, 30) },
  },
});
const card = (series: object[], extra: object = {}) => ({
  type: 'custom:apexcharts-card',
  graph_span: '1h',
  ...extra,
  series,
});
const TWO_HIDDEN = card([{ entity: 'sensor.a' }, { entity: 'sensor.b', show: { hidden_by_default: true } }], {
  experimental: { hidden_by_default: true },
});

test.describe('hidden_by_default', () => {
  test('the series starts hidden and its legend item inactive', async ({ cards }) => {
    const [c] = await cards.mount(TWO_HIDDEN, { hass: hass() });
    const snap = await c.snapshot();
    expect(snap.series.map((s) => s.visible)).toEqual([true, false]);
    expect(snap.series[0].data).toEqual(three(1, 2, 3));
    // QUIRK + LIBRARY DEFAULT: the legend value of a hidden series reads N/A, not its last value, because the
    // card reads the library's live series values and the library empties them for hidden series.
    expect(snap.legend.items).toEqual([
      { text: 'a: 3 W', markerVisible: true, active: true },
      { text: 'b: N/A', markerVisible: true, active: false },
    ]);
  });

  test('ignored without experimental.hidden_by_default', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.a' }, { entity: 'sensor.b', show: { hidden_by_default: true } }]),
      { hass: hass() },
    );
    const snap = await c.snapshot();
    expect(snap.series.map((s) => s.visible)).toEqual([true, true]);
    expect(snap.legend.items.map((i) => i.active)).toEqual([true, true]);
  });
});

test.describe('legend click', () => {
  test('shows a hidden series with its data and legend value', async ({ cards }) => {
    const [c] = await cards.mount(TWO_HIDDEN, { hass: hass() });
    await c.clickLegend(1);
    const snap = await c.snapshot();
    expect(snap.series.map((s) => s.visible)).toEqual([true, true]);
    expect(snap.series[1].data).toEqual(three(10, 20, 30));
    expect(snap.legend.items[1]).toEqual({ text: 'b: 30', markerVisible: true, active: true });
  });

  test('hides a visible series; its legend value becomes N/A with the unit', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.a' }, { entity: 'sensor.b' }]), { hass: hass() });
    await c.clickLegend(0);
    const snap = await c.snapshot();
    expect(snap.series.map((s) => s.visible)).toEqual([false, true]);
    // QUIRK + LIBRARY DEFAULT: hidden series lose their legend value (N/A, unit kept); see hidden_by_default.
    expect(snap.legend.items[0]).toEqual({ text: 'a: N/A W', markerVisible: true, active: false });
  });

  test('a second click shows it again', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.a' }, { entity: 'sensor.b' }]), { hass: hass() });
    await c.clickLegend(0);
    await c.clickLegend(0);
    const snap = await c.snapshot();
    expect(snap.series.map((s) => s.visible)).toEqual([true, true]);
    expect(snap.series[0].data).toEqual(three(1, 2, 3));
    expect(snap.legend.items[0].text).toBe('a: 3 W');
  });
});

test.describe('live updates', () => {
  test('a state change refetches every series, appends the new point, moves the window and updates the legend', async ({
    cards,
  }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.a' }, { entity: 'sensor.b' }]), { hass: hass() });
    expect((await cards.calls()).filter((x) => x.kind === 'callApi')).toHaveLength(2);

    await cards.setStates({ 'sensor.a': { state: 7 } }, { at: at(10) });

    const snap = await c.snapshot();
    expect(snap.xaxis).toEqual({ min: at(10) - H + 1, max: at(10) });
    expect(snap.series[0].data).toEqual([...three(1, 2, 3), [at(10), 7]]);
    // sensor.b did not change but is refetched; extend_to end carries 30 to the new window end.
    expect(snap.series[1].data).toEqual([...three(10, 20, 30), [at(10), 30]]);
    expect(snap.legend.items.map((i) => i.text)).toEqual(['a: 7 W', 'b: 30']);
    expect((await cards.calls()).filter((x) => x.kind === 'callApi')).toHaveLength(4);
  });
});

test.describe('update_interval', () => {
  test('when hass arrives after the card is attached, the card never loads', async ({ cards }) => {
    // QUIRK: with update_interval, the first interval tick runs before the chart exists, leaves the card marked
    // as "updating" and every later tick is skipped. The harness attaches the card before giving it hass, so
    // the card stays on its loading spinner and never asks for history. Whether Home Assistant itself hits
    // this depends on the order in which it sets hass and attaches the card.
    await cards.mount(card([{ entity: 'sensor.a' }], { update_interval: '1s' }), { hass: hass(), waitReady: false });
    await expect(cards.settle(3000)).rejects.toThrow();
    expect(await cards.calls()).toEqual([]);
  });

  test('refetches history on every tick when hass is set before the card is attached', async ({ cards }) => {
    await cards.mount(card([{ entity: 'sensor.a' }], { update_interval: '1s' }), { hass: hass(), hassBeforeAttach: true });
    await expect.poll(async () => (await cards.calls()).length, { timeout: 5000 }).toBeGreaterThanOrEqual(2);
  });
});
