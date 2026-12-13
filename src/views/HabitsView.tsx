import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { useLifeOS } from '../context/LifeOSContext';
import type { Habit, HabitOccurrence, HabitOccurrenceStatus } from '../types';
import { calculateHabitStreak, isHabitScheduledOnDate } from '../utils/rules';
import { addDays, formatDateIso, getTodayDateString, parseDate } from '../utils/dateUtils';
import { occurrenceScore } from '../design/analytics';
import { buildHabitStrip, formatShortDayHint } from '../design/uiHelpers';
import { SegmentedTabs } from '../design/SegmentedTabs';
import { HabitConsistencyRow } from '../components/habits/HabitConsistencyRow';
import { HabitDetailDrawer } from '../components/habits/HabitDetailDrawer';
import { HabitFormSheet } from '../components/habits/HabitFormSheet';
import { HabitDayDetailSheet } from '../components/habits/HabitDayDetailSheet';

type WindowDays = '14' | '30' | '90';

const WINDOW_TABS: Array<{ id: WindowDays; label: string }> = [
  { id: '14', label: '14 days' },
  { id: '30', label: '30 days' },
  { id: '90', label: '90 days' },
];

function formatHabitTarget(habit: Habit): string | null {
  if (habit.targetType === 'binary') return null;
  const unit = habit.unitOfMeasurement || (habit.targetType === 'duration' ? 'min' : 'units');
  return `${habit.targetQuantity} ${unit}`;
}

export const HabitsView: React.FC = React.memo(() => {
  const {
    habits,
    occurrences,
    categories,
    goals,
    tasks,
    scheduleBlocks,
    timeSessions,
    milestones,
    settings,
    selectedDate,
    addHabit,
    updateHabit,
    recordHabitOccurrence,
  } = useLifeOS();

  const todayStr = getTodayDateString();
  const activeDate = selectedDate || todayStr;
  const isViewingToday = activeDate === todayStr;
  const activeDateLabel = isViewingToday ? 'Today' : formatShortDayHint(activeDate);
  const [windowDays, setWindowDays] = useState<WindowDays>('30');
  const [showArchived, setShowArchived] = useState(false);

  // Sheet & drawer states
  const [selectedHabitId, setSelectedHabitId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingHabitId, setEditingHabitId] = useState<string | null>(null);
  const [dayDetail, setDayDetail] = useState<{
    habitId: string;
    date: string;
    mode: 'default' | 'skip';
  } | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const prevDoneIdsRef = useRef<Set<string> | null>(null);
  const [poppedHabitIds, setPoppedHabitIds] = useState<Set<string>>(() => new Set());

  const activeHabits = useMemo(() => habits.filter((h) => !h.isArchived), [habits]);
  const archivedHabits = useMemo(() => habits.filter((h) => h.isArchived), [habits]);
  const visibleHabits = useMemo(
    () => (showArchived ? [...activeHabits, ...archivedHabits] : activeHabits),
    [activeHabits, archivedHabits, showArchived]
  );

  // Lookup map for quick occurrence retrieval
  const occurrenceMap = useMemo(() => {
    const map = new Map<string, HabitOccurrence>();
    for (const occ of occurrences) {
      map.set(`${occ.habitId}:${occ.date}`, occ);
    }
    return map;
  }, [occurrences]);

  // Active day scheduled habits, streaks, and summary sentence
  const { todayRows, summarySentence } = useMemo(() => {
    const streakMap = new Map<string, ReturnType<typeof calculateHabitStreak>>();
    let longestHabitName: string | null = null;
    let longestStreakDays = 0;

    for (const h of activeHabits) {
      const s = calculateHabitStreak(h, occurrences, activeDate);
      streakMap.set(h.id, s);
      if (s.currentStreak > longestStreakDays) {
        longestStreakDays = s.currentStreak;
        longestHabitName = h.name;
      }
    }

    const scheduledToday = activeHabits
      .filter((h) => isHabitScheduledOnDate(h, activeDate))
      .map((habit) => {
        const occ = occurrenceMap.get(`${habit.id}:${activeDate}`);
        const score = occurrenceScore(habit, occ);
        const streak = streakMap.get(habit.id) ?? {
          currentStreak: 0,
          bestStreak: 0,
          totalCompletions: 0,
        };
        return { habit, occ, score, streak };
      });

    const nonSkippedToday = scheduledToday.filter((r) => r.occ?.status !== 'skipped');
    const completedToday = nonSkippedToday.filter((r) => r.occ?.status === 'completed').length;
    const daySuffix = isViewingToday ? 'today' : `on ${activeDateLabel}`;

    let sentence: string;
    if (activeHabits.length === 0) {
      sentence = 'No habits yet. Start with one you can do daily.';
    } else if (nonSkippedToday.length === 0) {
      sentence =
        scheduledToday.length > 0
          ? `All habits scheduled ${daySuffix} are skipped.`
          : `No habits are scheduled ${daySuffix}.`;
    } else {
      const base = `You kept ${completedToday} of ${nonSkippedToday.length} ${
        nonSkippedToday.length === 1 ? 'habit' : 'habits'
      } ${daySuffix}.`;
      const streakPart =
        longestHabitName && longestStreakDays > 0
          ? ` The longest streak is ${longestHabitName} at ${longestStreakDays} ${
              longestStreakDays === 1 ? 'day' : 'days'
            }.`
          : '';
      sentence = `${base}${streakPart}`;
    }

    return { todayRows: scheduledToday, summarySentence: sentence };
  }, [activeHabits, occurrences, occurrenceMap, activeDate, isViewingToday, activeDateLabel]);

  // Track habits that transition to completed after initial mount so .check-pop never fires on first paint.
  useEffect(() => {
    const currentDone = new Set<string>();
    for (const r of todayRows) {
      if (r.occ?.status === 'completed') currentDone.add(r.habit.id);
    }
    if (prevDoneIdsRef.current === null) {
      prevDoneIdsRef.current = currentDone;
      return;
    }
    const newlyDone: string[] = [];
    for (const id of currentDone) {
      if (!prevDoneIdsRef.current.has(id)) newlyDone.push(id);
    }
    prevDoneIdsRef.current = currentDone;
    if (newlyDone.length > 0) {
      setPoppedHabitIds((prev) => {
        const next = new Set(prev);
        for (const id of newlyDone) next.add(id);
        return next;
      });
    } else {
      setPoppedHabitIds((prev) => {
        if (prev.size === 0) return prev;
        let changed = false;
        const next = new Set<string>();
        for (const id of prev) {
          if (currentDone.has(id)) next.add(id);
          else changed = true;
        }
        return changed ? next : prev;
      });
    }
  }, [todayRows]);

  // Consistency rows computed once per [visibleHabits, occurrences, windowDays, todayStr]
  const consistencyRows = useMemo(() => {
    const count = Number(windowDays);
    const startStr = formatDateIso(addDays(parseDate(todayStr), -(count - 1)));
    return visibleHabits.map((habit) => ({
      habit,
      consistency: buildHabitStrip(habit, occurrences, startStr, todayStr, todayStr),
    }));
  }, [visibleHabits, occurrences, windowDays, todayStr]);

  const selectedHabit = useMemo(
    () => habits.find((h) => h.id === selectedHabitId) ?? null,
    [habits, selectedHabitId]
  );
  const editingHabit = useMemo(
    () => habits.find((h) => h.id === editingHabitId) ?? null,
    [habits, editingHabitId]
  );
  const dayDetailHabit = useMemo(
    () => (dayDetail ? habits.find((h) => h.id === dayDetail.habitId) ?? null : null),
    [habits, dayDetail]
  );
  const dayDetailOccurrence = useMemo(
    () =>
      dayDetail
        ? occurrenceMap.get(`${dayDetail.habitId}:${dayDetail.date}`)
        : undefined,
    [dayDetail, occurrenceMap]
  );

  const restoreFocus = useCallback(() => {
    requestAnimationFrame(() => {
      returnFocusRef.current?.focus();
      returnFocusRef.current = null;
    });
  }, []);

  const handleSelectHabit = useCallback((habit: Habit) => {
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    setSelectedHabitId(habit.id);
  }, []);

  const handleSelectCell = useCallback((habit: Habit, date: string) => {
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    setDayDetail({ habitId: habit.id, date, mode: 'default' });
  }, []);

  const handleOpenSkipToday = useCallback(
    (habit: Habit) => {
      returnFocusRef.current = document.activeElement as HTMLElement | null;
      setDayDetail({ habitId: habit.id, date: activeDate, mode: 'skip' });
    },
    [activeDate]
  );

  const handleTodayToggle = useCallback(
    (habit: Habit, occ?: HabitOccurrence) => {
      const isDone = occ?.status === 'completed';
      const isDuration = habit.targetType === 'duration';
      const fullTarget = habit.targetQuantity || 1;
      const nextStatus: HabitOccurrenceStatus = isDone ? 'missed' : 'completed';
      void recordHabitOccurrence(
        habit.id,
        activeDate,
        nextStatus,
        isDone ? 0 : isDuration ? 0 : fullTarget,
        isDone ? 0 : isDuration ? fullTarget : 0,
        isDone ? '' : occ?.notes
      );
    },
    [recordHabitOccurrence, activeDate]
  );

  const handleSaveHabit = useCallback(
    async (data: Omit<Habit, 'id' | 'createdAt' | 'updatedAt'>, editingId?: string) => {
      if (editingId) {
        await updateHabit(editingId, data);
      } else {
        await addHabit(data);
      }
    },
    [addHabit, updateHabit]
  );

  const handleToggleArchive = useCallback(
    async (habit: Habit) => {
      await updateHabit(habit.id, { isArchived: !habit.isArchived });
    },
    [updateHabit]
  );

  const handleOpenAdd = () => {
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    setEditingHabitId(null);
    setFormOpen(true);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-12">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-line pb-5">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            Habits
          </h1>
          <p className="text-[15px] text-ink-soft">{summarySentence}</p>
        </div>

        <button
          type="button"
          onClick={handleOpenAdd}
          className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors self-start sm:self-auto shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add habit</span>
        </button>
      </header>

      {/* Empty state */}
      {activeHabits.length === 0 && archivedHabits.length === 0 ? (
        <section className="py-12 border-b border-line space-y-4">
          <p className="text-[15px] text-ink-soft">
            No habits yet. Start with one you can do daily.
          </p>
          <button
            type="button"
            onClick={handleOpenAdd}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add habit</span>
          </button>
        </section>
      ) : (
        <>
          {/* Today strip */}
          <section aria-labelledby="habits-today-heading" className="space-y-3">
            <h2
              id="habits-today-heading"
              className="font-display text-lg font-semibold text-ink"
            >
              {activeDateLabel}
            </h2>

            {todayRows.length === 0 ? (
              <p className="text-sm text-ink-soft py-4 border-y border-line">
                No habits scheduled {isViewingToday ? 'for today' : `for ${activeDateLabel}`}.
              </p>
            ) : (
              <ul className="divide-y divide-line border-y border-line">
                {todayRows.map(({ habit, occ, score, streak }) => {
                  const isDone = occ?.status === 'completed';
                  const isPartial = occ?.status === 'partial';
                  const isSkipped = occ?.status === 'skipped';
                  const targetText = formatHabitTarget(habit);
                  const partialPct =
                    isPartial && score !== null ? `${Math.round(score * 100)}%` : null;

                  return (
                    <li
                      key={habit.id}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleTodayToggle(habit, occ)}
                          aria-label={
                            isDone
                              ? `Mark ${habit.name} not done for today`
                              : `Mark ${habit.name} done for today`
                          }
                          aria-pressed={isDone}
                          className="min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center rounded-full shrink-0 group"
                        >
                          <span
                            className={`w-7 h-7 rounded-full flex items-center justify-center border transition-colors ${
                              isDone
                                ? `bg-brand-600 border-brand-600 text-white${poppedHabitIds.has(habit.id) ? ' check-pop' : ''}`
                                : isPartial
                                ? 'bg-brand-950 border-brand-400 text-brand-400 text-[11px] font-semibold tnum'
                                : isSkipped
                                ? 'border-dashed border-ink-soft/60 text-ink-soft'
                                : 'border-line group-hover:border-brand-400 text-transparent'
                            }`}
                          >
                            {isDone ? (
                              <Check className="w-4 h-4 stroke-[2.5]" />
                            ) : isPartial ? (
                              partialPct
                            ) : isSkipped ? (
                              <span className="text-[11px]">—</span>
                            ) : (
                              <Check className="w-4 h-4" />
                            )}
                          </span>
                        </button>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                            <button
                              type="button"
                              onClick={() => handleSelectHabit(habit)}
                              className={`text-[15px] font-medium text-left hover:text-brand-400 transition-colors duration-200 truncate ${
                                isDone
                                  ? 'text-ink-soft line-through'
                                  : isSkipped
                                  ? 'text-ink-soft'
                                  : 'text-ink'
                              }`}
                            >
                              {habit.name}
                            </button>
                            {targetText && (
                              <span className="text-xs text-ink-soft tnum">
                                {isPartial && occ
                                  ? `${
                                      habit.targetType === 'duration'
                                        ? occ.completedDuration || occ.completedQuantity
                                        : occ.completedQuantity
                                    } of ${targetText}`
                                  : targetText}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-ink-soft tnum">
                            {isSkipped
                              ? `Skipped today${occ?.notes && occ.notes !== 'Skipped' ? ` · ${occ.notes}` : ''}`
                              : streak.currentStreak > 0
                              ? `${streak.currentStreak}-day streak`
                              : 'No active streak'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {habit.targetType !== 'binary' && (
                          <button
                            type="button"
                            onClick={() => handleSelectCell(habit, activeDate)}
                            className="min-h-[36px] px-2.5 py-1 rounded-control text-xs font-medium text-ink-soft hover:text-ink hover:bg-rail transition-colors"
                          >
                            Log
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenSkipToday(habit)}
                          className="min-h-[36px] px-2.5 py-1 rounded-control text-xs font-medium text-ink-soft hover:text-ink hover:bg-rail transition-colors"
                        >
                          {isSkipped ? 'Edit skip' : isViewingToday ? 'Skip today' : 'Skip day'}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Consistency rows */}
          <section aria-labelledby="habits-consistency-heading" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2
                  id="habits-consistency-heading"
                  className="font-display text-lg font-semibold text-ink"
                >
                  Last {windowDays} days
                </h2>
                <p className="text-xs text-ink-soft">
                  Select any cell to edit or backfill that day. Select a habit name for its year view.
                </p>
              </div>

              <SegmentedTabs
                items={WINDOW_TABS}
                value={windowDays}
                onChange={(next) => startTransition(() => setWindowDays(next))}
                label="Consistency window"
                idPrefix="habits-window"
              />
            </div>

            <div className="divide-y divide-line border-y border-line">
              {consistencyRows.map(({ habit, consistency }) => (
                  <HabitConsistencyRow
                    key={habit.id}
                    habit={habit}
                    consistency={consistency}
                    today={todayStr}
                    onSelectHabit={handleSelectHabit}
                    onSelectCell={handleSelectCell}
                  />
                )
              )}
            </div>

            {archivedHabits.length > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowArchived((v) => !v)}
                  className="text-xs font-medium text-ink-soft hover:text-ink transition-colors"
                >
                  {showArchived
                    ? 'Hide archived habits'
                    : `Show archived habits (${archivedHabits.length})`}
                </button>
              </div>
            )}
          </section>
        </>
      )}

      {/* Habit Detail Drawer */}
      <HabitDetailDrawer
        habit={selectedHabit}
        today={todayStr}
        weekStartDay={settings.weekStartDay}
        occurrences={occurrences}
        goals={goals}
        tasks={tasks}
        scheduleBlocks={scheduleBlocks}
        timeSessions={timeSessions}
        milestones={milestones}
        onClose={() => {
          setSelectedHabitId(null);
          restoreFocus();
        }}
        onEdit={(habit) => {
          setSelectedHabitId(null);
          setEditingHabitId(habit.id);
          setFormOpen(true);
        }}
        onToggleArchive={(habit) => void handleToggleArchive(habit)}
      />

      {/* Simplified Create / Edit Sheet */}
      <HabitFormSheet
        open={formOpen}
        editingHabit={editingHabit}
        categories={categories}
        goals={goals}
        onSave={handleSaveHabit}
        onClose={() => {
          setFormOpen(false);
          setEditingHabitId(null);
          restoreFocus();
        }}
      />

      {/* Day Detail Sheet (backfill / edit / skip) */}
      <HabitDayDetailSheet
        habit={dayDetailHabit}
        date={dayDetail?.date ?? null}
        occurrence={dayDetailOccurrence}
        initialMode={dayDetail?.mode ?? 'default'}
        onSave={recordHabitOccurrence}
        onClose={() => {
          setDayDetail(null);
          restoreFocus();
        }}
      />
    </div>
  );
});
