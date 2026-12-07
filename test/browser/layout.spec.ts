import { test, expect, NOW, M, CardHarness, overlaps } from './fixture';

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

test.describe('Chart parts do not overlap', () => {
  // 15 series with long-ish names: the legend wraps onto several rows.
  const MANY: Record<string, { history: [number, number][] }> = {};
  for (let k = 0; k < 15; k++) MANY[`sensor.room_${k}`] = { history: pts([18 + k / 3, 19, 20 - k / 4]) };
  const manySeries = Object.keys(MANY).map((entity) => ({ entity }));

  test('a legend wrapping onto several rows sits below the x-axis and its title', async ({ cards }) => {
    const [card] = await cards.mount(
      {
        type: 'custom:apexcharts-card',
        graph_span: '2h',
        apex_config: { xaxis: { title: { text: 'Time' } } },
        series: manySeries,
      },
      { hass: { entities: MANY } },
    );
    const { plot, legend, xAxis } = await card.layout();
    expect(legend).not.toBeNull();
    expect(xAxis).not.toBeNull();
    expect(legend!.height).toBeGreaterThan(40);
    expect(overlaps(legend!, plot)).toBe(false);
    expect(overlaps(legend!, xAxis!)).toBe(false);
  });

  test('a top legend (minimal layout) sits above the plot', async ({ cards }) => {
    const [card] = await cards.mount(
      { type: 'custom:apexcharts-card', graph_span: '2h', layout: 'minimal', series: manySeries },
      { hass: { entities: MANY } },
    );
    const { plot, legend } = await card.layout();
    expect(legend).not.toBeNull();
    expect(overlaps(legend!, plot)).toBe(false);
    expect(legend!.y).toBeLessThan(plot.y);
  });

  test('a legend item too long for one line wraps inside the card', async ({ cards }) => {
    const name = 'Solis inverter battery charge and discharge power today total';
    const [card] = await cards.mount(
      { type: 'custom:apexcharts-card', graph_span: '2h', series: [{ entity: 'sensor.a', name }, { entity: 'sensor.b' }] },
      { hass: HASS, width: 300 },
    );
    const { legend } = await card.layout();
    expect(legend!.x).toBeGreaterThanOrEqual(0);
    expect(legend!.x + legend!.width).toBeLessThanOrEqual((await card.snapshot()).size.width);
  });

  test('axis titles are drawn outside the plot', async ({ cards }) => {
    const [card] = await cards.mount(
      {
        type: 'custom:apexcharts-card',
        graph_span: '2h',
        apex_config: { xaxis: { title: { text: 'Time' } } },
        yaxis: [{ apex_config: { title: { text: 'Temperature (°C)' } } }],
        series: TWO,
      },
      { hass: HASS },
    );
    const { plot } = await card.layout();
    const x = await card.textBox('Time');
    const y = await card.textBox('Temperature (°C)');
    expect(x).not.toBeNull();
    expect(y).not.toBeNull();
    expect(x!.y).toBeGreaterThanOrEqual(plot.y + plot.height);
    expect(y!.x + y!.width).toBeLessThanOrEqual(plot.x);
    // Rotated to read upwards along the axis.
    expect(y!.height).toBeGreaterThan(y!.width);
  });
});

test.describe('y-axis ticks from apex_config', () => {
  const ticks = async (cards: CardHarness, yaxis: object) => {
    const [card] = await cards.mount(
      { type: 'custom:apexcharts-card', graph_span: '2h', yaxis: [yaxis], series: [{ entity: 'sensor.a' }] },
      { hass: HASS },
    );
    return (await card.layout()).yTicks;
  };

  test('tickAmount splits a fixed range into that many steps', async ({ cards }) => {
    expect(await ticks(cards, { min: 0, max: 30, apex_config: { tickAmount: 3 } })).toEqual([[0, 10, 20, 30]]);
  });

  test('stepSize that divides a fixed range sets the step', async ({ cards }) => {
    expect(await ticks(cards, { min: 0, max: 1000, apex_config: { stepSize: 250 } })).toEqual([[0, 250, 500, 750, 1000]]);
  });
});

test.describe('y annotation labels', () => {
  const mount = async (cards: CardHarness, label: object) => {
    const [card] = await cards.mount(
      {
        type: 'custom:apexcharts-card',
        graph_span: '2h',
        yaxis: [{ min: 0, max: 4 }],
        series: [{ entity: 'sensor.a' }],
        apex_config: { annotations: { yaxis: [{ y: 2, label: { text: 'Skimmer Bottom', ...label } }] } },
      },
      { hass: HASS },
    );
    return { plot: (await card.layout()).plot, text: (await card.textBox('Skimmer Bottom'))! };
  };

  test('default: the label ends at the right edge of the plot', async ({ cards }) => {
    const { plot, text } = await mount(cards, {});
    expect(Math.abs(text.x + text.width - (plot.x + plot.width))).toBeLessThanOrEqual(8);
  });

  test("position 'left' with offsetX: the label ends offsetX from the left edge", async ({ cards }) => {
    const { plot, text } = await mount(cards, { position: 'left', offsetX: 150 });
    expect(Math.abs(text.x + text.width - (plot.x + 150))).toBeLessThanOrEqual(8);
  });
});

test.describe('no data', () => {
  test('a series with no history: axes with a 0 to 6 scale and the Loading... text', async ({ cards }) => {
    const [card] = await cards.mount(
      { type: 'custom:apexcharts-card', graph_span: '2h', series: [{ entity: 'sensor.empty' }] },
      { hass: { entities: { 'sensor.empty': { state: 'unavailable', history: [] } } } },
    );
    const { xAxis, yTicks } = await card.layout();
    expect(xAxis).not.toBeNull();
    expect(yTicks[0][0]).toBe(0);
    expect(yTicks[0][yTicks[0].length - 1]).toBe(6);
    expect(await card.textBox('Loading...')).not.toBeNull();
  });
});
