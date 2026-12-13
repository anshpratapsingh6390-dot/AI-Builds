import React, { startTransition, useCallback, useMemo, useRef, useState } from 'react';
import {
  Plus,
  MoreHorizontal,
  Edit2,
  CalendarClock,
  CheckCircle2,
  RotateCcw,
  Archive,
  BarChart2,
} from 'lucide-react';
import { useLifeOS } from '../context/LifeOSContext';
import { useUndoToast } from '../context/UndoToastContext';
import type { Goal, GoalHorizon, ScheduleBlock } from '../types';
import { calculateGoalProgress } from '../utils/rules';
import { getTodayDateString } from '../utils/dateUtils';
import { computeGoalPace, type GoalPaceDetail } from '../design/uiHelpers';
import { Waterline, PACE_COPY } from '../design/Waterline';
import { SegmentedTabs, type SegmentedItem } from '../design/SegmentedTabs';
import {
  buildGoalLadder,
  formatDeadlineLabel,
  formatStayOnPace,
  HORIZON_LABELS,
  HORIZON_ORDER,
  type GoalLadderNode,
} from '../design/goalHelpers';
import { ConfirmModal } from '../components/ConfirmModal';
import { GoalModal } from '../components/GoalModal';
import { GoalFailureModal } from '../components/GoalFailureModal';
import { GoalRetryModal } from '../components/GoalRetryModal';
import { AdjustDeadlineSheet } from '../components/goals/AdjustDeadlineSheet';
import { GoalQuickSheet } from '../components/goals/GoalQuickSheet';
import { GoalInspectorDrawer } from '../components/goals/GoalInspectorDrawer';

type GoalStatusTab = 'active' | 'upcoming' | 'completed' | 'failed' | 'archived';

interface GoalRowMetrics {
  progress: ReturnType<typeof calculateGoalProgress>;
  pace: GoalPaceDetail;
}

export const GoalsView: React.FC = React.memo(() => {
  const {
    goals,
    tasks,
    habits,
    scheduleBlocks,
    timeSessions,
    occurrences,
    milestones,
    categories,
    addGoal,
    updateGoal,
    deleteGoal,
    updateScheduleBlock,
    archiveGoal,
    completeGoal,
    reopenGoal,
    syncGoalsWithActivities,
    addMilestone,
    toggleMilestone,
    deleteMilestone,
  } = useLifeOS();
  const { showToast } = useUndoToast();

  const [statusTab, setStatusTab] = useState<GoalStatusTab>('active');
  const [horizonFilter, setHorizonFilter] = useState<GoalHorizon | 'all'>('all');
  const [openMenuGoalId, setOpenMenuGoalId] = useState<string | null>(null);

  // Sheet / drawer / modal state by ID so live context updates are always reflected
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [advancedModalOpen, setAdvancedModalOpen] = useState(false);
  const [goalToEditId, setGoalToEditId] = useState<string | null>(null);
  const [adjustDeadlineGoalId, setAdjustDeadlineGoalId] = useState<string | null>(null);
  const [completeConfirmGoalId, setCompleteConfirmGoalId] = useState<string | null>(null);
  const [reopenConfirmGoalId, setReopenConfirmGoalId] = useState<string | null>(null);
  const [goalToAnalyzeId, setGoalToAnalyzeId] = useState<string | null>(null);
  const [goalToRetryId, setGoalToRetryId] = useState<string | null>(null);
  const [deleteGoalId, setDeleteGoalId] = useState<string | null>(null);

  const returnFocusRef = useRef<HTMLElement | null>(null);
  const todayStr = getTodayDateString();

  const restoreFocus = useCallback(() => {
    requestAnimationFrame(() => {
      returnFocusRef.current?.focus();
      returnFocusRef.current = null;
    });
  }, []);

  // Compute progress + pace for every goal once per data change
  const { metricsMap, counts, summarySentence } = useMemo(() => {
    const map = new Map<string, GoalRowMetrics>();
    const c = { active: 0, upcoming: 0, completed: 0, failed: 0, archived: 0 };
    let onTrackOrAhead = 0;
    let needsAttention = 0;

    for (const g of goals) {
      const progress = calculateGoalProgress(
        g,
        timeSessions,
        tasks,
        occurrences,
        milestones,
        scheduleBlocks,
        todayStr
      );
      const pace = computeGoalPace(
        {
          startDate: g.startDate,
          targetDate: g.targetDate,
          targetValue: progress.targetValue,
          currentValue: progress.currentValue,
          status: progress.status,
        },
        progress.percentage,
        todayStr
      );
      map.set(g.id, { progress, pace });

      if (progress.status === 'archived' || g.isArchived) {
        c.archived++;
      } else if (progress.status === 'active') {
        c.active++;
        if (pace.status === 'ahead' || pace.status === 'on_track') onTrackOrAhead++;
        else if (pace.status === 'at_risk' || pace.status === 'behind') needsAttention++;
      } else if (progress.status === 'upcoming') {
        c.upcoming++;
      } else if (progress.status === 'completed') {
        c.completed++;
      } else if (progress.status === 'failed') {
        c.failed++;
      }
    }

    let sentence: string;
    if (c.active === 0) {
      sentence =
        goals.length === 0
          ? 'No goals yet. Add one to track your pace against a deadline.'
          : 'No goals are active right now.';
    } else {
      const activePhrase = `${c.active} ${c.active === 1 ? 'goal is' : 'goals are'} active.`;
      const detailParts: string[] = [];
      if (onTrackOrAhead > 0) {
        detailParts.push(
          `${onTrackOrAhead} ${onTrackOrAhead === 1 ? 'is' : 'are'} on track`
        );
      }
      if (needsAttention > 0) {
        detailParts.push(
          `${needsAttention} ${needsAttention === 1 ? 'needs' : 'need'} attention`
        );
      }
      sentence =
        detailParts.length > 0
          ? `${activePhrase} ${detailParts.join(' and ')}.`
          : activePhrase;
    }

    return { metricsMap: map, counts: c, summarySentence: sentence };
  }, [goals, timeSessions, tasks, occurrences, milestones, scheduleBlocks, todayStr]);

  const statusTabs: SegmentedItem<GoalStatusTab>[] = useMemo(
    () => [
      { id: 'active', label: 'Active', count: counts.active },
      { id: 'upcoming', label: 'Upcoming', count: counts.upcoming },
      { id: 'completed', label: 'Done', count: counts.completed },
      { id: 'failed', label: 'Missed', count: counts.failed },
      { id: 'archived', label: 'Archived', count: counts.archived },
    ],
    [counts]
  );

  // Filter goals for current status tab and horizon chip, then build nested ladder
  const ladderGroups = useMemo(() => {
    const matching = goals.filter((g) => {
      const m = metricsMap.get(g.id);
      const evalStatus = m?.progress.status ?? g.status;
      if (statusTab === 'archived') {
        if (!g.isArchived && evalStatus !== 'archived') return false;
      } else {
        if (g.isArchived || evalStatus === 'archived') return false;
        if (evalStatus !== statusTab) return false;
      }
      if (horizonFilter !== 'all' && g.horizon !== horizonFilter) return false;
      return true;
    });
    return buildGoalLadder(matching);
  }, [goals, metricsMap, statusTab, horizonFilter]);

  const selectedGoal = useMemo(
    () => goals.find((g) => g.id === selectedGoalId) ?? null,
    [goals, selectedGoalId]
  );
  const selectedMetrics = selectedGoal ? metricsMap.get(selectedGoal.id) ?? null : null;
  const goalToEdit = useMemo(
    () => goals.find((g) => g.id === goalToEditId) ?? null,
    [goals, goalToEditId]
  );
  const adjustDeadlineGoal = useMemo(
    () => goals.find((g) => g.id === adjustDeadlineGoalId) ?? null,
    [goals, adjustDeadlineGoalId]
  );
  const completeConfirmGoal = useMemo(
    () => goals.find((g) => g.id === completeConfirmGoalId) ?? null,
    [goals, completeConfirmGoalId]
  );
  const reopenConfirmGoal = useMemo(
    () => goals.find((g) => g.id === reopenConfirmGoalId) ?? null,
    [goals, reopenConfirmGoalId]
  );
  const goalToAnalyze = useMemo(
    () => goals.find((g) => g.id === goalToAnalyzeId) ?? null,
    [goals, goalToAnalyzeId]
  );
  const goalToRetry = useMemo(
    () => goals.find((g) => g.id === goalToRetryId) ?? null,
    [goals, goalToRetryId]
  );

  const handleOpenInspector = (goal: Goal) => {
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    setOpenMenuGoalId(null);
    setSelectedGoalId(goal.id);
  };

  const handleConfirmComplete = async () => {
    if (!completeConfirmGoal) return;
    const { id, title } = completeConfirmGoal;
    setCompleteConfirmGoalId(null);
    await completeGoal(id);
    showToast(`Goal completed: ${title}.`, { durationMs: 6000 });
  };

  const handleConfirmReopen = async () => {
    if (!reopenConfirmGoal) return;
    const { id, title } = reopenConfirmGoal;
    setReopenConfirmGoalId(null);
    await reopenGoal(id);
    showToast(`Reopened "${title}".`, { durationMs: 4500 });
  };

  const handleSaveAdjustedDeadline = async (
    goalId: string,
    newDate: string,
    nextNotes: string
  ) => {
    await updateGoal(goalId, { targetDate: newDate, notes: nextNotes });
    showToast(`Deadline updated to ${newDate}.`, { durationMs: 4500 });
  };

  const handleArchive = async (goalId: string) => {
    setOpenMenuGoalId(null);
    await archiveGoal(goalId);
    if (selectedGoalId === goalId) setSelectedGoalId(null);
    if (goalToAnalyzeId === goalId) setGoalToAnalyzeId(null);
    showToast('Goal archived.', { durationMs: 4000 });
  };

  const handleDelete = async () => {
    if (!deleteGoalId) return;
    const id = deleteGoalId;
    setDeleteGoalId(null);
    await deleteGoal(id);
    if (selectedGoalId === id) setSelectedGoalId(null);
    showToast('Goal deleted.', { durationMs: 4000 });
  };

  const renderGoalNode = (node: GoalLadderNode, depth = 0): React.ReactNode => {
    const { goal, children } = node;
    const metrics = metricsMap.get(goal.id);
    if (!metrics) return null;
    const { progress, pace } = metrics;
    const pct = Math.round(progress.percentage);
    const stayLine = formatStayOnPace(goal, pace, todayStr);
    const isCompleted = progress.status === 'completed';
    const isFailed = progress.status === 'failed';
    const isArchived = progress.status === 'archived' || Boolean(goal.isArchived);
    const menuOpen = openMenuGoalId === goal.id;

    return (
      <div key={goal.id} className={depth > 0 ? 'pl-5 border-l border-line mt-1' : ''}>
        <div className="group py-4 flex flex-col gap-2.5">
          {/* Top line: title, category, deadline, actions */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <button
                  type="button"
                  onClick={() => handleOpenInspector(goal)}
                  className="font-display text-lg font-semibold text-ink hover:text-brand-400 transition-colors text-left"
                >
                  {goal.title}
                </button>
                <span className="text-xs text-ink-soft">{goal.category}</span>
              </div>
              <p className="text-xs text-ink-soft tnum">
                {formatDeadlineLabel(goal.targetDate, todayStr)} · {progress.currentValue}/
                {progress.targetValue} {goal.unit}
              </p>
            </div>

            {/* Inline quick actions on hover/focus + overflow menu */}
            <div className="flex items-center gap-1 shrink-0 relative">
              <div className="hidden sm:flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                {!isArchived && (
                  <button
                    type="button"
                    onClick={() => {
                      returnFocusRef.current = document.activeElement as HTMLElement | null;
                      setAdjustDeadlineGoalId(goal.id);
                    }}
                    className="min-h-[36px] px-2.5 py-1 rounded-control text-xs font-medium text-ink-soft hover:text-ink hover:bg-rail transition-colors"
                  >
                    Adjust deadline
                  </button>
                )}
                {!isCompleted && !isArchived && (
                  <button
                    type="button"
                    onClick={() => setCompleteConfirmGoalId(goal.id)}
                    className="min-h-[36px] px-2.5 py-1 rounded-control text-xs font-medium text-ink-soft hover:text-ink hover:bg-rail transition-colors"
                  >
                    Mark done
                  </button>
                )}
              </div>

              <button
                type="button"
                aria-label={`More actions for ${goal.title}`}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setOpenMenuGoalId(menuOpen ? null : goal.id)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-control text-ink-soft hover:text-ink hover:bg-rail transition-colors"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="pop-in surface absolute right-0 top-10 z-30 w-44 py-1 border border-line"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuGoalId(null);
                      setGoalToEditId(goal.id);
                      setAdvancedModalOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-ink hover:bg-rail flex items-center gap-2"
                  >
                    <Edit2 className="w-3.5 h-3.5 text-ink-soft" />
                    <span>Edit</span>
                  </button>
                  {!isArchived && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuGoalId(null);
                        returnFocusRef.current = document.activeElement as HTMLElement | null;
                        setAdjustDeadlineGoalId(goal.id);
                      }}
                      className="w-full px-3 py-2 text-left text-xs text-ink hover:bg-rail flex items-center gap-2"
                    >
                      <CalendarClock className="w-3.5 h-3.5 text-ink-soft" />
                      <span>Adjust deadline</span>
                    </button>
                  )}
                  {!isCompleted && !isArchived && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuGoalId(null);
                        setCompleteConfirmGoalId(goal.id);
                      }}
                      className="w-full px-3 py-2 text-left text-xs text-ink hover:bg-rail flex items-center gap-2"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-ink-soft" />
                      <span>Mark done</span>
                    </button>
                  )}
                  {isCompleted && !isArchived && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuGoalId(null);
                        setReopenConfirmGoalId(goal.id);
                      }}
                      className="w-full px-3 py-2 text-left text-xs text-ink hover:bg-rail flex items-center gap-2"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-ink-soft" />
                      <span>Reopen</span>
                    </button>
                  )}
                  {isFailed && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuGoalId(null);
                          setGoalToAnalyzeId(goal.id);
                        }}
                        className="w-full px-3 py-2 text-left text-xs text-ink hover:bg-rail flex items-center gap-2"
                      >
                        <BarChart2 className="w-3.5 h-3.5 text-ink-soft" />
                        <span>Analyse missed goal</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuGoalId(null);
                          setGoalToRetryId(goal.id);
                        }}
                        className="w-full px-3 py-2 text-left text-xs text-ink hover:bg-rail flex items-center gap-2"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-ink-soft" />
                        <span>Retry</span>
                      </button>
                    </>
                  )}
                  {!isArchived && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleArchive(goal.id)}
                      className="w-full px-3 py-2 text-left text-xs text-ink-soft hover:text-ink hover:bg-rail flex items-center gap-2"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>Archive</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Waterline + percentage + pace words */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
            <div className="flex-1 min-w-0">
              <Waterline
                percent={progress.percentage}
                expectedPercent={pace.expectedPercent}
                status={pace.status}
                label={goal.title}
              />
            </div>
            <div className="flex items-center gap-2 text-xs shrink-0 tnum">
              <span className="font-semibold text-ink">{pct}%</span>
              <span className="text-ink-soft">{PACE_COPY[pace.status]}</span>
            </div>
          </div>

          {/* Practical stay-on-pace sentence */}
          {stayLine && <p className="text-xs text-ink-soft">{stayLine}</p>}
        </div>

        {children.length > 0 && (
          <div className="divide-y divide-line">
            {children.map((child) => renderGoalNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="max-w-5xl mx-auto space-y-6 pb-12"
      onClick={() => openMenuGoalId && setOpenMenuGoalId(null)}
    >
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-line pb-5">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            Goals
          </h1>
          <p className="text-[15px] text-ink-soft">{summarySentence}</p>
        </div>

        <button
          type="button"
          onClick={() => {
            returnFocusRef.current = document.activeElement as HTMLElement | null;
            setQuickCreateOpen(true);
          }}
          className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors self-start sm:self-auto shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>New goal</span>
        </button>
      </header>

      {/* Filter row: status tabs + horizon chips */}
      <div className="space-y-3">
        <div className="overflow-x-auto pb-1">
          <SegmentedTabs
            items={statusTabs}
            value={statusTab}
            onChange={(next) => startTransition(() => setStatusTab(next))}
            label="Goal status"
            idPrefix="goals-status"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by horizon">
          <button
            type="button"
            aria-pressed={horizonFilter === 'all'}
            onClick={() => startTransition(() => setHorizonFilter('all'))}
            className={`px-3 py-1 rounded-chip border text-xs transition-colors ${
              horizonFilter === 'all'
                ? 'border-brand-400 bg-brand-950 text-ink font-medium'
                : 'border-line text-ink-soft hover:text-ink'
            }`}
          >
            All
          </button>
          {HORIZON_ORDER.map((h) => (
            <button
              key={h}
              type="button"
              aria-pressed={horizonFilter === h}
              onClick={() => startTransition(() => setHorizonFilter(h))}
              className={`px-3 py-1 rounded-chip border text-xs transition-colors ${
                horizonFilter === h
                  ? 'border-brand-400 bg-brand-950 text-ink font-medium'
                  : 'border-line text-ink-soft hover:text-ink'
              }`}
            >
              {HORIZON_LABELS[h]}
            </button>
          ))}
        </div>
      </div>

      {/* Ladder list */}
      {ladderGroups.length === 0 ? (
        <section className="py-12 border-y border-line space-y-3">
          <p className="text-[15px] text-ink-soft">
            {statusTab === 'active'
              ? 'No active goals match this view.'
              : `No ${statusTab === 'completed' ? 'completed' : statusTab === 'failed' ? 'missed' : statusTab} goals here.`}
          </p>
          {statusTab === 'active' && (
            <button
              type="button"
              onClick={() => setQuickCreateOpen(true)}
              className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>New goal</span>
            </button>
          )}
        </section>
      ) : (
        <div className="space-y-8" onClick={(e) => e.stopPropagation()}>
          {ladderGroups.map((group) => (
            <section
              key={group.horizon}
              aria-labelledby={`horizon-${group.horizon}`}
              className="space-y-2"
            >
              <h2
                id={`horizon-${group.horizon}`}
                className="font-display text-base font-semibold text-ink-soft"
              >
                {group.label}
              </h2>
              <div className="divide-y divide-line border-y border-line">
                {group.nodes.map((node) => renderGoalNode(node, 0))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Goal Inspector Drawer */}
      <GoalInspectorDrawer
        goal={selectedGoal}
        progress={selectedMetrics?.progress ?? null}
        pace={selectedMetrics?.pace ?? null}
        today={todayStr}
        tasks={tasks}
        habits={habits}
        occurrences={occurrences}
        scheduleBlocks={scheduleBlocks}
        timeSessions={timeSessions}
        milestones={milestones}
        onClose={() => {
          setSelectedGoalId(null);
          restoreFocus();
        }}
        onEdit={(g) => {
          setSelectedGoalId(null);
          setGoalToEditId(g.id);
          setAdvancedModalOpen(true);
        }}
        onAdjustDeadline={(g) => {
          setAdjustDeadlineGoalId(g.id);
        }}
        onRequestComplete={(g) => setCompleteConfirmGoalId(g.id)}
        onRequestReopen={(g) => setReopenConfirmGoalId(g.id)}
        onAnalyzeFailure={(g) => setGoalToAnalyzeId(g.id)}
        onRetry={(g) => setGoalToRetryId(g.id)}
        onArchive={(id) => void handleArchive(id)}
        onRequestDelete={(id) => setDeleteGoalId(id)}
        onSyncNow={async (g) => {
          await syncGoalsWithActivities();
          showToast(`Synced planner blocks for "${g.title}".`, { durationMs: 4000 });
        }}
        onSwitchToAutoHours={async (g) => {
          await updateGoal(g.id, {
            progressMethod: 'automatic_time',
            goalType: 'duration',
            unit: !g.unit || g.unit === 'tasks' || g.unit === '%' ? 'hours' : g.unit,
          });
          showToast(`"${g.title}" now tracks planner hours automatically.`, { durationMs: 4500 });
        }}
        onExpandDatesForBlocks={async (g, outOfWindowBlocks: ScheduleBlock[]) => {
          const dates = outOfWindowBlocks.map((b) => b.date).filter(Boolean);
          const nextStart = dates.reduce(
            (acc, d) => (d < acc ? d : acc),
            g.startDate || dates[0]
          );
          const nextEnd = dates.reduce(
            (acc, d) => (d > acc ? d : acc),
            g.targetDate || dates[0]
          );
          await updateGoal(g.id, { startDate: nextStart, targetDate: nextEnd });
          showToast(`Expanded dates to ${nextStart} – ${nextEnd}.`, { durationMs: 4500 });
        }}
        onEnableBlockSync={async (blockId) => {
          await updateScheduleBlock(blockId, { includeInWorkingTime: true });
        }}
        onAddMilestone={async (goalId, title) => {
          await addMilestone({ goalId, title, isCompleted: false, weight: 1 });
        }}
        onToggleMilestone={toggleMilestone}
        onDeleteMilestone={deleteMilestone}
      />

      {/* Simplified 3-step Create Sheet */}
      <GoalQuickSheet
        open={quickCreateOpen}
        categories={categories}
        onCreate={async (data) => {
          await addGoal(data);
          showToast(`Added goal "${data.title}".`, { durationMs: 4500 });
        }}
        onOpenAdvanced={() => {
          setGoalToEditId(null);
          setAdvancedModalOpen(true);
        }}
        onClose={() => {
          setQuickCreateOpen(false);
          restoreFocus();
        }}
      />

      {/* Adjust Deadline Sheet */}
      <AdjustDeadlineSheet
        goal={adjustDeadlineGoal}
        onSave={handleSaveAdjustedDeadline}
        onClose={() => {
          setAdjustDeadlineGoalId(null);
          restoreFocus();
        }}
      />

      {/* Full Existing Goal Configuration Modal (wrapped for Edit & More Options) */}
      <GoalModal
        isOpen={advancedModalOpen}
        goalToEdit={goalToEdit}
        onClose={() => {
          setAdvancedModalOpen(false);
          setGoalToEditId(null);
          restoreFocus();
        }}
      />

      {/* Failure Analysis & Retry Modals */}
      <GoalFailureModal
        isOpen={Boolean(goalToAnalyze)}
        goal={goalToAnalyze}
        scheduleBlocks={scheduleBlocks}
        tasks={tasks}
        timeSessions={timeSessions}
        occurrences={occurrences}
        milestones={milestones}
        onClose={() => setGoalToAnalyzeId(null)}
        onRetry={(goal) => {
          setGoalToAnalyzeId(null);
          setGoalToRetryId(goal.id);
        }}
        onArchive={(goalId) => void handleArchive(goalId)}
      />

      <GoalRetryModal
        isOpen={Boolean(goalToRetry)}
        goal={goalToRetry}
        scheduleBlocks={scheduleBlocks}
        tasks={tasks}
        timeSessions={timeSessions}
        occurrences={occurrences}
        milestones={milestones}
        onClose={() => setGoalToRetryId(null)}
        onSuccess={(newId) => {
          setSelectedGoalId(newId);
        }}
      />

      {/* Confirmations */}
      <ConfirmModal
        isOpen={Boolean(completeConfirmGoal)}
        title="Mark goal done"
        message={`Mark "${completeConfirmGoal?.title || ''}" as done?`}
        confirmLabel="Mark done"
        cancelLabel="Cancel"
        onConfirm={() => void handleConfirmComplete()}
        onCancel={() => setCompleteConfirmGoalId(null)}
      />

      <ConfirmModal
        isOpen={Boolean(reopenConfirmGoal)}
        title="Reopen goal"
        message={`Reopen "${reopenConfirmGoal?.title || ''}"? Prior completion history will be kept.`}
        confirmLabel="Reopen"
        cancelLabel="Cancel"
        onConfirm={() => void handleConfirmReopen()}
        onCancel={() => setReopenConfirmGoalId(null)}
      />

      <ConfirmModal
        isOpen={Boolean(deleteGoalId)}
        title="Delete goal"
        message="Delete this goal? Linked tasks and planner blocks will stay in your plan."
        confirmLabel="Delete goal"
        isDestructive
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteGoalId(null)}
      />
    </div>
  );
});
