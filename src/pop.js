// Popovers anchored to a button; bottom sheets on narrow screens. One open at a time.
// Esc, the scrim, a click outside or "Done" closes it; focus returns to the button that opened it.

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

  return { open, close, place, get current() { return cur?.pop || null; } };
}
