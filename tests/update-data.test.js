import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { monthRange, lastCompleteMonth, currentMonth, dropPartial, parseYahooMonthly, splice, ffill, update, sameExceptUpdated,
  backfillFromProxy, backfillFx, parseMonthlyCsv } from '../scripts/update-data.mjs';

test('monthRange and lastCompleteMonth', () => {
  assert.deepEqual(monthRange('2025-11', '2026-02'), ['2025-11', '2025-12', '2026-01', '2026-02']);
  assert.equal(lastCompleteMonth(new Date(Date.UTC(2026, 0, 3))), '2025-12');
  assert.equal(lastCompleteMonth(new Date(Date.UTC(2026, 9, 31))), '2026-09');
  assert.equal(currentMonth(new Date(Date.UTC(2026, 10, 30, 23))), '2026-11');
});

test('parseYahooMonthly uses adjclose and drops the running month', () => {
  const ts = [Date.UTC(2026, 7, 1), Date.UTC(2026, 8, 1), Date.UTC(2026, 9, 1)].map((t) => t / 1000 - 4 * 3600);
  const json = { chart: { result: [{ timestamp: ts, indicators: { quote: [{ close: [1, 2, 3] }], adjclose: [{ adjclose: [10, null, 30] }] } }] } };
  assert.deepEqual(parseYahooMonthly(json, '2026-09'), { '2026-08': 10 });
  assert.deepEqual(parseYahooMonthly(json, '2026-09', 'close'), { '2026-08': 1, '2026-09': 2 });
});

test('splice rescales old history onto the new series', () => {
  const months = ['a1', 'a2', 'a3', 'a4'];
  const out = splice([1, 2, 4, 8], months, { a3: 8, a4: 16 }, months);
  assert.deepEqual(out, [2, 4, 8, 16]);
  // no fresh data: keep old as-is
  assert.deepEqual(splice([1, 2, null], ['x', 'y', 'z'], {}, ['x', 'y', 'z']), [1, 2, null]);
});

test('ffill', () => {
  // leading gaps stay null (an exchange rate before it existed), later gaps carry the last value
  assert.deepEqual(ffill([null, 2, null, 4, null]), [null, 2, 2, 4, 4]);
});

test('update() with a mocked network extends every series by one month', async () => {
  const data = JSON.parse(readFileSync(new URL('../public/data/prices.json', import.meta.url)));
  const lastIdx = data.months.length - 1;
  const [y, m] = data.end.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, 1)); // first day of the month after `end`
  const now = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 2)); // so `next` is complete
  const nextKey = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;

  const yahoo = (series) => {
    const ts = [], vals = [];
    data.months.forEach((mm, i) => { const [yy, mo] = mm.split('-').map(Number); if (series[i] != null) { ts.push(Date.UTC(yy, mo - 1, 1) / 1000); vals.push(series[i] * 2); } });
    ts.push(next.getTime() / 1000); vals.push(series[lastIdx] * 2.2);
    return { chart: { result: [{ timestamp: ts, indicators: { quote: [{ close: vals }], adjclose: [{ adjclose: vals }] } }] } };
  };
  const byTicker = Object.fromEntries(data.assets.map((a) => [a.ticker, a.prices]));
  const fx = Object.fromEntries(Object.entries(data.fx).map(([c, v]) => [`${c}=X`, v]));
  const fetchImpl = async (url) => {
    if (url.includes('cpi-us')) return { ok: true, text: async () => 'Date,Index\n' + data.months.map((mm, i) => `${mm}-01,${data.cpiUS[i]}`).join('\n') };
    const sym = decodeURIComponent(url.split('/chart/')[1].split('?')[0]);
    const s = byTicker[sym] || fx[sym];
    if (!s) return { ok: false, status: 404 };
    return { ok: true, json: async () => yahoo(s) };
  };
  const { data: out, failures } = await update(data, { fetchImpl, now, log: () => {} });
  assert.deepEqual(failures, []);
  assert.equal(out.end, nextKey);
  assert.equal(out.months.length, data.months.length + 1);
  const btc = out.assets.find((a) => a.id === 'btc');
  const oldBtc = data.assets.find((a) => a.id === 'btc');
  assert.equal(btc.first, oldBtc.first);
  // every series doubled (mock), the new month is +10%
  for (const a of out.assets) {
    const o = data.assets.find((x) => x.id === a.id);
    assert.ok(Math.abs(a.prices[lastIdx] / o.prices[lastIdx] - 2) < 1e-4, a.id);
    assert.ok(Math.abs(a.prices.at(-1) / a.prices[lastIdx] - 1.1) < 1e-4, a.id);
  }
  assert.equal(out.cpiUS.length, out.months.length);
  for (const v of Object.values(out.fx)) assert.equal(v.length, out.months.length);
});

test('sameExceptUpdated ignores only the updated stamp', () => {
  const a = { updated: '2026-11-02', end: '2026-10', months: ['2026-10'] };
  assert.equal(sameExceptUpdated(a, { ...a, updated: '2026-11-09' }), true);
  assert.equal(sameExceptUpdated(a, { ...a, updated: '2026-11-09', end: '2026-11' }), false);
});

test('parseMonthlyCsv skips blanks and can invert', () => {
  assert.deepEqual(parseMonthlyCsv('date,v\n2000-01-01,2\n2000-02-01,.\n2000-03-01,4\n'), { '2000-01': 2, '2000-03': 4 });
  assert.deepEqual(parseMonthlyCsv('date,v\n2000-01-01,2', true), { '2000-01': 0.5 });
});

test('backfillFromProxy joins at the first ETF month and takes the fee out', () => {
  const months = ['m0', 'm1', 'm2', 'm3'];
  // ETF starts at m2 at 10; proxy is flat at 100, so the only change before m2 is the fee.
  const out = backfillFromProxy([null, null, 10, 11], months, { m0: 100, m1: 100, m2: 100 }, 0.12);
  assert.equal(out[2], 10); assert.equal(out[3], 11);
  assert.ok(Math.abs(out[1] - 10 / Math.pow(0.88, 1 / 12)) < 1e-5);
  assert.ok(Math.abs(out[0] - 10 / Math.pow(0.88, 2 / 12)) < 1e-5);
  assert.ok(out[0] > out[1] && out[1] > out[2], 'a fee means the fund lags the proxy');
  // proxy gap stays a gap, never invented
  assert.equal(backfillFromProxy([null, null, 10], ['a', 'b', 'c'], { a: 1, c: 1 }, 0)[1], null);
});

test('backfillFx fills only before the series starts, without rescaling', () => {
  assert.deepEqual(backfillFx([null, null, 0.9, 0.8], ['a', 'b', 'c', 'd'], { a: 1.1, c: 5, d: 5 }), [1.1, null, 0.9, 0.8]);
});

/** A fake network: every series doubled, `extra` = { 'YYYY-MM': factor vs the last old month }, latest price at `asOf`. */
function mockNet(data, extra, asOf) {
  const lastIdx = data.months.length - 1;
  const yahoo = (series) => {
    const ts = [], vals = [];
    data.months.forEach((mm, i) => { const [yy, mo] = mm.split('-').map(Number); if (series[i] != null) { ts.push(Date.UTC(yy, mo - 1, 1) / 1000); vals.push(series[i] * 2); } });
    for (const [mm, f] of Object.entries(extra)) { const [yy, mo] = mm.split('-').map(Number); ts.push(Date.UTC(yy, mo - 1, 1) / 1000); vals.push(series[lastIdx] * 2 * f); }
    return { chart: { result: [{ meta: { regularMarketTime: asOf / 1000 }, timestamp: ts, indicators: { quote: [{ close: vals }], adjclose: [{ adjclose: vals }] } }] } };
  };
  const byTicker = Object.fromEntries(data.assets.map((a) => [a.ticker, a.prices]));
  const fx = Object.fromEntries(Object.entries(data.fx).map(([c, v]) => [`${c}=X`, v]));
  return async (url) => {
    if (url.includes('cpi-us')) return { ok: true, text: async () => 'Date,Index\n' + data.months.map((mm, i) => `${mm}-01,${data.cpiUS[i]}`).join('\n') };
    const sym = decodeURIComponent(url.split('/chart/')[1].split('?')[0]);
    const s = byTicker[sym] || fx[sym];
    return s ? { ok: true, json: async () => yahoo(s) } : { ok: false, status: 404 };
  };
}

test('update() adds the running month as a provisional point, then replaces it', async () => {
  const data = JSON.parse(readFileSync(new URL('../public/data/prices.json', import.meta.url)));
  const base = dropPartial(data);
  const [y, m] = base.end.split('-').map(Number);
  const key = (d) => d.toISOString().slice(0, 7);
  const run1 = new Date(Date.UTC(y, m, 17)); // mid-month after `end`
  const fri = Date.UTC(y, m, 14, 21);
  const cur = key(run1);

  const a = await update(base, { fetchImpl: mockNet(base, { [cur]: 1.1 }, fri), now: run1, log: () => {} });
  assert.deepEqual(a.failures, []);
  assert.equal(a.data.end, cur);
  assert.equal(a.data.partial, new Date(fri).toISOString().slice(0, 10));
  assert.equal(a.data.months.length, base.months.length + 1);

  // the month ends: the provisional point becomes a normal month-end with the final price
  const run2 = new Date(Date.UTC(y, m + 1, 1, 6));
  const b = await update(a.data, { fetchImpl: mockNet(base, { [cur]: 1.3 }, Date.UTC(y, m, 31, 21)), now: run2, log: () => {} });
  assert.equal(b.data.end, cur);
  assert.equal(b.data.partial, undefined);
  assert.equal(JSON.parse(JSON.stringify(b.data)).partial, undefined, 'not written to the file');
  for (const x of b.data.assets) {
    const o = base.assets.find((q) => q.id === x.id);
    assert.ok(Math.abs(x.prices.at(-1) / (o.prices.at(-1) * 2) - 1.3) < 1e-4, x.id);
  }
});

test('update() leaves the running month out until every asset has traded in it', async () => {
  const base = dropPartial(JSON.parse(readFileSync(new URL('../public/data/prices.json', import.meta.url))));
  const [y, m] = base.end.split('-').map(Number);
  const now = new Date(Date.UTC(y, m, 1, 6)); // 1st of the month, before markets open
  const cur = now.toISOString().slice(0, 7);
  // Yahoo already shows a bar for the new month, but the latest close is still last month's
  const r = await update(base, { fetchImpl: mockNet(base, { [cur]: 1 }, Date.UTC(y, m, 0, 21)), now, log: () => {} });
  assert.equal(r.data.end, base.end);
  assert.equal(r.data.partial, undefined);
});
