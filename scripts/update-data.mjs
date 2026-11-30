#!/usr/bin/env node
/**
 * Refresh public/data/prices.json.
 *
 *   npm run update-data            download and rewrite the file
 *   npm run update-data -- --dry   download, print a summary, write nothing
 *   npm run check-data             exit 1 if the data is more than 2 months old
 *   npm run update-data -- --backfill   also fill months before the ETFs / Yahoo FX existed
 *                                       (one-off; the weekly run keeps what it finds in the file)
 *
 * Sources (no API keys):
 *   - Yahoo Finance chart API: month-end, dividend-adjusted closes for each asset's `ticker`,
 *     and month-end FX closes for "<CUR>=X" (units of currency per 1 USD).
 *   - US CPI-U from https://github.com/datasets/cpi-us
 *
 * Backfill sources (only with --backfill):
 *   - Gold before GLD (Nov 2004): World Bank monthly averages via github.com/datasets/gold-prices
 *   - Silver before SLV (Apr 2006): Yahoo SI=F front-month futures (from Aug 2000)
 *   Both are spliced onto the ETF and have the ETF's yearly fee taken out, so they behave like the fund.
 *   - Exchange rates before Yahoo has them: FRED monthly averages (Federal Reserve H.10)
 *
 * Months a new download doesn't cover (e.g. Bitcoin before Sep 2014 on Yahoo) are kept from the
 * existing file and rescaled so the series joins smoothly. The file only extends to the last month
 * for which every asset has a price, so nothing is invented.
 *
 * Each asset keeps two series: `prices` (dividend-adjusted, i.e. dividends reinvested) and `px`
 * (plain closes, dividends ignored). The app lets the user choose between them.
 *
 * To add an asset: append an entry to `assets` in prices.json with id, name, short, ticker, group,
 * flag and note, plus "prices": []. The next run fills it in.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_FILE = path.join(ROOT, 'public', 'data', 'prices.json');
const START = '1999-12';
const GOLD_URL = 'https://raw.githubusercontent.com/datasets/gold-prices/main/data/monthly.csv';
const FRED_URL = (id) => `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`;
const CPI_URL = 'https://raw.githubusercontent.com/datasets/cpi-us/main/data/cpiai.csv';
const UA = 'Mozilla/5.0 (compatible; hindsight data updater)';

export function monthRange(start, end) {
  let [y, m] = start.split('-').map(Number);
  const [ey, em] = end.split('-').map(Number);
  const out = [];
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (++m === 13) { y++; m = 1; }
  }
  return out;
}

/** The month `now` falls in, e.g. '2026-11'. */
export function currentMonth(now = new Date()) {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function lastCompleteMonth(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Parse a Yahoo chart API response into { 'YYYY-MM': close } for completed months (last bar of each month wins). */
export function parseYahooMonthly(json, lastMonth, field = 'adj') {
  const r = json?.chart?.result?.[0];
  if (!r || !r.timestamp) return {};
  const adj = r.indicators?.adjclose?.[0]?.adjclose;
  const close = r.indicators?.quote?.[0]?.close;
  const vals = field === 'close' ? (close && close.some((v) => v != null) ? close : adj)
    : adj && adj.some((v) => v != null) ? adj : close;
  const out = {};
  r.timestamp.forEach((ts, i) => {
    const v = vals?.[i];
    if (v == null || !Number.isFinite(v) || v <= 0) return;
    const d = new Date(ts * 1000);
    // Yahoo stamps monthly bars at the start of the month (exchange time); shift by 12 h to be safe.
    const dd = new Date(d.getTime() + 12 * 3600 * 1000);
    const key = `${dd.getUTCFullYear()}-${String(dd.getUTCMonth() + 1).padStart(2, '0')}`;
    if (key <= lastMonth) out[key] = v;
  });
  return out;
}

/**
 * Download one symbol. Returns { tr, px, asOf }: dividend-adjusted and plain month-end closes,
 * and the time of the latest price (epoch seconds) for the running month's bar.
 * interval '1d' takes the last daily close of each month (for futures, whose monthly bars have holes).
 */
export async function fetchYahoo(symbol, lastMonth, fetchImpl = fetch, interval = '1mo') {
  const p1 = Math.floor(Date.UTC(1999, 10, 1) / 1000);
  const p2 = Math.floor(Date.now() / 1000);
  const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${p1}&period2=${p2}&interval=${interval}&events=div%2Csplit&includeAdjustedClose=true`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const asOf = json?.chart?.result?.[0]?.meta?.regularMarketTime;
      return { tr: parseYahooMonthly(json, lastMonth), px: parseYahooMonthly(json, lastMonth, 'close'), asOf };
    } catch (e) {
      if (attempt === 3) throw new Error(`${symbol}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  return { tr: {}, px: {} };
}

/** Prefer new values; fill months before the new series from the old one, rescaled at the first overlap. */
export function splice(oldPrices, oldMonths, fresh, months) {
  const oldMap = {};
  oldMonths.forEach((m, i) => { if (oldPrices?.[i] != null) oldMap[m] = oldPrices[i]; });
  const freshKeys = Object.keys(fresh).sort();
  const firstFresh = freshKeys[0];
  const overlap = months.find((m) => fresh[m] != null && oldMap[m] != null);
  const scale = overlap ? fresh[overlap] / oldMap[overlap] : 1;
  return months.map((m) => {
    let v = fresh[m];
    if (v == null && oldMap[m] != null && (!firstFresh || m < firstFresh)) v = oldMap[m] * scale;
    if (v == null && !firstFresh && oldMap[m] != null) v = oldMap[m];
    return v == null ? null : +v.toPrecision(7);
  });
}

/** Forward-fill gaps after the first value (used for FX and CPI). Leading gaps stay null: nothing is invented. */
export function ffill(arr) {
  let last = null;
  return arr.map((v) => { if (v != null) last = v; return v ?? last; });
}

export async function fetchCpi(fetchImpl = fetch) {
  const res = await fetchImpl(CPI_URL, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`CPI HTTP ${res.status}`);
  const map = {};
  for (const line of (await res.text()).split(/\r?\n/).slice(1)) {
    const [date, idx] = line.split(',');
    if (date && idx) map[date.slice(0, 7)] = parseFloat(idx);
  }
  return map;
}

/** The data without its provisional last month (if it has one). */
export function dropPartial(data) {
  if (!data.partial) return data;
  const n = data.months.length - 1;
  return {
    ...data, partial: undefined, months: data.months.slice(0, n), end: data.months[n - 1], cpiUS: data.cpiUS.slice(0, n),
    assets: data.assets.map((a) => ({ ...a, prices: a.prices.slice(0, n), px: a.px?.slice(0, n) })),
    fx: Object.fromEntries(Object.entries(data.fx).map(([c, v]) => [c, v.slice(0, n)])),
  };
}

/**
 * Bring the data up to date. Month-end closes for every finished month, plus the running month
 * as a provisional point ("partial": the date of its latest close). The next run replaces it,
 * and the first run after the month ends turns it into a normal month-end.
 */
export async function update(data, { fetchImpl = fetch, now = new Date(), log = console.error } = {}) {
  data = dropPartial(data); // never reuse an old provisional point: it's re-downloaded or left out
  const target = currentMonth(now);
  const allMonths = monthRange(START, target);
  const failures = [];

  const fresh = {};
  for (const a of data.assets) {
    try { fresh[a.id] = await fetchYahoo(a.ticker, target, fetchImpl); }
    catch (e) { failures.push(e.message); fresh[a.id] = { tr: {}, px: {} }; }
  }
  const fxFresh = {};
  for (const c of Object.keys(data.fx)) {
    try { fxFresh[c] = (await fetchYahoo(`${c}=X`, target, fetchImpl)).tr; }
    catch (e) { failures.push(e.message); fxFresh[c] = {}; }
  }
  const fxAll = Object.fromEntries(Object.keys(data.fx).map((c) => [c, ffill(splice(data.fx[c], data.months, fxFresh[c], allMonths))]));

  // Splice every asset over the full target range, then cut at the last month all assets share.
  const spliced = Object.fromEntries(data.assets.map((a) => [a.id, {
    prices: splice(a.prices, data.months, fresh[a.id].tr, allMonths),
    px: splice(a.px?.some((v) => v != null) ? a.px : a.prices, data.months, fresh[a.id].px, allMonths),
  }]));
  let endIdx = allMonths.length - 1;
  for (const a of data.assets) {
    const p = spliced[a.id].prices;
    let last = p.length - 1;
    while (last >= 0 && p[last] == null) last--;
    endIdx = Math.min(endIdx, last);
  }
  // The running month counts only once every asset has traded in it (its oldest latest-price is this month).
  let partial;
  if (allMonths[endIdx] === target) {
    const times = data.assets.map((a) => fresh[a.id].asOf).filter(Number.isFinite);
    const asOf = times.length === data.assets.length ? new Date(Math.min(...times) * 1000).toISOString().slice(0, 10) : null;
    if (asOf && asOf.slice(0, 7) === target) partial = asOf;
    else endIdx--;
  }
  const months = allMonths.slice(0, endIdx + 1);
  if (months.length < data.months.length) throw new Error(`Refusing to shrink data: new end ${months.at(-1)} is before ${data.end}`);

  const assets = data.assets.map((a) => {
    const prices = spliced[a.id].prices.slice(0, months.length);
    const px = spliced[a.id].px.slice(0, months.length);
    const fi = prices.findIndex((v) => v != null);
    return { ...a, first: months[fi], prices, px };
  });
  const fx = Object.fromEntries(Object.keys(fxAll).map((c) => [c, fxAll[c].slice(0, months.length)]));

  let cpiUS;
  const oldCpi = Object.fromEntries(data.months.map((m, i) => [m, data.cpiUS[i]]));
  try {
    const cpi = await fetchCpi(fetchImpl);
    cpiUS = ffill(months.map((m) => cpi[m] ?? oldCpi[m] ?? null));
  } catch (e) {
    failures.push(e.message);
    cpiUS = ffill(months.map((m) => oldCpi[m] ?? null));
  }

  for (const a of assets) log(`  ${a.id.padEnd(10)} ${a.ticker.padEnd(8)} ${a.first} → ${months.at(-1)}  ${a.prices.at(-1)}`);
  if (failures.length) log(`\n${failures.length} download(s) failed:\n  ${failures.join('\n  ')}`);

  return {
    failures,
    data: {
      ...data,
      updated: now.toISOString().slice(0, 10),
      start: months[0], end: months.at(-1), partial, months, assets, fx, cpiUS,
      sources: [
        'Yahoo Finance (month-end prices of US-listed ETFs, Bitcoin and exchange rates; the running month uses the latest close)',
        'Coin Metrics (Bitcoin before Sep 2014)',
        'World Bank Pink Sheet via github.com/datasets/gold-prices (gold before Nov 2004, monthly averages)',
        'Yahoo Finance SI=F futures (silver before Apr 2006)',
        'Federal Reserve H.10 via FRED (exchange rates before Yahoo has them, monthly averages)',
        'US BLS CPI-U via github.com/datasets/cpi-us',
      ],
      fxNote: 'Units of currency per 1 USD. Month-end closes from Yahoo Finance where available; older months may be Federal Reserve monthly averages.',
    },
  };
}

/** True when two data files differ only in their `updated` stamp. */
export function sameExceptUpdated(a, b) {
  return JSON.stringify({ ...a, updated: null }) === JSON.stringify({ ...b, updated: null });
}

/**
 * FRED monthly FX series per currency. `inv` means FRED quotes USD per unit, so we invert it.
 * Currencies not here (IDR, PHP, VND, TRY, PLN, CLP, SAR) start when Yahoo has them.
 */
export const FRED_FX = {
  EUR: ['EXUSEU', true], GBP: ['EXUSUK', true], AUD: ['EXUSAL', true], NZD: ['EXUSNZ', true],
  CHF: ['EXSZUS'], SEK: ['EXSDUS'], INR: ['EXINUS'], TWD: ['EXTAUS'], JPY: ['EXJPUS'], CAD: ['EXCAUS'],
  SGD: ['EXSIUS'], NOK: ['EXNOUS'], DKK: ['EXDNUS'], CNY: ['EXCHUS'], HKD: ['EXHKUS'], KRW: ['EXKOUS'],
  ZAR: ['EXSFUS'], MXN: ['EXMXUS'], BRL: ['EXBZUS'], THB: ['EXTHUS'], MYR: ['EXMAUS'],
};
/** Pre-ETF sources for the metals and the fund's yearly fee. */
const METAL_BACKFILL = { gold: { fee: 0.004 }, silver: { fee: 0.005, yahoo: 'SI=F' } };

/** Parse a "YYYY-MM[-DD],value" CSV into { 'YYYY-MM': value }, skipping the header and blanks ("." on FRED). */
export function parseMonthlyCsv(text, invert = false) {
  const out = {};
  for (const line of text.split(/\r?\n/).slice(1)) {
    const [date, raw] = line.split(',');
    const v = parseFloat(raw);
    if (date && Number.isFinite(v) && v > 0) out[date.slice(0, 7)] = invert ? 1 / v : v;
  }
  return out;
}

/**
 * Fill months before an ETF's first price from a proxy series (e.g. spot gold).
 * The proxy is rescaled to meet the ETF at its first month, and the yearly fee is taken out
 * going forward, so the spliced part grows like the fund would have.
 */
export function backfillFromProxy(prices, months, proxy, fee) {
  const f = prices.findIndex((v) => v != null);
  if (f < 0 || proxy[months[f]] == null) return prices;
  const anchor = prices[f] / proxy[months[f]];
  return prices.map((v, i) => {
    if (i >= f || v != null || proxy[months[i]] == null) return v;
    const yearsBefore = (f - i) / 12;
    return +(proxy[months[i]] * anchor / Math.pow(1 - fee, yearsBefore)).toPrecision(7);
  });
}

/** Fill months before an FX series starts with values from another source, as-is (rates, not prices). */
export function backfillFx(series, months, older) {
  const f = series.findIndex((v) => v != null);
  if (f < 0) return series;
  return series.map((v, i) => (i < f && older[months[i]] != null ? +older[months[i]].toPrecision(7) : v));
}

const fetchText = async (url, fetchImpl) => {
  const res = await fetchImpl(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
};

/** One-off: fill early months the regular sources don't cover. Mutates and returns `data`. */
export async function backfill(data, { fetchImpl = fetch, log = console.error } = {}) {
  const failures = [];
  const M = data.months;
  for (const [id, cfg] of Object.entries(METAL_BACKFILL)) {
    const a = data.assets.find((x) => x.id === id);
    if (!a) continue;
    try {
      const proxy = cfg.yahoo
        ? (await fetchYahoo(cfg.yahoo, data.end, fetchImpl, '1d')).px
        : parseMonthlyCsv(await fetchText(GOLD_URL, fetchImpl));
      a.prices = backfillFromProxy(a.prices, M, proxy, cfg.fee);
      a.px = backfillFromProxy(a.px, M, proxy, cfg.fee);
      a.first = M[a.prices.findIndex((v) => v != null)];
      log(`  ${id.padEnd(10)} now starts ${a.first}`);
    } catch (e) { failures.push(`${id}: ${e.message}`); }
  }
  for (const [cur, [fred, inv]] of Object.entries(FRED_FX)) {
    if (!data.fx[cur]) continue;
    try {
      data.fx[cur] = backfillFx(data.fx[cur], M, parseMonthlyCsv(await fetchText(FRED_URL(fred), fetchImpl), inv));
    } catch (e) { failures.push(`${cur}: ${e.message}`); }
  }
  for (const [cur, v] of Object.entries(data.fx)) {
    const f = v.findIndex((x) => x != null);
    if (f > 0) log(`  ${cur} exchange rates start ${M[f]}`);
  }
  return { data, failures };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const data = JSON.parse(await readFile(DATA_FILE, 'utf8'));
  const lastMonth = data.end;
  const [y, m] = lastMonth.split('-').map(Number);
  const now = new Date();
  const age = (now.getUTCFullYear() - y) * 12 + (now.getUTCMonth() + 1 - m);

  if (args.has('--check')) {
    console.log(`Data ends ${lastMonth} (${age} month(s) ago). Last updated ${data.updated}.`);
    process.exit(age > 2 ? 1 : 0);
  }

  console.error(`Updating ${data.assets.length} assets and ${Object.keys(data.fx).length} currencies (data currently ends ${lastMonth})…`);
  const { data: next, failures } = await update(data);
  if (args.has('--backfill')) {
    console.error('\nBackfilling early months…');
    failures.push(...(await backfill(next)).failures);
  }
  const tooMany = failures.length > Math.max(3, (data.assets.length + Object.keys(data.fx).length) / 4);
  if (args.has('--dry')) { console.error('\nDry run, nothing written.'); return; }
  if (sameExceptUpdated(data, next)) console.error('\nNo new prices, nothing written.');
  else {
    await writeFile(DATA_FILE, JSON.stringify(next));
    console.error(`\nWrote ${path.relative(ROOT, DATA_FILE)}: ${next.start} → ${next.end}`);
  }
  if (tooMany) { console.error('Too many downloads failed. Kept what we had, but failing so you notice.'); process.exit(1); }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
