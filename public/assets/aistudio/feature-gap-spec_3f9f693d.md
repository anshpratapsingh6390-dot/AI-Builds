# Feature gap spec: goals, habits, rescheduling, analytics

"Exists" was checked against the uploaded zip. "Add" is what the prompts build.

## Goals
| Capability | Exists | Add |
|---|---|---|
| Horizons, types, automatic progress (time, tasks, habits), milestones, name-sync | Yes | Keep |
| Complete, reopen, fail, retry, failure analysis, archive | Yes | Restyle only |
| Parent/child goals (`parentGoalId`) | In the model | Show as a ladder (Year > Month > Week) |
| Pace: where should I be today? | No (status "behind" only) | `goalPace()` + tick on the waterline + plain-words status |
| "What to do today to stay on pace" | No | Remaining / days left, shown per goal |
| Moving a deadline with a reason | Only through full edit or retry after failure | "Adjust deadline" sheet, dated note in `notes` |
| Simple creation | One large modal | 3-step wrapper over the same fields |

## Habits
| Capability | Exists | Add |
|---|---|---|
| Frequencies, targets (binary, quantity, duration, count), streaks, archive | Yes | Keep |
| 14-day matrix, calendar tab, list, day inspector | Yes | Tide rows with 14/30/90 windows; inspector renamed "Day detail" |
| Per-habit consistency numbers | Streaks only | `habitConsistency()`: rate, best streak in range |
| Year view per habit, weekday strengths | No | Habit detail drawer |
| Skip with a reason | Status exists, no reason UI | Chips + notes; skipped days excluded from rates |
| Partial progress counted fairly | Status exists | `occurrenceScore()` (progress / target) |

## Rescheduling (new)
| Capability | Exists | Add |
|---|---|---|
| Overdue filter on tasks | Yes | "Catch up" list (tasks + slipped blocks) on Today and Tasks |
| Move a task or block to another day | Only by editing the date by hand | Move sheet with Tomorrow / Weekend / Next week / any date |
| Free-slot placement without overlaps | Overlap check exists | `findFreeSlot`, `planBlockReschedule`, `planCarryOver` |
| Why did it slip? | `delayReason` field, no UI | Optional reason chips, stored in `rescheduleHistory` |
| Undo | No | 8-second Undo toast |
| Habit reschedule | No | Not applicable: skip with reason instead |
| Stats on slipping | No | `rescheduleStats()` in Progress ("moved 7 tasks, mostly because...") |

## Analytics (monthly and yearly)
| Capability | Exists | Add |
|---|---|---|
| Daily, weekly, monthly, 6-month, yearly periods; category allocation; goal summary | Yes | Keep periods; Month is the default |
| Calendar view of how each day went | No | `TideMonth` |
| Year at a glance | No | `TideYear` (12 x 31) |
| Comparison with previous month/year | No | `buildMonthReport().delta`, `buildYearReport().previous` |
| Best weekday / best month | No | `weekdayProfile()`, `bestMonth` |
| Review forms beside the numbers | Separate screen | Prefilled facts above the review text areas |
| Export | Whole-app backup only | CSV for the shown month/year |

## Definitions that must stay identical everywhere
Habit day score (completed 1, partial progress/target or 0.5, missed 0, skipped excluded), task day (due that day,
not cancelled/skipped), day level (mean of available signals, null when none), archived habits count only on days
with a record, dates are local dates. These are documented at the top of `src/design/analytics.ts` and covered by tests.
