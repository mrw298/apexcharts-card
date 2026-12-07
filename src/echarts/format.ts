// ApexCharts' formatting behaviours that users and the card rely on, reimplemented without ApexCharts.
import { intlLocale } from '../locales';

/* eslint-disable @typescript-eslint/no-explicit-any */

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

const names = (locale: string, opt: Intl.DateTimeFormatOptions, d: Date) => {
  try {
    return new Intl.DateTimeFormat(locale, opt).format(d);
  } catch {
    return new Intl.DateTimeFormat('en', opt).format(d);
  }
};

/** ApexCharts date format strings (tooltip.x.format, xaxis.labels.format): yyyy MMM dd HH:mm:ss TT and friends. */
export function apexDate(ts: number, format: string, locale = 'en', utc = false): string {
  const d = new Date(ts);
  locale = intlLocale(locale);
  const g = utc
    ? { y: d.getUTCFullYear(), M: d.getUTCMonth(), d: d.getUTCDate(), w: d.getUTCDay(), H: d.getUTCHours(), m: d.getUTCMinutes(), s: d.getUTCSeconds(), f: d.getUTCMilliseconds() }
    : { y: d.getFullYear(), M: d.getMonth(), d: d.getDate(), w: d.getDay(), H: d.getHours(), m: d.getMinutes(), s: d.getSeconds(), f: d.getMilliseconds() };
  const tz = utc ? { timeZone: 'UTC' } : {};
  const h12 = g.H % 12 || 12;
  const tokens: Record<string, () => string> = {
    yyyy: () => String(g.y),
    yy: () => String(g.y).slice(-2),
    y: () => String(g.y),
    MMMM: () => names(locale, { month: 'long', ...tz }, d),
    MMM: () => names(locale, { month: 'short', ...tz }, d),
    MM: () => pad(g.M + 1),
    M: () => String(g.M + 1),
    dddd: () => names(locale, { weekday: 'long', ...tz }, d),
    ddd: () => names(locale, { weekday: 'short', ...tz }, d),
    dd: () => pad(g.d),
    d: () => String(g.d),
    HH: () => pad(g.H),
    H: () => String(g.H),
    hh: () => pad(h12),
    h: () => String(h12),
    mm: () => pad(g.m),
    m: () => String(g.m),
    ss: () => pad(g.s),
    s: () => String(g.s),
    fff: () => pad(g.f, 3),
    ff: () => pad(Math.floor(g.f / 10)),
    f: () => String(Math.floor(g.f / 100)),
    TT: () => (g.H < 12 ? 'AM' : 'PM'),
    T: () => (g.H < 12 ? 'A' : 'P'),
    tt: () => (g.H < 12 ? 'am' : 'pm'),
    t: () => (g.H < 12 ? 'a' : 'p'),
  };
  return format.replace(/yyyy|yy|y|MMMM|MMM|MM|M|dddd|ddd|dd|d|HH|H|hh|h|mm|m|ss|s|fff|ff|f|TT|T|tt|t/g, (k) => tokens[k]());
}

/** ApexCharts' default y-axis label formatter (Formatters.defaultYFormatter). */
export function apexDefaultY(v: any, decimalsInFloat: number | undefined, yValueDecimal: number): string {
  if (typeof v !== 'number' || Number.isNaN(v)) return String(v);
  if (yValueDecimal !== 0) return v.toFixed(decimalsInFloat !== undefined ? decimalsInFloat : yValueDecimal);
  const f = v.toFixed(0);
  // eslint-disable-next-line eqeqeq
  return v == (f as any) ? f : v.toFixed(1);
}

/** Formatter output (string or array of strings, possibly with HTML) as plain text. */
export function plain(v: any): string {
  const s = Array.isArray(v) ? v.join(' ') : v === undefined || v === null ? '' : String(v);
  return s
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Formatter output as ECharts rich text: <strong>/<b> become the `b` rich style, other tags are dropped. */
export function rich(v: any): string {
  const s = Array.isArray(v) ? v.join(' ') : v === undefined || v === null ? '' : String(v);
  return s
    .replace(/[{}|]/g, '')
    .replace(/<(strong|b)>(.*?)<\/\1>/gi, (_m, _t, inner) => `{b|${inner.replace(/<[^>]+>/g, '')}}`)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ');
}

/** HTML-escape text for tooltip markup. */
export function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
}

/** ApexCharts datetimeFormatter levels → ECharts time-axis label templates. */
export function apexToEChartsTimeTemplate(format: string): string {
  const map: Record<string, string> = {
    yyyy: '{yyyy}', yy: '{yy}', MMMM: '{MMMM}', MMM: '{MMM}', MM: '{MM}', M: '{M}',
    dddd: '{eeee}', ddd: '{ee}', dd: '{dd}', d: '{d}', HH: '{HH}', H: '{H}', hh: '{hh}', h: '{h}',
    mm: '{mm}', m: '{m}', ss: '{ss}', s: '{s}', fff: '{SSS}', TT: '{A}', tt: '{a}',
  };
  return format.replace(/yyyy|yy|MMMM|MMM|MM|M|dddd|ddd|dd|d|HH|H|hh|h|mm|m|ss|s|fff|TT|tt/g, (k) => map[k]);
}
