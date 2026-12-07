/**
 * Playwright fixture for characterisation tests of apexcharts-card.
 *
 * Tests must stay library-neutral: assert on `snapshot()` (ChartSnapshot), `header()`, the probe helpers,
 * recorded hass calls and DOM events. Never query ApexCharts (or ECharts) classes or objects from a test.
 *
 * Env:
 *   CARD_BUNDLE  path to the built card (default dist/apexcharts-card.js; build with `npm run rollup`)
 *   CARD_ENGINE  'apexcharts' or 'echarts': adds `engine` to every mounted config that does not set one
 *                (default: none, so the card's own default engine, ApexCharts, is tested)
 *   CHART_PROBE  probe name in test/browser/probes (default CARD_ENGINE, else apexcharts)
 */
import { test as base, expect, Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import type { Box, ChartSnapshot, HeaderSnapshot, LayoutSnapshot } from './probe-contract';

export { expect };
export type { Box, ChartSnapshot, HeaderSnapshot, LayoutSnapshot };

/** Whether two boxes share any area. */
export const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export const S = 1000;
export const M = 60 * S;
export const H = 60 * M;
export const D = 24 * H;
/** Default fixed clock for every test: Thursday 2026-01-15 12:00:00 UTC. */
export const NOW = Date.parse('2026-01-15T12:00:00Z');

const ROOT = path.resolve(__dirname, '../..');
const BUNDLE = path.resolve(ROOT, process.env.CARD_BUNDLE || 'dist/apexcharts-card.js');
const ENGINE = process.env.CARD_ENGINE;
const PROBE = path.resolve(__dirname, 'probes', `${process.env.CHART_PROBE || ENGINE || 'apexcharts'}.js`);
const FAKE_HASS = path.resolve(__dirname, 'page/fake-hass.js');
const ORIGIN = 'http://card.test';

export type Value = number | string | null;
export interface EntitySpec {
  state?: Value;
  attributes?: Record<string, unknown>;
  /** [epoch ms, value, extra attributes?] */
  history?: [number, Value, Record<string, unknown>?][];
  statistics?: { start: number; end?: number; mean?: number | null; min?: number | null; max?: number | null; sum?: number | null; state?: number | null; change?: number | null }[];
}
export interface HassSpec {
  entities: Record<string, EntitySpec>;
  language?: string;
  locale?: Record<string, unknown>;
  timeZone?: string;
}
export interface MountOptions {
  hass: HassSpec;
  /** Fixed clock, epoch ms. Default NOW. */
  now?: number;
  /** Card container width in px. Default 400. */
  width?: number;
  /** Fixed container height in px (for section_mode). Default: auto. */
  height?: number;
  /**
   * Give each card hass before attaching it to the page (default: attach first, then set hass).
   * The order matters for `update_interval` (see timeseries-live.spec.ts).
   */
  hassBeforeAttach?: boolean;
  /** Wait for the chart to be drawn. Set false for cards expected to show an error or warning. Default true. */
  waitReady?: boolean;
  /**
   * Fake Lovelace object found by the card's getLovelace(), e.g.
   * { config: { apexcharts_card_templates: { name: {...} } }, editMode: false }.
   */
  lovelace?: { config?: Record<string, unknown>; editMode?: boolean };
}

/** Deterministic history helper: one point every `stepMs` from `from` to `to` inclusive, value = fn(t). */
export function series(from: number, to: number, stepMs: number, fn: (t: number, i: number) => Value): [number, Value][] {
  const out: [number, Value][] = [];
  for (let t = from, i = 0; t <= to; t += stepMs, i++) out.push([t, fn(t, i)]);
  return out;
}

const PAGE_HTML = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  :root { --primary-text-color:#212121; --secondary-text-color:#727272; --card-background-color:#ffffff;
          --primary-color:#03a9f4; --accent-color:#ff9800; --divider-color:#e0e0e0; --ha-card-background:#ffffff; }
  body { margin:0; font-family: sans-serif; }
  .holder { display:block; margin:4px; }
  ha-card { display:block; height:100%; }
</style></head><body><div id="root"></div></body></html>`;

export class CardHarness {
  constructor(private page: Page) {}

  /**
   * Mount one or more cards sharing one fake hass. Returns a handle per card, in order.
   * setConfig errors do not throw here: read them with `handle.configError()`.
   */
  async mount(configs: object | object[], opts: MountOptions): Promise<CardHandle[]> {
    const list = (Array.isArray(configs) ? configs : [configs]).map((c) => (ENGINE ? { engine: ENGINE, ...c } : c));
    const page = this.page;
    await page.clock.setFixedTime(opts.now ?? NOW);
    await page.route(`${ORIGIN}/**`, async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/card.js') return route.fulfill({ path: BUNDLE, contentType: 'text/javascript' });
      return route.fulfill({ body: PAGE_HTML, contentType: 'text/html' });
    });
    await page.goto(`${ORIGIN}/`);
    await page.addScriptTag({ path: FAKE_HASS });
    await page.addScriptTag({ path: PROBE });
    await page.evaluate(
      ({ spec, lovelace }) => {
        const w = window as any;
        w.__events = [];
        for (const name of ['hass-more-info', 'hass-action', 'll-custom', 'location-changed', 'hass-notification', 'haptic', 'config-changed']) {
          window.addEventListener(name, (e: any) => w.__events.push({ type: name, detail: JSON.parse(JSON.stringify(e.detail ?? null)) }));
        }
        w.__hass = w.__makeHass(spec);
        if (lovelace) {
          // getLovelace() in the card walks home-assistant > home-assistant-main > ha-drawer partial-panel-resolver
          // > ha-panel-lovelace > hui-root and reads hui-root.lovelace. Build that chain.
          const mk = (tag: string, parent: Element | ShadowRoot) => {
            const el = document.createElement(tag);
            parent.appendChild(el);
            return el;
          };
          const ha = mk('home-assistant', document.body).attachShadow({ mode: 'open' });
          const main = mk('home-assistant-main', ha).attachShadow({ mode: 'open' });
          const resolver = mk('partial-panel-resolver', mk('ha-drawer', main));
          const panel = mk('ha-panel-lovelace', resolver).attachShadow({ mode: 'open' });
          const huiRoot: any = mk('hui-root', panel);
          huiRoot.lovelace = lovelace;
          w.__lovelace = lovelace;
        }
      },
      { spec: opts.hass, lovelace: opts.lovelace ?? null },
    );
    await page.addScriptTag({ url: `${ORIGIN}/card.js`, type: 'module' });
    await page.waitForFunction(() => !!customElements.get('apexcharts-card'));
    await page.evaluate(
      ({ list, width, height, before }) => {
        const w = window as any;
        const root = document.getElementById('root')!;
        w.__cards = list.map((conf: any) => {
          const holder = document.createElement('div');
          holder.className = 'holder';
          holder.style.width = `${width}px`;
          if (height) holder.style.height = `${height}px`;
          const card: any = document.createElement('apexcharts-card');
          try {
            card.setConfig(JSON.parse(JSON.stringify(conf)));
          } catch (e: any) {
            card.__configError = e.message;
          }
          if (before && !card.__configError) card.hass = w.__hass;
          holder.appendChild(card);
          root.appendChild(holder);
          if (!before && !card.__configError) card.hass = w.__hass;
          return card;
        });
      },
      { list, width: opts.width ?? 400, height: opts.height ?? 0, before: !!opts.hassBeforeAttach },
    );
    const handles = list.map((_, i) => new CardHandle(page, i));
    if (opts.waitReady !== false) await this.settle();
    return handles;
  }

  /** Wait until every mounted card without a config error or warning is drawn and idle. */
  async settle(timeoutMs = 15000): Promise<void> {
    await this.page.waitForFunction(
      () => {
        const w = window as any;
        return w.__cards.every((c: any) => c.__configError || c._warning || w.__chartProbe.isReady(c));
      },
      undefined,
      { timeout: timeoutMs, polling: 50 },
    );
    // Let animations and the post-update hooks (e.g. hidden_by_default) finish.
    await this.page.waitForTimeout(400);
  }

  /** Push new entity states (HA state-change) to every card, then wait for the update to be drawn. */
  async setStates(changes: Record<string, { state?: Value; attributes?: Record<string, unknown> }>, opts: { at?: number; wait?: boolean } = {}) {
    if (opts.at !== undefined) await this.page.clock.setFixedTime(opts.at);
    await this.page.evaluate(
      ({ changes, at }) => {
        const w = window as any;
        w.__hass = w.__withStates(w.__hass, changes, at ?? Date.now());
        w.__cards.forEach((c: any) => {
          if (!c.__configError) c.hass = w.__hass;
        });
      },
      { changes, at: opts.at ?? null },
    );
    if (opts.wait !== false) {
      // The card waits update_delay (default 1.5 s) before fetching, then redraws.
      await this.page.waitForTimeout(200);
      await this.settle();
    }
  }

  /** Move the fixed clock. */
  async setNow(t: number) {
    await this.page.clock.setFixedTime(t);
  }

  /** All hass API calls made so far: { kind: 'callApi'|'callWS'|'callService', ... }. */
  async calls(): Promise<any[]> {
    return this.page.evaluate(() => (window as any).__hass.__calls);
  }

  /** DOM events fired by cards (more-info, navigation, haptics, ...). */
  async events(): Promise<{ type: string; detail: any }[]> {
    return this.page.evaluate(() => (window as any).__events);
  }
}

export class CardHandle {
  constructor(private page: Page, readonly index: number) {}

  /** Locator for the card element (use for clicks on the card's own header). */
  get locator() {
    return this.page.locator('apexcharts-card').nth(this.index);
  }

  async configError(): Promise<string | null> {
    return this.page.evaluate((i) => (window as any).__cards[i].__configError ?? null, this.index);
  }

  async snapshot(): Promise<ChartSnapshot> {
    return this.page.evaluate((i) => {
      const w = window as any;
      return w.__chartProbe.snapshot(w.__cards[i]);
    }, this.index);
  }

  async layout(): Promise<LayoutSnapshot> {
    return this.page.evaluate((i) => {
      const w = window as any;
      return w.__chartProbe.layout(w.__cards[i]);
    }, this.index);
  }

  /**
   * The box of the drawn text that reads exactly `text` (whitespace-collapsed) inside the main chart, relative to
   * the chart like LayoutSnapshot boxes; null when no such text is visible. Library-neutral: it reads the DOM text.
   */
  async textBox(text: string): Promise<Box | null> {
    return this.page.evaluate(
      ([i, want]) => {
        const graph = (window as any).__cards[i].shadowRoot.querySelector('#graph');
        const o = (graph.querySelector('svg')?.parentElement || graph).getBoundingClientRect();
        const t = (e: Element) => (e.textContent || '').replace(/\s+/g, ' ').trim();
        // The innermost element reading exactly `want`.
        const el = [...graph.querySelectorAll('*')].reverse().find((e: Element) => t(e) === want);
        const b = el?.getBoundingClientRect();
        if (!b || !b.width || !b.height) return null;
        return { x: Math.round(b.left - o.left), y: Math.round(b.top - o.top), width: Math.round(b.width), height: Math.round(b.height) };
      },
      [this.index, text] as [number, string],
    );
  }

  async header(): Promise<HeaderSnapshot> {
    return this.page.evaluate((i) => {
      const card = (window as any).__cards[i];
      const sr: ShadowRoot = card.shadowRoot;
      const t = (el: Element | null | undefined) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : null);
      return {
        title: t(sr.querySelector('#header__title span')) ?? sr.querySelector('ha-card')?.getAttribute('header') ?? null,
        states: [...sr.querySelectorAll('#states__state')].map((el) => {
          const st = el.querySelector('#state') as HTMLElement | null;
          return {
            value: t(st) ?? '',
            uom: t(el.querySelector('#uom')) || null,
            name: t(el.querySelector('#state__name')),
            color: st?.style.color || null,
            clickable: el.classList.contains('actions'),
          };
        }),
        lastUpdated: t(sr.querySelector('#last_updated')),
        version: t(sr.querySelector('#version_info')),
        warning: t(sr.querySelector('hui-warning')),
        loading: !!sr.querySelector('#spinner.lds-ring'),
      };
    }, this.index);
  }

  async formatTooltip(seriesIndex: number, x: number, y: number): Promise<{ x: string; y: string }> {
    return this.page.evaluate(([i, s, x, y]) => {
      const w = window as any;
      return w.__chartProbe.formatTooltip(w.__cards[i], s, x, y);
    }, [this.index, seriesIndex, x, y] as const);
  }

  async formatYAxis(axisIndex: number, value: number): Promise<string> {
    return this.page.evaluate(([i, a, v]) => {
      const w = window as any;
      return w.__chartProbe.formatYAxis(w.__cards[i], a, v);
    }, [this.index, axisIndex, value] as const);
  }

  async colorFor(seriesIndex: number, value: number): Promise<string> {
    return this.page.evaluate(([i, s, v]) => {
      const w = window as any;
      return w.__chartProbe.colorFor(w.__cards[i], s, v);
    }, [this.index, seriesIndex, value] as const);
  }

  async clickLegend(seriesIndex: number): Promise<void> {
    await this.page.evaluate(([i, s]) => {
      const w = window as any;
      return w.__chartProbe.clickLegend(w.__cards[i], s);
    }, [this.index, seriesIndex] as const);
  }

  /** Header state element locator (nth visible header state), for tap/hold/double-tap tests. */
  headerState(n: number) {
    return this.locator.locator('#states__state').nth(n);
  }

  headerTitle() {
    return this.locator.locator('#header__title');
  }
}

export const test = base.extend<{ cards: CardHarness }>({
  cards: async ({ page }, use) => {
    await use(new CardHarness(page));
  },
});
