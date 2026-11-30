// Date range picker: a draggable brush over a sparkline, plus a year / month grid for exact picks.
// Plain DOM + SVG, no dependencies. Works in month indexes into `months` (index 0 is the base month,
// so the first pickable month is 1).

const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HIT = 16; // px around a handle that grabs it (touch friendly)

export function lengthLabel(n) {
  const y = Math.floor(n / 12), m = n % 12;
  return [y && `${y} y`, m && `${m} m`].filter(Boolean).join(' ') || '0 m';
}

/** Turn a pointer fraction (0..1 across the track) into a month index in [1, N-1]. */
export function fracToIdx(frac, N) {
  const cells = N - 1;
  return Math.min(N - 1, Math.max(1, Math.floor(frac * cells) + 1));
}

/**
 * @param {HTMLElement} el   container (gets its content replaced)
 * @param {object} o
 *   months: string[]  'YYYY-MM'
 *   onChange: (s, e, live) => void   live=true while dragging / typing, false on release or click
 *   label: (i) => string   optional month label (default "Aug 2010")
 */
export function createRangePicker(el, { months, onChange, label }) {
  const N = months.length;
  const lab = label || ((i) => { const [y, m] = months[i].split('-'); return `${MN[+m - 1]} ${y}`; });
  const yearOf = (i) => +months[i].slice(0, 4);
  const idxOf = (y, m) => months.indexOf(`${y}-${String(m).padStart(2, '0')}`);
  const firstYear = yearOf(1), lastYear = yearOf(N - 1);
  const pos = (i) => ((i - 1) / (N - 1)) * 100; // left edge of month i, in %

  let s = 1, e = N - 1, avail = 1, availNote = '';
  let active = 'from', view = 'months', viewYear = lastYear, sparkKey = '';

  el.classList.add('rp');
  el.innerHTML = `
    <button type="button" class="rp-btn" aria-expanded="false">
      <span class="rp-v"><b data-k="from"></b><span class="rp-ar" aria-hidden="true">→</span><b data-k="to"></b></span>
      <span class="rp-len"></span>
      <svg class="rp-chev" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <div class="rp-pop" hidden>
      <div class="rp-ends" role="group" aria-label="Which end to set">
        <button type="button" data-end="from"><span>From</span><b></b></button>
        <button type="button" data-end="to"><span>To</span><b></b></button>
      </div>
      <div class="rp-nav">
        <button type="button" class="rp-step" data-step="-1" aria-label="Previous year">‹</button>
        <button type="button" class="rp-year" aria-expanded="false"></button>
        <button type="button" class="rp-step" data-step="1" aria-label="Next year">›</button>
      </div>
      <div class="rp-grid"></div>
    </div>
    <div class="rp-brush">
      <svg class="rp-spark" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"></svg>
      <div class="rp-na" hidden></div>
      <div class="rp-win"></div>
      <div class="rp-h" role="slider" tabindex="0" data-end="from" aria-label="From"></div>
      <div class="rp-h" role="slider" tabindex="0" data-end="to" aria-label="To"></div>
    </div>
    <div class="rp-axis" aria-hidden="true"></div>
    <div class="rp-key" aria-hidden="true"></div>`;

  const q = (sel) => el.querySelector(sel);
  const btn = q('.rp-btn'), pop = q('.rp-pop'), brush = q('.rp-brush'), win = q('.rp-win'), na = q('.rp-na');
  const hFrom = q('.rp-h[data-end=from]'), hTo = q('.rp-h[data-end=to]');
  const grid = q('.rp-grid'), yearBtn = q('.rp-year');

  // year axis under the brush
  const every = lastYear - firstYear > 16 ? 5 : lastYear - firstYear > 6 ? 2 : 1;
  let ax = '';
  for (let y = Math.ceil(firstYear / every) * every; y <= lastYear; y += every) {
    const i = idxOf(y, 1);
    if (i >= 1) ax += `<span style="left:${pos(i).toFixed(2)}%">${y}</span>`;
  }
  q('.rp-axis').innerHTML = ax;

  /* ---------- state changes ---------- */
  const set = (ns, ne, live) => {
    ns = Math.max(1, Math.min(N - 1, ns)); ne = Math.max(1, Math.min(N - 1, ne));
    if (ne < ns) [ns, ne] = [ne, ns];
    if (ns === s && ne === e) { if (!live) onChange(s, e, false); return; }
    s = ns; e = ne;
    paint();
    onChange(s, e, live);
  };

  function paint() {
    q('[data-k=from]').textContent = lab(s);
    q('[data-k=to]').textContent = lab(e);
    q('.rp-len').textContent = lengthLabel(e - s + 1);
    win.style.left = `${pos(s)}%`;
    win.style.width = `${pos(e + 1) - pos(s)}%`;
    hFrom.style.left = `${pos(s)}%`;
    hTo.style.left = `${pos(e + 1)}%`;
    for (const [h, i, name] of [[hFrom, s, 'From'], [hTo, e, 'To']]) {
      h.setAttribute('aria-valuemin', 1); h.setAttribute('aria-valuemax', N - 1);
      h.setAttribute('aria-valuenow', i); h.setAttribute('aria-valuetext', `${name} ${lab(i)}`);
    }
    if (avail > 1) {
      na.hidden = false;
      na.style.width = `${pos(Math.min(avail, N))}%`;
      na.title = availNote;
    } else na.hidden = true;
    el.querySelectorAll('.rp-ends [data-end]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.end === active);
      b.querySelector('b').textContent = lab(b.dataset.end === 'from' ? s : e);
    });
    if (!pop.hidden) paintGrid();
  }

  function paintGrid() {
    yearBtn.setAttribute('aria-expanded', view === 'years');
    el.querySelectorAll('.rp-step').forEach((b) => {
      b.disabled = view === 'years' || (+b.dataset.step < 0 ? viewYear <= firstYear : viewYear >= lastYear);
    });
    if (view === 'years') {
      yearBtn.textContent = `${firstYear} – ${lastYear}`;
      let html = '';
      for (let y = firstYear; y <= lastYear; y++) {
        const inR = y >= yearOf(s) && y <= yearOf(e);
        const cls = [inR && 'in', (y === yearOf(s) || y === yearOf(e)) && 'end', y === viewYear && 'cur'].filter(Boolean).join(' ');
        html += `<button type="button" class="${cls}" data-year="${y}">${y}</button>`;
      }
      grid.className = 'rp-grid years';
      grid.innerHTML = html;
      return;
    }
    yearBtn.textContent = viewYear;
    let html = '';
    for (let m = 1; m <= 12; m++) {
      const i = idxOf(viewYear, m);
      const ok = i >= 1;
      const cls = [ok && i >= s && i <= e && 'in', (i === s || i === e) && ok && 'end', ok && i < avail && 'na'].filter(Boolean).join(' ');
      html += `<button type="button" class="${cls}" ${ok ? `data-i="${i}"` : 'disabled'} aria-pressed="${ok && (i === s || i === e)}" aria-label="${MN[m - 1]} ${viewYear}">${MN[m - 1]}</button>`;
    }
    grid.className = 'rp-grid months';
    grid.innerHTML = html;
  }

  const setActive = (end) => {
    active = end;
    viewYear = yearOf(end === 'from' ? s : e);
    view = 'months';
    paint(); paintGrid();
  };

  /* ---------- popover ---------- */
  const toggle = (open = pop.hidden) => {
    pop.hidden = !open;
    btn.setAttribute('aria-expanded', open);
    el.classList.toggle('open', open);
    if (open) setActive('from');
  };
  btn.addEventListener('click', () => toggle());
  el.querySelector('.rp-ends').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-end]'); if (b) setActive(b.dataset.end);
  });
  el.querySelectorAll('.rp-step').forEach((b) => b.addEventListener('click', () => {
    viewYear = Math.max(firstYear, Math.min(lastYear, viewYear + +b.dataset.step)); paintGrid();
  }));
  yearBtn.addEventListener('click', () => { view = view === 'years' ? 'months' : 'years'; paintGrid(); });
  grid.addEventListener('click', (ev) => {
    const yb = ev.target.closest('[data-year]');
    if (yb) { viewYear = +yb.dataset.year; view = 'months'; paintGrid(); return; }
    const mb = ev.target.closest('[data-i]'); if (!mb) return;
    const i = +mb.dataset.i;
    if (active === 'from') {
      active = 'to';
      set(i, Math.max(i, e), false);
    } else {
      // picking a "To" before "From" moves From instead, like most travel date pickers
      if (i < s) set(i, e, false); else { set(s, i, false); active = 'from'; }
    }
    paint();
  });
  pop.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); toggle(false); btn.focus(); } });

  /* ---------- brush dragging ---------- */
  let drag = null;
  const fracAt = (x) => { const r = brush.getBoundingClientRect(); return (x - r.left) / r.width; };
  brush.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const r = brush.getBoundingClientRect();
    const px = ev.clientX - r.left;
    const xFrom = (pos(s) / 100) * r.width, xTo = (pos(e + 1) / 100) * r.width;
    const i = fracToIdx(px / r.width, N);
    let mode;
    if (Math.abs(px - xFrom) <= HIT && Math.abs(px - xFrom) <= Math.abs(px - xTo)) mode = 'from';
    else if (Math.abs(px - xTo) <= HIT) mode = 'to';
    else if (px > xFrom && px < xTo) mode = 'win';
    else mode = px < xFrom ? 'from' : 'to';
    drag = { mode, off: i - s, len: e - s, id: ev.pointerId };
    brush.setPointerCapture(ev.pointerId);
    brush.classList.add('dragging');
    (mode === 'to' ? hTo : hFrom).focus({ preventScroll: true });
    if (mode !== 'win') move(ev);
    ev.preventDefault();
  });
  const move = (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const i = fracToIdx(fracAt(ev.clientX), N);
    if (drag.mode === 'from') set(Math.min(i, e), e, true);
    else if (drag.mode === 'to') set(s, Math.max(i, s), true);
    else { const ns = Math.max(1, Math.min(N - 1 - drag.len, i - drag.off)); set(ns, ns + drag.len, true); }
  };
  const end = (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    drag = null; brush.classList.remove('dragging');
    onChange(s, e, false);
  };
  brush.addEventListener('pointermove', move);
  brush.addEventListener('pointerup', end);
  brush.addEventListener('pointercancel', end);

  /* ---------- keyboard on handles ---------- */
  for (const h of [hFrom, hTo]) {
    h.addEventListener('keydown', (ev) => {
      const isFrom = h === hFrom;
      const cur = isFrom ? s : e;
      const big = ev.shiftKey ? 12 : 1;
      const k = { ArrowLeft: -big, ArrowDown: -big, ArrowRight: big, ArrowUp: big, PageDown: -12, PageUp: 12 }[ev.key];
      let ni;
      if (k != null) ni = cur + k;
      else if (ev.key === 'Home') ni = isFrom ? 1 : s;
      else if (ev.key === 'End') ni = isFrom ? e : N - 1;
      else return;
      ev.preventDefault();
      if (isFrom) set(Math.min(ni, e), e, true); else set(s, Math.max(ni, s), true);
    });
  }

  /* ---------- public ---------- */
  return {
    /**
     * Sync from app state.
     * avail: first month every selected asset (and the currency) has data; earlier months get shaded.
     * spark: { key, lines: [{ v: number[], color }] } drawn on a shared log scale; redrawn only when key changes.
     */
    update({ s: ns, e: ne, avail: na2 = 1, availNote: note = '', spark }) {
      s = ns; e = ne; avail = na2; availNote = note;
      if (spark && spark.key !== sparkKey) { sparkKey = spark.key; drawSpark(spark); }
      paint();
    },
    close() { toggle(false); },
  };

  function drawSpark({ lines, legend }) {
    const vals = lines.flatMap((l) => l.v.filter((v) => v > 0));
    if (!vals.length) { q('.rp-spark').innerHTML = ''; return; }
    const lo = Math.log(Math.min(...vals)), hi = Math.log(Math.max(...vals));
    const y = (v) => 92 - ((Math.log(v) - lo) / (hi - lo || 1)) * 84;
    const x = (i) => ((i - 0.5) / (N - 1)) * 1000;
    q('.rp-spark').innerHTML = lines.map((l) => {
      let d = '', pen = false;
      for (let i = 1; i < N; i++) {
        const v = l.v[i];
        if (!(v > 0)) { pen = false; continue; }
        d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true;
      }
      return `<path d="${d}" fill="none" stroke="${l.color}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
    }).join('');
    q('.rp-key').innerHTML = legend || '';
  }
}
