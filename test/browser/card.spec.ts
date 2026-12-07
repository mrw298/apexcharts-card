import { test, expect, NOW, H, M, HassSpec } from './fixture';
import * as fs from 'fs';
import * as path from 'path';

// The card shell: main `show` options, missing-entity warning, config errors, config_templates,
// `cache` and `update_delay`.

const VERSION = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')).version;
const PREFIX = `/// apexcharts-card version ${VERSION} /// `;

const hass = (): HassSpec => ({
  entities: {
    'sensor.temp': {
      attributes: { unit_of_measurement: '°C' },
      history: [
        [NOW - H, 10],
        [NOW - 30 * M, 12],
      ],
    },
  },
});

const card = (extra: object = {}, series: object[] = [{ entity: 'sensor.temp' }]) => ({
  type: 'custom:apexcharts-card',
  graph_span: '2h',
  header: { show: true, show_states: true },
  series,
  ...extra,
});

const historyCalls = async (cards: any) =>
  (await cards.calls()).filter((c: any) => c.kind === 'callApi').map((c: any) => decodeURIComponent(c.path));

test.describe('show.loading', () => {
  test('defaults to true: a spinner shows while an update is pending', async ({ cards }) => {
    const [c] = await cards.mount(card(), { hass: hass() });
    expect((await c.header()).loading).toBe(false);
    await cards.setStates({ 'sensor.temp': { state: 13 } }, { wait: false });
    // The card waits update_delay (1.5 s) before refreshing; the spinner is up meanwhile.
    await expect.poll(async () => (await c.header()).loading).toBe(true);
    await cards.settle();
    expect((await c.header()).loading).toBe(false);
  });

  test('show.loading: false never shows the spinner', async ({ cards }) => {
    const [c] = await cards.mount(card({ show: { loading: false } }), { hass: hass() });
    await cards.setStates({ 'sensor.temp': { state: 13 } }, { wait: false });
    // Still inside the 1.5 s delay: the old value is shown, without a spinner.
    expect((await c.header()).states[0].value).toBe('12');
    expect((await c.header()).loading).toBe(false);
    await cards.settle();
    expect((await c.header()).states[0].value).toBe('13');
  });
});

test.describe('show.last_updated', () => {
  const at = Date.parse('2026-01-15T15:04:05Z');
  const h = (): HassSpec => ({
    entities: { 'sensor.temp': { attributes: { unit_of_measurement: '°C' }, history: [[at - H, 10]] } },
  });

  test('defaults to false: not shown', async ({ cards }) => {
    const [c] = await cards.mount(card(), { hass: h(), now: at });
    expect((await c.header()).lastUpdated).toBeNull();
  });

  test('shows the date and time of the last update (12 h for language en)', async ({ cards }) => {
    const [c] = await cards.mount(card({ show: { last_updated: true } }), { hass: h(), now: at });
    expect((await c.header()).lastUpdated).toBe('Jan 15, 2026, 3:04:05 PM');
  });

  test('hours_12: false shows a 24 h time', async ({ cards }) => {
    const [c] = await cards.mount(card({ show: { last_updated: true }, hours_12: false }), { hass: h(), now: at });
    expect((await c.header()).lastUpdated).toBe('Jan 15, 2026, 15:04:05');
  });

  test('locale changes the date format but not the 12/24 h choice', async ({ cards }) => {
    const [c] = await cards.mount(card({ show: { last_updated: true }, locale: 'en-GB' }), { hass: h(), now: at });
    // QUIRK: the 12/24 h choice follows the HA user's language ('en'), not the card `locale`, so en-GB gets 12 h.
    expect((await c.header()).lastUpdated).toBe('15 Jan 2026, 3:04:05 pm');
  });

  test('is refreshed on each update', async ({ cards }) => {
    const [c] = await cards.mount(card({ show: { last_updated: true }, hours_12: false }), { hass: h(), now: at });
    await cards.setStates({ 'sensor.temp': { state: 11 } }, { at: at + 10 * M });
    expect((await c.header()).lastUpdated).toBe('Jan 15, 2026, 15:14:05');
  });
});

test.describe('show.version', () => {
  test('defaults to false: not shown', async ({ cards }) => {
    const [c] = await cards.mount(card(), { hass: hass() });
    expect((await c.header()).version).toBeNull();
  });

  test('shows the card version', async ({ cards }) => {
    const [c] = await cards.mount(card({ show: { version: true } }), { hass: hass() });
    expect((await c.header()).version).toBe(`apexcharts-card v${VERSION}`);
  });
});

test.describe('missing entity', () => {
  test('shows a warning naming the missing entity instead of the chart', async ({ cards }) => {
    const [c] = await cards.mount(card({}, [{ entity: 'sensor.temp' }, { entity: 'sensor.missing' }]), {
      hass: hass(),
      waitReady: false,
    });
    await expect.poll(async () => (await c.header()).warning).toBe(
      'apexcharts-card Entity not available: sensor.missing',
    );
    const h = await c.header();
    expect(h.states).toEqual([]);
    expect(await cards.calls()).toEqual([]);
  });

  test('recovers and draws the chart when the entity appears later', async ({ cards }) => {
    const [c] = await cards.mount(card({}, [{ entity: 'sensor.missing' }]), { hass: hass(), waitReady: false });
    await expect.poll(async () => (await c.header()).warning).not.toBeNull();
    await cards.setStates({ 'sensor.missing': { state: 5 } });
    expect((await c.header()).warning).toBeNull();
    expect((await c.header()).states[0].value).toBe('5');
  });
});

test.describe('config errors', () => {
  const errorOf = async (cards: any, conf: object, lovelace?: object) => {
    const [c] = await cards.mount(conf, { hass: hass(), waitReady: false, ...(lovelace ? { lovelace } : {}) });
    return c.configError();
  };

  test('a valid config has no error', async ({ cards }) => {
    expect(await errorOf(cards, card())).toBeNull();
  });

  test('unknown options are rejected', async ({ cards }) => {
    expect(await errorOf(cards, card({ foo: 1 }))).toBe(`${PREFIX}value.foo is extraneous`);
  });

  test('series is required', async ({ cards }) => {
    expect(await errorOf(cards, { type: 'custom:apexcharts-card' })).toBe(`${PREFIX}value.series is missing`);
  });

  test('an invalid graph_span is rejected', async ({ cards }) => {
    expect(await errorOf(cards, card({ graph_span: 'soon' }))).toBe(`${PREFIX}'graph_span: soon' is not a valid range of time`);
  });

  test('a series offset must start with + or -', async ({ cards }) => {
    expect(await errorOf(cards, card({}, [{ entity: 'sensor.temp', offset: '1d' }]))).toBe(
      `${PREFIX}'series[0].offset: 1d' should start with a '+' or a '-'`,
    );
  });

  test('span with both start and end is rejected', async ({ cards }) => {
    expect(await errorOf(cards, card({ span: { start: 'day', end: 'day' } }))).toBe(
      `${PREFIX}span: Only one of 'start' or 'end' is allowed.`,
    );
  });

  test('an unknown config template is rejected', async ({ cards }) => {
    // QUIRK: template errors are not prefixed with the card version, and say "apexchart-card".
    expect(
      await errorOf(cards, card({ config_templates: 'nope' }), { config: { apexcharts_card_templates: {} } }),
    ).toBe("apexchart-card template 'nope' is missing from your config!");
  });

  test('config_templates outside a Lovelace dashboard fail with a TypeError', async ({ cards }) => {
    // QUIRK: no Lovelace object is found, and the card dereferences null.
    expect(await errorOf(cards, card({ config_templates: 'nope' }))).toBe(
      "Cannot read properties of null (reading 'config')",
    );
  });
});

test.describe('config_templates', () => {
  const lovelace = {
    config: {
      apexcharts_card_templates: {
        base: { color_list: ['#ff0000', '#00ff00'], header: { show: true, title: 'Base', show_states: true, colorize_states: true } },
        child: { config_templates: 'base', header: { title: 'Child' } },
        other: { header: { title: 'Other' }, series: [{ name: 'From template' }] },
      },
    },
  };
  const mountTpl = async (cards: any, conf: object) => {
    const [c] = await cards.mount(
      { type: 'custom:apexcharts-card', graph_span: '2h', series: [{ entity: 'sensor.temp' }], ...conf },
      { hass: hass(), lovelace },
    );
    return c;
  };

  test('a template provides options to the card', async ({ cards }) => {
    const c = await mountTpl(cards, { config_templates: 'base' });
    const h = await c.header();
    expect(h.title).toBe('Base');
    expect(h.states.map((s) => s.color)).toEqual(['rgb(255, 0, 0)']);
    expect((await c.snapshot()).series[0].color).toBe('#ff0000');
  });

  test('templates can inherit from templates; the child wins', async ({ cards }) => {
    const c = await mountTpl(cards, { config_templates: 'child' });
    const h = await c.header();
    expect(h.title).toBe('Child');
    expect(h.states.map((s) => s.color)).toEqual(['rgb(255, 0, 0)']);
  });

  test('the card config overrides the template', async ({ cards }) => {
    const c = await mountTpl(cards, { config_templates: ['base'], header: { title: 'Local' } });
    const h = await c.header();
    expect(h.title).toBe('Local');
    // The rest of the template header is kept.
    expect(h.states).toHaveLength(1);
  });

  test('a list of templates is merged in order; later ones win', async ({ cards }) => {
    const c = await mountTpl(cards, { config_templates: ['base', 'other'] });
    expect((await c.header()).title).toBe('Other');
  });

  test('series arrays are merged by index', async ({ cards }) => {
    const c = await mountTpl(cards, { config_templates: ['base', 'other'] });
    // Template series[0].name merged with the card's series[0].entity.
    expect((await c.header()).states[0].name).toBe('From template');
    expect((await c.snapshot()).series[0].name).toBe('From template');
  });
});

test.describe('cache', () => {
  const FIRST = 'history/period/2026-01-15T10:00:00.000Z?filter_entity_id=sensor.temp&end_time=2026-01-15T12:00:00.000Z&significant_changes_only=0';

  test('first load fetches the whole span', async ({ cards }) => {
    await cards.mount(card(), { hass: hass() });
    expect(await historyCalls(cards)).toEqual([FIRST]);
  });

  test('cache: true (default): a re-mount only fetches after the last cached point', async ({ cards }) => {
    const [first] = await cards.mount(card(), { hass: hass() });
    const firstData = (await first.snapshot()).series[0].data;
    const [again] = await cards.mount(card(), { hass: hass() });
    // Last cached point is now - 30 min; the fetch starts 1 ms after it and skips the initial state.
    expect(await historyCalls(cards)).toEqual([
      'history/period/2026-01-15T11:30:00.001Z?filter_entity_id=sensor.temp&end_time=2026-01-15T12:00:00.000Z&skip_initial_state&significant_changes_only=0',
    ]);
    expect((await again.snapshot()).series[0].data).toEqual(firstData);
  });

  test('cache: false: a re-mount fetches the whole span again', async ({ cards }) => {
    await cards.mount(card({ cache: false }), { hass: hass() });
    await cards.mount(card({ cache: false }), { hass: hass() });
    expect(await historyCalls(cards)).toEqual([FIRST]);
  });

  test('the cache is not used in Lovelace edit mode', async ({ cards }) => {
    const lovelace = { config: {}, editMode: true };
    await cards.mount(card(), { hass: hass(), lovelace });
    await cards.mount(card(), { hass: hass(), lovelace });
    expect(await historyCalls(cards)).toEqual([FIRST]);
  });
});

test.describe('update_delay', () => {
  // Time from the state change to the first new history request, measured by polling recorded calls.
  const msToRefetch = async (cards: any) => {
    const before = (await historyCalls(cards)).length;
    const t0 = Date.now();
    await cards.setStates({ 'sensor.temp': { state: 13 } }, { wait: false });
    await expect.poll(async () => (await historyCalls(cards)).length, { intervals: [25], timeout: 10000 }).toBe(before + 1);
    return Date.now() - t0;
  };

  test('defaults to 1.5 s between a state change and the refresh', async ({ cards }) => {
    const [c] = await cards.mount(card(), { hass: hass() });
    const ms = await msToRefetch(cards);
    expect(ms).toBeGreaterThanOrEqual(1500);
    expect(ms).toBeLessThan(2500);
    await cards.settle();
    expect((await c.header()).states[0].value).toBe('13');
  });

  test('update_delay changes the wait before the refresh', async ({ cards }) => {
    const [c] = await cards.mount(card({ update_delay: '4s' }), { hass: hass() });
    const ms = await msToRefetch(cards);
    expect(ms).toBeGreaterThanOrEqual(4000);
    expect(ms).toBeLessThan(5000);
    await cards.settle();
    expect((await c.header()).states[0].value).toBe('13');
  });

  test('nothing is fetched or redrawn during the delay', async ({ cards, page }) => {
    const [c] = await cards.mount(card({ update_delay: '3s' }), { hass: hass() });
    const before = await historyCalls(cards);
    await cards.setStates({ 'sensor.temp': { state: 13 } }, { wait: false });
    // Check near the end of the delay, not only at the start.
    await page.waitForTimeout(2600);
    expect(await historyCalls(cards)).toEqual(before);
    expect((await c.header()).states[0].value).toBe('12');
    await expect.poll(async () => (await c.header()).states[0].value, { timeout: 10000 }).toBe('13');
  });
});
