import { test, expect, NOW, M, CardHarness } from './fixture';

const pts = (vals: number[], step = 30 * M, end = NOW): [number, number][] =>
  vals.map((v, i) => [end - (vals.length - 1 - i) * step, v]);

const HASS = { entities: { 'sensor.a': { history: pts([1, 2, 3]) }, 'sensor.b': { history: pts([4, 5, 6]) } } };
const TWO = [{ entity: 'sensor.a' }, { entity: 'sensor.b' }];

test.describe('Layouts', () => {
  test('default layout: legend at the bottom, y-axis shown', async ({ cards }) => {
    const [card] = await cards.mount({ type: 'custom:apexcharts-card', graph_span: '2h', series: TWO }, { hass: HASS });
    const snap = await card.snapshot();
    expect(snap.legend.show).toBe(true);
    expect(snap.legend.position).toBe('bottom');
    expect(snap.yaxes.map((a) => a.show)).toEqual([true]);
  });

  test('minimal: legend at the top, y-axis hidden', async ({ cards }) => {
    const [card] = await cards.mount(
      { type: 'custom:apexcharts-card', graph_span: '2h', layout: 'minimal', series: TWO },
      { hass: HASS },
    );
    const snap = await card.snapshot();
    expect(snap.legend.show).toBe(true);
    expect(snap.legend.position).toBe('top');
    expect(snap.legend.items.map((i) => i.text)).toEqual(['a: 3', 'b: 6']);
    expect(snap.yaxes.map((a) => a.show)).toEqual([false]);
  });

  test('minimal with a card yaxis config shows the y-axis again', async ({ cards }) => {
    const [card] = await cards.mount(
      { type: 'custom:apexcharts-card', graph_span: '2h', layout: 'minimal', yaxis: [{ min: 0 }], series: TWO },
      { hass: HASS },
    );
    const snap = await card.snapshot();
    // QUIRK: `yaxis[].show` defaults to true and overrides the minimal layout's hidden axis.
    expect(snap.yaxes.map((a) => [a.show, a.min, a.max])).toEqual([[true, 0, 6]]);
    expect(snap.legend.position).toBe('top');
  });
});

test.describe('Sections Views: section_mode', () => {
  const conf = { type: 'custom:apexcharts-card', graph_span: '2h', series: TWO };

  test('without section_mode the chart keeps its own height inside a fixed-height container', async ({ cards }) => {
    const [card] = await cards.mount(conf, { hass: HASS, height: 500 });
    // LIBRARY DEFAULT: the card sets no height; 248 px is ApexCharts' automatic width / 1.61 for 400 px.
    expect((await card.snapshot()).size).toEqual({ width: 400, height: 248 });
  });

  test('section_mode: true makes the chart fill a fixed-height container', async ({ cards }) => {
    const [card] = await cards.mount({ ...conf, section_mode: true }, { hass: HASS, height: 500 });
    expect((await card.snapshot()).size).toEqual({ width: 400, height: 500 });
  });

  test('section_mode: true follows the container height', async ({ cards }) => {
    const [card] = await cards.mount({ ...conf, section_mode: true }, { hass: HASS, height: 300 });
    expect((await card.snapshot()).size).toEqual({ width: 400, height: 300 });
  });
});

test.describe('locale and hours_12', () => {
  const tooltipX = async (cards: CardHarness, extra: object, hass: object = {}) => {
    const [card] = await cards.mount(
      { type: 'custom:apexcharts-card', graph_span: '2h', series: [{ entity: 'sensor.a' }], ...extra },
      { hass: { ...HASS, ...hass } },
    );
    return (await card.formatTooltip(0, NOW, 1)).x;
  };

  test('default (HA language en): time only for spans under 24h, 12-hour clock', async ({ cards }) => {
    expect(await tooltipX(cards, {})).toBe('12:00:00 PM');
  });

  test('hours_12: false forces a 24-hour clock', async ({ cards }) => {
    expect(await tooltipX(cards, { hours_12: false })).toBe('12:00:00');
  });

  test('hours_12: true forces a 12-hour clock for a 24-hour language', async ({ cards }) => {
    expect(
      await tooltipX(
        cards,
        { hours_12: true },
        {
          language: 'de',
          locale: { language: 'de', number_format: 'language', time_format: 'language', time_zone: 'local' },
        },
      ),
    ).toBe('12:00:00 PM');
  });

  test('HA language de with time_format language: 24-hour clock', async ({ cards }) => {
    expect(
      await tooltipX(
        cards,
        {},
        {
          language: 'de',
          locale: { language: 'de', number_format: 'language', time_format: 'language', time_zone: 'local' },
        },
      ),
    ).toBe('12:00:00');
  });

  test("HA time_format '24' overrides the language", async ({ cards }) => {
    expect(
      await tooltipX(
        cards,
        {},
        { locale: { language: 'en', number_format: 'language', time_format: '24', time_zone: 'local' } },
      ),
    ).toBe('12:00:00');
  });

  test('locale: fr formats dates in French but keeps the HA language clock', async ({ cards }) => {
    // QUIRK: the 12/24-hour choice follows the HA user's language (en), not `locale`.
    expect(await tooltipX(cards, { locale: 'fr', graph_span: '2d' })).toBe('15 janv. 2026, 12:00:00 PM');
  });

  test('locale: fr with hours_12: false', async ({ cards }) => {
    expect(await tooltipX(cards, { locale: 'fr', hours_12: false, graph_span: '2d' })).toBe('15 janv. 2026, 12:00:00');
  });

  test('spans of 24h or more include the date', async ({ cards }) => {
    expect(await tooltipX(cards, { graph_span: '24h' })).toBe('Jan 15, 2026, 12:00:00 PM');
  });

  test('a span.offset includes the date even for short spans', async ({ cards }) => {
    expect(await tooltipX(cards, { span: { offset: '-1h' } })).toBe('Jan 15, 2026, 12:00:00 PM');
  });
});

test.describe('locale fallback', () => {
  test("an unknown locale falls back to the browser's locale, not HA's language", async ({ cards }) => {
    const mount = async (extra: object) => {
      const [card] = await cards.mount(
        { type: 'custom:apexcharts-card', graph_span: '2h', series: [{ entity: 'sensor.a' }], ...extra },
        { hass: HASS },
      );
      return card.formatTooltip(0, NOW, 1);
    };
    // QUIRK: Intl falls back to the browser locale (en-GB in playwright.config.ts: lowercase "pm"), while the
    // 12-hour choice still follows HA's language (en). Without `locale` the card uses HA's 'en': "PM".
    expect((await mount({ locale: 'xx' })).x).toBe('12:00:00 pm');
    expect((await mount({})).x).toBe('12:00:00 PM');
  });
});
