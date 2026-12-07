import { test, expect, NOW, H, HassSpec, CardHandle } from './fixture';
import type { Locator, Page } from '@playwright/test';

// header.title_actions and series header_actions: tap / hold / double_tap, the *_action types,
// header.disable_actions and confirmation. Actions are observed through DOM events (cards.events())
// and hass service calls (cards.calls()).

const hass = (): HassSpec => ({
  entities: {
    'sensor.temp': { attributes: { unit_of_measurement: '°C' }, history: [[NOW - H, 10]] },
    'sensor.other': { state: 1 },
    'switch.pump': { state: 'off' },
  },
});

type Opts = { header?: object; actions?: object; entity?: string };

const card = (opts: Opts = {}) => ({
  type: 'custom:apexcharts-card',
  graph_span: '2h',
  header: { show: true, title: 'Title', show_states: true, ...(opts.header || {}) },
  series: [{ entity: opts.entity ?? 'sensor.temp', ...(opts.actions ? { header_actions: opts.actions } : {}) }],
});

// Elements with a hold_action rely on Home Assistant's <mwc-ripple> (startPress/endPress); the fake HA page
// registers a stub (test/browser/page/fake-hass.js).

// Helpers: DOM events of one type, and hass service calls only.
const eventsOf = async (cards: any, type: string) => (await cards.events()).filter((e: any) => e.type === type);
const services = async (cards: any) => (await cards.calls()).filter((c: any) => c.kind === 'callService');

async function longPress(page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(600); // hold threshold is 500 ms
  await page.mouse.up();
}

async function mountOne(cards: any, opts: Opts = {}): Promise<CardHandle> {
  const [c] = await cards.mount(card(opts), { hass: hass() });
  return c;
}

test.describe('header_actions', () => {
  test('no header_actions: tap opens more-info for the series entity', async ({ cards }) => {
    const c = await mountOne(cards);
    expect((await c.header()).states[0].clickable).toBe(true);
    await c.headerState(0).click();
    expect(await eventsOf(cards, 'hass-more-info')).toEqual([{ type: 'hass-more-info', detail: { entityId: 'sensor.temp' } }]);
  });

  test('tap_action more-info with entity targets that entity', async ({ cards }) => {
    const c = await mountOne(cards, { actions: { tap_action: { action: 'more-info', entity: 'sensor.other' } } });
    await c.headerState(0).click();
    expect(await eventsOf(cards, 'hass-more-info')).toEqual([{ type: 'hass-more-info', detail: { entityId: 'sensor.other' } }]);
  });

  test('tap_action navigate pushes the path and fires location-changed', async ({ cards, page }) => {
    const c = await mountOne(cards, { actions: { tap_action: { action: 'navigate', navigation_path: '/lovelace/energy' } } });
    await c.headerState(0).click();
    expect(await eventsOf(cards, 'location-changed')).toEqual([{ type: 'location-changed', detail: { replace: false } }]);
    expect(new URL(page.url()).pathname).toBe('/lovelace/energy');
  });

  test('tap_action url opens the url in a new window', async ({ cards, page }) => {
    const c = await mountOne(cards, { actions: { tap_action: { action: 'url', url_path: 'http://card.test/elsewhere' } } });
    await page.context().route('http://card.test/elsewhere', (r) => r.fulfill({ body: 'ok', contentType: 'text/plain' }));
    const popup = page.waitForEvent('popup');
    await c.headerState(0).click();
    const p = await popup;
    await p.waitForLoadState();
    expect(p.url()).toBe('http://card.test/elsewhere');
  });

  test('tap_action call-service calls the service with service_data', async ({ cards }) => {
    const c = await mountOne(cards, {
      actions: { tap_action: { action: 'call-service', service: 'script.turn_on', service_data: { entity_id: 'script.x' } } },
    });
    await c.headerState(0).click();
    expect(await services(cards)).toEqual([
      { kind: 'callService', domain: 'script', service: 'turn_on', data: { entity_id: 'script.x' } },
    ]);
    expect(await eventsOf(cards, 'haptic')).toEqual([{ type: 'haptic', detail: 'success' }]);
  });

  test('tap_action toggle turns the series entity on when it is off', async ({ cards }) => {
    const c = await mountOne(cards, { entity: 'switch.pump', actions: { tap_action: { action: 'toggle' } } });
    await c.headerState(0).click();
    expect(await services(cards)).toEqual([
      { kind: 'callService', domain: 'switch', service: 'turn_on', data: { entity_id: 'switch.pump' } },
    ]);
    expect(await eventsOf(cards, 'haptic')).toEqual([{ type: 'haptic', detail: 'success' }]);
  });

  test('tap_action toggle with an entity is rejected by config validation', async ({ cards }) => {
    // `entity` is only accepted on more-info actions.
    const [c] = await cards.mount(card({ actions: { tap_action: { action: 'toggle', entity: 'switch.pump' } } }), {
      hass: hass(),
      waitReady: false,
    });
    expect(await c.configError()).toContain('tap_action');
  });

  test('tap_action toggle without entity toggles the series entity', async ({ cards }) => {
    const c = await mountOne(cards, { actions: { tap_action: { action: 'toggle' } } });
    await c.headerState(0).click();
    // QUIRK: a numeric sensor state counts as "on", so the card asks for sensor.turn_off.
    expect(await services(cards)).toEqual([
      { kind: 'callService', domain: 'sensor', service: 'turn_off', data: { entity_id: 'sensor.temp' } },
    ]);
  });

  test('tap_action fire-dom-event fires ll-custom with the action config', async ({ cards }) => {
    const action = { action: 'fire-dom-event', browser_mod: { service: 'browser_mod.popup' } };
    const c = await mountOne(cards, { actions: { tap_action: action } });
    await c.headerState(0).click();
    expect(await eventsOf(cards, 'll-custom')).toEqual([{ type: 'll-custom', detail: action }]);
  });

  test('tap_action none (no hold/double tap) disables the state', async ({ cards }) => {
    const c = await mountOne(cards, { actions: { tap_action: { action: 'none' } } });
    expect((await c.header()).states[0].clickable).toBe(false);
    await c.headerState(0).click({ force: true });
    expect(await cards.events()).toEqual([]);
  });

  test('tap_action none with a hold_action keeps the state clickable', async ({ cards }) => {
    const c = await mountOne(cards, {
      actions: { tap_action: { action: 'none' }, hold_action: { action: 'more-info' } },
    });
    expect((await c.header()).states[0].clickable).toBe(true);
  });

  test('hold_action none with a tap_action keeps the state clickable', async ({ cards }) => {
    const c = await mountOne(cards, {
      actions: { tap_action: { action: 'more-info' }, hold_action: { action: 'none' } },
    });
    expect((await c.header()).states[0].clickable).toBe(true);
    // hold_action none does not register a hold handler, so tap works normally.
    await c.headerState(0).click();
    expect(await eventsOf(cards, 'hass-more-info')).toHaveLength(1);
  });

  test('hold_action runs on a long press, not the tap action', async ({ cards, page }) => {
    const c = await mountOne(cards, {
      actions: {
        tap_action: { action: 'navigate', navigation_path: '/tap' },
        hold_action: { action: 'more-info', entity: 'sensor.other' },
      },
    });
    await longPress(page, c.headerState(0));
    await expect.poll(() => eventsOf(cards, 'hass-more-info')).toEqual([
      { type: 'hass-more-info', detail: { entityId: 'sensor.other' } },
    ]);
    expect(await eventsOf(cards, 'location-changed')).toEqual([]);
  });

  test('without hold_action a long press is a tap', async ({ cards, page }) => {
    const c = await mountOne(cards);
    await longPress(page, c.headerState(0));
    await expect.poll(() => eventsOf(cards, 'hass-more-info')).toEqual([
      { type: 'hass-more-info', detail: { entityId: 'sensor.temp' } },
    ]);
  });

  test('double_tap_action runs on a double click, and the tap action does not', async ({ cards }) => {
    const c = await mountOne(cards, {
      actions: {
        tap_action: { action: 'navigate', navigation_path: '/tap' },
        double_tap_action: { action: 'call-service', service: 'light.toggle' },
      },
    });
    await c.headerState(0).dblclick();
    await expect.poll(() => services(cards)).toEqual([
      { kind: 'callService', domain: 'light', service: 'toggle', data: undefined },
    ]);
    // Give a missed single tap its 250 ms window: it must not fire.
    await c.headerState(0).page().waitForTimeout(400);
    expect(await eventsOf(cards, 'location-changed')).toEqual([]);
  });

  test('with a double_tap_action, a single tap still runs the tap action (after a short delay)', async ({ cards }) => {
    const c = await mountOne(cards, {
      actions: { double_tap_action: { action: 'call-service', service: 'light.toggle' } },
    });
    await c.headerState(0).click();
    await expect.poll(() => eventsOf(cards, 'hass-more-info')).toEqual([
      { type: 'hass-more-info', detail: { entityId: 'sensor.temp' } },
    ]);
    expect(await services(cards)).toEqual([]);
  });
});

test.describe('header.title_actions', () => {
  test('without title_actions the title is not clickable and does nothing', async ({ cards }) => {
    const c = await mountOne(cards);
    await expect(c.headerTitle()).toHaveClass(/disabled/);
    await c.headerTitle().click({ force: true });
    expect(await cards.events()).toEqual([]);
  });

  test('tap_action navigate on the title', async ({ cards }) => {
    const c = await mountOne(cards, { header: { title_actions: { tap_action: { action: 'navigate', navigation_path: '/t' } } } });
    await expect(c.headerTitle()).toHaveClass(/actions/);
    await c.headerTitle().click();
    expect(await eventsOf(cards, 'location-changed')).toEqual([{ type: 'location-changed', detail: { replace: false } }]);
  });

  test('more-info on the title without an entity does nothing', async ({ cards }) => {
    const c = await mountOne(cards, { header: { title_actions: { tap_action: { action: 'more-info' } } } });
    await expect(c.headerTitle()).toHaveClass(/actions/);
    // No series entity to fall back on.
    await c.headerTitle().click();
    expect(await cards.events()).toEqual([]);
  });

  test('more-info on the title with an entity opens it', async ({ cards }) => {
    const c = await mountOne(cards, {
      header: { title_actions: { tap_action: { action: 'more-info', entity: 'sensor.other' } } },
    });
    await c.headerTitle().click();
    expect(await eventsOf(cards, 'hass-more-info')).toEqual([{ type: 'hass-more-info', detail: { entityId: 'sensor.other' } }]);
  });

  test('hold_action on the title runs on a long press', async ({ cards, page }) => {
    const c = await mountOne(cards, {
      header: { title_actions: { hold_action: { action: 'more-info', entity: 'sensor.other' } } },
    });
    await longPress(page, c.headerTitle());
    await expect.poll(() => eventsOf(cards, 'hass-more-info')).toEqual([
      { type: 'hass-more-info', detail: { entityId: 'sensor.other' } },
    ]);
  });

  test('double_tap_action on the title', async ({ cards }) => {
    const c = await mountOne(cards, {
      header: { title_actions: { double_tap_action: { action: 'call-service', service: 'script.go', service_data: { a: 1 } } } },
    });
    await c.headerTitle().dblclick();
    await expect.poll(() => services(cards)).toEqual([{ kind: 'callService', domain: 'script', service: 'go', data: { a: 1 } }]);
  });
});

test.describe('header.disable_actions', () => {
  test('disables both the states and the title', async ({ cards }) => {
    const c = await mountOne(cards, {
      header: { disable_actions: true, title_actions: { tap_action: { action: 'navigate', navigation_path: '/t' } } },
      actions: { tap_action: { action: 'call-service', service: 'script.go' } },
    });
    expect((await c.header()).states[0].clickable).toBe(false);
    await expect(c.headerTitle()).toHaveClass(/disabled/);
    await c.headerState(0).click({ force: true });
    await c.headerTitle().click({ force: true });
    expect(await cards.events()).toEqual([]);
    expect(await services(cards)).toEqual([]);
  });
});

test.describe('confirmation', () => {
  const confirmCard = (confirmation: object) => ({
    actions: { tap_action: { action: 'call-service', service: 'script.go', confirmation } },
  });

  test('accepting the dialog runs the action; the dialog shows the text', async ({ cards, page }) => {
    const messages: string[] = [];
    page.on('dialog', (d) => {
      messages.push(`${d.type()}: ${d.message()}`);
      d.accept();
    });
    const c = await mountOne(cards, confirmCard({ text: 'Really?' }));
    await c.headerState(0).click();
    expect(messages).toEqual(['confirm: Really?']);
    expect(await services(cards)).toHaveLength(1);
    // A warning haptic is fired before the dialog, then success after the service call.
    expect((await eventsOf(cards, 'haptic')).map((e: any) => e.detail)).toEqual(['warning', 'success']);
  });

  test('dismissing the dialog cancels the action', async ({ cards, page }) => {
    page.on('dialog', (d) => d.dismiss());
    const c = await mountOne(cards, confirmCard({ text: 'Really?' }));
    await c.headerState(0).click();
    expect(await services(cards)).toEqual([]);
  });

  test('without text a default message names the action', async ({ cards, page }) => {
    const messages: string[] = [];
    page.on('dialog', (d) => {
      messages.push(d.message());
      d.accept();
    });
    const c = await mountOne(cards, confirmCard({}));
    await c.headerState(0).click();
    expect(messages).toEqual(['Are you sure you want to call-service?']);
  });

  test('exempted users get no dialog', async ({ cards, page }) => {
    const messages: string[] = [];
    page.on('dialog', (d) => {
      messages.push(d.message());
      d.dismiss();
    });
    // The fake hass user id is 'u1'.
    const c = await mountOne(cards, confirmCard({ text: 'Really?', exemptions: [{ user: 'u1' }] }));
    await c.headerState(0).click();
    expect(messages).toEqual([]);
    expect(await services(cards)).toHaveLength(1);
  });
});
