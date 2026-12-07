import './styles.css';
import { drawChart } from './chart.js';
import { createRangePicker } from './range.js';
import { createPopovers } from './pop.js';
import { t, initLocale, applyStatic } from './i18n/index.js';
import * as fmt from './format.js';
import {
  schedule, runInvestor, xirr, firstBuyIdx, localPrices, cpiIndex, quantile, parseCustomPrices, monthsSince,
} from './sim.js';

/* ---------------- constants ---------------- */
const $ = (id) => document.getElementById(id);
const MC_RUNS = 1000;
const CUSTOM_KEY = 'gvm.custom.v1'; // old app name; kept so saved stocks survive the rename
const DEFAULT_START = '2010-08';
const NARROW = matchMedia('(max-width: 639px)');
const TOUCH = matchMedia('(hover: none)'); // no hover: a tapped ranking row opens its details instead of a tooltip

// Approximate long-run average CPI inflation, % a year (editable in the UI).
const INFL_DEFAULT = {
  USD: 2.7, EUR: 2.2, GBP: 2.9, CHF: 0.4, SEK: 1.9, INR: 6.2, AUD: 2.7, TWD: 1.3, JPY: 0.9, CAD: 2.5,
  SGD: 2.2, NOK: 2.7, DKK: 1.8, CNY: 2.0, HKD: 2.4, KRW: 2.2, NZD: 2.6, ZAR: 5.3, MXN: 4.4, BRL: 6.0, THB: 1.4, MYR: 2.0,
  IDR: 4.7, PHP: 3.6, VND: 4.5, TRY: 24, PLN: 2.8, CLP: 3.6, SAR: 2.0,
};
const GROUPS = ['metals', 'crypto', 'americas', 'emerging', 'europe', 'asia', 'global', 'custom'];
const PRESETS = {
  majors: ['spx', 'nasdaq', 'europe', 'japan', 'china', 'world', 'gold', 'silver', 'btc'],
  hard: ['gold', 'silver', 'btc'],
  emerging: ['india', 'brazil', 'indonesia', 'malaysia', 'thailand', 'philippines', 'vietnam', 'mexico', 'turkey', 'safrica', 'gold'],
};
// Gold and Bitcoin take the palette's yellow and orange slots, so the other assets use the six remaining hues.
const FIXED_COLOR = { gold: 'var(--c-gold)', silver: 'var(--c-silver)', btc: 'var(--c-btc)' };
const SLOTS = 6;
const METRICS = ['value', 'gain', 'real', 'price', 'drawdown']; // labels and hints: metric.<id> in i18n

/* ---------------- state ---------------- */
let DATA, M, N, PART = 1, ASSETS = [], state = {}, lastRun = null, mcToken = 0, picker = null, pops = null, runTimer = 0;
const hidden = new Set();
let openRow = null; // ranking row whose details are open (touch)
const slotOf = new Map();

/* ---------------- helpers ---------------- */
// The last month can be provisional (DATA.partial = date of its latest close): it reads "27 Nov 2026".
const lab = (i) => (i === N - 1 && DATA.partial ? fmt.day(DATA.partial) : fmt.month(M[i]));
const pct = (x, d = 1) => fmt.percent(x, { digits: d });
const sPct = (x, d = 1) => fmt.percent(x, { digits: d, sign: true });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = fmt.money;
const mult = fmt.multiple;
const nameOf = (a) => a.short || a.name;
const flagImg = (a, cls = 'flag') => `<img class="${cls}" src="/flags/${a.flag}.svg" alt="" width="24" height="24" loading="lazy">`;
function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 1800);
}
const clampNum = (v, lo, hi, d) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/* ---------------- assets ---------------- */
function loadCustom() { try { return JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]'); } catch { return []; } }
function saveCustom(list) { try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(list)); } catch { /* blocked */ } }
function buildAssets() {
  ASSETS = DATA.assets.map((a) => ({ ...a, px: a.px?.length ? a.px : null }));
  for (const c of loadCustom()) {
    ASSETS.push({ id: c.id, name: c.name, short: c.name, ticker: t('rank.yourData'), group: 'custom', flag: 'custom', note: t('custom.note'), prices: c.prices, custom: true });
  }
  for (const a of ASSETS) a.firstBuy = firstBuyIdx(a.prices);
}
/**
 * Colour follows the asset, not its rank or position: an asset keeps its slot while it stays selected,
 * and a newly added one takes the lowest free slot. Past the six hues, lines are muted grey
 * (still named in the legend, tooltip and ranking).
 */
function colors(selected) {
  const ids = new Set(selected.map((a) => a.id));
  for (const id of [...slotOf.keys()]) if (!ids.has(id)) slotOf.delete(id);
  const used = new Set(slotOf.values());
  const map = {};
  for (const a of selected) {
    if (FIXED_COLOR[a.id]) { map[a.id] = FIXED_COLOR[a.id]; continue; }
    if (!slotOf.has(a.id)) { let k = 0; while (used.has(k)) k++; slotOf.set(a.id, k); used.add(k); }
    const k = slotOf.get(a.id);
    map[a.id] = k < SLOTS ? `var(--s${k + 1})` : 'var(--s-rest)';
  }
  return map;
}

/* ---------------- URL state ---------------- */
function readState() {
  const q = new URLSearchParams(location.search);
  const ids = ASSETS.map((a) => a.id);
  const cur = q.get('cur');
  const st = {
    cur: cur === 'USD' || DATA.fx[cur] ? cur : 'USD',
    start: M.includes(q.get('from')) ? q.get('from') : DEFAULT_START,
    end: M.includes(q.get('to')) ? q.get('to') : M[N - 1],
    mode: ['random', 'monthly', 'lump'].includes(q.get('mode')) ? q.get('mode') : 'random',
    p: clampNum(q.get('p'), 10, 100, 60),
    lo: clampNum(q.get('min'), 1, 1e12, 100),
    hi: clampNum(q.get('max'), 1, 1e12, 2000),
    amt: clampNum(q.get('amt'), 1, 1e13, 500),
    seed: clampNum(q.get('seed'), 1, 1e9, 42) | 0,
    log: q.get('log') !== '0',
    div: q.get('div') !== '0',
    metric: METRICS.includes(q.get('view')) ? q.get('view') : 'value',
  };
  st.infl = q.get('infl') != null ? clampNum(q.get('infl'), -20, 200, 2.5) : INFL_DEFAULT[st.cur] ?? 2.5;
  const qa = q.get('assets');
  st.assets = new Set(qa ? qa.split(',').filter((x) => ids.includes(x)) : PRESETS.majors.filter((x) => ids.includes(x)));
  if (M.indexOf(st.start) < 1) st.start = M[1];
  if (M.indexOf(st.end) < M.indexOf(st.start)) st.end = M[N - 1];
  return st;
}
function writeState() {
  const q = new URLSearchParams();
  q.set('cur', state.cur); q.set('from', state.start); q.set('to', state.end); q.set('mode', state.mode);
  if (state.mode === 'random') { q.set('p', state.p); q.set('min', state.lo); q.set('max', state.hi); q.set('seed', state.seed); }
  else q.set('amt', state.amt);
  if (state.cur !== 'USD') q.set('infl', state.infl);
  q.set('assets', [...state.assets].join(','));
  if (state.metric !== 'value') q.set('view', state.metric);
  if (!state.log) q.set('log', '0');
  if (!state.div) q.set('div', '0');
  history.replaceState(null, '', `?${q}${location.hash}`);
}

/* ---------------- controls ---------------- */
function initControls() {
  pops = createPopovers({ scrim: $('scrim') });
  document.querySelectorAll('.tok').forEach((b) => {
    b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', () => pops.open($(`pop-${b.dataset.pop}`), b));
  });
  // "Choose" links in empty states open the matching popover
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-open]'); if (!b) return;
    const tok = document.querySelector(`.tok[data-pop="${b.dataset.open}"]`);
    if (tok) pops.open($(`pop-${b.dataset.open}`), tok);
  });

  // static text that needs a formatted number in it
  $('oddsIntro').textContent = t('odds.intro', { n: fmt.number(MC_RUNS) });
  $('freqLabel').innerHTML = t('how.freqHtml', { pct: '<output id="freqV" for="freq"></output>' });
  document.querySelectorAll('#periodPresets [data-years]').forEach((b) => { b.textContent = fmt.duration(+b.dataset.years * 12); });
  document.querySelector('#periodPresets [data-range="2010"]').textContent = t('when.since', { year: DEFAULT_START.slice(0, 4) });

  $('cur').innerHTML = ['USD', ...Object.keys(DATA.fx)].map((c) => `<option value="${c}">${esc(t('cur.option', { code: c, name: fmt.currencyName(c) }))}</option>`).join('');
  picker = createRangePicker($('range'), {
    months: M,
    label: lab,
    onChange: (s, e, live) => {
      state.start = M[s]; state.end = M[e];
      clearTimeout(runTimer);
      if (live) runTimer = setTimeout(run, 120); else run();
    },
  });
  $('metricSeg').innerHTML = METRICS.map((m) => `<label title="${esc(t(`metric.${m}.hint`))}"><input type="radio" name="metric" value="${m}"><span>${esc(t(`metric.${m}`))}</span></label>`).join('');
  renderAssetPicker();

  $('cur').addEventListener('change', (e) => { state.cur = e.target.value; state.infl = INFL_DEFAULT[state.cur] ?? 2.5; run(); });
  $('infl').addEventListener('change', (e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) { state.infl = v; run(); } });
  $('periodPresets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-years],[data-range]'); if (!b) return;
    state.end = M[N - 1];
    state.start = M[presetStart(b)];
    run();
  });
  $('startWarn').addEventListener('click', (e) => {
    const b = e.target.closest('[data-drop]'); if (!b) return;
    b.dataset.drop.split(',').forEach((id) => state.assets.delete(id));
    run();
  });
  document.querySelectorAll('input[name=mode]').forEach((el) => el.addEventListener('change', () => { state.mode = el.value; run(); }));
  $('freq').addEventListener('input', (e) => { $('freqV').textContent = pct(e.target.value / 100, 0); });
  $('freq').addEventListener('change', (e) => { state.p = +e.target.value; run(); });
  const bindNum = (id, key) => $(id).addEventListener('change', (e) => {
    const v = parseFloat(e.target.value);
    if (Number.isFinite(v) && v > 0) { state[key] = v; run(); } else syncControls();
  });
  bindNum('minA', 'lo'); bindNum('maxA', 'hi'); bindNum('amt', 'amt');
  $('runBtn').addEventListener('click', () => { state.seed = Math.floor(Math.random() * 999999) + 1; run(); });
  $('assetPresets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-preset]'); if (!b) return;
    const p = b.dataset.preset;
    state.assets = new Set(p === 'all' ? ASSETS.map((a) => a.id) : p === 'none' ? [] : PRESETS[p].filter((id) => ASSETS.some((a) => a.id === id)));
    run();
  });
  $('metricSeg').addEventListener('change', (e) => { state.metric = e.target.value; writeState(); renderChart(); });
  $('divS').addEventListener('change', (e) => { state.div = e.target.checked; run(); });
  $('logS').addEventListener('change', (e) => { state.log = e.target.checked; writeState(); renderChart(); });
  $('legend').addEventListener('click', (e) => {
    const t = e.target.closest('[data-show]');
    if (t && lastRun) {
      const ids = lastRun.order.map((a) => a.id);
      hidden.clear();
      if (t.dataset.show === 'top5') ids.slice(5).forEach((id) => hidden.add(id));
      renderChart(); renderBoard(lastRun); return;
    }
    const b = e.target.closest('.lg[data-id]'); if (b) toggleLine(b.dataset.id);
  });
  // Mouse: a row click hides its chart line. Touch has no hover, so a tap opens the row's details
  // (the line toggles stay in the chart legend).
  const rowAct = (r) => {
    if (TOUCH.matches) { openRow = openRow === r.dataset.k ? null : r.dataset.k; if (lastRun) renderBoard(lastRun); }
    else if (r.dataset.id) toggleLine(r.dataset.id);
  };
  $('board').addEventListener('click', (e) => { const r = e.target.closest('.row[data-k]'); if (r) rowAct(r); });
  $('board').addEventListener('keydown', (e) => {
    const r = e.target.closest('.row[data-k]');
    if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); rowAct(r); }
  });
  TOUCH.addEventListener('change', () => lastRun && renderBoard(lastRun));
  $('shareBtn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); toast(t('share.copied')); }
    catch { window.prompt(t('share.prompt'), location.href); }
  });
  $('cAdd').addEventListener('click', addCustom);
  $('tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });

  // When the question scrolls away, a short version of it appears in the header.
  $('topSum').addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));
  new IntersectionObserver(([en]) => { $('topSum').hidden = en.isIntersecting; }, { rootMargin: '-60px 0px 0px 0px' }).observe($('ask'));

  NARROW.addEventListener('change', () => { pops.close(false); if (lastRun) renderChart(); });
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => lastRun && renderChart(), 150); });
}

function toggleLine(id) {
  if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
  renderChart();
  if (lastRun) renderBoard(lastRun);
}

function renderAssetPicker() {
  const html = GROUPS.map((g) => {
    const title = esc(t(`group.${g}`));
    const list = ASSETS.filter((a) => a.group === g);
    if (!list.length) return '';
    return `<div class="region"><div class="region-h"><span>${title}</span><button type="button" class="link" data-group="${g}">${esc(t('what.toggle'))}</button></div>
      <div class="chips">${list.map((a) => `<button type="button" class="chip" data-id="${a.id}" aria-pressed="${state.assets.has(a.id)}" title="${esc(`${a.ticker} · ${a.note || ''}`)}">${flagImg(a)}<span>${esc(nameOf(a))}</span>${a.custom ? `<span class="x" data-del="${a.id}" role="button" aria-label="${esc(t('what.remove', { name: a.name }))}">×</span>` : ''}</button>`).join('')}</div></div>`;
  }).join('');
  $('assetGroups').innerHTML = html;
  $('assetGroups').querySelectorAll('.chip').forEach((el) => el.addEventListener('click', (ev) => {
    const id = el.dataset.id;
    if (ev.target.dataset.del) { removeCustom(id); return; }
    if (state.assets.has(id)) state.assets.delete(id); else state.assets.add(id);
    run();
  }));
  $('assetGroups').querySelectorAll('[data-group]').forEach((el) => el.addEventListener('click', () => {
    const ids = ASSETS.filter((a) => a.group === el.dataset.group).map((a) => a.id);
    const allOn = ids.every((id) => state.assets.has(id));
    ids.forEach((id) => (allOn ? state.assets.delete(id) : state.assets.add(id)));
    run();
  }));
}

function addCustom() {
  const name = ($('cName').value.trim() || t('custom.default')).slice(0, 24);
  const { prices, count } = parseCustomPrices($('cData').value, M);
  if (count < 3) { $('cMsg').textContent = t('custom.need'); return; }
  const list = loadCustom();
  const id = `c_${Date.now().toString(36)}`;
  list.push({ id, name, prices });
  saveCustom(list);
  buildAssets(); state.assets.add(id); renderAssetPicker();
  $('cMsg').textContent = t('custom.added', { name, n: count });
  $('cData').value = ''; $('cName').value = '';
  run();
}
function removeCustom(id) {
  saveCustom(loadCustom().filter((c) => c.id !== id));
  state.assets.delete(id); buildAssets(); renderAssetPicker(); run();
}

/** What each setting tile shows: a value and a short line under it. */
function tileText() {
  const sel = ASSETS.filter((a) => state.assets.has(a.id)).sort((a, b) => (b.id === 'gold') - (a.id === 'gold'));
  const what = !sel.length ? [t('tile.nothing'), t('tile.pickSomething')]
    : [sel.slice(0, 2).map(nameOf).join(t('list.join')), sel.length > 2 ? t('tile.more', { n: sel.length - 2 }) : t('tile.assets', { n: sel.length })];
  let lo = state.lo, hi = state.hi; if (hi < lo) [lo, hi] = [hi, lo];
  const how = {
    random: [fmt.moneyRange(lo, hi), t('tile.atRandom')],
    monthly: [fmt.moneyFull(state.amt), t('tile.everyMonth')],
    lump: [fmt.moneyFull(state.amt), t('tile.once')],
  }[state.mode];
  const s = M.indexOf(state.start), e = M.indexOf(state.end), n = e - s + 1;
  const len = fmt.duration(n);
  const cur = [state.cur, state.cur === 'USD' ? t('tile.usInflation') : t('tile.curInflation', { name: fmt.currencyName(state.cur), rate: pct(state.infl / 100) })];
  const length = e === N - 1 && DATA.partial ? t('tile.upTo', { length: len, day: fmt.day(DATA.partial, { year: false }) }) : len;
  return { how, what, when: [t('range.months', { from: fmt.month(M[s]), to: fmt.month(M[e]) }), length], cur };
}

function syncControls() {
  $('cur').value = state.cur;
  $('infl').value = state.infl; $('inflField').hidden = state.cur === 'USD';
  document.querySelectorAll('input[name=mode]').forEach((el) => { el.checked = el.value === state.mode; });
  document.querySelectorAll('input[name=metric]').forEach((el) => { el.checked = el.value === state.metric; });
  $('divS').checked = state.div;
  $('freq').value = state.p; $('freqV').textContent = pct(state.p / 100, 0);
  $('minA').value = state.lo; $('maxA').value = state.hi; $('amt').value = state.amt;
  $('amtLabel').textContent = t(state.mode === 'lump' ? 'how.amountOnce' : 'how.amountMonthly');
  document.querySelectorAll('.m-random').forEach((el) => { el.hidden = state.mode !== 'random'; });
  document.querySelectorAll('.m-fixed').forEach((el) => { el.hidden = state.mode === 'random'; });
  const metricIsPct = state.metric === 'gain' || state.metric === 'drawdown';
  $('logS').checked = state.log && !metricIsPct; $('logS').disabled = metricIsPct;
  document.querySelectorAll('#assetGroups .chip').forEach((el) => el.setAttribute('aria-pressed', state.assets.has(el.dataset.id)));
  $('selCount').textContent = t('what.count', { n: fmt.number(state.assets.size), total: fmt.number(ASSETS.length) });
  const sIdx = M.indexOf(state.start), eIdx = M.indexOf(state.end);
  document.querySelectorAll('#periodPresets .pill').forEach((b) => {
    b.setAttribute('aria-pressed', eIdx === N - 1 && sIdx === presetStart(b));
  });
  document.querySelectorAll('#assetPresets [data-preset]').forEach((b) => {
    const p = b.dataset.preset;
    const want = p === 'all' ? ASSETS.map((a) => a.id) : p === 'none' ? [] : PRESETS[p];
    b.setAttribute('aria-pressed', want.length === state.assets.size && want.every((id) => state.assets.has(id)));
  });
  const av = availability();
  picker.update({ s: sIdx, e: eIdx, avail: av.need, availNote: av.note, spark: sparkData() });
  const tt = tileText();
  for (const [id, [v, sub]] of [['tHow', tt.how], ['tWhat', tt.what], ['tWhen', tt.when], ['tCur', tt.cur]]) {
    $(id).querySelector('.t-v').textContent = v; $(id).querySelector('.t-s').textContent = sub;
  }
  const nSel = state.assets.size;
  $('topSum').textContent = t('topSum', { how: tt.how[0], what: nSel > 2 ? `${tt.what[0]} ${t('tile.more', { n: nSel - 2 })}` : tt.what[0], when: tt.when[0], cur: tt.cur[0] });
}

/* ---------------- tabs ---------------- */
function setTab(tab) {
  document.querySelectorAll('#tabs [data-tab]').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === tab));
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('on', p.dataset.pane === tab));
  history.replaceState(null, '', `${location.search}${tab === 'odds' ? '' : `#${tab}`}`);
}

/* ---------------- run ---------------- */
/** Gold and the S&P 500 in the chosen currency, for the date picker's sparkline. */
function sparkData() {
  const key = `${state.cur}|${state.div}`;
  const fx = state.cur === 'USD' ? null : DATA.fx[state.cur];
  const pick = [['gold', 'var(--c-gold)'], ['spx', 'var(--ink-2)']]
    .map(([id, color]) => [ASSETS.find((x) => x.id === id), color]).filter(([a]) => a);
  return {
    key,
    lines: pick.map(([a, color]) => ({ color, v: localPrices(state.div || !a.px ? a.prices : a.px, fx) })),
    legend: pick.map(([a, color]) => `<span><i style="background:${color}"></i>${esc(nameOf(a))}</span>`).join('') + `<span class="muted">${esc(t('picker.log'))}</span>`,
  };
}
function presetStart(b) {
  if (b.dataset.range === 'max') return 1;
  if (b.dataset.range === '2010') return M.indexOf(DEFAULT_START);
  return Math.max(1, N - +b.dataset.years * 12);
}
/** First month the chosen currency can be bought in (it needs last month's exchange rate too). */
const fxFirstBuy = () => (state.cur === 'USD' ? 1 : firstBuyIdx(DATA.fx[state.cur]));
/** First month where every selected asset and the currency have data, and a note for the picker. */
function availability() {
  const sel = ASSETS.filter((a) => state.assets.has(a.id));
  const fxN = fxFirstBuy();
  const aN = sel.length ? Math.max(...sel.map((a) => a.firstBuy)) : 1;
  const need = Math.max(fxN, aN);
  if (need <= 1) return { need, note: '' };
  const who = fxN >= aN ? t('avail.rates', { cur: state.cur }) : fmt.list(sel.filter((a) => a.firstBuy === aN).map(nameOf));
  return { need, note: t('avail.none', { who, date: lab(need - 1) }) };
}
function config() {
  const all = ASSETS.filter((a) => state.assets.has(a.id));
  let s = M.indexOf(state.start);
  const e = M.indexOf(state.end);
  const fxN = fxFirstBuy();
  const curLate = fxN > s;
  if (curLate) s = Math.min(fxN, e);
  // Assets with no price at all in the window are left out; ones that start inside it push the start back.
  const sel = fxN > e ? [] : all.filter((a) => a.firstBuy <= e);
  const left = all.filter((a) => a.firstBuy > e);
  const need = sel.length ? Math.max(...sel.map((a) => a.firstBuy)) : s;
  const late = sel.filter((a) => a.firstBuy > s);
  if (need > s) s = Math.min(need, e);
  const fx = state.cur === 'USD' ? null : DATA.fx[state.cur];
  let lo = state.lo, hi = state.hi; if (hi < lo) [lo, hi] = [hi, lo];
  const cols = colors(all);
  return {
    s, e, late, left, curLate, fxN, all, sel, fx, cols,
    sch: { s, e, mode: state.mode, p: state.p / 100, lo, hi, amt: state.amt, endFrac: e === N - 1 ? PART : 1 },
    cpi: cpiIndex(M, state.cur, DATA.cpiUS, state.infl),
    assets: sel.map((a) => ({ id: a.id, local: localPrices(state.div || !a.px ? a.prices : a.px, fx) })),
  };
}

function clearResults(html) {
  lastRun = null; mcToken++;
  $('verdict').innerHTML = html;
  ['board', 'legend', 'chart', 'dist', 'axis', 'ledger'].forEach((id) => { $(id).innerHTML = ''; });
  $('runSum').textContent = ''; $('ledgerSub').textContent = '';
}

function run() {
  fmt.setCurrency(state.cur);
  syncControls(); writeState();
  const cfg = config();
  const names = (list) => esc(fmt.list(list.map(nameOf)));
  const msgs = [];
  if (cfg.fxN > cfg.e) msgs.push(esc(t('warn.noRates', { cur: state.cur, date: lab(cfg.fxN - 1) })));
  else if (cfg.curLate) msgs.push(esc(t('warn.ratesStart', { cur: state.cur, date: lab(cfg.fxN - 1), start: lab(cfg.fxN) })));
  if (cfg.left.length && cfg.fxN <= cfg.e) msgs.push(t('warn.leftOut', { names: names(cfg.left) }));
  if (cfg.late.length && cfg.sel.length) {
    const first = [...cfg.late].sort((x, y) => y.firstBuy - x.firstBuy)[0];
    const n = cfg.late.length;
    msgs.push(`${t('warn.late', { n, date: esc(lab(cfg.s)), name: esc(nameOf(first)), more: n - 1 })} <button type="button" class="link" data-drop="${cfg.late.map((a) => a.id).join(',')}" title="${names(cfg.late)}">${esc(t('warn.drop', { n }))}</button>`);
  }
  $('startWarn').hidden = !msgs.length;
  $('startWarn').innerHTML = msgs.join(' ');

  if (!cfg.sel.length) {
    clearResults(cfg.all.length
      ? `<p class="a-empty">${esc(t('empty.noPrices'))} <button type="button" class="link" data-open="when">${esc(t('empty.changeDates'))}</button></p>`
      : `<p class="a-empty">${esc(t('empty.pickOne'))} <button type="button" class="link" data-open="what">${esc(t('empty.choose'))}</button></p>`);
    pops.place();
    return;
  }
  const buys = schedule(state.seed, cfg.sch);
  const R = runInvestor(buys, cfg.assets, { e: cfg.e, cpi: cfg.cpi, detail: true, endFrac: cfg.sch.endFrac });
  R.cfg = cfg;
  R.order = [...cfg.sel].sort((x, y) => (R.a[y.id]?.fv ?? 0) - (R.a[x.id]?.fv ?? 0));
  lastRun = R;
  setInvestedTotal(R);
  renderVerdict(R); renderBoard(R); renderChart(); renderLedger(R);
  $('oddsIntro').hidden = $('oddsKey').hidden = state.mode !== 'random';
  if (state.mode === 'random') runMC(cfg);
  else { mcToken++; $('dist').innerHTML = `<p class="empty">${esc(t('odds.needRandom'))} <button type="button" class="link" data-open="how">${esc(t('odds.switch'))}</button></p>`; $('axis').innerHTML = ''; }
  pops.place();
}

/** The Invest tile says how much went in in total (random buying makes this differ per investor). */
function setInvestedTotal(R) {
  const how = { random: t('tile.atRandom'), monthly: t('tile.months', { n: R.buys.length }), lump: t('tile.once') }[state.mode];
  $('tHow').querySelector('.t-s').innerHTML = state.mode === 'lump' ? esc(how) : t('tile.totalHtml', { total: esc(money(R.invested)), how: esc(how) });
}

/* ---------------- answer ---------------- */
const IC_INFL = '<i class="ic-b infl" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M3 11l3.5-3.5 2.5 2.5L13 6M9.5 6H13v3.5"/></svg></i>';
const IC_CASH = '<i class="ic-b cash" aria-hidden="true"><svg viewBox="0 0 16 16"><rect x="2.5" y="4.5" width="11" height="7" rx="1.5"/><circle cx="8" cy="8" r="1.6"/></svg></i>';
function renderVerdict(R) {
  const cfg = R.cfg;
  if (!R.buys.length) {
    $('verdict').innerHTML = `<p class="a-empty">${esc(t('empty.noBuys'))} <button type="button" class="link" data-open="how">${esc(t('empty.buyMore'))}</button></p>`;
    return;
  }
  const best = R.order[0], worst = R.order[R.order.length - 1];
  const bv = R.a[best.id];
  const early = best.id === 'btc' && M[cfg.s] < '2013-01' ? `<span class="h-warn" title="${esc(t('answer.earlyTitle'))}">${esc(t('answer.early'))}</span>` : '';
  const pos = (a) => (R.a[a.id].real >= 0 ? 'pos' : 'neg');
  const row = (a, tag) => `<li>${flagImg(a)}<span class="nm">${esc(nameOf(a))}<small>${tag}</small></span><span class="v">${money(R.a[a.id].fv)}</span><span class="r ${pos(a)}">${sPct(R.a[a.id].real)}</span></li>`;
  const gold = R.order.find((a) => a.id === 'gold');
  const second = gold && gold !== best ? gold : R.order[1];
  const rows = [];
  if (second) rows.push(row(second, t('answer.rank', { n: R.order.indexOf(second) + 1 })));
  if (worst !== best && worst !== second) rows.push(row(worst, t('answer.last')));
  rows.push(`<li class="base">${IC_INFL}<span class="nm">${esc(t('answer.inflation'))}<small>${esc(t('answer.toKeepUp'))}</small></span><span class="v">${money(R.inflNeeded)}</span><span class="r"></span></li>`);
  const beat = R.order.filter((a) => R.a[a.id].fv > R.inflNeeded).length;
  const n = R.order.length;
  $('verdict').innerHTML = `
    <div class="hero">
      <p class="h-k">${flagImg(best)}<span>${n > 1 ? t('answer.placeHtml', { name: esc(nameOf(best)), count: fmt.number(n) }) : `<b>${esc(nameOf(best))}</b>`}</span></p>
      <p class="h-v"><span class="from">${money(R.invested)}</span><span class="ar" aria-label="${esc(t('answer.became'))}">→</span><span>${money(bv.fv)}</span></p>
      <p class="chips"><span class="acc" title="${esc(t('answer.timesMoney'))}">${mult(bv.fv / R.invested)}</span><span class="${pos(best)}">${esc(t('answer.realYear', { pct: sPct(bv.real) }))}</span><span class="buys">${esc(t('answer.buys', { n: R.buys.length }))}</span>${early}</p>
    </div>
    <div class="side">
      <ul class="a-list">${rows.join('')}</ul>
      <p class="meta">${esc([t('answer.beat', { n: beat, count: n }), t(cfg.e === N - 1 && DATA.partial ? 'answer.pricesOf' : 'answer.valueAt', { date: lab(cfg.e) }), !state.div && t('answer.noDividends')].filter(Boolean).join(t('sep')))}</p>
    </div>`;
}

/* ---------------- ranking ---------------- */
function renderBoard(R) {
  const n = R.buys.length, cfg = R.cfg;
  const hint = `<span class="hint">${esc(t('sep') + t(TOUCH.matches ? 'rank.hintTouch' : 'rank.hint'))}</span>`;
  const parts = [state.mode === 'random' && t('rank.investor', { seed: state.seed }), t('answer.buys', { n }), t('rank.in', { money: money(R.invested) })].filter(Boolean);
  $('runSum').innerHTML = !n ? '' : esc(parts.join(t('sep'))) + hint;
  if (!n) { $('board').innerHTML = ''; return; }
  const lm = (v) => Math.log(Math.max(v, 0.01));
  const mults = R.order.map((a) => R.a[a.id].fv / R.invested);
  const maxL = lm(Math.max(...mults, R.inflNeeded / R.invested, 1)), minL = Math.min(0, ...mults.map(lm));
  const w = (m) => Math.max(2, ((lm(m) - minL) / (maxL - minL || 1)) * 100);
  const touch = TOUCH.matches;
  const row = ({ id, k = id, rank, icon, name, sub, color, fv, irr, real, cls = '' }) => {
    const m = fv / R.invested, gain = fv - R.invested;
    const off = id && hidden.has(id), open = touch && openRow === k;
    const tip = t('rank.tip', { mult: mult(m), gain: (gain >= 0 ? '+' : '') + money(gain), irr: pct(irr) });
    const act = touch ? `tabindex="0" role="button" aria-expanded="${open}"` : id ? `tabindex="0" role="button" aria-pressed="${!off}"` : '';
    return `<li class="row ${cls}${off ? ' off' : ''}${open ? ' open' : ''}" data-k="${k}"${id ? ` data-id="${id}"` : ''} ${act}${touch ? '' : ` title="${esc(tip)}"`}>
      <span class="rk">${rank}</span>
      <span class="nm">${icon}<span class="t">${esc(name)}<small>${esc(sub)}</small></span></span>
      <span class="bar"><i style="width:${w(m).toFixed(1)}%;background:${color}"></i></span>
      <span class="num big">${money(fv)}</span>
      <span class="num ${real >= 0 ? 'pos' : 'neg'}">${sPct(real)}<small>${esc(t('rank.perYear'))}</small></span>${open ? `
      <span class="r-tip">${esc(tip)}</span>` : ''}</li>`;
  };
  let html = R.order.map((a, i) => {
    const r = R.a[a.id];
    return row({ id: a.id, rank: i + 1, icon: flagImg(a, 'flag ic'), name: a.name, sub: a.custom ? t('rank.yourData') : a.ticker, color: cfg.cols[a.id], fv: r.fv, irr: r.irr, real: r.real });
  }).join('');
  const ts = R.buys.map((b) => b.t), amts = R.buys.map((b) => b.amt);
  html += `<li class="grp">${esc(t('rank.benchmarks'))} <span>${esc(t('rank.notRanked'))}</span></li>`;
  html += row({ rank: '', k: 'infl', icon: IC_INFL, name: t('answer.inflation'), sub: t('answer.toKeepUp'), color: 'var(--infl)', fv: R.inflNeeded, irr: xirr(ts, amts, R.tEnd, R.inflNeeded), real: 0, cls: 'base' });
  html += row({ rank: '', k: 'cash', icon: IC_CASH, name: t('rank.cash'), sub: t('rank.keptAsCash'), color: 'var(--cash)', fv: R.invested, irr: 0, real: xirr(ts, R.realAmts, R.tEnd, R.invested), cls: 'base' });
  $('board').innerHTML = html;
}

/* ---------------- chart ---------------- */
function renderChart() {
  const R = lastRun;
  if (!R || !R.idx) { $('chart').innerHTML = ''; $('legend').innerHTML = ''; return; }
  const cfg = R.cfg, idx = R.idx, metric = state.metric;
  const cpiE = cfg.cpi[cfg.e];
  const labels = idx.map((j) => lab(j));
  const yearOf = (k) => (M[idx[k]].endsWith('-01') ? +M[idx[k]].slice(0, 4) : null);
  const localById = Object.fromEntries(cfg.assets.map((a) => [a.id, a.local]));
  const seriesFor = (a) => {
    const r = R.a[a.id];
    const P = localById[a.id];
    switch (metric) {
      case 'gain': return r.path.map((v, k) => (R.cash[k] > 0 ? v / R.cash[k] - 1 : null));
      case 'real': return r.path.map((v, k) => v * cpiE / cfg.cpi[idx[k]]);
      case 'price': return idx.map((j) => (P[j] / P[idx[0]]) * 100);
      case 'drawdown': { let peak = 0; return idx.map((j) => { peak = Math.max(peak, P[j]); return P[j] / peak - 1; }); }
      default: return r.path;
    }
  };
  const extras = [];
  if (metric === 'value') {
    extras.push({ id: '_cash', name: t('series.cashIn'), color: 'var(--cash)', v: R.cash, dash: '6 5', thin: true });
    extras.push({ id: '_infl', name: t('series.cashInflation'), color: 'var(--infl)', v: R.infl, dash: '2 4', thin: true });
  } else if (metric === 'gain') {
    extras.push({ id: '_infl', name: t('series.inflation'), color: 'var(--infl)', v: R.infl.map((v, k) => (R.cash[k] > 0 ? v / R.cash[k] - 1 : null)), dash: '2 4', thin: true });
  } else if (metric === 'real') {
    extras.push({ id: '_cash', name: t('series.cashToday'), color: 'var(--infl)', v: R.cash.map((v, k) => R.infl[k] * cpiE / cfg.cpi[idx[k]]), dash: '2 4', thin: true });
    extras.push({ id: '_mat', name: t('series.mattress'), color: 'var(--cash)', v: R.cash.map((v, k) => v * cpiE / cfg.cpi[idx[k]]), dash: '6 5', thin: true });
  } else if (metric === 'price') {
    extras.push({ id: '_cpi', name: t('series.shopPrices'), color: 'var(--infl)', v: idx.map((j) => (cfg.cpi[j] / cfg.cpi[idx[0]]) * 100), dash: '2 4', thin: true });
  }
  const main = R.order.map((a) => ({ id: a.id, a, name: nameOf(a), color: cfg.cols[a.id], v: seriesFor(a) }));
  const vis = [...main, ...extras].filter((s) => !hidden.has(s.id));

  $('legend').innerHTML = main.map((s) => `<button type="button" class="lg" data-id="${s.id}" aria-pressed="${!hidden.has(s.id)}"><i class="sw" style="background:${s.color}"></i><span>${esc(s.name)}</span></button>`).join('')
    + extras.map((s) => `<button type="button" class="lg extra" data-id="${s.id}" aria-pressed="${!hidden.has(s.id)}"><i class="sw dash" style="color:${s.color}"></i><span>${esc(s.name)}</span></button>`).join('')
    + (main.length > 5 ? `<span class="lg-tools"><button type="button" class="link" data-show="all">${esc(t('chart.all'))}</button>${esc(t('sep'))}<button type="button" class="link" data-show="top5">${esc(t('chart.top5'))}</button></span>` : '');

  const unit = metric === 'gain' || metric === 'drawdown' ? 'pct' : metric === 'price' ? 'index' : 'money';
  const fmtVal = unit === 'pct' ? (v) => sPct(v) : unit === 'index' ? (v) => fmt.number(v, 1) : (v) => money(v);
  const fmtAxis = unit === 'pct' ? (v) => pct(v, 0) : unit === 'index' ? (v) => (v >= 1000 ? fmt.numberCompact(v) : fmt.number(v, 0, 1)) : (v) => fmt.moneyCompact(v);
  // Direct labels on the top few visible lines (the legend still names every line).
  const endLabels = NARROW.matches ? [] : vis.filter((s) => !s.dash).slice(0, 4).map((s) => s.id);
  drawChart($('chart'), { series: vis, labels, yearOf, unit, log: state.log, fmt: fmtVal, fmtAxis, endLabels, aria: t('chart.aria', { metric: t(`metric.${metric}`) }) });
}

/* ---------------- Monte Carlo ---------------- */
function runMC(cfg) {
  const token = ++mcToken;
  const res = Object.fromEntries(cfg.sel.map((a) => [a.id, []]));
  const wins = Object.fromEntries(cfg.sel.map((a) => [a.id, 0]));
  let done = 0, k = 0;
  $('dist').innerHTML = `<p class="empty">${esc(t('odds.running', { n: fmt.number(MC_RUNS) }))}</p>`; $('axis').innerHTML = '';
  const step = () => {
    if (token !== mcToken) return;
    const stop = Math.min(MC_RUNS, k + 60);
    for (; k < stop; k++) {
      const buys = schedule(100000 + k, cfg.sch);
      if (!buys.length) continue;
      const R = runInvestor(buys, cfg.assets, { e: cfg.e, cpi: cfg.cpi, endFrac: cfg.sch.endFrac });
      done++;
      let best = null;
      for (const a of cfg.sel) { res[a.id].push(R.a[a.id].irr); if (!best || R.a[a.id].fv > R.a[best].fv) best = a.id; }
      wins[best]++;
    }
    if (k < MC_RUNS) setTimeout(step, 0); else renderDist(cfg, res, wins, done);
  };
  setTimeout(step, 0);
}
function renderDist(cfg, res, wins, done) {
  if (!done) { $('dist').innerHTML = `<p class="empty">${esc(t('odds.noBuys'))} <button type="button" class="link" data-open="how">${esc(t('empty.buyMore'))}</button></p>`; return; }
  const stats = cfg.sel.map((a) => {
    const s = res[a.id].filter(Number.isFinite).sort((x, y) => x - y);
    return { a, p5: quantile(s, 0.05), p25: quantile(s, 0.25), p50: quantile(s, 0.5), p75: quantile(s, 0.75), p95: quantile(s, 0.95), win: wins[a.id] / done };
  }).sort((x, y) => y.p50 - x.p50);
  const L = (r) => Math.log1p(Math.max(r, -0.99));
  const lo = Math.min(L(-0.05), ...stats.map((s) => L(s.p5)));
  const hi = Math.max(L(0.1), ...stats.map((s) => L(s.p95)));
  const X = (r) => `${(((L(r) - lo) / (hi - lo)) * 100).toFixed(2)}%`;
  $('dist').innerHTML = stats.map((s) => {
    const c = cfg.cols[s.a.id];
    return `<div class="drow"><div class="nm">${flagImg(s.a)}<span class="t">${esc(nameOf(s.a))}</span></div>
      <div class="dbar" title="${esc(t('odds.tip', { name: nameOf(s.a), p50: pct(s.p50), p5: pct(s.p5, 0), p95: pct(s.p95, 0) }))}"><div class="zero" style="left:${X(0)}"></div><div class="rng" style="left:${X(s.p5)};width:calc(${X(s.p95)} - ${X(s.p5)});background:${c}"></div><div class="iqr" style="left:${X(s.p25)};width:max(4px, calc(${X(s.p75)} - ${X(s.p25)}));background:${c}"></div><div class="med" style="left:calc(${X(s.p50)} - 1.5px)"></div></div>
      <div class="dnum"><b>${pct(s.p50)}</b><span class="muted">${s.win >= 0.005 ? esc(t('sep') + t('odds.first', { pct: pct(s.win, 0) })) : ''}</span></div></div>`;
  }).join('');
  const cand = [-0.3, -0.2, -0.1, 0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10, 20];
  const narrow = $('dist').clientWidth < 520;
  let last = -100, ax = '';
  for (const r of cand) {
    if (L(r) < lo || L(r) > hi) continue;
    const pos = ((L(r) - lo) / (hi - lo)) * 100;
    if (pos - last < (narrow ? 12 : 6)) continue;
    last = pos; ax += `<span style="left:${pos}%">${pct(r, 0)}</span>`;
  }
  $('axis').innerHTML = ax;
}

/* ---------------- ledger ---------------- */
function renderLedger(R) {
  const as = R.order;
  $('ledgerSub').textContent = t('ledger.sub', { buys: t('answer.buys', { n: R.buys.length }), cur: state.cur });
  const head = `<thead><tr><th>${esc(t('ledger.date'))}</th><th>${esc(t('ledger.amount'))}</th>${as.map((a) => `<th title="${esc(a.name)}">${esc(a.custom ? a.name : a.ticker)}</th>`).join('')}</tr></thead>`;
  const pf = (x) => (x >= 1000 ? fmt.number(x, 0) : x >= 1 ? fmt.number(x, 2) : fmt.number(x, 0, 4));
  const rows = R.buys.map((b, k) => `<tr><td>${fmt.day(`${M[b.i]}-${String(b.day).padStart(2, '0')}`)}</td><td>${money(b.amt)}</td>${as.map((a) => `<td>${pf(R.a[a.id].px[k])}</td>`).join('')}</tr>`).join('');
  $('ledger').innerHTML = `${head}<tbody>${rows}</tbody>`;
}

/* ---------------- boot ---------------- */
async function boot() {
  initLocale();
  applyStatic();
  document.title = t('app.name');
  try {
    const r = await fetch('/data/prices.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(r.statusText);
    DATA = await r.json();
  } catch {
    $('verdict').innerHTML = `<p class="a-empty">${esc(t('empty.load'))}</p>`;
    return;
  }
  M = DATA.months; N = M.length;
  if (DATA.partial) { const [y, m, d] = DATA.partial.split('-').map(Number); PART = d / new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  buildAssets();
  state = readState();
  fmt.setCurrency(state.cur);
  const age = monthsSince(DATA.end);
  const badge = $('dataBadge');
  badge.innerHTML = t('top.pricesToHtml', { date: esc(lab(N - 1)) });
  if (age > 2) { badge.classList.add('stale'); badge.title = t('top.stale'); badge.innerHTML += esc(t('sep') + t('top.outdated')); }
  $('dataInfo').textContent = [
    t('about.data', { from: lab(1), to: lab(N - 1), updated: DATA.updated }),
    DATA.partial && t('about.partial', { month: fmt.monthName(+M[N - 1].slice(5), { long: true }), date: lab(N - 1) }),
    t('about.sources', { list: (DATA.sources || []).join('; ') }),
  ].filter(Boolean).join(' ');
  initControls();
  const tab = (location.hash || '').slice(1);
  setTab(['buys', 'about'].includes(tab) ? tab : 'odds');
  run();
}
boot();
