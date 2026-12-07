import { test, expect, NOW, H, M, series } from './fixture';

// Smoke test for the harness itself. Feature tests live in their own *.spec.ts files.
test('line chart: history is fetched, drawn and the header shows the last state', async ({ cards }) => {
  const [card] = await cards.mount(
    {
      type: 'custom:apexcharts-card',
      graph_span: '2h',
      header: { show: true, title: 'Smoke', show_states: true },
      series: [{ entity: 'sensor.temp' }],
    },
    {
      hass: {
        entities: {
          'sensor.temp': {
            attributes: { unit_of_measurement: '°C' },
            history: series(NOW - 2 * H, NOW, 30 * M, (_t, i) => 10 + i),
          },
        },
      },
    },
  );

  const snap = await card.snapshot();
  expect(snap.kind).toBe('line');
  // Characterised quirk: the window starts 1 ms after now - graph_span.
  expect(snap.xaxis).toEqual({ min: NOW - 2 * H + 1, max: NOW });
  expect(snap.series).toHaveLength(1);
  expect(snap.series[0].name).toBe('temp');
  expect(snap.series[0].data).toEqual([
    [NOW - 2 * H, 10],
    [NOW - 90 * M, 11],
    [NOW - H, 12],
    [NOW - 30 * M, 13],
    [NOW, 14],
  ]);

  const header = await card.header();
  expect(header.title).toBe('Smoke');
  expect(header.states).toEqual([{ value: '14', uom: '°C', name: 'temp', color: null, clickable: true }]);

  expect(await card.formatTooltip(0, NOW, 14)).toEqual({ x: expect.stringContaining('12:00:00'), y: '14 °C' });
});
