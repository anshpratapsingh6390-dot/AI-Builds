import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  X,
  Edit2,
  CalendarClock,
  Check,
  CheckCircle2,
  RotateCcw,
  Archive,
  Trash2,
  RefreshCw,
  AlertTriangle,
  BarChart2,
} from 'lucide-react';
import type {
  Goal,
  GoalMilestone,
  Habit,
  HabitOccurrence,
  ScheduleBlock,
  Task,
  TimeSession,
} from '../../types';
import type { GoalPaceDetail } from '../../design/uiHelpers';
import {
  calculateGoalProgress,
  doesBlockMatchGoalByName,
  getGoalEffectiveProgressMethod,
  getGoalMatchingTaskNames,
  getMatchingScheduleBlocksForGoal,
  getOutOfWindowLinkedBlocksForGoal,
} from '../../utils/rules';
import { formatDuration } from '../../utils/dateUtils';
import { Waterline, PACE_COPY } from '../../design/Waterline';
import { formatDeadlineLabel, formatStayOnPace, HORIZON_LABELS } from '../../design/goalHelpers';
import { scrimVariants } from '../../design/motion';
import { drawerVariants } from '../../design/uiHelpers';

export interface GoalInspectorDrawerProps {
  goal: Goal | null;
  progress: ReturnType<typeof calculateGoalProgress> | null;
  pace: GoalPaceDetail | null;
  today: string;
  tasks: Task[];
  habits: Habit[];
  occurrences: HabitOccurrence[];
  scheduleBlocks: ScheduleBlock[];
  timeSessions: TimeSession[];
  milestones: GoalMilestone[];
  onClose: () => void;
  onEdit: (goal: Goal) => void;
  onAdjustDeadline: (goal: Goal) => void;
  onRequestComplete: (goal: Goal) => void;
  onRequestReopen: (goal: Goal) => void;
  onAnalyzeFailure: (goal: Goal) => void;
  onRetry: (goal: Goal) => void;
  onArchive: (goalId: string) => void;
  onRequestDelete: (goalId: string) => void;
  onSyncNow: (goal: Goal) => Promise<void>;
  onSwitchToAutoHours: (goal: Goal) => Promise<void>;
  onExpandDatesForBlocks: (goal: Goal, outOfWindowBlocks: ScheduleBlock[]) => Promise<void>;
  onEnableBlockSync: (blockId: string) => Promise<void>;
  onAddMilestone: (goalId: string, title: string) => Promise<void>;
  onToggleMilestone: (milestoneId: string) => Promise<void>;
  onDeleteMilestone: (milestoneId: string) => Promise<void>;
}

export const GoalInspectorDrawer: React.FC<GoalInspectorDrawerProps> = ({
  goal,
  progress,
  pace,
  today,
  tasks,
  habits,
  scheduleBlocks,
  milestones,
  onClose,
  onEdit,
  onAdjustDeadline,
  onRequestComplete,
  onRequestReopen,
  onAnalyzeFailure,
  onRetry,
  onArchive,
  onRequestDelete,
  onSyncNow,
  onSwitchToAutoHours,
  onExpandDatesForBlocks,
  onEnableBlockSync,
  onAddMilestone,
  onToggleMilestone,
  onDeleteMilestone,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');

  useEffect(() => {
    if (goal) {
      setNewMilestoneTitle('');
      panelRef.current?.focus();
    }
  }, [goal?.id]);

  const handleMilestoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal || !newMilestoneTitle.trim()) return;
    await onAddMilestone(goal.id, newMilestoneTitle.trim());
    setNewMilestoneTitle('');
  };

  return (
    <AnimatePresence>
      {goal && progress && pace && (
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
            aria-labelledby="goal-inspector-title"
            tabIndex={-1}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            className="surface relative w-full max-w-2xl h-full rounded-none sm:rounded-l-panel p-6 overflow-y-auto outline-none space-y-6"
          >
            {(() => {
              const isCompleted = progress.status === 'completed';
              const isFailed = progress.status === 'failed';
              const isArchived = progress.status === 'archived' || Boolean(goal.isArchived);
              const stayLine = formatStayOnPace(goal, pace, today);
              const matchedBlocks = getMatchingScheduleBlocksForGoal(goal, scheduleBlocks);
              const outOfWindowBlocks = getOutOfWindowLinkedBlocksForGoal(goal, scheduleBlocks);
              const explicitSet = new Set(goal.linkedScheduleBlockIds || []);
              const effectiveMethod = getGoalEffectiveProgressMethod(goal);
              const hasAnyLinkedBlocks = matchedBlocks.length > 0 || outOfWindowBlocks.length > 0;
              const linkedTasks = tasks.filter(
                (t) => (goal.linkedTaskIds || []).includes(t.id) || t.linkedGoalId === goal.id
              );
              const linkedHabits = habits.filter(
                (h) => (goal.linkedHabitIds || []).includes(h.id) || h.linkedGoalId === goal.id
              );
              const goalMilestones = milestones.filter((m) => m.goalId === goal.id);
              const pct = Math.round(progress.percentage);
              const matchNames = getGoalMatchingTaskNames(goal);

              return (
                <>
                  {/* Header */}
                  <div className="flex items-start justify-between gap-4 border-b border-line pb-4">
                    <div className="min-w-0 space-y-1">
                      <h2
                        id="goal-inspector-title"
                        className="font-display text-2xl font-semibold text-ink leading-snug"
                      >
                        {goal.title}
                      </h2>
                      <p className="text-sm text-ink-soft tnum">
                        {goal.category} · {HORIZON_LABELS[goal.horizon] ?? goal.horizon} ·{' '}
                        {formatDeadlineLabel(goal.targetDate, today)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onClose}
                      aria-label="Close goal detail"
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-control text-ink-soft hover:text-ink hover:bg-rail transition-colors shrink-0"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Waterline & pace summary */}
                  <section className="space-y-3 border-b border-line pb-5">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-2xl font-display font-semibold text-ink tnum">
                        {pct}%
                      </span>
                      <span className="text-sm font-medium text-ink-soft">
                        {PACE_COPY[pace.status]}
                      </span>
                    </div>
                    <Waterline
                      percent={progress.percentage}
                      expectedPercent={pace.expectedPercent}
                      status={pace.status}
                      label={goal.title}
                    />
                    {stayLine && <p className="text-sm text-ink-soft">{stayLine}</p>}

                    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 pt-2 text-xs">
                      <div>
                        <dt className="text-ink-soft">Achieved</dt>
                        <dd className="text-ink font-medium tnum">
                          {progress.currentValue} / {goal.targetValue} {goal.unit}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-soft">Remaining</dt>
                        <dd className="text-ink font-medium tnum">
                          {progress.remaining} {goal.unit}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ink-soft">Window</dt>
                        <dd className="text-ink font-medium tnum">
                          {goal.startDate} to {goal.targetDate}
                        </dd>
                      </div>
                      <div className="col-span-2 sm:col-span-3">
                        <dt className="text-ink-soft">Planner sync</dt>
                        <dd className="text-ink font-medium">
                          {matchNames.length > 0
                            ? matchNames.join(', ')
                            : goal.syncMethod === 'category'
                            ? `Category (${goal.category})`
                            : 'Manual links only'}
                        </dd>
                      </div>
                    </dl>

                    {/* Primary actions */}
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      {!isCompleted && !isArchived && (
                        <button
                          type="button"
                          onClick={() => onRequestComplete(goal)}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-xs font-medium transition-colors"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Mark done</span>
                        </button>
                      )}
                      {isCompleted && !isArchived && (
                        <button
                          type="button"
                          onClick={() => onRequestReopen(goal)}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control border border-line bg-canvas hover:bg-rail text-ink text-xs font-medium transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reopen</span>
                        </button>
                      )}
                      {!isArchived && (
                        <button
                          type="button"
                          onClick={() => onAdjustDeadline(goal)}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control border border-line bg-canvas hover:bg-rail text-ink text-xs font-medium transition-colors"
                        >
                          <CalendarClock className="w-3.5 h-3.5" />
                          <span>Adjust deadline</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onEdit(goal)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control border border-line bg-canvas hover:bg-rail text-ink text-xs font-medium transition-colors"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      {isFailed && (
                        <>
                          <button
                            type="button"
                            onClick={() => onAnalyzeFailure(goal)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control border border-rose-500/40 bg-canvas hover:bg-rail text-rose-400 text-xs font-medium transition-colors"
                          >
                            <BarChart2 className="w-3.5 h-3.5" />
                            <span>Analyse missed goal</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRetry(goal)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-xs font-medium transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Retry</span>
                          </button>
                        </>
                      )}
                    </div>
                  </section>

                  {/* Notes & deadline log */}
                  {(goal.description || goal.notes) && (
                    <section className="space-y-2 border-b border-line pb-5">
                      <h3 className="font-display text-base font-semibold text-ink">Notes</h3>
                      {goal.description && (
                        <p className="text-sm text-ink-soft leading-relaxed">{goal.description}</p>
                      )}
                      {goal.notes && (
                        <p className="text-xs text-ink-soft whitespace-pre-line leading-relaxed">
                          {goal.notes}
                        </p>
                      )}
                    </section>
                  )}

                  {/* Milestones */}
                  <section className="space-y-3 border-b border-line pb-5">
                    <h3 className="font-display text-base font-semibold text-ink">
                      Milestones ({goalMilestones.filter((m) => m.isCompleted).length}/
                      {goalMilestones.length})
                    </h3>

                    {goalMilestones.length > 0 && (
                      <ul className="divide-y divide-line border-y border-line">
                        {goalMilestones.map((m) => (
                          <li
                            key={m.id}
                            className="py-2 flex items-center justify-between gap-2 text-sm"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => void onToggleMilestone(m.id)}
                                aria-label={
                                  m.isCompleted
                                    ? `Mark milestone ${m.title} incomplete`
                                    : `Mark milestone ${m.title} complete`
                                }
                                aria-pressed={m.isCompleted}
                                className="min-w-[36px] min-h-[36px] -ml-1 flex items-center justify-center rounded-full"
                              >
                                <span
                                  className={`w-5 h-5 rounded-full flex items-center justify-center border transition-colors ${
                                    m.isCompleted
                                      ? 'bg-brand-600 border-brand-600 text-white'
                                      : 'border-line text-transparent hover:border-brand-400'
                                  }`}
                                >
                                  <Check className="w-3 h-3 stroke-[2.5]" />
                                </span>
                              </button>
                              <span
                                className={`truncate ${
                                  m.isCompleted ? 'line-through text-ink-soft' : 'text-ink'
                                }`}
                              >
                                {m.title}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => void onDeleteMilestone(m.id)}
                              aria-label={`Delete milestone ${m.title}`}
                              className="p-1.5 rounded-chip text-ink-soft hover:text-rose-400 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}

                    <form onSubmit={(e) => void handleMilestoneSubmit(e)} className="flex gap-2">
                      <input
                        type="text"
                        value={newMilestoneTitle}
                        onChange={(e) => setNewMilestoneTitle(e.target.value)}
                        placeholder="Add a milestone..."
                        className="flex-1 px-3 py-2 rounded-control bg-canvas border border-line text-sm text-ink placeholder:text-ink-soft"
                      />
                      <button
                        type="submit"
                        className="min-h-[40px] px-3.5 py-2 rounded-control border border-line bg-canvas hover:bg-rail text-sm font-medium text-ink transition-colors"
                      >
                        Add
                      </button>
                    </form>
                  </section>

                  {/* Linked Planner Blocks */}
                  <section className="space-y-3 border-b border-line pb-5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-base font-semibold text-ink">
                        Linked planner blocks ({matchedBlocks.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => void onSyncNow(goal)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-control border border-line text-xs font-medium text-ink-soft hover:text-ink hover:bg-rail transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Sync now</span>
                      </button>
                    </div>

                    {effectiveMethod !== 'automatic_time' && hasAnyLinkedBlocks && (
                      <div className="p-3 rounded-control border border-amber-500/40 bg-canvas text-xs text-ink-soft space-y-2">
                        <p className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <span>
                            This goal tracks by {effectiveMethod.replace('_', ' ')}, so planner hours
                            do not update the progress bar yet.
                          </span>
                        </p>
                        <button
                          type="button"
                          onClick={() => void onSwitchToAutoHours(goal)}
                          className="px-3 py-1.5 rounded-control border border-line bg-surface hover:bg-rail text-ink text-xs font-medium"
                        >
                          Track hours automatically
                        </button>
                      </div>
                    )}

                    {outOfWindowBlocks.length > 0 && (
                      <div className="p-3 rounded-control border border-amber-500/40 bg-canvas text-xs text-ink-soft space-y-2">
                        <p className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <span>
                            {outOfWindowBlocks.length} linked{' '}
                            {outOfWindowBlocks.length === 1 ? 'block sits' : 'blocks sit'} outside{' '}
                            {goal.startDate} to {goal.targetDate}.
                          </span>
                        </p>
                        <button
                          type="button"
                          onClick={() => void onExpandDatesForBlocks(goal, outOfWindowBlocks)}
                          className="px-3 py-1.5 rounded-control border border-line bg-surface hover:bg-rail text-ink text-xs font-medium"
                        >
                          Expand goal dates to include
                        </button>
                      </div>
                    )}

                    {matchedBlocks.length === 0 ? (
                      <p className="text-xs text-ink-soft">
                        No matching planner blocks inside this goal&apos;s dates yet.
                      </p>
                    ) : (
                      <ul className="divide-y divide-line border-y border-line max-h-52 overflow-y-auto">
                        {matchedBlocks.map((b) => {
                          const isDirect = explicitSet.has(b.id) || b.linkedGoalId === goal.id;
                          const isNameMatch = doesBlockMatchGoalByName(b.title, goal);
                          const isEligibleWork = b.includeInWorkingTime !== false;
                          const creditedMins =
                            b.status === 'completed'
                              ? b.actualDuration > 0
                                ? b.actualDuration
                                : b.plannedDuration
                              : b.actualDuration || 0;

                          return (
                            <li
                              key={b.id}
                              className="py-2 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-medium text-ink truncate">{b.title}</span>
                                  <span className="text-ink-soft">
                                    {isNameMatch
                                      ? isDirect
                                        ? 'Linked + name match'
                                        : 'Auto-matched'
                                      : 'Linked'}
                                  </span>
                                  {!isEligibleWork && (
                                    <button
                                      type="button"
                                      onClick={() => void onEnableBlockSync(b.id)}
                                      className="text-amber-400 underline hover:text-amber-300"
                                    >
                                      Include in work time
                                    </button>
                                  )}
                                </div>
                                <span className="text-ink-soft tnum">
                                  {b.date} · {b.startTime}–{b.endTime} · {b.status}
                                </span>
                              </div>
                              <span className="text-ink-soft tnum shrink-0">
                                {isEligibleWork ? formatDuration(creditedMins) : '0m'}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>

                  {/* Linked Tasks & Habits */}
                  <section className="grid grid-cols-1 sm:grid-cols-2 gap-6 border-b border-line pb-5">
                    <div className="space-y-2">
                      <h3 className="font-display text-base font-semibold text-ink">
                        Linked tasks ({linkedTasks.length})
                      </h3>
                      {linkedTasks.length === 0 ? (
                        <p className="text-xs text-ink-soft">No tasks linked yet.</p>
                      ) : (
                        <ul className="divide-y divide-line border-y border-line max-h-40 overflow-y-auto">
                          {linkedTasks.map((t) => (
                            <li
                              key={t.id}
                              className="py-2 flex items-baseline justify-between gap-2 text-xs"
                            >
                              <span
                                className={`truncate ${
                                  t.status === 'completed' ? 'line-through text-ink-soft' : 'text-ink'
                                }`}
                              >
                                {t.title}
                              </span>
                              <span className="text-ink-soft tnum shrink-0">{t.dueDate}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="space-y-2">
                      <h3 className="font-display text-base font-semibold text-ink">
                        Linked habits ({linkedHabits.length})
                      </h3>
                      {linkedHabits.length === 0 ? (
                        <p className="text-xs text-ink-soft">No habits linked yet.</p>
                      ) : (
                        <ul className="divide-y divide-line border-y border-line max-h-40 overflow-y-auto">
                          {linkedHabits.map((h) => (
                            <li
                              key={h.id}
                              className="py-2 flex items-baseline justify-between gap-2 text-xs"
                            >
                              <span className="text-ink truncate">{h.name}</span>
                              <span className="text-ink-soft shrink-0">{h.frequency.replace('_', ' ')}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </section>

                  {/* Progress / Completion History */}
                  {(goal.completionHistory || []).length > 0 && (
                    <section className="space-y-2 border-b border-line pb-5">
                      <h3 className="font-display text-base font-semibold text-ink">
                        Completion history
                      </h3>
                      <ul className="divide-y divide-line border-y border-line">
                        {[...(goal.completionHistory || [])].reverse().map((ev) => (
                          <li
                            key={ev.id}
                            className="py-2 flex flex-wrap items-baseline justify-between gap-2 text-xs"
                          >
                            <span className="text-ink">
                              {ev.completionType === 'manual' ? 'Completed manually' : 'Completed automatically'} ·{' '}
                              <span className="tnum">
                                {ev.progressAtCompletion}/{ev.targetAtCompletion} {ev.unit}
                              </span>
                            </span>
                            <span className="text-ink-soft tnum">
                              {new Date(ev.completedAt).toLocaleDateString()}
                              {ev.reopenedAt
                                ? ` · Reopened ${new Date(ev.reopenedAt).toLocaleDateString()}`
                                : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {/* Footer archive / delete */}
                  <div className="flex items-center justify-between gap-3 pt-1">
                    {!isArchived ? (
                      <button
                        type="button"
                        onClick={() => onArchive(goal.id)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-control text-xs font-medium text-ink-soft hover:text-ink hover:bg-rail transition-colors"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Archive</span>
                      </button>
                    ) : (
                      <span className="text-xs text-ink-soft">Archived goal</span>
                    )}
                    <button
                      type="button"
                      onClick={() => onRequestDelete(goal.id)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-control text-xs font-medium text-ink-soft hover:text-rose-400 hover:bg-rail transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete goal</span>
                    </button>
                  </div>
                </>
              );
            })()}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
