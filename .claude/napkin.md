# Napkin — mistakes and corrections (stock-picker)

## Front-end checks (highest priority, added 2026-12-24)

1. **[2026-12-24] Shipped a top bar that overlapped the logo and cut off buttons on laptop widths.**
   Do instead: before pushing any header or layout change, screenshot 390, 768, 1024, 1280, 1366, 1440, 1536 and 1920px and run the "any element past the viewport edge" check. Never check only one desktop width.
2. **[2026-12-24] Menu tabs moved between pages** (a control that exists only on some pages sat before them, and only the open tab showed its name).
   Do instead: navigation must sit at the same x on every page. Anchor it to the logo, give every tab the same content and font weight, and keep the space of page-specific controls (`invisible`, not removed). Prove it by comparing tab positions across all pages.
3. **[2026-12-24] Icon-only buttons relied on the slow browser `title` tooltip.**
   Do instead: every icon-only control gets an instant custom tooltip on hover and keyboard focus, plus `aria-label`.
4. **[2026-12-24] Local screenshots without the icon font hid real bugs** (icons render as words, widths are wrong).
   Do instead: serve Material Symbols and Manrope locally to the harness (npm `material-symbols`, `@fontsource/manrope`) and route the Google Fonts request to them.
5. **[2026-12-24] Full-page screenshots show Recharts bars as missing** (the resize restarts the animation).
   Do instead: judge charts from viewport screenshots after scrolling and waiting 2s, or count `.recharts-bar-rectangle` in the DOM.
7. **[2026-12-24] Chart axes mixed languages and odd steps** ("Aug 26" next to "ago de 26"; "R$ 650" between "1 mil" and "0").
   Do instead: month labels only through `formatMonthYear(date, locale)` ("nov/26"); bar-chart y axes through `niceTicks`.
9. **[2026-12-24] Month labels piled on top of each other on a phone chart** (a fixed "every N points" tick step that only fit desktop).
   Do instead: let the axis thin labels by itself (`interval="equidistantPreserveStart"` + `minTickGap`), or pass explicit evenly spaced `ticks`; look at every chart at 390px.
10. **[2026-12-24] Typing in a number field glued new digits to the old value** (the field reformats on focus and loses the selection).
   Do instead: select the field's content on focus; test fields by clicking and typing, not by setting the value.
12. **[2026-12-24] The same question had two answers on one screen** (a fixed-rate projection next to the Plan).
   Do instead: one source per number. Summaries read from `components/hub/useHub.ts`; never recompute a projection, budget or return inside a page.
13. **[2026-12-24] Data could be added from five different places.**
   Do instead: one "+" with three choices (close the month, expense or income, new asset). New ways to bring data go inside "Fechar o mês", not into the header.
14. **[2026-12-24] The phone bar had no Plan and the menu had seven tabs.**
   Do instead: five places (Início, Carteira, Fluxo, Plano, Ações); the phone bar shows the first four; everything that is a setting lives in the account menu.
15. **[2026-12-24] Text typed straight into components stayed Portuguese in English and Spanish.**
   Do instead: every on-screen text, placeholder and aria-label goes through `t()`; before pushing, run the key check (every `t("…")` key exists in the three message files).
16. **[2026-12-24] Screens claimed more than they do** ("your data is encrypted" on a file sent to an AI service).
   Do instead: say what really happens to the data, in one short line.
17. **[2026-12-24] Colours cycled through categories and repeated**, so colour meant nothing.
   Do instead: one colour for a list of labelled bars; red only for over budget.

18. **[2026-12-24] Small layout slips** (an override class lost to the shared one; a second max-width inside a page; option text cut in a narrow select).
   Do instead: put the override last (`cn(inputClass, "pl-9")`); sections inherit the page width; keep option labels to two or three words.

## Regressions and the Stocks screen (added 2026-12-26)

1. **[2026-12-26] Rebuilding a screen dropped something he used** (the Home chart lost click-and-drag to measure the change between two months).
   Do instead: before replacing a component, list every interaction of the old one (drag, hover, click, keyboard, touch) and tick each on the new one. Charts over time keep `useChartBrush`.
2. **[2026-12-26] The Stocks screen stayed in Portuguese while the app was in English.**
   Do instead: every text in `stocks/src` goes through `T("…")` / `LZ("…")` with its line in `stocks/src/i18n-dict.js`; sector names go through `sn()`, signal sentences from the data through `dt()`. Run `node tests/stocks-i18n.test.mjs`. Never wrap route or tab ids (`"hoje"`) in `T()`: they are compared, not shown.
3. **[2026-12-26] Clicking a tab threw the page to the top**, and the tab bar slid away from under the cursor.
   Do instead: tabs inside a page never scroll the page. When a screen is redrawn, hold its height during the redraw (the browser jumps to the top of a page that became short for an instant). A tab bar on a long page sticks under the top bar.
4. **[2026-12-26] `overflow-x: hidden` on `body` silently disabled every `position: sticky`.**
   Do instead: `overflow-x: clip` on body (hidden only on html).
5. **[2026-12-26] One page showed every topic in one long scroll** (Net Worth).
   Do instead: tabs inside the page (`components/hub/PageTabs.tsx`), summary rows that open on click, the order he asked for (institution first, then asset class). `/portfolio#all` shows everything open for the PDF export.
6. **[2026-12-26] The PDF export loaded `/portfolio` without the site folder** and captured a "not found" page on the published site.
   Do instead: any address built by hand gets the `/fin-dash-wkkai` prefix in production; grep for `src = ` and `fetch("/` after adding one.
7. **[2026-12-26] Text links 16 to 24px tall on phone.**
   Do instead: add the `tap` class (bigger touch area on touch screens, same look).
9. **[2026-12-29, pound added 2027-01-02] The R$ / US$ / £ switch and the eye that hides values are global (top bar), not per page.** He asked for it right after it shipped inside two pages.
   Do instead: a way of looking at the whole dashboard goes in the top bar and reaches every screen with money. The shared formatters (`useTranslation().formatCurrency`, `formatCompactCurrency`, `useMoney`) convert at today's rate and mask hidden values by themselves. Screens with history convert their own numbers with `useCurrency().convert(value, month)` and print with `useCurrency().format`: never hand an already converted number to the shared formatters. Never print money with a formatter of your own, or hiding leaks it. The "today's rate / month's rate" choice (`FxHistoryToggle`) shows only in a foreign currency and where there is history. Typing screens are wrapped in `ReaisOnly`. No rates = no switch.
10. **[2027-01-02] A holding can be in pounds or dollars.** `net_worth.value` is always in reais, so totals just add up; a foreign holding also keeps `value_local` (its own amount), `currency` and `country`.
   Do instead: show one holding, or a group, with `<Amount rows>`; edit it with `ownAmount` / `withOwnAmount`; anything typed or imported passes through `priceRows` (it refuses to save without a central bank rate, never guesses one). The share of a month caused by exchange comes from `fxEffect`. Country filters show only when two countries exist.
8. **[2026-12-26] After many rounds of fixes he asked for a full review.**
   Do instead: after the third round of corrections on the same app, run the whole sweep unasked (every screen, 9 widths, both themes, English and Portuguese, every control) and list what was found.

## Data safety (added 2026-12-05)

1. **[2026-12-05] Edits deleted the whole table and wrote it back** (movements, and net worth "save").
   Do instead: change rows by id. For a full replace, insert the new rows first and delete the old ones only after that worked.
2. **[2026-12-05] Reads stopped at Supabase's 1,000-row limit.**
   Do instead: use `selectAll` (pages with `.range`) for any table that grows.
3. **[2026-12-05] A daily ping that only hit auth/health let the Supabase project pause.**
   Do instead: the keep-alive must run a real database call (`rpc/keep_alive`) and fail loudly.
4. **[2026-12-05] Bank descriptions carried CPF, branch and account numbers into the table.**
   Do instead: run `stripPii` before saving (the database trigger does it too); never put real statements in tests.
5. **[2026-12-24] The Plan page (/plan) keeps every personal number in Supabase table `plan_settings` (one row per user).**
   Do instead: never put plan numbers, names or spending lines in code, tests or commit text; defaults in `lib/plan.ts` stay generic zeros.

6. **[2027-01-02] Screens saved from an old copy of the data and erased or doubled months** (rename, Settings save, import, closing by hand, reader resend).
   Do instead: net worth is written only through `saveNetWorthRows` / `applyNetWorth` (`lib/supabase-data.ts`): it reads the database again, pairs rows by id and name (`lib/networth-write.ts`), and writes in one transaction (`apply_net_worth`). Never insert or delete `net_worth` rows from a screen. Show the month before and after (`MonthImpact`) before replacing anything.
7. **[2027-01-02] A failed read looked like an empty account, and saving from it wiped data.**
   Do instead: a read error is an error screen with "try again"; never `catch(() => [])` on a screen that writes.
8. **[2027-01-02] The plan was saved whole, so two devices erased each other.**
   Do instead: `savePlan(base, mine)` merges only what changed (`lib/plan-merge.ts`) and keeps it in the browser until the save works.
9. **[2027-01-02] Money typed in a field changed by just passing through it, or lost the last digits.**
   Do instead: number fields show `editableNumber`, call `onChange` only after typing, and read the text from the field on blur, not from React state.
10. **[2027-01-02] A migration file in the repo does not mean the table exists** (`reader_settings` was never applied; a check refused product-type tags).
   Do instead: compare `supabase/migrations` with the live database before relying on a table. Run `tests/data-safety.test.ts` after touching anything that saves.
11. **[2027-01-02] Every change to net worth, movements and budgets is logged by database triggers** (`change_log`, kept 90 days) and can be undone in one step (`undo_change`).
   Do instead: save through the existing functions so one save is one line in the history. A new table with user data gets the `log_change` trigger too. Undo refuses when a line changed later (`CHANGED_SINCE`): tell him to undo the newer change first.
12. **[2027-01-02] Number fields lost a digit when he typed fast and clicked away.**
   Do instead: read the field itself on blur, never the last rendered state (`FormattedNumberInput`, Plan `NumInput`).

## User directives

1. **[2026-12-24] On-screen text must be short.** Do instead: one short line per subtitle or hint; cut explanations.
2. **[2026-12-24] Importing only the card bill makes a month look complete when it is not.** Do instead: views that need income show a month only when the account statement is there.
3. **[2026-12-24] A feature should not be a loose page.** Do instead: feed it from data the app already has (latest closing, Fluxo averages, market/curve switch) and show it back on the pages it relates to (card on Dashboard, strip on Fluxo, same menu).
4. **[2026-12-24] Local build needs care in the sandbox.** Do instead: Google Fonts is unreachable, so stub `next/font` in `app/layout.tsx` only for the build and restore it before committing; build in the repo itself (a linked `node_modules` fails); `rsync` is not installed, use `cp -r` or `tar`.
5. **[2026-12-24] Local screenshots need the stocks and reader bundles.** Do instead: run `npm run assets` once before `next build`; copy the `stocks-data` branch files into `public/stocks/data` (ignored by git) to see the stock screens.
6. **[2026-12-24] Tests of library files that import each other.** Do instead: `node --experimental-strip-types --import ./tests/resolve.mjs tests/<name>.test.ts`; use `import type` for types.
7. **[2026-12-24] Return of the portfolio is an estimate** (change − month surplus − FGTS/pension from the plan). Do instead: always label it as an estimate on screen and only show months that have the account statement.

## Older notes

- 2026-11-07: Launched 13 parallel reader agents over ~50M chars of PDFs at once; all hit the 5-hour usage limit before saving anything. Next time: extract relevant passages locally first, read in small batches, and make agents write notes after every chunk.
- 2026-11-07: Google Drive connector can't download files > ~5 MB (message too large). Use the Mac's synced Drive folder + stage files; folders deeper than 7 levels can't be staged.
- 2026-11-07: GitHub Pages on this private repo failed before ("Ensure GitHub Pages has been enabled"). Pages must be turned on in repo Settings, and private repos need GitHub Pro or the repo made public.
- Cloud sandbox and Mac VM can't reach Fundamentus/Yahoo/SEC. Test data fetching through GitHub Actions runs, not locally.
- 2026-11-14: A signal title that reads positive next to a "!" mark ("Lucro todo ano" when it failed) confuses. Failed signals need their own negative wording (SIG_NEG).
- 2026-11-14: `.kv div` also styled nested divs. Use child selectors (`.kv > div`) for grid cells.
- For UI work: pull the `data` branch, run `pipeline.dev_rebuild`, screenshot light, dark and 390px before pushing.
- 2026-11-14: `main { padding }` lost to `.wrap { padding: 0 24px }` (class beats element), so every page title sat glued to the header. Scope layout padding as `main.wrap`. William reads tight spacing as a bug: keep generous gaps (88px between sections).
- 2026-11-14: Ratios on a tiny base explode (5-year profit growth of 77%, index charts starting on a near-zero year, payout "best = 0%"). Cap or pick a sane base before ranking or charting.
- Any chart or list must respect the global filters (`filtered()`), never `inMarket()` directly.

- 2026-11-15: Stock screener merged into this repo (Ações page). Its screens are plain JS in `stocks/src`, bundled to `public/stocks/app.js`; the page shell is `app/stocks/page.tsx`; styles in `app/stocks/stocks.css` must use the dashboard tokens (surface, border, primary), never a second look.
- 2026-11-15: Hash links inside a Next page create history entries without router state, so Back from another page did nothing. Copy `history.state` onto them (see `app/stocks/page.tsx`).
- The sandbox cannot reach Google Fonts, so `next build` fails locally on `next/font`. Stub the font in `app/layout.tsx` for a local build only and restore it; CI builds fine. Icons render as text in local screenshots for the same reason.
- To see logged-in pages without a password: Playwright with a fake `sb-<ref>-auth-token` in localStorage and `route()` mocks for `supabase.co`. Never add an auth bypass to the app.
- 2026-11-15: William wants everything INSIDE FinTrack, not a companion app on the Mac. The print reader now runs in the browser (Tesseract + the Python engine via Pyodide). Never split a feature into a local app again without asking.
- Tesseract tuning measured on 206 amounts: second pass = single line (PSM 7), no character whitelist, amount scaled to ~48 px high: 205/206 right. A whitelist without "%" made it worse.
- Personal data must not go into this public repo: bond purchases, seed months, default lines with people's names, amounts in tests: all stay out; they live in Supabase (bond_purchases, net_worth, reader_settings).

