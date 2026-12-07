import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compress,
  computeColor,
  computeColors,
  computeName,
  computeTextColor,
  computeTimezoneDiffWithLocal,
  computeUom,
  decompress,
  formatApexDate,
  getLang,
  getLovelace,
  getMilli,
  getPercentFromValue,
  interpolateColor,
  is12Hour,
  is12HourFromLocale,
  isUsingServerTimezone,
  mergeConfigTemplates,
  mergeDeep,
  mergeDeepConfig,
  myFormatNumber,
  offsetData,
  prettyPrintTime,
  truncateFloat,
  validateInterval,
  validateOffset,
} from '../../src/utils';
import { NOW } from './helpers';

// Characterisation tests for src/utils.ts. See test/README.md for the rules.

const ent = (entity_id: string, attributes: Record<string, unknown> = {}) =>
  ({ entity_id, state: '1', attributes, last_changed: '', last_updated: '', context: {} }) as any;

/** Builds the DOM chain getLovelace() walks and returns the hui-root element. */
function mountFakeLovelace(lovelace: any, curView?: unknown, drawer = 'ha-drawer') {
  const ha = document.createElement('home-assistant');
  const haRoot = ha.attachShadow({ mode: 'open' });
  const main = document.createElement('home-assistant-main');
  haRoot.appendChild(main);
  const mainRoot = main.attachShadow({ mode: 'open' });
  const drawerEl = document.createElement(drawer);
  mainRoot.appendChild(drawerEl);
  const resolver = document.createElement('partial-panel-resolver');
  drawerEl.appendChild(resolver);
  const panel = document.createElement('ha-panel-lovelace');
  resolver.appendChild(panel);
  const panelRoot = panel.attachShadow({ mode: 'open' });
  const huiRoot: any = document.createElement('hui-root');
  huiRoot.lovelace = lovelace;
  huiRoot.___curView = curView;
  panelRoot.appendChild(huiRoot);
  document.body.appendChild(ha);
  return huiRoot;
}

describe('series name (computeName)', () => {
  const entities = [ent('sensor.a', { friendly_name: 'Alpha' }), ent('sensor.b')];

  it('returns an empty string when series is undefined', () => {
    expect(computeName(0, undefined, entities)).toBe('');
  });

  it('returns an empty string when neither entities nor entity is given', () => {
    expect(computeName(0, [{ entity: 'sensor.a', name: 'X' }])).toBe('');
  });

  it('prefers series name over friendly_name', () => {
    expect(computeName(0, [{ entity: 'sensor.a', name: 'X' }], entities)).toBe('X');
  });

  it('falls back to friendly_name, then entity_id', () => {
    const series = [{ entity: 'sensor.a' }, { entity: 'sensor.b' }];
    expect(computeName(0, series, entities)).toBe('Alpha');
    expect(computeName(1, series, entities)).toBe('sensor.b');
  });

  it('uses the single entity argument when given, ignoring entities', () => {
    expect(computeName(0, [{ entity: 'sensor.a' }], entities, ent('sensor.z', { friendly_name: 'Zed' }))).toBe('Zed');
  });

  it('returns an empty name when entities has no entry for the index', () => {
    expect(computeName(1, [{ entity: 'a' }, { entity: 'b' }], [ent('a')])).toBe('');
  });

  it('accepts a HassEntities map indexed by number (entities[index])', () => {
    expect(computeName(0, [{ entity: 'sensor.a' }], { 0: ent('sensor.a', { friendly_name: 'Map' }) } as any)).toBe(
      'Map',
    );
  });

  it('appends the offset when show.offset_in_name is true', () => {
    expect(computeName(0, [{ entity: 'sensor.a', offset: '-1d', show: { offset_in_name: true } }], entities)).toBe(
      'Alpha (-1d)',
    );
  });

  it('does not append the offset when show.offset_in_name is false', () => {
    expect(computeName(0, [{ entity: 'sensor.a', offset: '-1d', show: { offset_in_name: false } }], entities)).toBe(
      'Alpha',
    );
  });

  it('does not append the offset when show is absent (raw external config)', () => {
    // QUIRK: offset_in_name defaults to true in setConfig, but computeName itself treats a missing show as false.
    expect(computeName(0, [{ entity: 'sensor.a', offset: '-1d' }], entities)).toBe('Alpha');
  });
});

describe('series unit (computeUom)', () => {
  const entities = [ent('sensor.a', { unit_of_measurement: 'W' })];

  it('returns empty string without series or entities', () => {
    expect(computeUom(0, undefined, entities)).toBe('');
    expect(computeUom(0, [{ entity: 'sensor.a' }])).toBe('');
  });

  it('prefers series unit over unit_of_measurement', () => {
    expect(computeUom(0, [{ entity: 'sensor.a', unit: 'kW' }], entities)).toBe('kW');
  });

  it('falls back to unit_of_measurement, then empty', () => {
    expect(computeUom(0, [{ entity: 'sensor.a' }], entities)).toBe('W');
    expect(computeUom(0, [{ entity: 'sensor.a' }], [ent('sensor.a')])).toBe('');
  });

  it('uses the single entity argument when given', () => {
    expect(computeUom(0, [{ entity: 'sensor.a' }], entities, ent('x', { unit_of_measurement: '°C' }))).toBe('°C');
  });
});

describe('color (computeColor / computeColors)', () => {
  afterEach(() => {
    document.documentElement.style.removeProperty('--accent-color');
    document.documentElement.style.removeProperty('--my-color');
  });

  it('normalises hex colours to 6-digit lower case', () => {
    expect(computeColor('#ABC')).toBe('#aabbcc');
    expect(computeColor('#3498DB')).toBe('#3498db');
  });

  it('drops the alpha channel of 8-digit hex', () => {
    expect(computeColor('#11223380')).toBe('#112233');
  });

  it('converts named and rgb() colours to hex', () => {
    expect(computeColor('yellow')).toBe('#ffff00');
    expect(computeColor('rgb(128, 128, 128)')).toBe('#808080');
  });

  it('resolves var(--x) from the document element computed style', () => {
    document.documentElement.style.setProperty('--accent-color', '#ff9800');
    expect(computeColor('var(--accent-color)')).toBe('#ff9800');
  });

  it('resolves a CSS variable holding a named colour', () => {
    document.documentElement.style.setProperty('--my-color', ' red ');
    expect(computeColor('var(--my-color)')).toBe('#ff0000');
  });

  it('returns black for an undefined CSS variable', () => {
    // QUIRK: an unresolved var() silently becomes #000000 rather than failing.
    expect(computeColor('var(--accent-color)')).toBe('#000000');
  });

  it('ignores a var() fallback value', () => {
    // QUIRK: 'var(--x, #fff)' looks up a property literally named '--x, #fff' and so yields #000000.
    expect(computeColor('var(--my-color, #ffffff)')).toBe('#000000');
  });

  it('returns black for an invalid colour', () => {
    expect(computeColor('not-a-colour')).toBe('#000000');
  });

  it('computeColors maps each entry and returns [] for undefined', () => {
    expect(computeColors(undefined)).toEqual([]);
    expect(computeColors(['#fff', 'blue'])).toEqual(['#ffffff', '#0000ff']);
  });
});

describe('header text colour (computeTextColor)', () => {
  it('uses black text on light backgrounds', () => {
    expect(computeTextColor('#ffffff')).toBe('#000');
    expect(computeTextColor('yellow')).toBe('#000');
  });

  it('uses white text on dark backgrounds', () => {
    expect(computeTextColor('#000000')).toBe('#fff');
    expect(computeTextColor('#34495e')).toBe('#fff');
  });

  it('treats the second default colour #3498db as light (brightness 129.7 >= 128)', () => {
    expect(computeTextColor('#3498db')).toBe('#000');
  });

  it('uses white text for an invalid colour', () => {
    expect(computeTextColor('var(--primary-color)')).toBe('#fff');
  });
});

describe('color_threshold interpolation (interpolateColor)', () => {
  it('returns the first colour at factor 0 and the second at factor 1', () => {
    expect(interpolateColor('#ff0000', '#0000ff', 0)).toBe('#ff0000');
    expect(interpolateColor('#ff0000', '#0000ff', 1)).toBe('#0000ff');
  });

  it('interpolates each channel linearly and truncates', () => {
    // 0 + 0.5 * 255 = 127.5 -> 127 (0x7f) per channel
    expect(interpolateColor('#000000', '#ffffff', 0.5)).toBe('#7f7f7f');
    // r: 255 - 0.25*255 = 191.25 -> bf, b: 0.25*255 = 63.75 -> 3f
    expect(interpolateColor('#ff0000', '#0000ff', 0.25)).toBe('#bf003f');
  });

  it('does not expand 3-digit hex', () => {
    // QUIRK: '#fff' is read as 0x000fff, so it is treated as #000fff.
    expect(interpolateColor('#fff', '#fff', 0)).toBe('#000fff');
  });

  it('overflows channels when factor is above 1', () => {
    // QUIRK: no clamping; 256 per channel carries into the next channel.
    expect(interpolateColor('#000000', '#808080', 2)).toBe('#010100');
  });
});

describe('show.as_duration (prettyPrintTime)', () => {
  it('formats minutes as hours and minutes', () => {
    expect(prettyPrintTime(345, 'minute')).toBe('5h 45m');
  });

  it('formats days, hours and seconds, trimming zero units at both ends', () => {
    expect(prettyPrintTime(90061, 'second')).toBe('1d 1h 1m 1s');
    expect(prettyPrintTime(3600, 'second')).toBe('1h');
  });

  it('includes milliseconds', () => {
    expect(prettyPrintTime(1500, 'millisecond')).toBe('1s 500ms');
  });

  it('accepts numeric strings', () => {
    expect(prettyPrintTime('120', 'minute')).toBe('2h');
  });

  it('returns N/A for null', () => {
    expect(prettyPrintTime(null, 'second')).toBe('N/A');
  });

  it('formats zero', () => {
    expect(prettyPrintTime(0, 'second')).toBe('0ms');
  });
});

describe('radialBar min/max (getPercentFromValue)', () => {
  it('defaults min to 0 and max to 100', () => {
    expect(getPercentFromValue(42, undefined, undefined)).toBe(42);
  });

  it('scales into the min-max range', () => {
    expect(getPercentFromValue(5, 0, 10)).toBe(50);
    expect(getPercentFromValue(15, 10, 20)).toBe(50);
    expect(getPercentFromValue(25, 10, 20)).toBe(150);
  });

  it('returns NaN when min equals max', () => {
    // QUIRK: no guard against division by zero.
    expect(getPercentFromValue(5, 5, 5)).toBeNaN();
  });
});

describe('float_precision (truncateFloat)', () => {
  it('returns a string for non-integers, using precision 1 by default', () => {
    // QUIRK: the return type is string for floats but number for integers.
    expect(truncateFloat(1.26, undefined)).toBe('1.3');
    expect(truncateFloat(1.26, 0)).toBe('1');
    expect(truncateFloat(1.23456, 3)).toBe('1.235');
  });

  it('returns integers unchanged as numbers', () => {
    expect(truncateFloat(2, 3)).toBe(2);
  });

  it('parses numeric strings', () => {
    expect(truncateFloat('3.14159', 2)).toBe('3.14');
    expect(truncateFloat('5', 2)).toBe(5);
  });

  it('returns NaN for non-numeric strings', () => {
    expect(truncateFloat('unavailable', 2)).toBeNaN();
  });

  it('maps undefined to null and keeps null', () => {
    expect(truncateFloat(undefined, 1)).toBeNull();
    expect(truncateFloat(null, 1)).toBeNull();
  });
});

describe('float_precision and locale number_format (myFormatNumber)', () => {
  const loc = (number_format: string, language = 'en') => ({ language, number_format }) as any;

  it('returns null for null and undefined', () => {
    expect(myFormatNumber(null)).toBeNull();
    expect(myFormatNumber(undefined)).toBeNull();
  });

  it('returns non-numeric strings unchanged', () => {
    expect(myFormatNumber('on', loc('language'))).toBe('on');
  });

  it('uses at most 1 fraction digit by default', () => {
    expect(myFormatNumber(1234.56, loc('language'))).toBe('1,234.6');
    expect(myFormatNumber(2, loc('language'))).toBe('2');
  });

  it('honours precision', () => {
    expect(myFormatNumber(1234.5678, loc('language'), 3)).toBe('1,234.568');
    expect(myFormatNumber('1234.5678', loc('language'), 0)).toBe('1,235');
  });

  it('follows the language for number_format: language', () => {
    expect(myFormatNumber(1234.5, loc('language', 'de'))).toBe('1.234,5');
    // French groups with U+202F (narrow no-break space).
    expect(myFormatNumber(1234.5, loc('language', 'fr'))).toBe('1\u202f234,5');
  });

  it('supports comma_decimal, decimal_comma, space_comma and none', () => {
    expect(myFormatNumber(1234.5, loc('comma_decimal', 'de'))).toBe('1,234.5');
    expect(myFormatNumber(1234.5, loc('decimal_comma'))).toBe('1.234,5');
    expect(myFormatNumber(1234.5, loc('space_comma'))).toBe('1\u202f234,5');
    expect(myFormatNumber(1234.5, loc('none'))).toBe('1234.5');
  });

  it('formats without locale options', () => {
    expect(myFormatNumber(1234.5)).toBe('1,234.5');
  });
});

describe('hours_12 (is12HourFromLocale / is12Hour)', () => {
  it('detects 12-hour locales', () => {
    expect(is12HourFromLocale('en-US')).toBe(true);
    expect(is12HourFromLocale('en')).toBe(true);
    expect(is12HourFromLocale('en-GB')).toBe(false);
    expect(is12HourFromLocale('fr')).toBe(false);
  });

  it('hours_12 in config wins over hass', () => {
    const hass = { locale: { time_format: '24', language: 'en' } } as any;
    expect(is12Hour({ hours_12: true } as any, hass)).toBe(true);
    expect(is12Hour({ hours_12: false } as any, { locale: { time_format: '12' } } as any)).toBe(false);
  });

  it('uses hass time_format 12 / 24', () => {
    expect(is12Hour(undefined, { locale: { time_format: '12', language: 'fr' } } as any)).toBe(true);
    expect(is12Hour(undefined, { locale: { time_format: '24', language: 'en-US' } } as any)).toBe(false);
  });

  it('time_format language follows hass.locale.language (not config.locale)', () => {
    expect(is12Hour({ locale: 'fr' } as any, { locale: { time_format: 'language', language: 'en-US' } } as any)).toBe(
      true,
    );
    expect(is12Hour(undefined, { locale: { time_format: 'language', language: 'en-GB' } } as any)).toBe(false);
  });

  it('time_format system follows navigator.language', () => {
    const expected = is12HourFromLocale(navigator.language);
    expect(is12Hour(undefined, { locale: { time_format: 'system', language: 'fr' } } as any)).toBe(expected);
  });

  it('without hass locale, uses config.locale, then hass.language, then en', () => {
    expect(is12Hour({ locale: 'en-GB' } as any, undefined)).toBe(false);
    expect(is12Hour(undefined, { language: 'fr' } as any)).toBe(false);
    expect(is12Hour(undefined, undefined)).toBe(true);
  });
});

describe('locale (getLang)', () => {
  it('prefers config.locale, then hass.language, then en', () => {
    expect(getLang({ locale: 'de' } as any, { language: 'fr' } as any)).toBe('de');
    expect(getLang({} as any, { language: 'fr' } as any)).toBe('fr');
    expect(getLang(undefined, undefined)).toBe('en');
  });
});

describe('tooltip dates (formatApexDate)', () => {
  const date = new Date(NOW + 3 * 3600 * 1000 + 4 * 60 * 1000 + 5 * 1000); // 2026-01-15 15:04:05 UTC

  it('formats date and time in en-GB 24h', () => {
    expect(formatApexDate({ locale: 'en-GB', hours_12: false } as any, undefined, date)).toBe('15 Jan 2026, 15:04:05');
  });

  it('formats date and time in en-US 12h', () => {
    expect(formatApexDate({ locale: 'en-US', hours_12: true } as any, undefined, date)).toMatch(
      /^Jan 15, 2026, 3:04:05\sPM$/,
    );
  });

  it('formats time only when withDate is false', () => {
    expect(formatApexDate({ locale: 'en-GB', hours_12: false } as any, undefined, date, false)).toBe('15:04:05');
  });

  it('forces 24h with hourCycle h23 even for a 12h language', () => {
    expect(formatApexDate({ locale: 'en-US', hours_12: false } as any, undefined, date, false)).toBe('15:04:05');
  });
});

describe('mergeDeep', () => {
  it('concatenates arrays', () => {
    expect(mergeDeep({ a: [1, 2] }, { a: [3] })).toEqual({ a: [1, 2, 3] });
  });

  it('merges nested objects without mutating the nested target object', () => {
    const inner = { x: 1, y: 2 };
    const target = { o: inner };
    const out = mergeDeep(target, { o: { y: 3 } });
    expect(out).toEqual({ o: { x: 1, y: 3 } });
    expect(out).toBe(target);
    expect(inner).toEqual({ x: 1, y: 2 });
  });

  it('replaces scalars and type mismatches with the source value', () => {
    expect(mergeDeep({ a: 1, b: { c: 1 } }, { a: 2, b: 5 })).toEqual({ a: 2, b: 5 });
    expect(mergeDeep({ a: [1] }, { a: { 0: 9 } })).toEqual({ a: { 0: 9 } });
  });

  it('returns source when either side is not an object', () => {
    expect(mergeDeep(undefined, { a: 1 })).toEqual({ a: 1 });
    expect(mergeDeep({ a: 1 }, null)).toBeNull();
    expect(mergeDeep({ a: 1 }, undefined)).toBeUndefined();
  });

  it('overwrites with explicit undefined values', () => {
    expect(mergeDeep({ a: 1 }, { a: undefined })).toEqual({ a: undefined });
  });
});

describe('mergeDeepConfig', () => {
  it('merges arrays by index instead of concatenating', () => {
    expect(mergeDeepConfig({ a: [1, 2, 3] }, { a: [9] })).toEqual({ a: [9, 2, 3] });
  });

  it('merges objects inside arrays by index', () => {
    expect(
      mergeDeepConfig({ series: [{ entity: 'a', color: 'red' }, { entity: 'b' }] }, { series: [{ entity: 'c' }] }),
    ).toEqual({ series: [{ entity: 'c', color: 'red' }, { entity: 'b' }] });
  });

  it('mutates nested arrays of the target in place', () => {
    // QUIRK: unlike mergeDeep, arrays nested in target are mutated (objects are copied, arrays are not).
    const arr = [1, 2];
    const target = { o: { arr } };
    mergeDeepConfig(target, { o: { arr: [9] } });
    expect(arr).toEqual([9, 2]);
  });

  it('returns source when either side is not an object', () => {
    expect(mergeDeepConfig(undefined, { a: 1 })).toEqual({ a: 1 });
    expect(mergeDeepConfig({ a: 1 }, 'x')).toBe('x');
  });
});

describe('config_templates (mergeConfigTemplates)', () => {
  const ll = (templates: Record<string, unknown>) => ({ config: { apexcharts_card_templates: templates } });

  it('returns the config unchanged (same object) when there are no templates', () => {
    const conf = { type: 'custom:apexcharts-card', series: [] } as any;
    expect(mergeConfigTemplates(null, conf)).toBe(conf);
  });

  it('applies a single template string, local config wins', () => {
    const out = mergeConfigTemplates(ll({ t1: { graph_span: '1h', header: { show: true, title: 'T' } } }), {
      type: 'custom:apexcharts-card',
      config_templates: 't1',
      header: { title: 'Local' },
      series: [],
    } as any);
    expect(out).toEqual({
      type: 'custom:apexcharts-card',
      config_templates: 't1',
      graph_span: '1h',
      header: { show: true, title: 'Local' },
      series: [],
    });
  });

  it('applies a list of templates in order, later ones override earlier ones', () => {
    const out: any = mergeConfigTemplates(ll({ a: { graph_span: '1h', cache: false }, b: { graph_span: '2h' } }), {
      config_templates: ['a', 'b'],
      series: [],
    } as any);
    expect(out.graph_span).toBe('2h');
    expect(out.cache).toBe(false);
  });

  it('follows nested templates recursively', () => {
    const out: any = mergeConfigTemplates(
      ll({ base: { color_list: ['red', 'green'] }, child: { config_templates: 'base', graph_span: '6h' } }),
      { config_templates: 'child', series: [] } as any,
    );
    expect(out.color_list).toEqual(['red', 'green']);
    expect(out.graph_span).toBe('6h');
    // The local config_templates value wins over the nested one.
    expect(out.config_templates).toBe('child');
  });

  it('merges series arrays by index', () => {
    const out: any = mergeConfigTemplates(ll({ t: { series: [{ entity: 'sensor.t', color: 'red' }] } }), {
      config_templates: 't',
      series: [{ entity: 'sensor.a' }, { entity: 'sensor.b' }],
    } as any);
    expect(out.series).toEqual([{ entity: 'sensor.a', color: 'red' }, { entity: 'sensor.b' }]);
  });

  it('does not mutate the stored templates', () => {
    const templates = { t: { series: [{ entity: 'sensor.t' }] } };
    mergeConfigTemplates(ll(templates), { config_templates: 't', series: [{ entity: 'sensor.a' }] } as any);
    expect(templates.t.series).toEqual([{ entity: 'sensor.t' }]);
  });

  it('throws when a template is missing', () => {
    expect(() => mergeConfigTemplates(ll({}), { config_templates: 'nope', series: [] } as any)).toThrow(
      "apexchart-card template 'nope' is missing from your config!",
    );
  });

  it('throws a TypeError when lovelace is null', () => {
    // QUIRK: with no Lovelace available the error is an unhelpful TypeError.
    expect(() => mergeConfigTemplates(null, { config_templates: 'x', series: [] } as any)).toThrow(TypeError);
  });
});

describe('getLovelace', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('returns null outside Home Assistant', () => {
    expect(getLovelace()).toBeNull();
  });

  it('walks home-assistant > main > ha-drawer partial-panel-resolver > ha-panel-lovelace > hui-root', () => {
    const lovelace: any = { config: {}, editMode: false };
    mountFakeLovelace(lovelace, 2);
    const ll = getLovelace();
    expect(ll).toBe(lovelace);
    expect(ll.current_view).toBe(2);
  });

  it('also supports the legacy app-drawer-layout container', () => {
    const lovelace: any = { config: {} };
    mountFakeLovelace(lovelace, 0, 'app-drawer-layout');
    expect(getLovelace()).toBe(lovelace);
  });
});

describe('series offset (offsetData)', () => {
  it('subtracts the offset from each timestamp', () => {
    expect(
      offsetData(
        [
          [1000, 1],
          [2000, null],
        ],
        500,
      ),
    ).toEqual([
      [500, 1],
      [1500, null],
    ]);
  });

  it('moves points forward for a negative offset', () => {
    expect(offsetData([[1000, 1]], -500)).toEqual([[1500, 1]]);
  });

  it('returns the same array for 0 or undefined', () => {
    const data: any = [[1, 1]];
    expect(offsetData(data, 0)).toBe(data);
    expect(offsetData(data, undefined)).toBe(data);
  });
});

describe('time strings (validateInterval / validateOffset)', () => {
  it('parses durations to milliseconds', () => {
    expect(validateInterval('1h', 'graph_span')).toBe(3_600_000);
    expect(validateInterval('12min', 'graph_span')).toBe(720_000);
    expect(validateInterval('1d', 'graph_span')).toBe(86_400_000);
    expect(validateInterval('10sec', 'graph_span')).toBe(10_000);
    expect(validateInterval('1500ms', 'update_delay')).toBe(1500);
  });

  it("reads a bare trailing number as the next smaller unit ('1h25' = 1h 25min)", () => {
    expect(validateInterval('1h25', 'graph_span')).toBe(5_100_000);
  });

  it('treats month as 365.25/12 days and year as 365.25 days', () => {
    expect(validateInterval('1month', 'graph_span')).toBe(2_629_800_000);
    expect(validateInterval('1y', 'graph_span')).toBe(31_557_600_000);
  });

  it('throws for an invalid string', () => {
    expect(() => validateInterval('abc', 'graph_span')).toThrow("'graph_span: abc' is not a valid range of time");
  });

  it('validateOffset requires a leading + or -', () => {
    expect(validateOffset('-1d', 'span.offset')).toBe(-86_400_000);
    expect(validateOffset('+30min', 'span.offset')).toBe(1_800_000);
    expect(() => validateOffset('1h', 'span.offset')).toThrow("'span.offset: 1h' should start with a '+' or a '-'");
  });

  it('validateOffset still validates the duration', () => {
    expect(() => validateOffset('-xyz', 'series[0].offset')).toThrow(
      "'series[0].offset: -xyz' is not a valid range of time",
    );
  });
});

describe('cache compression (compress / decompress)', () => {
  it('round-trips JSON data', () => {
    const data = {
      span: 1,
      data: [
        [1, 2.5],
        [2, null],
      ],
    };
    const c = compress(data);
    expect(typeof c).toBe('string');
    expect(decompress(c)).toEqual(data);
  });

  it('passes non-strings through unchanged', () => {
    const obj = { a: 1 };
    expect(decompress(obj)).toBe(obj);
    expect(decompress(undefined)).toBeUndefined();
  });

  it('returns the falsy result for an empty string', () => {
    expect(decompress('')).toBeNull();
  });
});

describe('getMilli', () => {
  it('converts hours to milliseconds', () => {
    expect(getMilli(2)).toBe(7_200_000);
  });
});

describe('server time zone (computeTimezoneDiffWithLocal / isUsingServerTimezone)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns 0 without a time zone', () => {
    expect(computeTimezoneDiffWithLocal(undefined)).toBe(0);
  });

  it('returns local offset minus server offset in ms (local is UTC)', () => {
    // Equal offsets give -0 (Object.is distinguishes it from 0), hence === rather than toBe.
    expect(computeTimezoneDiffWithLocal('UTC') === 0).toBe(true);
    expect(computeTimezoneDiffWithLocal('Europe/London') === 0).toBe(true);
    expect(computeTimezoneDiffWithLocal('Europe/Paris')).toBe(-3_600_000);
    expect(computeTimezoneDiffWithLocal('America/New_York')).toBe(18_000_000);
  });

  it('accounts for daylight saving at the current time', () => {
    vi.setSystemTime(Date.parse('2026-07-15T12:00:00Z'));
    expect(computeTimezoneDiffWithLocal('Europe/London')).toBe(-3_600_000);
    expect(computeTimezoneDiffWithLocal('Europe/Paris')).toBe(-7_200_000);
  });

  it('isUsingServerTimezone is true only for time_zone: server', () => {
    expect(isUsingServerTimezone({ locale: { time_zone: 'server' } } as any)).toBe(true);
    expect(isUsingServerTimezone({ locale: { time_zone: 'local' } } as any)).toBe(false);
    expect(isUsingServerTimezone({ locale: {} } as any)).toBe(false);
  });

  it('isUsingServerTimezone throws without hass or hass.locale', () => {
    // QUIRK: the optional chain stops one step short, so a missing locale throws a TypeError.
    expect(() => isUsingServerTimezone(undefined)).toThrow(TypeError);
    expect(() => isUsingServerTimezone({} as any)).toThrow(TypeError);
  });
});
