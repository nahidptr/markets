// Strings and locale. t('key', vars) looks a message up in the active catalogue, falls back to en-US,
// fills {placeholders} and picks plural forms with Intl.PluralRules (vars.n).
// The locale is a BCP-47 tag such as en-US. Default en-US; ?lang=xx-YY overrides it (for testing).
// Pseudo-locales for development: en-XA (accented, ~40% longer) and ar-XB (the same, right-to-left).
import en from './en-US.js';

export const DEFAULT_LOCALE = 'en-US';
const CATALOGS = { 'en-US': en }; // add a language: CATALOGS['de-DE'] = (await import('./de-DE.js')).default
const RTL_LANGS = ['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'yi', 'dv', 'ug', 'ckb'];

let locale = DEFAULT_LOCALE;
let msgs = en;
let plural = new Intl.PluralRules(locale);

export const getLocale = () => locale;
/** The locale Intl should format numbers and dates with (pseudo-locales format like their base language). */
export const getFormatLocale = () => (locale === 'en-XA' ? 'en-US' : locale === 'ar-XB' ? 'ar' : locale);

export function dirOf(tag) {
  try {
    const l = new Intl.Locale(tag);
    const info = typeof l.getTextInfo === 'function' ? l.getTextInfo() : l.textInfo;
    if (info?.direction) return info.direction;
  } catch { /* invalid tag: fall through */ }
  return tag === 'ar-XB' || RTL_LANGS.includes(tag.split('-')[0]) ? 'rtl' : 'ltr';
}

/** Pick the locale from ?lang= (if valid), else the default. Sets <html lang dir>. */
export function initLocale(search = location.search) {
  const want = new URLSearchParams(search).get('lang');
  let tag = DEFAULT_LOCALE;
  if (want) { try { [tag] = Intl.getCanonicalLocales(want); } catch { tag = DEFAULT_LOCALE; } }
  setLocale(tag);
}

export function setLocale(tag) {
  locale = tag;
  msgs = tag === 'en-XA' || tag === 'ar-XB' ? pseudo(en) : CATALOGS[tag] || CATALOGS[tag.split('-')[0]] || en;
  plural = new Intl.PluralRules(getFormatLocale());
  if (typeof document !== 'undefined') {
    document.documentElement.lang = tag;
    document.documentElement.dir = dirOf(tag);
  }
}

export function t(key, vars = {}) {
  let m = msgs[key] ?? en[key];
  if (m == null) {
    if (import.meta.env?.DEV) console.warn(`i18n: missing key "${key}"`);
    return key;
  }
  if (typeof m === 'object') m = m[plural.select(Number(vars.n ?? 0))] ?? m.other;
  return m.replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : `{${k}}`));
}

/**
 * Fill static markup: data-i18n="key" sets the text (or HTML for *Html keys),
 * data-i18n-attr="aria-label:key;title:key" sets attributes.
 */
export function applyStatic(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const k = el.dataset.i18n;
    if (k.endsWith('Html')) el.innerHTML = t(k); else el.textContent = t(k);
  });
  root.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    for (const pair of el.dataset.i18nAttr.split(';')) {
      const [attr, k] = pair.split(':').map((s) => s.trim());
      if (attr && k) el.setAttribute(attr, t(k));
    }
  });
}

/* ---- pseudo-localisation: accents + ~40% longer, keeping {placeholders} and <tags> intact ---- */
const ACCENT = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', c: 'ç', n: 'ñ', y: 'ý', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú', C: 'Ç', N: 'Ñ' };
function pseudoStr(s) {
  const out = s.split(/(\{\w+\}|<[^>]+>|&\w+;)/).map((part, i) => (i % 2 ? part : part.replace(/[a-zA-Z]/g, (c) => ACCENT[c] || c))).join('');
  const pad = '·'.repeat(Math.ceil(s.replace(/\{\w+\}|<[^>]+>/g, '').length * 0.4));
  return `⟦${out}${pad ? ` ${pad}` : ''}⟧`;
}
function pseudo(cat) {
  const o = {};
  for (const [k, v] of Object.entries(cat)) {
    if (k === 'sep' || k === 'list.join' || k.startsWith('fmt.')) { o[k] = v; continue; }
    o[k] = typeof v === 'string' ? pseudoStr(v) : Object.fromEntries(Object.entries(v).map(([f, s]) => [f, pseudoStr(s)]));
  }
  return o;
}
