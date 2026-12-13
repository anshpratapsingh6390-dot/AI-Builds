# App map: how WOLI OS is built today (from the uploaded zip)

## Stack
React 19, TypeScript, Vite, Tailwind v4 (`@tailwindcss/vite`), Dexie (IndexedDB), `motion`, `lucide-react`,
vite-plugin-pwa (prompt mode), Express server (`server.ts`, Vite as middleware, `/api/woli-ai`, `/api/health`) with Gemini.
No router library: the view is React state in `App.tsx` (persisted in `sessionStorage`). No React error boundary.

## Boot and state flow
`index.html` -> `src/main.tsx` -> `App.tsx` -> `LifeOSProvider` (src/context/LifeOSContext.tsx, about 2,000 lines)
-> `LifeOSContent` -> `WoliAIProvider` -> shell (`AppSidebar`, `AppHeader`) + the active view + always-mounted
`QuickAddModal` and `FloatingAIAssistant`.

- All tables are mirrored into React state inside LifeOSContext. Every write goes through context actions that
  call `runInternalMutation(...)` then `refreshAll()`.
- `refreshAll()` re-reads all tables, runs goal reconciliation, and replaces every state array with a new reference.
- Dexie hooks on the main data tables schedule `refreshAll()` (80 ms debounce) for writes made outside `runInternalMutation`
  (for example from another tab).
- The running timer ticks once per second in a separate tick context (`useTimerElapsed`), consumed by the header
  and the Time Tracker.
- Settings (`db.settings`) hold theme, 12/24 h, week start, day start/end hour, productivity weights, active timer state.

## Database (src/db/index.ts)
Tables: tasks, habits, habitOccurrences, scheduleBlocks, timeSessions, goals, goalMilestones, dailyReviews,
weeklyReviews, monthlyReviews, yearlyReviews, categories, settings. First-run seed data is created once
(`isInitialSeedCompleted`). Backup/restore is JSON through `ExportData`, with a restore preview modal.
New optional, non-indexed fields on existing records need no migration.

## Core model (src/types/index.ts)
- `Task`: dueDate, priority, status (not_started, in_progress, completed, skipped, cancelled), estimatedDuration,
  actualDuration, scheduleBlockId, linkedGoalId, delayReason.
- `ScheduleBlock`: date, startTime/endTime (HH:MM), plannedDuration, actualDuration, status (scheduled, in_progress,
  completed, skipped, cancelled), endsNextDay, linkedTaskId/HabitId/GoalId.
- `Habit` (frequency daily/weekdays/weekends/custom_days, targetType binary/quantity/duration/count, preferredTime,
  isArchived) and `HabitOccurrence` (date, status completed/partial/missed/skipped, completedQuantity, completedDuration, notes).
- `TimeSession`: startTime (ISO), durationMinutes, links to task/habit/goal/block.
- `Goal`: horizon (weekly, monthly, six_month, yearly, custom), goalType, progressMethod (automatic_time, automatic_tasks,
  automatic_habits, milestones, manual), targetValue/currentValue/unit, status, parentGoalId, linked ids, completion and
  failure fields, retry links. `GoalMilestone`.
- Reviews: daily, weekly, monthly (YYYY-MM), yearly.

## Business rules (src/utils/rules.ts and dateUtils.ts)
Habit scheduling and streaks (`isHabitScheduledOnDate` returns false for archived habits), task and habit completion
rates, credited working time, schedule adherence, productivity score, goal progress and status
(`calculateGoalProgress`, `evaluateGoalStatus`), goal/activity link reconciliation, failure analysis,
`generateDeterministicInsights`. Date helpers use LOCAL dates (`formatDateIso`, `parseDate`); keep it that way.

## Views (src/views) and shell (src/components)
DashboardView (about 39 KB), DailyPlannerView (about 75 KB), TasksView, HabitsView, TimeTrackerView, GoalsView (about 62 KB) with
GoalModal (about 82 KB), CalendarView, AnalyticsView, HistoryView, DataSettingsView, WoliAIView. Shell: AppSidebar (exports
`ViewType`), AppHeader, QuickAddModal (about 52 KB), FloatingAIAssistant, ScoreModal, ConfirmModal, goal failure/retry modals.

## Assistant
`WoliAIContext` (messages in localStorage), `services/woliAIEngine.ts` and `server/woliAgent.ts`. The assistant can
navigate using the old view ids (`dashboard`, `planner`, `tasks`, `habits`, `timer`, `goals`, `calendar`, `analytics`,
`history`, `settings`, `assistant`). Keep those ids valid.

## Known risks that affect the redesign
1. `refreshAll()` replaces all arrays on every mutation, so wide `useLifeOS()` subscriptions re-render everything.
2. Big files with little memoisation (TasksView, HabitsView, CalendarView, AppSidebar, QuickAddModal have no `useMemo`).
3. No error boundary; a render error blanks the app.
4. Do not touch HMR/dev-server workarounds (`DISABLE_HMR`, the `/@vite/client` stub, the postinstall Vite patch) without proof.
