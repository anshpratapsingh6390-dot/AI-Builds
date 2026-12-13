# P2: Today

```
PHASE P2: rebuild the Today screen (currently DashboardView, "Productivity Cockpit").
Follow the system instructions and the Today sketch in 01-design-brief.md. Keep all data sources and handlers:
reuse the same context actions and rule functions DashboardView uses today. Do not re-implement formulas.

LAYOUT (desktop: main column about 720 px plus a 320 px side column; phone: single column in this order)
1. Header: the date as the page title ("Saturday, 12 December") in the display face, no eyebrow label above it.
   Under it ONE sentence built from real numbers, for example
   "You have finished 2 of 5 tasks and 3 of 4 habits, and tracked 2 h 10 m." Hide parts that are zero-denominator.
   Right side: Add (opens the existing quick-add modal).
2. Day Ribbon (<DayRibbon>): today's planner blocks between settings.dayStartHour and dayEndHour, with the
   now marker. Click a block to open its existing edit sheet. This is the only element that animates on load.
3. Now panel (the ONE raised panel): the running timer's activity, or the block happening now, or the next block.
   Actions reuse existing handlers: Start timer, Pause, Stop and save, Mark done. If nothing is planned:
   "Nothing planned for now. Add a block or start a timer." with two buttons.
4. Catch up (only when getCatchUpItems() returns something): heading "Catch up" with the count; rows with
   title, how late ("2 days ago"), and three actions: Move (opens <RescheduleSheet>), Done, Drop.
   Targets for the sheet are [{id:'today', label:'Today'}, ...quickTargets(today, settings.weekStartDay)] with
   weekday and date as hints. Tone: neutral and practical, no red alarm styling; use the madder hue only
   for the count dot. The full rescheduling logic is wired in P3; here, render the list and wire Done and
   Drop to existing actions, and make Move call a temporary handler that opens the sheet and applies
   planTaskReschedule/planBlockReschedule through updateTask/updateScheduleBlock.
5. Tasks due today: a hairline list with a round check, title, priority as a small word (not a coloured
   pill), estimated time on the right. Checking a row plays the check-pop then collapses the row.
6. Habits today: rows with a round check and the current streak as a short phrase ("5-day streak"), using
   calculateHabitStreak. Partial/quantity habits open the existing input flow.
7. Side column: "Goals this month" with up to 3 goals: title, <Waterline> with pace from goalPace(), the
   PACE_COPY text, and "what to do today to stay on pace" computed from remaining value / days left.
   Below it "What stands out": at most two items taken from generateDeterministicInsights().

REMOVE: the four equal KPI cards, the "Deterministic Productivity Insights" box, the productivity-score card
as a hero (keep the score reachable through a quiet "How is today scored?" link that opens the existing ScoreModal),
all tracked-out uppercase labels, the coloured top borders.

PERFORMANCE
- TodayView calls useLifeOS() once; derive every list in useMemo keyed on the data it uses.
- The Now panel's elapsed time is a leaf component using the existing tick hook. Nothing else re-renders each second.
- Extract <TodayTaskRow>, <TodayHabitRow>, <CatchUpRow> as memoised presentational components.

EMPTY AND FIRST-RUN STATES
No tasks: "Nothing due today." with an Add task button. No habits: "No habits yet. Start with one you can do daily."
New user with seed data: the screen must still read well.

ACCEPTANCE
- Numbers in the sentence match the Habits and Tasks screens for the same day.
- Reload on #/today: ribbon draws in once; navigating away and back does not replay it more than once per visit.
- With a timer running, React Profiler shows only the timer leaf re-rendering each second.
- 375 px and 1440 px screenshots, light and dark, attached to your report. Keyboard: every action reachable, focus visible.
- npm run lint, build and tests pass. Stop after reporting.
```
