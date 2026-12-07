// The only place numbers, money and dates become text. Everything follows the active locale (i18n/index.js),
// money also follows the chosen currency. URLs and stored data keep machine formats (2010-08, 1234.5).
import { getFormatLocale, getLocale, dirOf, t } from './i18n/index.js';

let cur = 'USD';
let F = null;

function build() {
  const L = getFormatLocale();
  const cy = { style: 'currency', currency: cur, currencyDisplay: 'narrowSymbol' };
  F = {
    money: new Intl.NumberFormat(L, { ...cy, maximumFractionDigits: 0 }),
    compact: new Intl.NumberFormat(L, { ...cy, notation: 'compact', maximumFractionDigits: 1 }),
    num: new Map(),
    pct: new Map(),
    numCompact: new Intl.NumberFormat(L, { notation: 'compact', maximumFractionDigits: 1 }),
    month: new Intl.DateTimeFormat(L, { month: 'short', year: 'numeric', timeZone: 'UTC' }),
    monthOnly: new Intl.DateTimeFormat(L, { month: 'short', timeZone: 'UTC' }),
    monthLong: new Intl.DateTimeFormat(L, { month: 'long', timeZone: 'UTC' }),
    day: new Intl.DateTimeFormat(L, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }),
    dayShort: new Intl.DateTimeFormat(L, { day: 'numeric', month: 'short', timeZone: 'UTC' }),
    duration: typeof Intl.DurationFormat === 'function' ? new Intl.DurationFormat(L, { style: 'narrow' }) : null,
    currencyNames: typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(L, { type: 'currency' }) : null,
  };
}
const fmts = () => F || (build(), F);

/** Call after the locale or the currency changes. */
export function setCurrency(code) { cur = code; build(); }
export function resetFormats() { build(); }
export const currency = () => cur;

const ok = (x) => Number.isFinite(x);
/** In right-to-left pages a number is wrapped in Unicode isolates (LRI … PDI), so "$100–$2,000" can't be reordered by the text around it. */
const iso = (str) => (dirOf(getLocale()) === 'rtl' ? `\u2066${str}\u2069` : str);
const numFmt = (min, max = min) => {
  const k = `${min}|${max}`;
  const m = fmts().num;
  if (!m.has(k)) m.set(k, new Intl.NumberFormat(getFormatLocale(), { minimumFractionDigits: min, maximumFractionDigits: max }));
  return m.get(k);
};
const pctFmt = (d, sign) => {
  const k = `${d}|${sign}`;
  const m = fmts().pct;
  if (!m.has(k)) m.set(k, new Intl.NumberFormat(getFormatLocale(), { style: 'percent', minimumFractionDigits: d, maximumFractionDigits: d, signDisplay: sign ? 'always' : 'auto' }));
  return m.get(k);
};

/** $77,906; at a million and above, compact: $574.8M. */
export const money = (x) => (!ok(x) ? t('fmt.missing') : iso(Math.abs(x) >= 1e6 ? fmts().compact.format(x) : fmts().money.format(x)));
export const moneyFull = (x) => (ok(x) ? iso(fmts().money.format(x)) : t('fmt.missing'));
export const moneyCompact = (x) => (ok(x) ? iso(fmts().compact.format(x)) : t('fmt.missing'));
/** $100–$2,000, the locale's way of writing a range. */
export const moneyRange = (lo, hi) => {
  const f = fmts().money;
  return iso(typeof f.formatRange === 'function' ? f.formatRange(lo, hi) : `${f.format(lo)}–${f.format(hi)}`);
};
/** 0.153 → 15.3%; sign: true → +15.3% / −2.6%. */
export const percent = (x, { digits = 1, sign = false } = {}) => (ok(x) ? iso(pctFmt(digits, sign).format(x)) : t('fmt.missing'));
export const number = (x, digits = 0, maxDigits = digits) => (ok(x) ? numFmt(digits, maxDigits).format(x) : t('fmt.missing'));
export const numberCompact = (x) => (ok(x) ? fmts().numCompact.format(x) : t('fmt.missing'));
/** 7,378× / 15.2× / 3.15× */
export const multiple = (x) => {
  if (!ok(x)) return t('fmt.missing');
  const d = x >= 100 ? 0 : x >= 10 ? 1 : 2;
  return iso(t('fmt.multiple', { n: numFmt(d).format(x) }));
};

const utc = (ym, day = 1) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1, day)); };
/** '2026-11' → Nov 2026 */
export const month = (ym) => fmts().month.format(utc(ym));
/** 1..12 → Nov */
export const monthName = (m, { long = false } = {}) => (long ? fmts().monthLong : fmts().monthOnly).format(new Date(Date.UTC(2000, m - 1, 1)));
/** '2026-11-27' → Nov 27, 2026 (en-US); { year: false } → Nov 27 */
export const day = (iso, { year = true } = {}) => { const [y, m, d] = iso.split('-').map(Number); return (year ? fmts().day : fmts().dayShort).format(new Date(Date.UTC(y, m - 1, d))); };
/** 196 months → 16y 4m */
export const duration = (months) => {
  const years = Math.floor(months / 12), m = months % 12;
  const f = fmts().duration;
  if (f) return f.format(years && m ? { years, months: m } : years ? { years } : { months: m });
  return [years && t('fmt.years', { n: number(years) }), (m || !years) && t('fmt.months', { n: number(m) })].filter(Boolean).join(' ');
};
/** USD → US Dollar (in the locale's language) */
export const currencyName = (code) => { try { return fmts().currencyNames?.of(code) || code; } catch { return code; } };
/** A list of names joined the locale's way: "Gold, Silver and Bitcoin" */
export const list = (items, type = 'conjunction') => (typeof Intl.ListFormat === 'function' ? new Intl.ListFormat(getFormatLocale(), { style: 'short', type }).format(items) : items.join(t('list.join')));
