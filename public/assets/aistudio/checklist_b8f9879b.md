# Acceptance checklist

Tick every line for a phase before pasting the next prompt. "Look at it" means open the app and check with your eyes;
AI Studio's report is not a substitute.

## Always (after every phase)
- [ ] AI Studio's reply lists files changed, commands run with real results, and what you must check by hand.
- [ ] `npm run lint` and `npm run build` pass; `npx --yes tsx --test src/design/*.test.ts` shows 21 passing (plus existing tests).
- [ ] Settings & backup: export JSON works; record counts look the same as before the phase.
- [ ] Reload the page. You stay on the same screen and nothing flickers or reloads by itself.
- [ ] Download the project zip and name it with the phase (for example `woli-after-P3.zip`).

## P0 Stability
- [ ] A written diagnosis names the cause with evidence (logs or profiler numbers), not a guess.
- [ ] 10 minutes idle and 10 minutes of normal use: zero full page reloads.
- [ ] Idle: no re-renders per second in the provider. Timer running: only the timer text updates.
- [ ] One action (tick a task) causes one refresh pass.
- [ ] Instrumentation removed or behind a flag.

## P1 Foundation
- [ ] Six items in the rail (Today, Plan, Tasks, Habits, Goals, Progress), Assistant and Settings & backup in the footer.
- [ ] URL changes as you navigate (`#/goals`, `#/plan/calendar`); reload and Back/Forward behave.
- [ ] `grep -r "indigo-" src` returns nothing; teal brand colour everywhere; dark mode has no unreadable text.
- [ ] Fonts are Instrument Sans and Bricolage Grotesque, and still load with the network turned off.
- [ ] Phone width: bottom tab bar, no sideways page scroll.
- [ ] Look at it: does the shell feel calmer than before? Anything still looks like the old indigo app?

## P2 Today
- [ ] Date is the title; one sentence with real numbers; no four-card strip.
- [ ] Day Ribbon shows today's blocks and a now marker; it draws in once on load.
- [ ] Now panel acts on the running timer or the current/next block.
- [ ] Catch up appears only when something slipped; Move, Done and Drop work.
- [ ] Numbers match Tasks and Habits for today.

## P3 Plan and rescheduling
- [ ] Move works from Today, Tasks, planner block menu; tomorrow/weekend/next week/custom date.
- [ ] Moving a block never overlaps another; a failed move says why and changes nothing.
- [ ] "Move them to today" for yesterday's slipped blocks shows a preview, then applies.
- [ ] Undo toast restores the exact previous state.
- [ ] "Moved 2×" appears; a backup/restore keeps the history.
- [ ] Calendar uses tide cells and opens the right day.

## P4 Habits
- [ ] Today strip with 44 px checks; Skip today with a reason; skipped days do not hurt the rate.
- [ ] 14/30/90 day tide rows; click a cell opens Day detail for that habit and date.
- [ ] Habit drawer shows year strip, strongest/weakest weekday (or "not enough data"), linked goal.
- [ ] Streak numbers are unchanged from before the phase for the same habits.

## P5 Goals
- [ ] Ladder grouped by horizon with nested children; waterline shows the pace tick.
- [ ] Status is written in words ("A little behind"), and the daily "stay on pace" hint is plausible.
- [ ] Adjust deadline writes a dated note; Complete, Reopen, Fail, Retry still work.
- [ ] Percentages equal the ones on Today.

## P6 Progress
- [ ] Month: tide calendar, one-sentence insight, four figures with deltas, weekday bars, habit rows, goals, time, "plans that moved".
- [ ] Year: tide year strip, month table, year-over-year numbers, best month.
- [ ] Switching periods never reloads; CSV downloads and opens in Sheets/Excel with correct characters.
- [ ] Spot-check three days against Today and Habits: same numbers.

## P7 Release
- [ ] Screenshots reviewed at 375 px and 1440 px, light and dark; one decoration removed per screen.
- [ ] Keyboard-only pass: Tab through every screen, open and close every sheet with Esc.
- [ ] Reduced motion: nothing slides or fades when the OS setting is on.
- [ ] Import your ORIGINAL backup into the new build: counts per table match.
- [ ] Offline: turn off the network and reload; app and fonts still load.
- [ ] Installed phone PWA: update prompt appears only when you expect it and never reloads by itself.
