# P6: Progress (monthly and yearly analytics)

```
PHASE P6: rebuild Analytics and Reviews as one "Progress" section (#/progress and #/progress/reviews).
This is the screen that answers "am I on track this month and this year?". All numbers come from
src/design/analytics.ts (buildMonthReport, buildYearReport, habitConsistency, weekdayProfile, rescheduleStats,
goalPace) plus the existing goal functions. Do not recompute metrics inside components.

OVERVIEW TAB
Top: SegmentedTabs Day / Week / Month / 6 months / Year (default Month; keep the existing day, week and
six-month calculations as they are, restyled), with previous/next arrows and a date label ("November 2026").

MONTH
1. One sentence of plain insight generated from the report, for example
   "Your best days were Tuesdays. Habit consistency is up 8 points on October." Use delta fields; say "no change"
   or "not enough data" instead of inventing a comparison. Never state a trend from fewer than 7 counted days.
2. <TideMonth> on the left (selected day opens a side panel with that day's tasks, habits, time and review note),
   and four inline figures on the right: Tasks done (rate), Habits kept (rate), Time tracked (hours), Average day (percent),
   each with a delta against last month in words and a small arrow icon plus text (not colour alone).
3. Weekday profile: seven horizontal bars (Mon to Sun in the user's week start) from weekdayProfile().
4. Habit consistency: one row per habit with a 30-day tide strip and the month's rate; sorted weakest first so
   attention goes where it is needed.
5. Goals this month: each active goal with <Waterline> and PACE_COPY, plus movement in points since the 1st.
6. "Where your time went": keep the existing category allocation, as a ranked list with horizontal bars, not a pie.
7. "Plans that moved": count from rescheduleStats(tasks and blocks) and the most common reason in a sentence, for example
   "You moved 7 tasks this month, most often because you ran out of time." Hidden when the count is 0.

YEAR
1. Sentence: "Your strongest month was March. You tracked 412 hours, 9% more than last year." (only if last year has data).
2. <TideYear> full width; clicking a month label opens that month.
3. Month table: month, average day, tasks done, habit rate, hours tracked, with a small bar for the average day.
4. Year-over-year line: this year against last year for the same measures, as two numbers per row (no chart needed).
5. Goals completed this year with completion dates (from the existing goal completion events).

REVIEWS TAB
Keep HistoryView's daily, weekly, monthly and yearly reviews. Prefill the monthly and yearly review forms with
the report numbers (read-only facts above the text areas), so reflection sits next to evidence. Rename the page
"Reviews". Do not change what is stored.

EXPORT
A "Download CSV" for the shown month or year: one row per day with date, tasks due, tasks done, habits scheduled,
habit score, minutes tracked, minutes planned, level. Build it client-side from the report points; no server.

PERFORMANCE
- Reports are computed in useMemo keyed on [period, data slices]. The year report scans 2 years of days; do it
  once per data change, not per render. If it takes more than 30 ms with the seed data, move it into a
  requestIdleCallback after first paint and show the skeleton for tide cells.
- Cells animate to their level once on mount (CSS transition); do not re-animate on unrelated updates.

ACCEPTANCE
- Month totals equal the sum of the Today/Habits numbers for the same days (add a test using a fixed dataset).
- Changing weekStartDay changes the TideMonth column order and weekday bars, nothing else.
- A day with no plan shows an empty outline, never zero water.
- Switching tabs or periods never reloads the page; the URL keeps the period only through the hash route.
- CSV opens correctly in Excel/Sheets (UTF-8 with BOM).
- 375 px: TideYear scrolls horizontally inside its container; the sentence and four figures stack.
- Lint, build, tests pass. Stop after reporting.
```
