# Design: Hindsight, a visual redesign

Status: **implemented** (2026-11-30). Decisions: sentence layout, keep the gold accent, build directly (no mockup).
Changes from the draft, made during the build:
- **The legend stays.** Per the dataviz rules, charts with 2+ lines always keep a legend; line-end labels are added on top for the 4 highest visible lines (desktop only).
- **Series colours** now use a validated categorical order. Gold and Bitcoin own its yellow and orange, the other assets get the six remaining hues, and each asset keeps its colour while selected. Beyond six, lines are muted grey (named in the legend, tooltip and ranking).
- **Currency** uses a plain native `<select>` (no search box), and money shows short symbols ($, €).
- **The "starts later" warning** is a one-line note under the sentence with *Leave them out*, not a chip.
- **Mobile header** shows the shortened question once the sentence scrolls away (on desktop too).
- **Follow-up (same day):** the sentence was too big and hard to scan, so it became four labelled tiles with icons
  (*Invest · Into · When · Currency*, each a value plus a short subtitle) under "What if you had invested…".
  The ranking is now always visible above the chart; Odds / Every buy / How it works are the tabs below. The hero number is smaller.
Scope: rename "Gold vs Markets" → **Hindsight**, and a new layout and visual style with much less text.
Out of scope: the simulation, the data and the date-picker logic, which stay as they are (the picker moves, see §4).

## 1. What's wrong today

- **Too much reading before the answer.** The settings rail has eight hint paragraphs (currency, mode, dividends, metric, custom stock, odds explanation…). Each control explains itself in a full sentence.
- **Two places say the same thing.** The settings say "USD, Aug 2010 → Oct 2026, random, 9 assets", and the headline repeats it as prose.
- **Dashboard look.** Every block is a bordered card with a shadow, so nothing stands out. Five tabs hide the chart behind a click on desktop.
- **Mobile needs a dock and a bottom sheet** just to change one setting.

## 2. The idea: the question *is* the settings

Replace the settings rail with one editable sentence. Every underlined part is a button that opens a small popover.

> If I'd put **$100–2,000 at random** into **Gold, S&P 500 +7**
> from **Aug 2010** to **Oct 2026**, in **USD**…

Then comes the answer, big:

> **Bitcoin** would be worth **$739m**. Gold: **$181k**. Cash alone: **$78k**.

The sentence replaces the settings labels, the hints, the dock summary and the old headline. Nothing needs explaining because it reads as plain English.

## 3. Layout

### Desktop (≥ 1024 px)

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ ◐ Hindsight                                         Prices to Oct 2026   ⧉   │
├───────────────────────────────────────────────────────────────────────────────┤
│                                                                               │
│  If I'd put $100–2,000 at random into Gold, S&P 500 +7                        │
│  ‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾      ‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾                     │
│  from Aug 2010 to Oct 2026, in USD…                    (display font, ~40px)  │
│       ‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾     ‾‾‾                                           │
│                                                                               │
│  BITCOIN                   GOLD                 CASH ALONE                    │
│  $739.3m                   $180.6k              $77.9k                        │
│  9,489× · +100%/yr real    2.3× · +6.4%/yr      inflation needed $101k        │
│                                                                               │
│  ┌──────────── chart (always visible) ─────────────────────────────────────┐ │
│  │  Value · Gain · Real · Price · Drawdown                     log ◻       │ │
│  │                                                                          │ │
│  │   lines …                                          ● Bitcoin $739m      │ │
│  │                                                    ● Nasdaq  $430k      │ │
│  │                                                    ● Gold    $181k      │ │  ← labels at line ends
│  └──────────────────────────────────────────────────────────────────────────┘ │  (no separate legend)
│                                                                               │
│  Ranking            Odds            Every buy            How it works         │ ← quiet text tabs
│  ───────                                                                      │
│  1  ₿ Bitcoin      ███████████████████████   $739.3m   +100%/yr              │
│  2  🇺🇸 Nasdaq 100  ████████                   $430.1k    +15%/yr              │
│  3  🇺🇸 S&P 500     ██████                     $279.1k    +11%/yr              │
│  …                                                                            │
│  ┄  Inflation      ███                        $101.1k                         │
│                                                                               │
└───────────────────────────────────────────────────────────────────────────────┘
```

- One column, max ~1080 px wide, centred. **No sidebar.**
- The chart is always visible under the answer. The legend moves to labels at the line ends, which removes the legend block and "show all / top 5 / none". Clicking a ranking row hides or shows its line.
- The ranking table drops to 4 columns: rank, name + bar, worth, real %/yr. Profit and nominal %/yr go into a row's hover or expanded view.

### Mobile (≈ 390 px)

```
┌──────────────────────────────┐
│ ◐ Hindsight            ⧉    │
├──────────────────────────────┤
│ If I'd put $100–2,000 at     │
│ random into Gold, S&P 500    │  ← same sentence, wraps naturally (~26px)
│ +7 from Aug 2010 to Oct 2026,│
│ in USD…                      │
│                              │
│ BITCOIN                      │
│ $739.3m                      │
│ 9,489× · +100%/yr real       │
│ ─────────────────────────────│
│ Gold $180.6k · Cash $77.9k   │
│                              │
│ [ chart, 4:3 ]               │
│                              │
│ Ranking  Odds  Buys  About   │
│ 1 ₿ Bitcoin       $739.3m    │
│ 2 🇺🇸 Nasdaq       $430.1k    │
│ …                            │
└──────────────────────────────┘
```

- Tapping a token opens a **bottom sheet** for that one setting only. The dock, the full-settings sheet and the "Show results" button go away.
- After the sentence scrolls off the screen, a slim sticky bar shows it shortened ("Gold +8 · Aug 2010–Oct 2026 · USD"). Tapping the bar scrolls back up.

## 4. The tokens (popovers)

| Token | Opens | Contains |
|---|---|---|
| **$100–2,000 at random** | "How you buy" | segment Random / Monthly / Once, then amounts (min–max + chance slider, or a single amount), and ↻ *new random investor* |
| **Gold, S&P 500 +7** | "What you compare" | search box + flag chips grouped by region, presets (Majors, Metals & crypto, Emerging, All), *Reinvest dividends* switch, *Add your own stock* |
| **Aug 2010 to Oct 2026** | "When" | the new range picker (brush + month grid) and presets, unchanged |
| **USD** | "Currency" | searchable currency list, plus the inflation % field for non-USD |

Token text adapts to the choice: "$500 every month", "$10,000 once", "Gold, Bitcoin" (≤ 2 names, then "+N").

## 5. Text diet

| Today | After |
|---|---|
| Currency hint paragraph | gone; one line inside the currency popover only when non-USD |
| Mode hint (3 variants) | gone; the token reads "$500 every month" |
| Dividends hint (2 variants) | gone; switch label "Reinvest dividends" + ⓘ tooltip |
| Metric hint under the chart | gone; ⓘ tooltip on each metric tab |
| "Investor #42: 122 purchases in 195 months…" | small grey line: "122 buys · $77.9k" |
| Verdict sub-paragraph (beat inflation, values at end of…) | one line: "8 of 9 beat inflation" |
| "Some picks start later…" warning | a small chip next to the assets token: "⚠ starts Aug 2010" → tap for details + *Leave them out* |
| Odds explanation (2 sentences) | an inline visual key: thin bar = 90%, thick = middle half, tick = median |
| Custom stock hint | moved inside "Add your own stock", collapsed |
| About list (8 bullets) | stays, but only in the "How it works" tab |

Target: no paragraph longer than one line anywhere above the tabs.

## 6. Visual style

- **Fewer boxes.** No card borders or shadows. Sections are separated by space and a thin rule. Only popovers get a surface.
- **Type does the work.** Display font for the sentence and the hero numbers. Tabular mono for every number. Body text at 15px.
- **Colour.** A neutral base. One warm accent for the tokens and the winner (kept from today's gold, since it suits "hindsight" and gold is still a headline asset). Series colours unchanged.
- **Tokens** use a dotted underline in the accent colour, turning solid on hover or focus. They're real `<button>`s with clear focus rings.
- **Motion.** Popovers fade and slide 120 ms. Numbers count up on change only when `prefers-reduced-motion` is off.
- **Light and dark** both keep the current token approach (`:root` + dark overrides).
- **Logo.** A new mark for Hindsight: a simple rear-view / looking-back glyph (◐-style half circle with a line). It replaces the favicon too.

## 7. Rename checklist

- `<title>`, `og:title`, `og:description`, meta description, brand markup and aria label, favicon
- `README.md` title and intro; `package.json` `name` → `hindsight`
- The About text, and the data updater's User-Agent string
- **Keep** the localStorage key `gvm.custom.v1` so saved custom stocks survive (or migrate it once)
- Keep URL query params as-is, so old shared links still work
- Not done here: the GitHub repo name and the Vercel project/domain. You'd do those yourself, or tell me to.

## 8. Plan

1. Rename (small, separate commit).
2. New shell: header, sentence with token buttons, popover/bottom-sheet component, removal of the sidebar and dock.
3. Move existing controls into popovers. Wiring stays mostly the same: the `state` → `run()` flow doesn't change.
4. Answer block + always-visible chart with end labels.
5. Restyle ranking / odds / buys / about; text diet.
6. Check at 390 px and 1400 px, light and dark, keyboard only.

## 9. Risks / edge cases

- **Long sentences:** 20 assets selected, or a long currency name. The token truncates to "+N" and the date is compact.
- **Popover on small screens:** always use a bottom sheet under 640 px. Focus trap, Esc closes, focus returns to the token.
- **End-of-line labels overlap** when lines end close together. Nudge them apart vertically, and drop labels beyond the top 8 (still in the tooltip).
- **Losing the "compare everything at once" settings view.** Each popover is one tap away, and power users get the sentence. I think that's acceptable.

## 10. Questions for you

1. Is the **sentence-as-settings** idea right? The alternative is to keep a (slimmer) sidebar.
2. Keep the **gold accent**, or go neutral (e.g. ink + a single blue)?
3. Should the chart show **always** above the ranking, or ranking first and then the chart?
4. Want me to build a clickable **HTML mockup** first, or go straight to the real app?
