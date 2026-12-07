# Design: consistent styling, one theme file, i18n and RTL

Status: **implemented** (2026-12-06), all four steps. Decisions: default locale `en-US` (no browser detection yet);
i18n-ready, English only; section bands on phones; `light-dark()` (2024+ browsers) accepted.
Changes from the proposal, asked for during the build:
- **rem** for type, spacing, radii and tap targets (text follows the browser's font size). Borders, outlines,
  shadows, bar/dot geometry and media-query breakpoints stay px.
- **gap, not margins**: sections, the answer, sheets and lists space their children with `gap` on the parent.
  Margins remain only for inline text (a `<small>` after a name) and negative bleed (phone bands, sheet header).
- Role tokens keep their existing short names (`--ink`, `--panel`, `--line`…) instead of `--c-*`: they already were roles.
- Ranking: Inflation and Cash sit under a **Benchmarks · not ranked** label, so the missing numbers read as intended.
- Files: `src/theme.css`, `src/format.js`, `src/i18n/index.js`, `src/i18n/en-US.js`, `tests/i18n.test.js`.

Goal: the same thing always looks the same (font, weight, size, colour, spacing). Theme colours live in
one place. Every user-facing string lives in one place. Numbers and dates follow a locale such as `en-US`.
The layout works right-to-left.

## 1. Where we are (audit)

| Area | Today | Problem |
|---|---|---|
| Font sizes | **21 different sizes** (10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14, 14.5, 15, 15.5, 16, 17, 18, 20, 22, 26, 30, 40, 50 px) | Near-duplicates (12 / 12.5, 13 / 13.5, 15 / 15.5) for the same kind of text |
| Font weights | 400, 500, 600, **650**, 700 | 650 is a one-off |
| Spacing | 24 different px values for padding/gap/margin (1, 2, 3, 5, 7, 9, 11, 14, 18, 22…) | Same concept (row padding, card padding) uses different values |
| Colours | Tokens exist in `:root`, but the **dark theme is written twice** (media query + `[data-theme=dark]`); 4 raw colours outside the tokens; chart fonts hard-coded in `chart.js` | Changing a colour means editing 2–3 places |
| Text colour | `--ink`, `--ink-2`, `--muted`, plus pos/neg/warn | Fine, but used inconsistently (e.g. small labels sometimes ink-2, sometimes muted) |
| Truncation | 6 places with ellipsis / line clamp | No rule on what may be cut; long custom asset names and longer translations will overflow |
| Strings | ~27 sentences in `main.js` and ~44 text nodes in `index.html`; month names hard-coded in `range.js` | No single place, can't translate |
| Numbers | `Intl.NumberFormat(undefined, …)` for money (browser locale); `toFixed` + `'%'` for percentages; `toLocaleString()` for multiples | Mixed: money follows the browser, percentages are always English-style |
| Dates | `'Nov 2026'` from a hard-coded English month list; `"16 y 4 m"` built by hand | Not localisable |
| RTL | `<html lang="en">`, no `dir`; **26 physical properties** (left/right margins, `left:`, `text-align: right`) | Layout would mirror wrongly |

## 2. Proposal

### 2.1 Theme in one place — `src/theme.css`

- Move every colour, font, size, spacing and radius token into one file, imported first by `styles.css`.
- Write each colour **once** with CSS `light-dark()`:
  `--bg: light-dark(#f7f6f3, #0f1114);`
  The theme switch then only sets `color-scheme` (`light`, `dark`, or `light dark` = follow the system).
  This removes the duplicated dark block. Supported in all current browsers (Chrome 123+, Safari 17.5+, Firefox 120+, all 2024).
- Two layers of tokens:
  - **Palette** (raw values, only in `theme.css`): `--gold-600`, `--grey-50`…
  - **Roles** (what the rest of the CSS uses): `--c-bg`, `--c-surface`, `--c-text`, `--c-text-2`, `--c-text-muted`,
    `--c-line`, `--c-accent`, `--c-accent-bg`, `--c-pos`, `--c-neg`, `--c-warn`, `--c-focus`, series `--s1…`.
  Changing the app colour = editing one role line.
- `chart.js` stops hard-coding fonts. SVG text gets a class (`.ch-tick`, `.ch-label`) styled from the tokens.
- A lint check (a small test) fails if a hex colour, `rgb()` or a raw font-family appears outside `theme.css`.

### 2.2 Type scale — 7 sizes, 4 weights, 3 text colours

| Token | Size | Used for |
|---|---|---|
| `--fs-xs` | 11 px | axis ticks, tiny tags |
| `--fs-sm` | 12 px | sub-labels, chips, captions |
| `--fs-md` | 13.5 px | body, list rows, buttons (base) |
| `--fs-lg` | 15 px | setting values, row names on phones |
| `--fs-xl` | 18 px | section headings |
| `--fs-2xl` | 22 px | page question |
| `--fs-hero` | clamp(26 px, 6vw, 50 px) | the big answer number |

- Weights: `--fw-regular 400`, `--fw-medium 500`, `--fw-semibold 600`, `--fw-bold 700` (650 → 600).
- Font roles: display (headings), body (all text), mono (**every number**, so columns line up).
- Text colours: `--c-text` (values, names), `--c-text-2` (sentences), `--c-text-muted` (labels, captions, units).
- Phones get a smaller scale by re-setting the same tokens in one media query, instead of per-component overrides.

### 2.3 Spacing — a 4 px scale and named uses

- Scale: `--sp-1 4`, `--sp-2 8`, `--sp-3 12`, `--sp-4 16`, `--sp-5 24`, `--sp-6 32`, `--sp-7 48`.
- Named uses, so the same concept always gets the same value:
  `--row-pad-y` (list rows: answer list, ranking, odds, settings list), `--card-pad`,
  `--section-gap` (between sections), `--stack-gap` (inside a section), `--chip-gap`.
- Section separation (the open question from before):
  **Phones:** an 8 px soft band between the answer, Ranking, Over time and the tabs.
  **Desktop:** no line, more space above headings. Question + answer stay together.
- **Hairlines** (1 px, `--c-line`, solid) only **between rows of one list**: answer list, ranking, phone settings
  list, every-buy table. Never above the first or below the last row, never between sections or under headings.
  On phones the line is inset to where the text starts. None where rows already have a track or surface (odds, chips).
  The tab bar keeps one line, with the active underline on top. Dashed lines only for chart reference series.

### 2.4 Overflow rules

| Content | Rule |
|---|---|
| Names (assets, custom assets, currency names) | One line, ellipsis, full text in `title` |
| Numbers and money | **Never cut.** The mono font shrinks one step on narrow screens; the row wraps the sub-label instead |
| Sentences (answer line, captions, notes) | Wrap freely |
| Setting values on tiles | Up to 2 lines, then ellipsis |
| Buttons, tabs, chips | No wrap; a tab row scrolls sideways if it doesn't fit |

- One utility class `.trunc` (with `min-width: 0` on the grid/flex parent, the usual cause of overflow).
- Tested with a **pseudo-locale** (see 2.6) that makes every string ~40% longer.

### 2.5 i18n — strings and formatting

**Locale.** One BCP-47 tag such as `en-US`, held in `state.locale`. It's separate from the currency:
`de-DE` with USD shows `1.234 $`, `en-US` with EUR shows `€1,234`.
- Default: `en-US` (only English exists yet). Overridable with `?lang=de-DE` for testing.
- Sets `<html lang>` and `<html dir>`.

**Strings — `src/i18n/en-US.js`**, one flat object of keys:

```js
export default {
  'answer.place': '{name} came 1st of {count}',
  'answer.beat': '{n} of {count} beat inflation',
  'buys': { one: '{n} buy', other: '{n} buys' },   // plural via Intl.PluralRules
  'ranking.title': 'Ranking',
  ...
};
```

- `t(key, vars)` in `src/i18n/index.js`: placeholder fill, plurals with `Intl.PluralRules`, falls back to `en-US`
  for a missing key (and logs it in dev).
- Static text in `index.html` gets `data-i18n="key"` (and `data-i18n-attr="aria-label:key"`), filled at startup.
- Asset names come from `prices.json`. They get optional keys `asset.<id>.name` and fall back to the data.
- Other languages load lazily (`import()`), so English users download nothing extra.

**Formatting — `src/format.js`**, the only place that turns numbers or dates into text:

| Function | Example (en-US) | Built on |
|---|---|---|
| `money(v)` / `moneyCompact(v)` | $77,906 · $574.8M | `Intl.NumberFormat` currency |
| `percent(v, {sign})` | +15.3% | `Intl.NumberFormat` percent, `signDisplay: 'exceptZero'` |
| `multiple(v)` | 7,378× | number format + message `'{n}×'` |
| `month(i)` | Nov 2026 | `Intl.DateTimeFormat({month:'short', year:'numeric'})` |
| `day(date)` | 27 Nov 2026 | `Intl.DateTimeFormat` |
| `duration(y, m)` | 16 y 4 m | `Intl.DurationFormat` (narrow), fallback message |

- All `toFixed`, `toLocaleString`, `+ '%'` and the hard-coded month list go away.
- The URL keeps machine formats (`2010-08`, plain numbers), never localised text, so shared links work in any language.

### 2.6 RTL ready

- `dir` from the locale (`Intl.Locale(...).getTextInfo().direction`, with a fallback list ar/he/fa/ur).
- Swap the 26 physical CSS properties for logical ones: `margin-inline-start`, `padding-inline-end`,
  `inset-inline-start`, `text-align: start/end`, `border-inline-start`.
- **Stays left-to-right:** charts, the date picker and odds bars (time and scale run left → right in RTL
  apps as well) and numbers. They get `dir="ltr"`; numbers are wrapped in `<bdi>` inside sentences.
- **Flips:** layout, chevrons (`›` rotates), the "$in → $out" arrow (comes from a message/CSS so it can point ←),
  sheet slide-in sides, the ranking row order.
- Dev aids: `?lang=en-XA` (pseudo-locale: accented and ~40% longer, so untranslated and clipped strings
  stand out) and `?lang=ar-XB` (the same, right-to-left).

### 2.7 Guard rails (tests)

- Every key used in code exists in `en-US.js`; no unused keys.
- Every non-English file has only keys that exist in `en-US`.
- No hex colour, `rgb()` or font-family outside `theme.css`; no `toFixed` going into the UI outside `format.js`.
- `format.js` unit tests for en-US, de-DE and ar-EG (digits, separators, sign position).
- Screenshots at 390 px and 1280 px for `en-US`, `en-XA`, `ar-XB` in light and dark.

## 3. Plan (each step ships on its own)

1. **Theme + type + spacing** (`theme.css`, `light-dark()`, scale tokens, section bands, overflow rules). ~1 day. Visible change: tidier, nothing moves much.
2. **Formatting** (`format.js`, locale in state, `?lang=`). ~½ day. No visible change in en-US.
3. **Strings** (`i18n/`, `t()`, `data-i18n`, pseudo-locale). ~1 day.
4. **RTL** (logical properties, `dir`, LTR islands, `ar-XB` check). ~½–1 day.

## 4. Questions for you

1. **Default locale:** always `en-US` until there are translations (recommended), or follow the browser
   (e.g. a German browser shows `1.234 $` today)?
2. **Translations now?** Is this "ready for i18n" only, or should a second language ship? If yes, which
   (an RTL one such as Arabic would prove step 4)?
3. **Section dividers:** bands on phones and space on desktop, as proposed?
4. **Browser support:** `light-dark()` needs browsers from 2024 or later. OK?
