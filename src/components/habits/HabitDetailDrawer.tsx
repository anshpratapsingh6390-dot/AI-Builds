import React, { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X, Edit2, Archive, RotateCcw } from 'lucide-react';
import type { Goal, Habit, HabitOccurrence, ScheduleBlock, Task, TimeSession, GoalMilestone } from '../../types';
import { weekdayProfile } from '../../design/analytics';
import { calculateGoalProgress } from '../../utils/rules';
import { TideYear } from '../../design/TideGrid';
import { Waterline, PACE_COPY } from '../../design/Waterline';
import { scrimVariants } from '../../design/motion';
import { buildHabitStrip, computeGoalPace, drawerVariants, FULL_WEEKDAYS } from '../../design/uiHelpers';

export interface HabitDetailDrawerProps {
  habit: Habit | null;
  today: string;
  weekStartDay: 0 | 1;
  occurrences: HabitOccurrence[];
  goals: Goal[];
  tasks: Task[];
  scheduleBlocks: ScheduleBlock[];
  timeSessions: TimeSession[];
  milestones: GoalMilestone[];
  onClose: () => void;
  onEdit: (habit: Habit) => void;
  onToggleArchive: (habit: Habit) => void;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export const HabitDetailDrawer: React.FC<HabitDetailDrawerProps> = ({
  habit,
  today,
  weekStartDay,
  occurrences,
  goals,
  tasks,
  scheduleBlocks,
  timeSessions,
  milestones,
  onClose,
  onEdit,
  onToggleArchive,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (habit) panelRef.current?.focus();
  }, [habit]);

  const yearNum = Number(today.slice(0, 4)) || new Date().getFullYear();

  const { yearMonths, weekdaySentence, yearRate } = useMemo(() => {
    if (!habit) {
      return { yearMonths: [], weekdaySentence: '', yearRate: null as number | null };
    }
    const startOfYear = `${yearNum}-01-01`;
    const endOfYear = `${yearNum}-12-31`;
    const fullYear = buildHabitStrip(habit, occurrences, startOfYear, endOfYear, today);

    const byMonth = new Map<string, typeof fullYear.points>();
    for (const p of fullYear.points) {
      const m = p.date.slice(0, 7);
      const list = byMonth.get(m);
      if (list) list.push(p);
      else byMonth.set(m, [p]);
    }

    const months = Array.from({ length: 12 }, (_, idx) => {
      const monthKey = `${yearNum}-${String(idx + 1).padStart(2, '0')}`;
      return {
        month: monthKey,
        label: MONTH_LABELS[idx],
        points: byMonth.get(monthKey) ?? [],
      };
    });

    const profile = weekdayProfile(fullYear.points, today);
    const qualified = profile.filter((w) => w.avgLevel !== null && w.days >= 4);
    let sentence = 'Not enough data yet to compare weekdays (needs at least 4 tracked days per weekday).';
    if (qualified.length >= 2) {
      const sorted = [...qualified].sort((a, b) => (b.avgLevel ?? 0) - (a.avgLevel ?? 0));
      const best = sorted[0];
      const worst = sorted[sorted.length - 1];
      if (best.weekday !== worst.weekday) {
        const bestLabel = FULL_WEEKDAYS[best.weekday] ?? 'Day';
        const worstLabel = FULL_WEEKDAYS[worst.weekday] ?? 'Day';
        sentence = `Strongest on ${bestLabel}s (${Math.round((best.avgLevel ?? 0) * 100)}%), weakest on ${worstLabel}s (${Math.round((worst.avgLevel ?? 0) * 100)}%).`;
      }
    }

    return { yearMonths: months, weekdaySentence: sentence, yearRate: fullYear.rate };
  }, [habit, occurrences, yearNum, today]);

  const linkedGoalInfo = useMemo(() => {
    if (!habit?.linkedGoalId) return null;
    const goal = goals.find((g) => g.id === habit.linkedGoalId);
    if (!goal) return null;
    const prog = calculateGoalProgress(goal, timeSessions, tasks, occurrences, milestones, scheduleBlocks, today);
    const pace = computeGoalPace(goal, prog.percentage, today);
    return { goal, percentage: Math.round(prog.percentage), pace };
  }, [habit, goals, tasks, occurrences, timeSessions, milestones, scheduleBlocks, today]);

  return (
    <AnimatePresence>
      {habit && (
        <motion.div
          className="fixed inset-0 z-50 flex justify-end"
          initial="hidden"
          animate="visible"
          exit="exit"
        >
          <motion.div
            variants={scrimVariants}
            className="absolute inset-0 bg-neutral-50/40"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            ref={panelRef}
            variants={drawerVariants}
            role="dialog"
            aria-modal="true"
            aria-labelledby="habit-drawer-title"
            tabIndex={-1}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            className="surface relative w-full max-w-2xl h-full rounded-none sm:rounded-l-panel p-6 overflow-y-auto outline-none space-y-6"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-line pb-4">
              <div className="space-y-1 min-w-0">
                <h2 id="habit-drawer-title" className="font-display text-2xl font-semibold text-ink truncate">
                  {habit.name}
                </h2>
                <p className="text-sm text-ink-soft tnum">
                  {habit.category}
                  {habit.targetType !== 'binary'
                    ? ` · ${habit.targetQuantity} ${habit.unitOfMeasurement || (habit.targetType === 'duration' ? 'min' : 'units')}`
                    : ' · Done / not done'}
                  {habit.preferredTime ? ` · Preferred ${habit.preferredTime}` : ''}
                  {yearRate !== null ? ` · ${yearRate}% in ${yearNum}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close habit detail"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-control text-ink-soft hover:text-ink hover:bg-rail transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Year tide strip */}
            <section className="space-y-2.5">
              <h3 className="font-display text-base font-semibold text-ink">
                {yearNum} tide strip
              </h3>
              <TideYear months={yearMonths} today={today} />
              <p className="text-sm text-ink-soft">{weekdaySentence}</p>
            </section>

            {/* Linked goal */}
            {linkedGoalInfo && (
              <section className="space-y-2 border-t border-line pt-4">
                <h3 className="text-sm font-semibold text-ink">Linked goal</h3>
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium text-ink truncate">{linkedGoalInfo.goal.title}</span>
                    <span className="text-xs text-ink-soft tnum">
                      {linkedGoalInfo.percentage}% · {PACE_COPY[linkedGoalInfo.pace.status]}
                    </span>
                  </div>
                  <Waterline
                    percent={linkedGoalInfo.percentage}
                    expectedPercent={linkedGoalInfo.pace.expectedPercent}
                    status={linkedGoalInfo.pace.status}
                    label={`${linkedGoalInfo.goal.title}: ${linkedGoalInfo.percentage}%`}
                  />
                </div>
              </section>
            )}

            {/* Description / Notes */}
            {habit.description && (
              <section className="space-y-1 border-t border-line pt-4">
                <h3 className="text-sm font-semibold text-ink">Notes</h3>
                <p className="text-sm text-ink-soft leading-relaxed">{habit.description}</p>
              </section>
            )}

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-2.5 border-t border-line pt-4">
              <button
                type="button"
                onClick={() => onEdit(habit)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-control border border-line bg-canvas hover:bg-rail text-sm font-medium text-ink transition-colors"
              >
                <Edit2 className="w-4 h-4" />
                <span>Edit habit</span>
              </button>
              <button
                type="button"
                onClick={() => onToggleArchive(habit)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-control border border-line bg-canvas hover:bg-rail text-sm font-medium text-ink-soft hover:text-ink transition-colors"
              >
                {habit.isArchived ? (
                  <>
                    <RotateCcw className="w-4 h-4" />
                    <span>Unarchive</span>
                  </>
                ) : (
                  <>
                    <Archive className="w-4 h-4" />
                    <span>Archive</span>
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
