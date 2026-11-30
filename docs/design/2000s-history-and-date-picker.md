# Design: history back to 2000 + a better date range picker

Status: **implemented** (2026-11-30). Decisions: gold from the datasets/gold-prices series, default start stays Aug 2010, full picker.
Changes from the draft: silver uses *daily* SI=F bars (the monthly bars skip ~10 months around contract rolls);
the presets are Max / Since 2010 / 20 y / 10 y / 5 y; assets with no prices at all in the chosen window are left out
(with a note) instead of breaking the run, and the "starts later" note has a "Leave them out" button.
Already done separately: the data update runs weekly (Mondays 06:17 UTC). Data stays **monthly** (month-end prices).

## 1. Goal

- Extend `public/data/prices.json` from `2009-12` back to **`1999-12`**. That month is only the base month, so the first month you can buy in is Jan 2000.
- Replace the two long `<select>`s (now ~200 options, ~320 after this change) with a range picker that is quick to use on desktop and on a phone.
- Nothing is invented: an asset or currency with no real data for a month stays `null` for that month, and the app already handles assets that start late.

## 2. What data exists (checked against the live sources on 2026-11-30)

| Thing | Earliest real month | Source |
|---|---|---|
| SPY, QQQ, EWC, EWW, EWM, EWU, EWG, EWQ, EWL, EWD, EWJ, EWH, EWA | ≤ 1999-12 | Yahoo (already used) |
| IWM 2000-05, EWY 2000-05, EWT 2000-06, EWZ 2000-07 | mid-2000 | Yahoo |
| EZA 2003-02, EEM 2003-04, FXI 2004-10, VGK 2005-03 | 2003–05 | Yahoo |
| ECH, TUR, THD, ACWI 2007–08; VNM, INDY, EPOL, EIDO, EPHE 2009–10; KSA 2015 | unchanged | Yahoo |
| **Gold**: GLD starts 2004-11 | 2000-01 | github.com/datasets/gold-prices (monthly LBMA-based) for 2000-01 → 2004-10 |
| **Silver**: SLV starts 2006-04 | 2000-08 | Yahoo `SI=F` (front-month futures) for 2000-08 → 2006-03 |
| Bitcoin | 2010-07 | unchanged |
| US CPI | 2000-01 | datasets/cpi-us (already used) |
| FX on Yahoo | JPY 1999, IDR 2001, most 2003-12, TRY 2005 | Yahoo |
| FX before Yahoo | 1999 for 21 currencies | FRED monthly averages (`EXUSEU`, `EXJPUS`, …), no API key |

Pre-ETF gold and silver are **spliced onto** GLD/SLV, rescaled at the first overlapping month so the line joins smoothly (the same `splice()` used for Bitcoin before 2014). The fund fee (0.40% / 0.50% a year) isn't charged on the spliced part, so we subtract it month by month to stay consistent with what an investor could actually have earned.

FRED only has monthly *averages*, not month-end closes. The existing `fxNote` already says older months may be Fed averages, so this is an accepted approximation. Where FRED quotes USD per unit (EUR, GBP, AUD, NZD), we invert it.

No pre-1999 FX on FRED for: IDR (Yahoo from 2001-06), PHP, VND, TRY, PLN, CLP, SAR (Yahoo from 2003-12 / 2005-01).

## 3. Data-format changes

- `START` becomes `1999-12` in `scripts/update-data.mjs`.
- **FX can now start late.** Today `ffill()` back-fills the first known value into earlier months. That would invent rates for VND in 2000, so FX series keep leading `null`s and forward-fill only *after* the first value. Add `fxFirst: { VND: '2003-12', … }` to the JSON.
- One-off backfill: a `--backfill` flag fetches the extra sources once, so the weekly job doesn't need to touch FRED or the gold dataset every Monday. The weekly run keeps the old history through the existing `splice()` logic.
- File size goes from roughly 380 KB to roughly 500 KB (gzip ~150 KB). Acceptable; it's one fetch.

## 4. App changes (non-picker)

- `DEFAULT_START` stays **2010-08**. The default view doesn't change, and 2000 is opt-in (a "Since 2000" preset).
- **Currency limits the range.** If you pick VND, the earliest allowed month is 2003-12. The picker greys out earlier months, and an old shared URL with `from=2001-01&cur=VND` is clamped with the existing `startWarn` message ("VND exchange rates start Dec 2003").
- The "Since 2010" preset becomes **"Max"**: from the latest first month among the selected assets.
- `INFL_DEFAULT` values are "2010–2025 averages" for non-USD currencies. With a 2000 start they're slightly off. Option: keep them (simple, editable), or store yearly CPI per currency (more data work). **Proposal: keep them for now** and update the hint text to say they're approximate averages.
- Copy updates: meta description, the About section ("since 2010" → "since 2000"), and the README.

## 5. Date range picker

The trigger, inside the "When" section:

```
┌──────────────────────────────────────────┐
│  Aug 2010  →  Oct 2026         16 y 3 m ▾│
└──────────────────────────────────────────┘
[ Max ] [ 20 y ] [ 10 y ] [ 5 y ] [ 3 y ] [ 1 y ]
```

Opening it shows a popover on desktop, or the existing bottom sheet on mobile:

```
  ◀  2000 … 2026  ▶                [From] [To]   ← which end you're editing
 ┌──────────────────────────────────────────┐
 │ ▁▂▃▂▁▂▃▅▆▅▃▂▃▄▅▆▇█▇▆▅▆▇█  (gold/S&P mini) │  ← brush: drag either handle or the
 │      [■■■■■■■■■■■■■■■■■■■■■■■■]         │     whole window; snaps to months
 └──────────────────────────────────────────┘
   2008  [Jan Feb Mar Apr May Jun]
         [Jul Aug Sep Oct Nov Dec]          ← month grid for the year in view;
                                               months with no data are disabled
```

- **Brush over a sparkline** of the first selected asset (in the chosen currency). It shows *where* the crashes and bull runs are, so you can pick "start at the 2008 bottom" visually. Built with the existing hand-rolled SVG in `chart.js`, with no new dependency.
- **Year + month grid** for exact picks. A year strip scrolls horizontally, and tapping a month sets the active end and moves on to the other end (From → To), like airline date pickers.
- Keyboard: arrows move a month, Shift+arrows a year, Home/End jump to the limits. The handles are `role="slider"` with `aria-valuetext="Aug 2010"`.
- Live update: `run()` is debounced (~120 ms) while dragging. The Monte-Carlo (1,000 runs) only reruns on release.
- URL format is unchanged (`from` / `to`), so existing shared links keep working.
- Fallback: none needed, because it's plain DOM and SVG. The old `<select>`s are removed.

## 6. Edge cases

1. `from` before the selected currency's first FX month → clamp and warn (see §4).
2. All selected assets start after the chosen `from` → existing `late` / `need` logic in `run()` handles this. Keep it.
3. `from == to` → allowed today (one month). Keep it, but make the brush handles keep a minimum width of 1 month.
4. A custom pasted stock starting in 1995 → months before `1999-12` are dropped, as today.
5. Silver Jan–Jul 2000 is missing → silver starts 2000-08. It shows in the existing "starts later" note.
6. The weekly update when FRED or the gold dataset is down → irrelevant, because they're only used in `--backfill`.
7. Rescaling: a Yahoo dividend revision changes the GLD history, and `splice()` then rescales the pre-2004 part again. That's correct and already how BTC works.

## 7. Tests

- `update-data.test.js`: an FX series with leading nulls isn't back-filled. The gold splice joins at 2004-11 and the fee is applied. `--backfill` with mocked FRED and gold fetches.
- `sim.test.js`: a currency-limited start index.
- Manual: open the picker on a 390 px viewport and on desktop, and use it by keyboard only.

## 8. Open questions for you

1. Gold before 2004: use the **gold-prices dataset (from Jan 2000)** or Yahoo `GC=F` futures (from Aug 2000)? Proposal: the dataset.
2. Keep the default start at 2010-08, or switch the default to 2000?
3. Picker: the full version (brush + sparkline + month grid), or just the month grid popover first?
4. Is it OK to keep the per-currency inflation defaults approximate?
