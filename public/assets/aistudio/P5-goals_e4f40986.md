# P5: Goals

```
PHASE P5: rebuild the Goals screen around "where should I be by today?". Keep the full lifecycle that exists:
automatic progress methods, completion and reopen, failure analysis, retry, archive, milestones, goal-to-activity
links and name-sync. Do NOT touch calculateGoalProgress, evaluateGoalStatus or reconcileGoalActivityLinks.
All progress numbers come from calculateGoalProgress; pace comes from analytics.goalPace().

LAYOUT
1. Title "Goals" and ONE sentence: "4 goals are active. 2 are on track and 1 needs attention."
   Right side: New goal.
2. Filter row: SegmentedTabs Active / Upcoming / Done / Missed / Archived (with counts) and a horizon filter as
   plain chips (All, Week, Month, 6 months, Year, Custom). Remove the five-card statistics strip.
3. Ladder list: group by horizon from longest to shortest (Year, 6 months, Month, Week, Custom). If a goal has
   parentGoalId, nest it under its parent with a left rule. Each goal row (not a boxed card):
   - title, category word, deadline ("30 Nov, 18 days left")
   - <Waterline> with the pace tick and, next to it, the percentage and PACE_COPY text
   - one practical line: "Do about 45 min a day to stay on pace." from remaining value and days left
     (hide for done goals, and say "Deadline passed" when overdue)
   - actions on hover/focus and in an overflow menu: Edit, Adjust deadline, Mark done, Archive.
4. Inspector as a right drawer (sheet on phone) opened by clicking a goal: progress history, linked planner
   blocks and tasks, linked habits, milestones (add, tick, delete), failure analysis when failed, retry.
   Keep the existing inspector content; restyle only.
5. "Adjust deadline": a small sheet with new date and a reason (chips: Scope grew, Lost time, Priority changed,
   Other). Writes targetDate through updateGoal and appends a dated line to goal.notes
   ("Deadline moved from 30 Nov to 15 Dec (Scope grew)"). Keep it reversible by editing the date again.

CREATE / EDIT SHEET (do not rewrite the 80 KB modal logic; wrap it)
   Step 1 What: title, category, horizon (chips). Step 2 How it is measured: pick ONE plain option
   ("Hours of focused work", "Tasks finished", "Habit days", "Milestones", "I will update it myself") that maps to the
   existing progressMethod/goalType, with the target number and unit. Step 3 When: start and deadline (quick
   chips: end of this week, this month, 3 months, this year). Everything else under "More options" using the existing fields.
   Validate inline in plain words.

COMPLETION MOMENT
   Completing a goal replaces the global banner with a single toast and the waterline filling to 100% with the existing
   check-pop. No confetti.

ACCEPTANCE
- Pace tick and status match goalPace() for at least three hand-checked goals (before start, mid-way, overdue).
- A goal with 62% done and 70% expected shows "A little behind" in words, not only colour.
- Nested goals render under their parent; archived parents do not hide active children.
- Today's "Goals this month" and this screen show identical percentages.
- Existing goal tests still pass; add tests for the "stay on pace" calculation (zero days left, already done, target reached early).
- Lint, build, tests pass. Stop after reporting.
```
