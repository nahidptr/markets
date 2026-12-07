import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import en from '../src/i18n/en-US.js';
import { t, setLocale, dirOf } from '../src/i18n/index.js';
import * as fmt from '../src/format.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const srcFiles = readdirSync(new URL('../src', import.meta.url)).filter((f) => f.endsWith('.js') && !f.includes('prototype')).map((f) => `src/${f}`);
const code = srcFiles.map(read).join('\n');
const html = read('index.html');

// Keys built at run time from a prefix, e.g. t(`metric.${m}`)
const DYNAMIC = [
  ...['value', 'gain', 'real', 'price', 'drawdown'].flatMap((m) => [`metric.${m}`, `metric.${m}.hint`]),
  ...['metals', 'crypto', 'americas', 'emerging', 'europe', 'asia', 'global', 'custom'].map((g) => `group.${g}`),
];

const usedKeys = () => {
  const keys = new Set(DYNAMIC);
  for (const m of code.matchAll(/\bt\(\s*'([\w.]+)'/g)) keys.add(m[1]);
  // keys chosen in code, e.g. t(lump ? 'how.amountOnce' : 'how.amountMonthly'): any quoted string that is a key
  for (const m of code.matchAll(/'([a-z]\w*\.[\w.]+)'/g)) if (m[1] in en) keys.add(m[1]);
  for (const m of html.matchAll(/data-i18n="([\w.]+)"/g)) keys.add(m[1]);
  for (const m of html.matchAll(/data-i18n-attr="([^"]+)"/g)) for (const pair of m[1].split(';')) keys.add(pair.split(':')[1]);
  return keys;
};

test('every string key used in code and HTML exists in en-US', () => {
  const missing = [...usedKeys()].filter((k) => !(k in en));
  assert.deepEqual(missing, []);
});

test('en-US has no unused keys', () => {
  const used = usedKeys();
  const unused = Object.keys(en).filter((k) => !used.has(k) && !k.startsWith('fmt.') && !['app.description', 'sep', 'list.join'].includes(k));
  assert.deepEqual(unused, []);
});

test('placeholders and plurals are filled', () => {
  setLocale('en-US');
  assert.equal(t('answer.beat', { n: 8, count: 9 }), '8 of 9 beat inflation');
  assert.equal(t('answer.buys', { n: 1 }), '1 buy');
  assert.equal(t('answer.buys', { n: 122 }), '122 buys');
  assert.equal(t('no.such.key'), 'no.such.key');
});

test('pseudo-locale keeps placeholders and markup, ar-XB is right-to-left', () => {
  setLocale('en-XA');
  const s = t('tile.totalHtml', { total: '$5', how: 'x' });
  assert.match(s, /<b>\$5<\/b>/);
  assert.notEqual(s, '<b>$5</b> total, x');
  assert.equal(dirOf('ar-XB'), 'rtl');
  assert.equal(dirOf('ar-EG'), 'rtl');
  assert.equal(dirOf('he-IL'), 'rtl');
  assert.equal(dirOf('en-US'), 'ltr');
  setLocale('en-US');
});

test('format: en-US', () => {
  setLocale('en-US'); fmt.setCurrency('USD');
  assert.equal(fmt.money(77906), '$77,906');
  assert.equal(fmt.money(574.8e6), '$574.8M');
  assert.equal(fmt.percent(0.153, { sign: true }), '+15.3%');
  assert.equal(fmt.percent(-0.026, { sign: true }), '-2.6%');
  assert.equal(fmt.multiple(7378.2), '7,378×');
  assert.equal(fmt.multiple(3.149), '3.15×');
  assert.equal(fmt.month('2026-11'), 'Nov 2026');
  assert.equal(fmt.day('2026-11-27'), 'Nov 27, 2026');
  assert.match(fmt.duration(196), /^16\s?y(rs?)?,?\s4\s?m/);
});

test('format: de-DE puts separators and the currency the German way', () => {
  setLocale('de-DE'); fmt.setCurrency('EUR');
  assert.equal(fmt.money(77906), '77.906 €');
  assert.equal(fmt.percent(0.153, { sign: true }), '+15,3 %');
  assert.equal(fmt.month('2026-11'), 'Nov. 2026');
  setLocale('en-US'); fmt.setCurrency('USD');
});

test('format: right-to-left numbers are isolated', () => {
  setLocale('ar-EG'); fmt.setCurrency('USD');
  const m = fmt.money(1234);
  assert.ok(m.startsWith('⁦') && m.endsWith('⁩'));
  setLocale('en-US'); fmt.setCurrency('USD');
  assert.ok(!fmt.money(1234).includes('⁦'));
});

test('theme: colours and fonts only in theme.css', () => {
  const css = read('src/styles.css');
  assert.deepEqual(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) || [], [], 'raw colour in styles.css');
  assert.deepEqual(css.match(/font-family:\s*(?!var\(|inherit)["A-Za-z]/g) || [], [], 'raw font-family in styles.css');
  assert.doesNotMatch(read('src/chart.js'), /font-family=/);
  const sizes = [...css.matchAll(/font(?:-size)?:[^;}]*?(\d+(?:\.\d+)?px)/g)].map((m) => m[1]);
  assert.deepEqual(sizes, [], 'font sizes must use --fs-* tokens');
  assert.doesNotMatch(css, /font-weight:\s*\d/, 'font weights must use --fw-* tokens');
});

test('formatting stays in format.js', () => {
  const outside = srcFiles.filter((f) => f !== 'src/format.js').map((f) => [f, read(f)]);
  for (const [f, s] of outside) {
    assert.doesNotMatch(s, /toLocaleString|new Intl\.(NumberFormat|DateTimeFormat)/, `${f} formats numbers itself`);
    assert.doesNotMatch(s, /'Jan', 'Feb'/, `${f} has its own month names`);
  }
});
