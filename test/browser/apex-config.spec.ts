import { test, expect, NOW, H, M, CardHarness } from './fixture';

// apex_config is the contract for a future shim: every test here is tagged @shim.
const pts = (vals: number[], step = 30 * M, end = NOW): [number, number][] =>
  vals.map((v, i) => [end - (vals.length - 1 - i) * step, v]);

const HASS = {
  entities: { 'sensor.a': { history: pts([10, 14, 8, 12, 11]) }, 'sensor.b': { history: pts([1.5, 2, 3]) } },
};

async function mountWith(
  cards: CardHarness,
  extra: object,
  series: object[] = [{ entity: 'sensor.a', color: '#ff0000' }],
) {
  const [card] = await cards.mount(
    { type: 'custom:apexcharts-card', graph_span: '2h', series, ...extra },
    { hass: HASS },
  );
  return card;
}

test.describe('apex_config: annotations', () => {
  test('yaxis annotations become horizontal lines @shim', async ({ cards }) => {
    const card = await mountWith(cards, {
      apex_config: { annotations: { yaxis: [{ y: 12, borderColor: '#00ff00', label: { text: 'limit' } }] } },
    });
    expect((await card.snapshot()).annotations.yLines).toEqual([{ y: 12, label: 'limit', color: '#00ff00' }]);
  });

  test('xaxis annotations become vertical lines @shim', async ({ cards }) => {
    const card = await mountWith(cards, {
      apex_config: { annotations: { xaxis: [{ x: NOW - H, borderColor: '#0000ff', label: { text: 'x' } }] } },
    });
    expect((await card.snapshot()).annotations.xLines).toEqual([{ x: NOW - H, label: 'x', color: '#0000ff' }]);
  });

  test('xaxis annotations are drawn after the now marker @shim', async ({ cards }) => {
    const card = await mountWith(cards, {
      now: { show: true, label: 'Now' },
      apex_config: { annotations: { xaxis: [{ x: NOW - H, borderColor: '#0000ff', label: { text: 'x' } }] } },
    });
    expect((await card.snapshot()).annotations.xLines).toEqual([
      { x: NOW, label: 'Now', color: '#03a9f4' },
      { x: NOW - H, label: 'x', color: '#0000ff' },
    ]);
  });

  test('point annotations are appended after extremas @shim', async ({ cards }) => {
    const card = await mountWith(
      cards,
      {
        apex_config: {
          annotations: {
            points: [{ x: NOW - 30 * M, y: 12, label: { text: 'p' }, marker: { strokeColor: '#00ff00' } }],
          },
        },
      },
      [{ entity: 'sensor.a', color: '#ff0000', show: { extremas: true } }],
    );
    expect((await card.snapshot()).annotations.points).toEqual([
      { x: NOW - H, y: 8, label: '8', seriesIndex: 0, color: '#ff0000' },
      { x: NOW - 90 * M, y: 14, label: '14', seriesIndex: 0, color: '#ff0000' },
      { x: NOW - 30 * M, y: 12, label: 'p', seriesIndex: null, color: '#00ff00' },
    ]);
  });
});

test.describe('apex_config: yaxis', () => {
  test('labels.formatter given as an EVAL: function formats y-axis labels @shim', async ({ cards }) => {
    const card = await mountWith(cards, {
      apex_config: { yaxis: { labels: { formatter: "EVAL:function(v) { return v.toFixed(3) + ' kW'; }" } } },
    });
    expect(await card.formatYAxis(0, 1.5)).toBe('1.500 kW');
  });

  test('a yaxis object is merged with the card default of 1 decimal @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { yaxis: { opposite: true, min: 0 } } });
    expect((await card.snapshot()).yaxes).toEqual([
      { id: null, show: true, opposite: true, min: 0, max: null, decimals: 1, series: [0] },
    ]);
  });

  test('a yaxis array gives one axis per entry, without the card default decimals @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { yaxis: [{ min: 0 }, { opposite: true, max: 5 }] } }, [
      { entity: 'sensor.a' },
      { entity: 'sensor.b' },
    ]);
    const snap = await card.snapshot();
    expect(snap.yaxes).toEqual([
      { id: null, show: true, opposite: false, min: 0, max: null, decimals: null, series: [0] },
      { id: null, show: true, opposite: true, max: 5, min: null, decimals: null, series: [1] },
    ]);
    expect(snap.series.map((s) => s.yAxis)).toEqual([0, 1]);
  });

  test('the card yaxis option replaces apex_config.yaxis @shim', async ({ cards }) => {
    const card = await mountWith(cards, { yaxis: [{ min: 0 }], apex_config: { yaxis: { opposite: true } } });
    expect((await card.snapshot()).yaxes).toEqual([
      { id: null, show: true, opposite: false, min: 0, max: 14, decimals: 1, series: [0] },
    ]);
  });

  test('yaxis[].apex_config: EVAL: label formatter @shim', async ({ cards }) => {
    const card = await mountWith(cards, {
      yaxis: [{ apex_config: { labels: { formatter: "EVAL:function(v) { return '<' + v + '>'; }" } } }],
    });
    expect(await card.formatYAxis(0, 7)).toBe('<7>');
  });

  test('yaxis[].apex_config: decimalsInFloat overrides decimals @shim', async ({ cards }) => {
    const card = await mountWith(cards, { yaxis: [{ decimals: 0, apex_config: { decimalsInFloat: 2 } }] }, [
      { entity: 'sensor.b' },
    ]);
    expect((await card.snapshot()).yaxes[0].decimals).toBe(2);
    expect(await card.formatYAxis(0, 3.14159)).toBe('3.14');
  });
});

test.describe('apex_config: legend', () => {
  const TWO = [{ entity: 'sensor.a' }, { entity: 'sensor.b' }];

  test('legend.position @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { legend: { position: 'right' } } }, TWO);
    expect((await card.snapshot()).legend.position).toBe('right');
  });

  test('legend.show: false @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { legend: { show: false } } }, TWO);
    const snap = await card.snapshot();
    expect(snap.legend.show).toBe(false);
    expect(snap.legend.items).toEqual([]);
  });

  test('legend.position overrides layout: minimal @shim', async ({ cards }) => {
    const card = await mountWith(cards, { layout: 'minimal', apex_config: { legend: { position: 'left' } } }, TWO);
    expect((await card.snapshot()).legend.position).toBe('left');
  });
});

test.describe('apex_config: stroke, fill, chart', () => {
  test('stroke.width as a number applies to every series @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { stroke: { width: 2 } } }, [
      { entity: 'sensor.a' },
      { entity: 'sensor.b' },
    ]);
    expect((await card.snapshot()).series.map((s) => s.strokeWidth)).toEqual([2, 2]);
  });

  test('stroke.width as an array is appended to the card widths @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { stroke: { width: [2, 1] } } }, [
      { entity: 'sensor.a' },
      { entity: 'sensor.b' },
    ]);
    // QUIRK: arrays in apex_config are concatenated to the card's own arrays ([5, 5] + [2, 1]),
    // so a per-series array has no visible effect.
    expect((await card.snapshot()).series.map((s) => s.strokeWidth)).toEqual([5, 5]);
  });

  test('stroke.curve @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { stroke: { curve: 'stepline' } } });
    expect((await card.snapshot()).series[0].curve).toBe('stepline');
  });

  test('fill.type gradient and fill.opacity @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { fill: { type: 'gradient', opacity: 0.3 } } });
    const s = (await card.snapshot()).series[0];
    expect([s.fill, s.opacity, s.gradientStops]).toEqual(['gradient', 0.3, null]);
  });

  test('chart.stacked @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { chart: { stacked: true } } }, [
      { entity: 'sensor.a' },
      { entity: 'sensor.b' },
    ]);
    expect((await card.snapshot()).stacked).toBe(true);
  });

  test('chart.height @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { chart: { height: 200 } } });
    expect((await card.snapshot()).size).toEqual({ width: 400, height: 200 });
  });

  test('dataLabels.enabled alone draws no data labels @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { dataLabels: { enabled: true } } });
    const snap = await card.snapshot();
    // QUIRK: the card restricts data labels to series with show.datalabels, so enabling them only through
    // apex_config shows nothing.
    expect(snap.series[0].dataLabelsEnabled).toBe(false);
    expect(snap.dataLabels).toEqual([]);
  });
});

test.describe('apex_config: xaxis and tooltip', () => {
  test('xaxis.min/max are overridden by the card window @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { xaxis: { min: NOW - H, max: NOW + H } } });
    expect((await card.snapshot()).xaxis).toEqual({ min: NOW - 2 * H + 1, max: NOW });
  });

  // When tooltip.x.format is set the card drops its own x formatter and the format string is used instead.
  test('tooltip.x.format sets the tooltip date format @shim', async ({ cards }) => {
    const card = await mountWith(cards, { apex_config: { tooltip: { x: { format: 'dd MMM HH:mm' } } } });
    expect((await card.formatTooltip(0, NOW - 30 * M, 12)).x).toBe('15 Jan 11:30');
  });
});
