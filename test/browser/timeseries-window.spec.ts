import { test, expect, NOW, H, M, D } from './fixture';

// Time window (graph_span, span) and per-series time shifts (offset, time_delta, extend_to), plus invert.
// Points are given as [minutes from NOW, value] and converted with `at`.

const at = (min: number) => NOW + min * M;
const pts = (...p: [number, number | null][]) => p.map(([m, v]) => [at(m), v] as [number, number | null]);
const card = (series: object[], extra: object = {}) => ({ type: 'custom:apexcharts-card', ...extra, series });
const ONE = { entities: { 'sensor.t': { history: pts([-40, 1], [-20, 2], [0, 3]) } } };

test.describe('graph_span', () => {
  test('default is 24h ending now; the window starts 1 ms after now - span', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.t' }]), { hass: ONE });
    // QUIRK: min is start + 1 ms (same as the smoke test).
    expect((await c.snapshot()).xaxis).toEqual({ min: NOW - 24 * H + 1, max: NOW });
  });

  test('2h', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.t' }], { graph_span: '2h' }), { hass: ONE });
    expect((await c.snapshot()).xaxis).toEqual({ min: NOW - 2 * H + 1, max: NOW });
  });
});

test.describe('span.start', () => {
  // Clock at Thursday 2026-01-15 12:07:30 UTC so that every unit has a distinct start.
  const T = Date.parse('2026-01-15T12:07:30Z');
  const u = (iso: string) => Date.parse(iso);
  const cases: [string, string | undefined, number, number][] = [
    ['minute', '1min', u('2026-01-15T12:07:00Z'), u('2026-01-15T12:08:00Z')],
    ['hour', '1h', u('2026-01-15T12:00:00Z'), u('2026-01-15T13:00:00Z')],
    ['day', undefined, u('2026-01-15T00:00:00Z'), u('2026-01-16T00:00:00Z')],
    // 'week' follows the default (en) locale: weeks start on Sunday.
    ['week', '7d', u('2026-01-11T00:00:00Z'), u('2026-01-18T00:00:00Z')],
    ['isoWeek', '7d', u('2026-01-12T00:00:00Z'), u('2026-01-19T00:00:00Z')],
    // QUIRK: graph_span '1month' is 30.4375 days, so the window ends on 31 Jan 10:30, not 1 Feb.
    ['month', '1month', u('2026-01-01T00:00:00Z'), u('2026-01-31T10:30:00Z')],
    // QUIRK: graph_span '1y' is 365.25 days, so the window ends on 1 Jan 2027 06:00.
    ['year', '1y', u('2026-01-01T00:00:00Z'), u('2027-01-01T06:00:00Z')],
  ];
  for (const [unit, span, min, max] of cases) {
    test(`${unit}: window starts at the start of the current ${unit} (no +1 ms) and lasts graph_span`, async ({
      cards,
    }) => {
      const [c] = await cards.mount(
        card([{ entity: 'sensor.t' }], { span: { start: unit }, ...(span ? { graph_span: span } : {}) }),
        { hass: ONE, now: T },
      );
      // QUIRK: unlike plain graph_span, span.start does not add 1 ms to min.
      expect((await c.snapshot()).xaxis).toEqual({ min, max });
    });
  }

  test('hour: the state in force at the start is fetched 1 ms before the window and the line is extended to the end', async ({
    cards,
  }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.t' }], { graph_span: '1h', span: { start: 'hour' } }), {
      hass: ONE,
    });
    // Window is 12:00 to 13:00. The card asks history from start - 1 ms, so the state in force then (2) is
    // reported at 11:59:59.999, just outside the visible range.
    expect((await c.snapshot()).series[0].data).toEqual([
      [NOW - 1, 2],
      [NOW, 3],
      [NOW + H, 3],
    ]);
  });
});

test.describe('span.end', () => {
  test('day: window ends at the next midnight and starts graph_span earlier + 1 ms', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.t' }], { span: { end: 'day' } }), { hass: ONE });
    const snap = await c.snapshot();
    expect(snap.xaxis).toEqual({
      min: Date.parse('2026-01-15T00:00:00Z') + 1,
      max: Date.parse('2026-01-16T00:00:00Z'),
    });
    // extend_to: end carries the last value to the end of the window, in the future.
    expect(snap.series[0].data).toEqual(pts([-40, 1], [-20, 2], [0, 3], [12 * 60, 3]));
  });
});

test.describe('span.offset', () => {
  test('shifts a graph_span window', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.t' }], { graph_span: '2h', span: { offset: '-1h' } }), {
      hass: ONE,
    });
    const snap = await c.snapshot();
    expect(snap.xaxis).toEqual({ min: NOW - 3 * H + 1, max: NOW - H });
    expect(snap.series[0].data).toEqual([]);
  });

  test('shifts a span.start window', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.t' }], { span: { start: 'day', offset: '-1d' } }), {
      hass: ONE,
    });
    expect((await c.snapshot()).xaxis).toEqual({
      min: Date.parse('2026-01-14T00:00:00Z'),
      max: Date.parse('2026-01-15T00:00:00Z'),
    });
  });
});

test.describe('offset (series)', () => {
  const YESTERDAY = {
    entities: {
      'sensor.y': {
        history: [
          [NOW - D - 40 * M, 1],
          [NOW - D - 20 * M, 2],
          [NOW - D, 3],
          [NOW - 30 * M, 99],
        ] as [number, number][],
      },
    },
  };

  test("draws the shifted period at today's times and appends the offset to the name", async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.y', offset: '-1d' }], { graph_span: '1h' }), {
      hass: YESTERDAY,
    });
    const snap = await c.snapshot();
    expect(snap.series[0].name).toBe('y (-1d)');
    expect(snap.series[0].data).toEqual(pts([-40, 1], [-20, 2], [0, 3]));
  });

  test('show.offset_in_name: false keeps the plain name', async ({ cards }) => {
    const [c] = await cards.mount(
      card([{ entity: 'sensor.y', offset: '-1d', show: { offset_in_name: false } }], { graph_span: '1h' }),
      { hass: YESTERDAY },
    );
    expect((await c.snapshot()).series[0].name).toBe('y');
  });
});

test.describe('time_delta', () => {
  test('moves fetched points by the delta without changing the window', async ({ cards }) => {
    const [c] = await cards.mount(
      card(
        [
          { entity: 'sensor.t', time_delta: '+30min' },
          { entity: 'sensor.t', time_delta: '-30min' },
        ],
        { graph_span: '1h' },
      ),
      { hass: ONE },
    );
    const snap = await c.snapshot();
    expect(snap.xaxis).toEqual({ min: NOW - H + 1, max: NOW });
    // +30 min: last point lands after the window end, so nothing is extended.
    expect(snap.series[0].data).toEqual(pts([-10, 1], [10, 2], [30, 3]));
    // -30 min: extend_to end adds the last value at the window end.
    expect(snap.series[1].data).toEqual(pts([-70, 1], [-50, 2], [-30, 3], [0, 3]));
  });
});

test.describe('extend_to', () => {
  // Clock at 12:10; span.end hour puts the window end at 13:00. Last point is at 12:00.
  const opts = { hass: ONE, now: NOW + 10 * M };
  const win = { graph_span: '2h', span: { end: 'hour' } };

  test('end (default) repeats the last value at the end of the window', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.t' }], win), opts);
    expect((await c.snapshot()).series[0].data).toEqual(pts([-40, 1], [-20, 2], [0, 3], [60, 3]));
  });

  test('now repeats the last value at the current time', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.t', extend_to: 'now' }], win), opts);
    expect((await c.snapshot()).series[0].data).toEqual(pts([-40, 1], [-20, 2], [0, 3], [10, 3]));
  });

  test('false does not extend', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.t', extend_to: false }], win), opts);
    expect((await c.snapshot()).series[0].data).toEqual(pts([-40, 1], [-20, 2], [0, 3]));
  });

  test('column series are never extended', async ({ cards }) => {
    const [c] = await cards.mount(card([{ entity: 'sensor.t', type: 'column', extend_to: 'end' }], win), opts);
    expect((await c.snapshot()).series[0].data).toEqual(pts([-40, 1], [-20, 2], [0, 3]));
  });
});

test.describe('invert', () => {
  test('negates every value and keeps nulls', async ({ cards }) => {
    const hass = { entities: { 'sensor.n': { history: pts([-40, 1], [-30, null], [-20, -2], [0, 0]) } } };
    const [c] = await cards.mount(
      card([{ entity: 'sensor.n', invert: true, extend_to: false }], { graph_span: '1h' }),
      { hass },
    );
    const data = (await c.snapshot()).series[0].data;
    expect(data.map(([t]) => t)).toEqual([at(-40), at(-30), at(-20), at(0)]);
    // 0 comes back as -0 from negation; compare numerically.
    expect(data.map(([, v]) => (v === null ? null : v + 0))).toEqual([-1, null, 2, 0]);
  });
});

test.describe('history fetch', () => {
  test('one history request per series, starting 1 ms before the window', async ({ cards }) => {
    await cards.mount(card([{ entity: 'sensor.t' }], { graph_span: '1h' }), { hass: ONE });
    const calls = (await cards.calls()).filter((c) => c.kind === 'callApi');
    expect(calls).toHaveLength(1);
    expect(decodeURIComponent(calls[0].path)).toContain(
      `history/period/${new Date(NOW - H).toISOString()}?filter_entity_id=sensor.t`,
    );
    expect(decodeURIComponent(calls[0].path)).toContain(`end_time=${new Date(NOW).toISOString()}`);
  });
});
