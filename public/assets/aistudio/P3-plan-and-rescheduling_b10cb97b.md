# P3: Plan section and rescheduling

```
PHASE P3: restyle the Plan section (Day = DailyPlannerView, Calendar = CalendarView, Time log = TimeTrackerView)
and ADD rescheduling everywhere work can slip. Use src/design/reschedule.ts exactly as it is; its tests must stay green.

A. DATA (no Dexie version bump; the new field is not indexed)
   - In src/types/index.ts add `rescheduleHistory?: RescheduleEntry[]` to Task and ScheduleBlock, with
     `import type { RescheduleEntry } from '../design/reschedule'`.
   - Confirm backup export and restore keep the field (do not strip unknown properties). Add a test that
     round-trips a task with history.

B. CONTEXT ACTIONS (LifeOSContext) - each is ONE Dexie transaction wrapped in runInternalMutation, sets updatedAt,
   then ONE refreshAll. Each returns { ok: true } or { ok: false, error: string } and never throws for rule violations.
   - rescheduleTask(id, toDate, reason?)   uses planTaskReschedule. If the task has a scheduleBlockId, its
     block moves to the first free slot on toDate (planBlockReschedule); if that fails, change nothing and return the error.
   - rescheduleBlock(id, toDate, { toStartTime?, reason? })   uses planBlockReschedule. If the block has
     linkedTaskId and the task is open, set that task's dueDate to toDate.
   - carryOverBlocks(ids, toDate, reason?)   uses planCarryOver; applies the moved ones and returns the unplaced list.
   - undoReschedule(snapshot)   restores the previous date/time/status/dueDate and removes the last history entry.
   Add unit tests for each against the Dexie test setup the repo already uses.

C. UI ENTRY POINTS (all open the same <RescheduleSheet>; reasons are optional; sheet shows plan errors in plain words)
   1. Tasks list and Today: a "Move" action on each row (keyboard shortcut M when a row is focused).
   2. Planner block menu: "Move to another day" and, if the planner renders a time grid, drag a block to a new
      time with 15-minute snapping; show a ghost and an inline reason when the spot is taken; Esc cancels.
      If the planner is a list, skip drag and keep the Move sheet.
   3. Planner header: when yesterday has slipped blocks, a quiet banner "3 blocks from yesterday did not happen."
      with "Move them to today". Opens a preview sheet listing each block with its proposed time and any that
      could not be placed; confirm calls carryOverBlocks.
   4. Tasks screen: a "Catch up" filter (replaces the generic overdue filter label) and multi-select
      "Move selected". A small "Moved 2×" note appears on rows with two or more history entries.
   5. After every move show a toast "Moved to Tue 15 Dec." with an Undo button for 8 seconds (undoReschedule).
   Habits are not rescheduled; a missed habit day is skipped with a reason (see P4). Goal deadlines are
   adjusted in P5.

D. PLAN SECTION RESTYLE
   - Day: header with date navigator and the Day Ribbon (compact), then the existing timeline or list. Block colours
     come from the category colour at low saturation; status is also shown by shape (outline/filled/dashed), not
     colour alone. Keep "Reset day" and "Clear day" behind a "More" menu with the existing confirms.
   - Calendar: month grid using <TideMonth> (selected date opens that day's planner; the cell label gives counts).
   - Time log: keep behaviour; restyle the list as hairline rows with duration right-aligned (tnum). No new cards.

ACCEPTANCE
- Moving a task with a block, and a block with a task, keeps both in sync; a failed placement changes nothing.
- Moving three slipped blocks to today never creates overlaps (verify with checkTimeOverlap in a test).
- Undo restores exact previous values, including status and history length.
- Reload after a move: data persists and "Moved 1×" still shows.
- Keyboard: Move sheet opens with M, focus lands inside, Esc closes, focus returns to the row.
- Backup, then restore: history intact. Lint, build, all tests pass. Stop after reporting.
```
