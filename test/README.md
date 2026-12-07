# Characterisation tests

These tests pin down what apexcharts-card does on ApexCharts 4.7.0, and prove that the Apache ECharts engine
(`engine: echarts`, `src/echarts/`) behaves the same. They are characterisation tests: they record the
ApexCharts behaviour, including oddities, rather than what the behaviour ought to be.

## Two layers

| Layer | Runner | Location | Survives a charting-library port |
|---|---|---|---|
| Unit: data pipeline, config parsing, utils | Vitest (happy-dom) | `test/unit/**/*.test.ts` | Unchanged |
| Browser: what the card draws and how it behaves | Playwright, system Chrome | `test/browser/**/*.spec.ts` | Unchanged; only the probe is rewritten |

### The probe: why the browser tests are library-neutral

Browser tests never touch ApexCharts. They read a neutral `ChartSnapshot` (defined in
`test/browser/probe-contract.ts`) produced by a **probe**, one per engine: `test/browser/probes/apexcharts.js`
and `test/browser/probes/echarts.js`. The same unchanged tests run once per engine (`CARD_ENGINE`, see Running).

The card's own header (title, states, last updated, warnings) is plain card DOM and is read by the
fixture directly, not by the probe.

## Running

```bash
npm run test:unit          # Vitest
npm run test:browser       # builds dist/ with Rollup, then Playwright on both engines
CARD_ENGINE=echarts npx playwright test   # one engine: adds `engine: echarts` to every card, uses probes/echarts.js
npm test                   # both
npx playwright test test/browser/axes.spec.ts --repeat-each=3   # one file, check stability
```

Playwright uses the installed Google Chrome (`channel: 'chrome'`), so no browser download is needed.
Time zone is UTC, locale en-GB, and the page clock is fixed (default `NOW` = 2026-01-15 12:00:00 UTC).

## Writing tests: rules

1. **Library-neutral.** In `test/browser`, use only the fixture API (`cards.mount`, `snapshot()`, `header()`,
   `formatTooltip`, `formatYAxis`, `colorFor`, `clickLegend`, `setStates`, `calls()`, `events()`, header locators).
   No ApexCharts class names, objects or options in a spec file. Only `probes/apexcharts.js` may know ApexCharts.
2. **Record what happens, not what should happen.** If behaviour looks wrong, assert it anyway and mark it with
   a `// QUIRK:` comment saying what is surprising. The port must decide deliberately whether to keep it.
   Never change `src/` to make a test pass.
3. **Hand-checkable data.** Use tiny, deterministic histories (`series(from, to, step, fn)`) whose expected
   output a reader can work out by hand. Prefer explicit expected values over snapshot blobs; inline
   snapshots are acceptable only for long arrays, and must be reviewed, not just accepted.
4. **Test names read as a spec**: `describe('group_by')` > `it('avg with fill: last carries the previous bucket forward')`.
   Use README.md (repo root) option names in `describe` titles so coverage can be traced to the docs.
5. **One behaviour per test**, independent of other tests and of order. Shared setup goes in a local helper.
6. **Stable.** Browser files must pass with `--repeat-each=3`. Do not use arbitrary sleeps; use
   `cards.settle()` / `cards.setStates()`.
7. **Library defaults.** Some visible behaviour comes from an ApexCharts default rather than an explicit card
   choice (e.g. no legend for a single series, automatic chart height). Users see it, so it is asserted, but it
   is marked `// LIBRARY DEFAULT:` so the port knows to reproduce it deliberately rather than by accident.
8. **ApexCharts option output in unit tests.** A few unit tests check the options object the card builds for
   ApexCharts (`_config.apex_config.yaxis`). They are marked `// APEX OUTPUT:` and are expected to be
   rewritten for the port; everything else in `test/unit` should pass unchanged.
9. **ApexCharts-specific options** (`apex_config`, `brush.apex_config`, `yaxis[].apex_config`) are the contract for
   a future `apex_config` shim. Tag those tests with `@shim` in the title so they can be run or skipped as a group:
   `npx playwright test --grep @shim`.

## Shared files (do not edit without coordinating)

`test/browser/fixture.ts`, `test/browser/probe-contract.ts`, `test/browser/probes/*`, `test/browser/page/fake-hass.js`,
`test/unit/helpers.ts`, `playwright.config.ts`, `vitest.config.mts`.
