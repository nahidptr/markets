# Design: weekly data

Status: **option A implemented** (2026-11-30), with the partial month included by default.
- `update()` targets the running month. It's kept only once every asset's latest price is in it (so a run on the 1st,
  before markets open, doesn't make a fake new month). `partial` = the date of the oldest latest-price (last Friday).
- The old provisional month is dropped before merging, so a failed download never turns it into a month-end.
- The app labels it "27 Nov 2026", and returns per year use the real time held (`endFrac` in `schedule`/`runInvestor`).
- The When tile reads "Aug 2010 – Nov 2026 / 16 y 4 m · to 27 Nov".

## 1. Where we are

- The **update job** already runs weekly (Mondays), plus on the 1st and 2nd of each month.
- The **data** is still one price per month (the month-end close). So a weekly run only does something
  once a month, when a month has ended. Between month-ends the app can be up to ~5 weeks behind.
- A buy in month *i* already happens at a random point inside the month. Its price is **interpolated**
  between the two month-end prices (`interp()` in `src/sim.js`), so it isn't a real price.

"Weekly" can mean one of three different things. They cost very different amounts of work.

## 2. Options

### A. Fresh every week: add a provisional "latest" point (small)

Keep monthly history. Each Monday, add one extra point at the end: last Friday's close, labelled
e.g. **"Nov 2026 (to 27 Nov)"**. When the month ends, the real month-end replaces it.

- The answer, ranking and chart are never more than a week old.
- Data format: `months` gains an optional last entry plus `partial: "2026-11-27"`. The file barely grows.
- The date picker shows the partial month with a marker. The buys in it stop at that day.
- FX and US CPI: last Friday's FX rate. CPI carries the last published value forward
  (CPI comes out mid-month for the month before, so it's always about 6 weeks behind anyway).
- Work: ~1 day. Low risk.

### B. Real weekly prices throughout (large)

Store one price per week from Jan 2000 (≈ 1,400 weeks instead of 323 months).

- Buys use real weekly prices instead of interpolated ones. Charts and drawdowns show more detail.
  A new buying style becomes possible: **"every week"**.
- Size: the file goes from 230 KB to about 1 MB (≈ 90 KB → ≈ 380 KB gzipped). Still one fetch.
- Sources: Yahoo has weekly bars for every ETF and currency (`interval=1wk`). **Gaps:**
  - Gold before Nov 2004: the gold dataset is monthly only. We'd use `GC=F` futures, which start Aug 2000,
    so Jan–Jul 2000 would stay monthly or be dropped.
  - Currencies before Yahoo (FRED): FRED has daily series for the major ones. For a few
    (e.g. IDR 2000–01) it doesn't, so they start later than today.
  - US CPI is monthly. It would be interpolated per week (fine for inflation).
- Code: the simulation, the URL (`from`/`to`), the date picker, the ranking's "per year" maths
  (`/12` in 3 places), the Odds Monte-Carlo (4× more steps, still fast) and the tests all move from months to weeks.
- Work: ~3–4 days. Medium risk (data joins have to be checked again, old shared links need mapping).

### C. Monthly history + weekly for recent years (middle)

Monthly before e.g. 2020, weekly after. It saves file size, but every piece of code has to handle two
step sizes. I don't recommend it: it has the complexity of B without the full benefit.

## 3. Recommendation

**Do A now.** It answers "is the data up to date?" for little work, and it keeps everything we just built
(the picker, URLs, tests) unchanged. **Do B later**, only if you want weekly *buying* or finer charts.

## 4. Questions for you

1. Which "weekly" do you mean: **fresh data every week (A)**, or **weekly prices and weekly buying (B)**?
2. For A: should the partial month be included **by default**, or only when you pick it?
   Proposal: by default, with a small "to 27 Nov" label so it's clear.
