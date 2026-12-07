import { test, expect, NOW, H, M, D, CardHarness } from './fixture';

const pts = (vals: number[], step = 30 * M, end = NOW): [number, number][] =>
  vals.map((v, i) => [end - (vals.length - 1 - i) * step, v]);

const SERVER_PARIS = {
  timeZone: 'Europe/Paris', // UTC+1 in January
  locale: { language: 'en', number_format: 'language', time_format: 'language', time_zone: 'server' },
};

async function mountOne(cards: CardHarness, extra: object, vals: number[], hassExtra: object = {}, step = 30 * M) {
  const [card] = await cards.mount(
    { type: 'custom:apexcharts-card', graph_span: '2h', series: [{ entity: 'sensor.a', color: '#ff0000' }], ...extra },
    { hass: { entities: { 'sensor.a': { history: pts(vals, step) } }, ...hassExtra } },
  );
  return card;
}

test.describe('now', () => {
  test('not shown by default', async ({ cards }) => {
    const card = await mountOne(cards, {}, [1, 2, 3]);
    expect((await card.snapshot()).annotations.xLines).toEqual([]);
  });

  test('show: true draws a vertical line at the current time in --primary-color, without a label', async ({
    cards,
  }) => {
    const card = await mountOne(cards, { now: { show: true } }, [1, 2, 3]);
    expect((await card.snapshot()).annotations.xLines).toEqual([{ x: NOW, label: null, color: '#03a9f4' }]);
  });

  test('color and label', async ({ cards }) => {
    const card = await mountOne(cards, { now: { show: true, color: 'red', label: 'Now' } }, [1, 2, 3]);
    // The colour is normalised to hex.
    expect((await card.snapshot()).annotations.xLines).toEqual([{ x: NOW, label: 'Now', color: '#ff0000' }]);
  });

  test('with span.offset the marker stays at the real now while the window moves', async ({ cards }) => {
    const card = await mountOne(cards, { now: { show: true }, span: { offset: '+1h' } }, [1, 2, 3]);
    const snap = await card.snapshot();
    expect(snap.xaxis).toEqual({ min: NOW - H + 1, max: NOW + H });
    expect(snap.annotations.xLines.map((l) => l.x)).toEqual([NOW]);
  });

  test('server time zone: marker, window and data are shifted by the server-to-browser offset', async ({ cards }) => {
    // Browser is UTC, server Europe/Paris (UTC+1): everything is drawn 1 h later than its UTC instant.
    const card = await mountOne(cards, { now: { show: true } }, [1, 2, 3], SERVER_PARIS);
    const snap = await card.snapshot();
    expect(snap.annotations.xLines.map((l) => l.x)).toEqual([NOW + H]);
    expect(snap.xaxis).toEqual({ min: NOW - 2 * H + 1 + H, max: NOW + H });
    expect(snap.series[0].data.slice(-1)).toEqual([[NOW + H, 3]]);
  });

  test('the marker only moves when the card updates', async ({ cards }) => {
    const card = await mountOne(cards, { now: { show: true } }, [1, 2, 3]);
    await cards.setNow(NOW + 5 * M);
    expect((await card.snapshot()).annotations.xLines.map((l) => l.x)).toEqual([NOW]);
    await cards.setStates({ 'sensor.a': { state: '4' } }, { at: NOW + 10 * M });
    expect((await card.snapshot()).annotations.xLines.map((l) => l.x)).toEqual([NOW + 10 * M]);
  });
});

test.describe('series show.extremas', () => {
  // min 8 at NOW-1h, max 14 at NOW-90m
  const VALS = [10, 14, 8, 12, 11];
  const minPt = { x: NOW - H, y: 8, label: '8', seriesIndex: 0, color: '#ff0000' };
  const maxPt = { x: NOW - 90 * M, y: 14, label: '14', seriesIndex: 0, color: '#ff0000' };
  // Time labels are extra points at the same place. Their colour is not asserted (the card sets none).
  const timePt = (x: number, y: number, label: string) => expect.objectContaining({ x, y, label, seriesIndex: 0 });
  const ext = (extremas: unknown, more: object = {}) => ({
    series: [{ entity: 'sensor.a', color: '#ff0000', show: { extremas }, ...more }],
  });

  test('true: a min and a max point labelled with the value, in the series colour, min first', async ({ cards }) => {
    const card = await mountOne(cards, ext(true), VALS);
    expect((await card.snapshot()).annotations.points).toEqual([minPt, maxPt]);
  });

  test("'min' shows only the min", async ({ cards }) => {
    const card = await mountOne(cards, ext('min'), VALS);
    expect((await card.snapshot()).annotations.points).toEqual([minPt]);
  });

  test("'max' shows only the max", async ({ cards }) => {
    const card = await mountOne(cards, ext('max'), VALS);
    expect((await card.snapshot()).annotations.points).toEqual([maxPt]);
  });

  test("'time' shows min and max, each followed by a time label (en: 12-hour clock)", async ({ cards }) => {
    const card = await mountOne(cards, ext('time'), VALS);
    expect((await card.snapshot()).annotations.points).toEqual([
      minPt,
      timePt(NOW - H, 8, '11:00:00 AM'),
      maxPt,
      timePt(NOW - 90 * M, 14, '10:30:00 AM'),
    ]);
  });

  test("'min+time' shows only the min and its time", async ({ cards }) => {
    const card = await mountOne(cards, ext('min+time'), VALS);
    expect((await card.snapshot()).annotations.points).toEqual([minPt, timePt(NOW - H, 8, '11:00:00 AM')]);
  });

  test("'max+time' shows only the max and its time", async ({ cards }) => {
    const card = await mountOne(cards, ext('max+time'), VALS);
    expect((await card.snapshot()).annotations.points).toEqual([maxPt, timePt(NOW - 90 * M, 14, '10:30:00 AM')]);
  });

  test('time label includes the date when the window spans more than one day', async ({ cards }) => {
    // graph_span 2d, points every 12 h: min 8 at NOW-1d.
    const card = await mountOne(cards, { graph_span: '2d', ...ext('min+time') }, VALS, {}, 12 * H);
    expect((await card.snapshot()).annotations.points).toEqual([
      { ...minPt, x: NOW - D },
      expect.objectContaining({ x: NOW - D, label: 'Jan 14, 2026, 12:00:00 PM' }),
    ]);
  });

  test('hours_12: false gives a 24-hour time label', async ({ cards }) => {
    const card = await mountOne(cards, { hours_12: false, ...ext('min+time') }, VALS);
    expect((await card.snapshot()).annotations.points[1].label).toBe('11:00:00');
  });

  test('locale changes the time label', async ({ cards }) => {
    const card = await mountOne(cards, { locale: 'fr', graph_span: '2d', ...ext('min+time') }, VALS, {}, 12 * H);
    // QUIRK: the 12/24-hour choice comes from the HA user's language (en here), not from `locale`,
    // so a French label gets an English-style 'PM'.
    expect((await card.snapshot()).annotations.points[1].label).toBe('14 janv. 2026, 12:00:00 PM');
  });

  test('value labels use float_precision (default 1)', async ({ cards }) => {
    const vals = [10, 14.5678, 8.3456, 12, 11];
    const def = await mountOne(cards, ext(true), vals);
    expect((await def.snapshot()).annotations.points.map((p) => p.label)).toEqual(['8.3', '14.6']);
    const two = await mountOne(cards, ext(true, { float_precision: 2 }), vals);
    expect((await two.snapshot()).annotations.points.map((p) => [p.y, p.label])).toEqual([
      [8.3456, '8.35'],
      [14.5678, '14.57'],
    ]);
  });

  test('invert: points sit on the inverted line but labels show the original values', async ({ cards }) => {
    const card = await mountOne(cards, ext(true, { invert: true }), VALS);
    expect((await card.snapshot()).annotations.points).toEqual([
      { ...minPt, y: -8 },
      { ...maxPt, y: -14 },
    ]);
  });

  test('series offset: extremas are taken from the offset window and drawn shifted with the data', async ({
    cards,
  }) => {
    // 7 points NOW-3h..NOW. offset -1h shows NOW-3h..NOW-1h = [10, 14, 8, 12, 11] moved 1h later.
    const card = await mountOne(cards, ext(true, { offset: '-1h' }), [10, 14, 8, 12, 11, 1, 99]);
    expect((await card.snapshot()).annotations.points).toEqual([minPt, maxPt]);
  });

  test('seriesIndex is the index among plotted series', async ({ cards }) => {
    const [card] = await cards.mount(
      {
        type: 'custom:apexcharts-card',
        graph_span: '2h',
        series: [
          { entity: 'sensor.b', show: { in_chart: false } },
          { entity: 'sensor.b' },
          { entity: 'sensor.a', color: '#ff0000', show: { extremas: 'max' } },
        ],
      },
      { hass: { entities: { 'sensor.a': { history: pts(VALS) }, 'sensor.b': { history: pts([1, 2]) } } } },
    );
    expect((await card.snapshot()).annotations.points).toEqual([{ ...maxPt, seriesIndex: 1 }]);
  });

  test('a value exactly at the window start is ignored', async ({ cards }) => {
    // 20 at NOW-2h is drawn (it is the first point) and the y-axis range includes it, but extremas skip it.
    const card = await mountOne(cards, { yaxis: [{}], ...ext('max') }, [20, 14, 8, 12, 11]);
    const snap = await card.snapshot();
    expect(snap.series[0].data[0]).toEqual([NOW - 2 * H, 20]);
    expect(snap.yaxes[0].max).toBe(20);
    // QUIRK: the window starts 1 ms after now - graph_span, so the point at its edge is not a candidate.
    expect(snap.annotations.points).toEqual([maxPt]);
  });
});
