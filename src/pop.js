// Popovers anchored to a button; bottom sheets on narrow screens. One open at a time.
// Esc, the scrim, a click outside, "Done" or (sheets) a swipe down closes it; focus returns to the button that opened it.
// Sheets focus the sheet itself, not its first control: on phones that would open a picker or the keyboard.

const SHEET = matchMedia('(max-width: 639px)');
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select, textarea, summary, [tabindex="0"]';

export function createPopovers({ scrim, onOpen = () => {} }) {
  let cur = null; // { pop, anchor }

  function place() {
    if (!cur) return;
    const { pop, anchor } = cur;
    if (SHEET.matches) { pop.style.left = pop.style.top = ''; return; }
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight, pad = 12;
    let left = Math.min(Math.max(pad, r.left), innerWidth - w - pad);
    let top = r.bottom + 8;
    if (top + h > innerHeight - pad && r.top - 8 - h > pad) top = r.top - 8 - h; // flip above
    top = Math.max(pad, Math.min(top, innerHeight - h - pad));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function close(restore = true) {
    if (!cur) return;
    const { pop, anchor } = cur;
    pop.hidden = true; pop.classList.remove('in');
    anchor.setAttribute('aria-expanded', 'false');
    scrim.hidden = true;
    document.body.classList.remove('sheet-open');
    cur = null;
    pop.style.transform = pop.style.transition = '';
    if (restore) anchor.focus({ preventScroll: true });
  }

  function open(pop, anchor) {
    if (cur?.pop === pop) { close(); return; }
    close(false);
    cur = { pop, anchor };
    pop.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    scrim.hidden = !SHEET.matches;
    document.body.classList.toggle('sheet-open', SHEET.matches);
    onOpen(pop);
    place();
    requestAnimationFrame(() => pop.classList.add('in'));
    if (SHEET.matches) { pop.tabIndex = -1; pop.focus({ preventScroll: true }); return; }
    const first = [...pop.querySelectorAll(FOCUSABLE)].find((x) => !x.closest('.pop-h') && x.offsetParent !== null);
    (first || pop.querySelector(FOCUSABLE))?.focus({ preventScroll: true });
  }

  scrim.addEventListener('click', () => close());
  document.addEventListener('pointerdown', (e) => {
    if (!cur || SHEET.matches) return;
    if (!cur.pop.contains(e.target) && !cur.anchor.contains(e.target)) close(false);
  });
  document.addEventListener('keydown', (e) => {
    if (!cur) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const f = [...cur.pop.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f.at(-1).focus(); }
    else if (!e.shiftKey && document.activeElement === f.at(-1)) { e.preventDefault(); f[0].focus(); }
  });
  addEventListener('resize', place);
  addEventListener('scroll', () => { if (cur && !SHEET.matches) place(); }, { passive: true });
  document.querySelectorAll('.pop .pop-x').forEach((b) => b.addEventListener('click', () => close()));

  // Swipe a sheet down to close it: from its header anywhere, or from its body when scrolled to the top.
  // Controls that drag sideways (the date brush, sliders) and form fields keep their own gestures.
  let drag = null; // { pop, y0, t0, dy }
  document.addEventListener('touchstart', (e) => {
    if (!cur || !SHEET.matches || e.touches.length !== 1 || !cur.pop.contains(e.target)) return;
    if (e.target.closest('input, select, textarea, .rp-brush, [role="slider"]')) return;
    if (!e.target.closest('.pop-h') && cur.pop.scrollTop > 0) return;
    drag = { pop: cur.pop, y0: e.touches[0].clientY, t0: e.timeStamp, dy: 0 };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!drag) return;
    const dy = e.touches[0].clientY - drag.y0;
    if (dy <= 0 && !drag.dy) { drag = null; return; } // an upward move is a scroll
    e.preventDefault();
    drag.dy = Math.max(0, dy);
    drag.pop.style.transition = 'none';
    drag.pop.style.transform = `translateY(${drag.dy}px)`;
  }, { passive: false });
  const endDrag = (e) => {
    if (!drag) return;
    const { pop, dy, t0 } = drag; drag = null;
    const fast = dy / Math.max(1, e.timeStamp - t0) > 0.6; // px per ms
    pop.style.transition = 'transform .18s ease-out';
    if (dy > Math.min(120, pop.offsetHeight * 0.3) || (fast && dy > 30)) {
      pop.style.transform = 'translateY(100%)';
      setTimeout(() => { if (cur?.pop === pop) close(); }, 170);
    } else pop.style.transform = '';
  };
  document.addEventListener('touchend', endDrag);
  document.addEventListener('touchcancel', endDrag);

  return { open, close, place, get current() { return cur?.pop || null; } };
}
