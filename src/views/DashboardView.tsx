import React, { type CSSProperties, useCallback, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  Award,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  Pause,
  Play,
  Square,
  CalendarClock,
} from 'lucide-react';
import { useLifeOS, useTimerElapsed } from '../context/LifeOSContext';
import { useUndoToast } from '../context/UndoToastContext';
import { ScoreModal } from '../components/ScoreModal';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  calculateGoalProgress,
  calculateHabitCompletionRate,
  calculateHabitStreak,
  calculateProductivityScore,
  calculateScheduleAdherence,
  calculateTaskCompletionRate,
  calculateCreditedWorkingTime,
  generateDeterministicInsights,
  isHabitScheduledOnDate,
} from '../utils/rules';
import {
  formatDateIso,
  formatDuration,
  parseDate,
  timeToMinutes,
} from '../utils/dateUtils';
import type { ViewType } from '../components/AppSidebar';
import type { Habit, ScheduleBlock, Task } from '../types';
import { Waterline, PACE_COPY } from '../design/Waterline';
import { useReady } from '../design/useReady';
import { RescheduleSheet } from '../design/RescheduleSheet';
import type { RescheduleTarget } from '../design/RescheduleSheet';
import { getCatchUpItems } from '../design/reschedule';
import type { CatchUpItem, RescheduleReason } from '../design/reschedule';
import {
  computeGoalPace,
  formatShortDayHint,
  toRescheduleTargets,
} from '../design/uiHelpers';
import { TodayTaskRow } from '../components/today/TodayTaskRow';
import { TodayHabitRow } from '../components/today/TodayHabitRow';
import { CatchUpRow } from '../components/today/CatchUpRow';
import { TodayBlockSheet } from '../components/today/TodayBlockSheet';
import { TodayHabitLogSheet } from '../components/today/TodayHabitLogSheet';

interface DashboardViewProps {
  onNavigate: (view: ViewType) => void;
}

function formatDurationSpaced(minutes: number): string {
  const abs = Math.max(0, Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h === 0) return `${m} m`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} m`;
}

function formatElapsedSpaced(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} m`;
  if (m > 0) return `${m} m ${String(rem).padStart(2, '0')} s`;
  return `${rem} s`;
}

function formatPaceAmount(amount: number, unit: string): string {
  const u = (unit || '').trim().toLowerCase();
  if (u === 'hours' || u === 'hour' || u === 'hrs' || u === 'h') {
    if (amount < 1) {
      return `${Math.max(1, Math.round(amount * 60))} min`;
    }
    const rounded = Math.round(amount * 10) / 10;
    return `${rounded} ${rounded === 1 ? 'hour' : 'hours'}`;
  }
  const rounded = amount < 10 ? Math.round(amount * 10) / 10 : Math.round(amount);
  return `${rounded} ${unit || 'units'}`;
}

/**
 * Isolated 1-second timer leaf for the Now panel.
 * Only this tiny component re-renders each second while a timer is running.
 */
const NowPanelTimerElapsed = React.memo(function NowPanelTimerElapsed({
  isPaused,
}: {
  isPaused: boolean;
}) {
  const elapsedSeconds = useTimerElapsed();
  return (
    <span className="text-sm font-medium text-brand-400 tnum">
      {formatElapsedSpaced(elapsedSeconds)} {isPaused ? 'paused' : 'tracked'}
    </span>
  );
});

type MoveSubject =
  | { kind: 'task'; task: Task }
  | { kind: 'block'; block: ScheduleBlock };

export const DashboardView: React.FC<DashboardViewProps> = React.memo(({ onNavigate }) => {
  const {
    tasks,
    habits,
    occurrences,
    scheduleBlocks,
    timeSessions,
    goals,
    milestones,
    selectedDate,
    activeTimer,
    toggleTaskStatus,
    updateTask,
    recordHabitOccurrence,
    updateScheduleBlock,
    deleteScheduleBlock,
    resetScheduleBlock,
    rescheduleTask,
    rescheduleBlock,
    startTimer,
    pauseTimer,
    resumeTimer,
    stopAndSaveTimer,
    setQuickAddOpen,
    setQuickAddType,
    settings,
  } = useLifeOS();
  const { showToast } = useUndoToast();

  const [scoreModalOpen, setScoreModalOpen] = useState(false);
  const [showCompletedTasks, setShowCompletedTasks] = useState(false);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [deleteBlockId, setDeleteBlockId] = useState<string | null>(null);
  const [habitLogTarget, setHabitLogTarget] = useState<Habit | null>(null);
  const [moveSubject, setMoveSubject] = useState<MoveSubject | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const ready = useReady();

  const realToday = formatDateIso(new Date());

  // Compute current local minutes once per selectedDate visit (no new setInterval).
  const nowMinutes = useMemo(() => {
    if (selectedDate !== realToday) return null;
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  }, [selectedDate, realToday]);

  // Entities for selectedDate (matches Tasks screen and analytics.ts: due that day, not cancelled/skipped)
  const todayTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.dueDate === selectedDate &&
          t.status !== 'cancelled' &&
          t.status !== 'skipped'
      ),
    [tasks, selectedDate]
  );

  const openTodayTasks = useMemo(
    () => todayTasks.filter((t) => t.status !== 'completed'),
    [todayTasks]
  );

  const completedTodayTasks = useMemo(
    () => todayTasks.filter((t) => t.status === 'completed'),
    [todayTasks]
  );

  const todayBlocks = useMemo(
    () =>
      scheduleBlocks
        .filter((b) => b.date === selectedDate)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [scheduleBlocks, selectedDate]
  );

  const todayHabits = useMemo(
    () => habits.filter((h) => isHabitScheduledOnDate(h, selectedDate)),
    [habits, selectedDate]
  );

  const occMap = useMemo(() => {
    const map = new Map<string, (typeof occurrences)[number]>();
    for (const occ of occurrences) {
      if (occ.date === selectedDate) {
        map.set(occ.habitId, occ);
      }
    }
    return map;
  }, [occurrences, selectedDate]);

  // Metrics from shared rules (single source of truth)
  const workingTimeMetrics = useMemo(
    () => calculateCreditedWorkingTime(selectedDate, scheduleBlocks, timeSessions, tasks),
    [selectedDate, scheduleBlocks, timeSessions, tasks]
  );
  const todayTrackedMinutes = workingTimeMetrics.totalTrackedMinutes;

  const taskMetrics = useMemo(() => calculateTaskCompletionRate(todayTasks), [todayTasks]);
  const habitMetrics = useMemo(
    () => calculateHabitCompletionRate(habits, occurrences, selectedDate),
    [habits, occurrences, selectedDate]
  );
  const schedMetrics = useMemo(
    () => calculateScheduleAdherence(todayBlocks, timeSessions),
    [todayBlocks, timeSessions]
  );
  const scoreResult = useMemo(
    () =>
      calculateProductivityScore(
        taskMetrics.rate,
        habitMetrics.rate,
        schedMetrics.adherenceRate,
        settings.productivityWeights
      ),
    [taskMetrics.rate, habitMetrics.rate, schedMetrics.adherenceRate, settings.productivityWeights]
  );

  const { habitStreakMap, topStreakHabit } = useMemo(() => {
    const map = new Map<string, number>();
    let top: { name: string; streak: number } | undefined;
    for (const h of todayHabits) {
      const s = calculateHabitStreak(h, occurrences, selectedDate);
      map.set(h.id, s.currentStreak);
      if (!top || s.currentStreak > top.streak) {
        top = { name: h.name, streak: s.currentStreak };
      }
    }
    return { habitStreakMap: map, topStreakHabit: top };
  }, [todayHabits, occurrences, selectedDate]);

  // Now / Next block selection
  const { currentBlock, nextBlock } = useMemo(() => {
    const openBlocks = todayBlocks.filter(
      (b) => b.status !== 'completed' && b.status !== 'cancelled' && b.status !== 'skipped'
    );
    if (openBlocks.length === 0) {
      return { currentBlock: null as ScheduleBlock | null, nextBlock: null as ScheduleBlock | null };
    }

    const active = openBlocks.find((b) => {
      if (b.status === 'in_progress') return true;
      if (nowMinutes === null) return false;
      const s = timeToMinutes(b.startTime);
      const e = timeToMinutes(b.endTime);
      return nowMinutes >= s && nowMinutes < (e > s ? e : 24 * 60);
    });

    if (active) {
      const activeIdx = openBlocks.findIndex((b) => b.id === active.id);
      return {
        currentBlock: active,
        nextBlock: openBlocks[activeIdx + 1] ?? null,
      };
    }

    const upcomingIdx =
      nowMinutes !== null
        ? openBlocks.findIndex((b) => timeToMinutes(b.startTime) >= nowMinutes)
        : 0;
    const pickedIdx = upcomingIdx >= 0 ? upcomingIdx : 0;
    return {
      currentBlock: openBlocks[pickedIdx] ?? null,
      nextBlock: openBlocks[pickedIdx + 1] ?? null,
    };
  }, [todayBlocks, nowMinutes]);

  // Catch up items (overdue tasks & slipped blocks)
  const catchUpItems = useMemo(
    () => getCatchUpItems({ tasks, scheduleBlocks, today: realToday }),
    [tasks, scheduleBlocks, realToday]
  );

  // Goals this month (up to 3 active goals)
  const goalsForSideColumn = useMemo(() => {
    const active = goals
      .filter((g) => !g.isArchived && g.status !== 'archived' && g.status !== 'completed' && g.status !== 'failed')
      .map((g) => {
        const prog = calculateGoalProgress(
          g,
          timeSessions,
          tasks,
          occurrences,
          milestones,
          scheduleBlocks,
          selectedDate
        );
        const pace = computeGoalPace(
          {
            startDate: g.startDate,
            targetDate: g.targetDate,
            targetValue: g.targetValue,
            currentValue: prog.currentValue,
            status: prog.status || g.status,
          },
          prog.percentage,
          selectedDate
        );
        return { goal: g, prog, pace };
      })
      .filter((item) => (item.prog.status || item.goal.status) !== 'completed')
      .sort((a, b) => a.goal.targetDate.localeCompare(b.goal.targetDate));

    return active.slice(0, 3);
  }, [goals, timeSessions, tasks, occurrences, milestones, scheduleBlocks, selectedDate]);

  // What stands out (at most 2 items from generateDeterministicInsights)
  const standOutItems = useMemo(() => {
    return generateDeterministicInsights({
      todayTasksCompleted: taskMetrics.completed,
      todayTasksPlanned: taskMetrics.totalPlanned,
      todayHabitsCompleted: habitMetrics.completedCount,
      todayHabitsScheduled: habitMetrics.scheduledCount,
      todayTrackedMinutes,
      todayPlannedMinutes: schedMetrics.totalPlannedMinutes,
      topHabitStreak: topStreakHabit,
      activeGoals: goalsForSideColumn.map(({ goal, prog }) => ({
        title: goal.title,
        remaining: prog.remaining,
        unit: goal.unit,
      })),
    }).slice(0, 2);
  }, [
    taskMetrics,
    habitMetrics,
    todayTrackedMinutes,
    schedMetrics.totalPlannedMinutes,
    topStreakHabit,
    goalsForSideColumn,
  ]);

  // One natural summary sentence hiding zero-denominator parts
  const summarySentence = useMemo(() => {
    const doneClauses: string[] = [];
    if (taskMetrics.totalPlanned > 0) {
      doneClauses.push(`${taskMetrics.completed} of ${taskMetrics.totalPlanned} tasks`);
    }
    if (habitMetrics.scheduledCount > 0) {
      doneClauses.push(`${habitMetrics.completedCount} of ${habitMetrics.scheduledCount} habits`);
    }
    const trackedClause =
      todayTrackedMinutes > 0 ? `tracked ${formatDurationSpaced(todayTrackedMinutes)}` : null;

    if (doneClauses.length === 2 && trackedClause) {
      return `You have finished ${doneClauses[0]} and ${doneClauses[1]}, and ${trackedClause}.`;
    }
    if (doneClauses.length === 2) {
      return `You have finished ${doneClauses[0]} and ${doneClauses[1]}.`;
    }
    if (doneClauses.length === 1 && trackedClause) {
      return `You have finished ${doneClauses[0]} and ${trackedClause}.`;
    }
    if (doneClauses.length === 1) {
      return `You have finished ${doneClauses[0]}.`;
    }
    if (trackedClause) {
      return `You have ${trackedClause}.`;
    }
    return 'Nothing planned yet for this day.';
  }, [taskMetrics, habitMetrics, todayTrackedMinutes]);

  const dateHeading = useMemo(() => {
    const d = parseDate(selectedDate);
    const weekday = d.toLocaleDateString('en-GB', { weekday: 'long' });
    const day = d.getDate();
    const month = d.toLocaleDateString('en-GB', { month: 'long' });
    return `${weekday}, ${day} ${month}`;
  }, [selectedDate]);

  const rescheduleTargets: RescheduleTarget[] = useMemo(
    () => toRescheduleTargets(realToday, settings.weekStartDay, true),
    [realToday, settings.weekStartDay]
  );

  // Memoised row handlers
  const handleToggleTask = useCallback(
    (taskId: string) => {
      void toggleTaskStatus(taskId);
    },
    [toggleTaskStatus]
  );

  const handleOpenMoveTask = useCallback((task: Task) => {
    setMoveError(null);
    setMoveSubject({ kind: 'task', task });
  }, []);

  const handleOpenMoveBlock = useCallback((block: ScheduleBlock) => {
    setMoveError(null);
    setMoveSubject({ kind: 'block', block });
  }, []);

  const handleToggleHabit = useCallback(
    (habit: Habit) => {
      const occ = occMap.get(habit.id);
      const isDone = occ?.status === 'completed';
      const isDuration = habit.targetType === 'duration';
      const fullTarget = habit.targetQuantity || 1;
      void recordHabitOccurrence(
        habit.id,
        selectedDate,
        isDone ? 'missed' : 'completed',
        isDone ? 0 : isDuration ? 0 : fullTarget,
        isDone ? 0 : isDuration ? fullTarget : 0
      );
    },
    [occMap, recordHabitOccurrence, selectedDate]
  );

  const handleLogHabit = useCallback((habit: Habit) => {
    setHabitLogTarget(habit);
  }, []);

  const handleCatchUpMove = useCallback(
    (item: CatchUpItem) => {
      setMoveError(null);
      if (item.kind === 'task') {
        const task = tasks.find((t) => t.id === item.id);
        if (task) setMoveSubject({ kind: 'task', task });
      } else {
        const block = scheduleBlocks.find((b) => b.id === item.id);
        if (block) setMoveSubject({ kind: 'block', block });
      }
    },
    [tasks, scheduleBlocks]
  );

  const handleCatchUpDone = useCallback(
    (item: CatchUpItem) => {
      if (item.kind === 'task') {
        void toggleTaskStatus(item.id);
      } else {
        const block = scheduleBlocks.find((b) => b.id === item.id);
        if (block) {
          void updateScheduleBlock(block.id, {
            status: 'completed',
            actualDuration:
              block.actualDuration > 0 ? block.actualDuration : block.plannedDuration,
          });
        }
      }
    },
    [scheduleBlocks, toggleTaskStatus, updateScheduleBlock]
  );

  const handleCatchUpDrop = useCallback(
    (item: CatchUpItem) => {
      if (item.kind === 'task') {
        void updateTask(item.id, { status: 'cancelled' });
      } else {
        void updateScheduleBlock(item.id, { status: 'cancelled' });
      }
    },
    [updateTask, updateScheduleBlock]
  );

  const handleConfirmMove = useCallback(
    async ({ date, reason }: { date: string; reason?: RescheduleReason }) => {
      if (!moveSubject) return;
      setMoveError(null);

      if (moveSubject.kind === 'task') {
        const res = await rescheduleTask(moveSubject.task.id, date, reason);
        if (!res.ok) {
          setMoveError(res.error);
          return;
        }
        setMoveSubject(null);
        showToast(`Moved to ${formatShortDayHint(date)}.`, { undoSnapshot: res.snapshot });
      } else {
        const res = await rescheduleBlock(moveSubject.block.id, date, { reason });
        if (!res.ok) {
          setMoveError(res.error);
          return;
        }
        setMoveSubject(null);
        showToast(`Moved to ${formatShortDayHint(date)}.`, { undoSnapshot: res.snapshot });
      }
    },
    [moveSubject, rescheduleTask, rescheduleBlock, showToast]
  );

  const handleSelectRibbonBlock = useCallback((blockId: string) => {
    setEditingBlockId(blockId);
  }, []);

  const handleStartBlockTimer = useCallback(
    (block: ScheduleBlock) => {
      startTimer({
        title: block.title,
        category: block.category,
        linkedTaskId: block.linkedTaskId,
        linkedHabitId: block.linkedHabitId,
        linkedGoalId: block.linkedGoalId,
        linkedScheduleBlockId: block.id,
      });
    },
    [startTimer]
  );

  const handleStopTimer = useCallback(() => {
    void stopAndSaveTimer();
  }, [stopAndSaveTimer]);

  const editingBlock = useMemo(
    () => (editingBlockId ? todayBlocks.find((b) => b.id === editingBlockId) ?? null : null),
    [editingBlockId, todayBlocks]
  );

  return (
    <div className="space-y-7 pb-10">
      {/* 1. Productivity Cockpit Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-brand-400">
            {dateHeading}
          </div>
          <h1 className="font-display text-[28px] sm:text-[32px] font-semibold tracking-tight text-ink leading-tight">
            Productivity Cockpit
          </h1>
          <p className="text-sm text-ink-soft leading-relaxed tnum">
            {summarySentence}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setQuickAddType('schedule');
              setQuickAddOpen(true);
            }}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control border border-line bg-surface hover:bg-rail text-ink text-sm font-medium transition-colors duration-150"
          >
            <CalendarClock className="w-4 h-4 text-brand-400" />
            <span>Plan block</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control border border-line bg-surface hover:bg-rail text-ink text-sm font-medium transition-colors duration-150"
          >
            <span>Daily review</span>
          </button>
        </div>
      </div>

      {/* 2. 4 KPI Stat Cards Row */}
      <section aria-label="Daily overview metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Productivity Score */}
        <button
          type="button"
          onClick={() => setScoreModalOpen(true)}
          className="surface-flat p-4 text-left flex flex-col justify-between gap-2.5 hover:border-brand-400/50 transition-colors duration-150 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-soft">Productivity score</span>
            <span className="w-8 h-8 rounded-control bg-brand-950 text-brand-400 flex items-center justify-center shrink-0">
              <Award className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline gap-1.5 tnum">
            <span className="font-display text-3xl font-semibold text-ink">
              {scoreResult.isInsufficientData || scoreResult.score === null
                ? '—'
                : `${Math.round(scoreResult.score)}%`}
            </span>
            {!scoreResult.isInsufficientData && scoreResult.score !== null && (
              <span className="text-xs text-ink-soft">/ 100</span>
            )}
          </div>
          <div className="text-xs text-ink-soft tnum">
            {scoreResult.isInsufficientData || scoreResult.score === null
              ? 'Plan tasks or habits to score today'
              : `Tasks ${taskMetrics.rate === null ? '—' : `${Math.round(taskMetrics.rate)}%`} · Habits ${habitMetrics.rate === null ? '—' : `${Math.round(habitMetrics.rate)}%`} · Plan ${schedMetrics.adherenceRate === null ? '—' : `${Math.round(schedMetrics.adherenceRate)}%`}`}
          </div>
        </button>

        {/* KPI 2: Tasks Completed */}
        <button
          type="button"
          onClick={() => onNavigate('tasks')}
          className="surface-flat p-4 text-left flex flex-col justify-between gap-2.5 hover:border-sky-400/50 transition-colors duration-150 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-soft">Tasks completed</span>
            <span className="w-8 h-8 rounded-control bg-sky-950 text-sky-400 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline gap-1.5 tnum">
            <span className="font-display text-3xl font-semibold text-ink">
              {taskMetrics.completed}
            </span>
            <span className="text-sm text-ink-soft">/ {taskMetrics.totalPlanned}</span>
          </div>
          <div className="space-y-1.5" data-ready={ready}>
            <div className="relative h-1.5 rounded-full bg-rail overflow-hidden">
              <div
                className="waterline__fill h-full rounded-full bg-sky-500"
                style={{ '--w': `${Math.min(100, Math.round(taskMetrics.rate ?? 0))}%` } as CSSProperties}
              />
            </div>
            <div className="text-xs text-ink-soft tnum">
              {taskMetrics.totalPlanned === 0 || taskMetrics.rate === null
                ? 'No tasks due today'
                : `${Math.round(taskMetrics.rate)}% completion rate`}
            </div>
          </div>
        </button>

        {/* KPI 3: Habits Kept */}
        <button
          type="button"
          onClick={() => onNavigate('habits')}
          className="surface-flat p-4 text-left flex flex-col justify-between gap-2.5 hover:border-emerald-400/50 transition-colors duration-150 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-soft">Habits kept</span>
            <span className="w-8 h-8 rounded-control bg-emerald-950 text-emerald-400 flex items-center justify-center shrink-0">
              <Flame className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline gap-1.5 tnum">
            <span className="font-display text-3xl font-semibold text-ink">
              {habitMetrics.completedCount}
            </span>
            <span className="text-sm text-ink-soft">/ {habitMetrics.scheduledCount}</span>
          </div>
          <div className="space-y-1.5" data-ready={ready}>
            <div className="relative h-1.5 rounded-full bg-rail overflow-hidden">
              <div
                className="waterline__fill h-full rounded-full bg-emerald-500"
                style={{ '--w': `${Math.min(100, Math.round(habitMetrics.rate ?? 0))}%` } as CSSProperties}
              />
            </div>
            <div className="text-xs text-ink-soft tnum truncate">
              {habitMetrics.scheduledCount === 0 || habitMetrics.rate === null
                ? 'No habits scheduled'
                : topStreakHabit && topStreakHabit.streak > 0
                ? `${Math.round(habitMetrics.rate)}% · ${topStreakHabit.streak}d top streak`
                : `${Math.round(habitMetrics.rate)}% consistency today`}
            </div>
          </div>
        </button>

        {/* KPI 4: Working Time */}
        <button
          type="button"
          onClick={() => onNavigate('planner')}
          className="surface-flat p-4 text-left flex flex-col justify-between gap-2.5 hover:border-violet-400/50 transition-colors duration-150 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-soft">Working time</span>
            <span className="w-8 h-8 rounded-control bg-violet-950 text-violet-400 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-baseline gap-1.5 tnum">
            <span className="font-display text-3xl font-semibold text-ink">
              {formatDuration(todayTrackedMinutes)}
            </span>
          </div>
          <div className="text-xs text-ink-soft tnum">
            {workingTimeMetrics.totalPlannedMinutes > 0
              ? `of ${formatDuration(workingTimeMetrics.totalPlannedMinutes)} planned (${
                  workingTimeMetrics.varianceMinutes >= 0 ? '+' : '-'
                }${formatDuration(Math.abs(workingTimeMetrics.varianceMinutes))})`
              : todayBlocks.length > 0
              ? `${todayBlocks.length} blocks scheduled today`
              : 'No blocks planned yet'}
          </div>
        </button>
      </section>

      {/* Main 2-column layout: ~720px primary + 320px quiet side column */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,720px)_minmax(260px,320px)] gap-8 lg:gap-10 items-start">
        {/* Primary Column */}
        <div className="space-y-8 min-w-0">
          {/* Active Focus Strip (only shown when a timer is running or a block is scheduled today) */}
          {(activeTimer || currentBlock) && (
            <section aria-label="Active focus" className="space-y-2">
              <div className="surface p-4">
                {activeTimer ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="text-xs font-medium text-brand-400">Active timer</div>
                      <h2 className="font-display text-base font-semibold text-ink truncate">
                        {activeTimer.title}
                      </h2>
                      <NowPanelTimerElapsed isPaused={activeTimer.isPaused} />
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {activeTimer.isPaused ? (
                        <button
                          type="button"
                          onClick={resumeTimer}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors duration-150"
                        >
                          <Play className="w-4 h-4" />
                          <span>Resume</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={pauseTimer}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control border border-line bg-canvas hover:bg-rail text-ink text-sm font-medium transition-colors duration-150"
                        >
                          <Pause className="w-4 h-4" />
                          <span>Pause</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleStopTimer}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control border border-line bg-canvas hover:bg-rail text-ink text-sm font-medium transition-colors duration-150"
                      >
                        <Square className="w-3.5 h-3.5 text-rose-400" />
                        <span>Stop and save</span>
                      </button>
                    </div>
                  </div>
                ) : currentBlock ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs text-ink-soft tnum">
                        <span className="font-medium text-brand-400">Scheduled</span>
                        <span>
                          {currentBlock.startTime}–{currentBlock.endTime}
                        </span>
                        <span>{formatDuration(currentBlock.plannedDuration)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectRibbonBlock(currentBlock.id)}
                        className="font-display text-base font-semibold text-ink hover:text-brand-400 transition-colors duration-150 truncate block text-left"
                      >
                        {currentBlock.title}
                      </button>
                      {currentBlock.actualDuration > 0 && (
                        <p className="text-xs text-ink-soft tnum">
                          {formatDurationSpaced(currentBlock.actualDuration)} tracked
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStartBlockTimer(currentBlock)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors duration-150"
                      >
                        <Play className="w-4 h-4" />
                        <span>Start timer</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updateScheduleBlock(currentBlock.id, {
                            status: 'completed',
                            actualDuration:
                              currentBlock.actualDuration > 0
                                ? currentBlock.actualDuration
                                : currentBlock.plannedDuration,
                          })
                        }
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control border border-line bg-canvas hover:bg-rail text-ink text-sm font-medium transition-colors duration-150"
                      >
                        <Check className="w-4 h-4 text-emerald-400" />
                        <span>Mark done</span>
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>

              {nextBlock && (
                <p className="text-xs text-ink-soft tnum px-1">
                  Next: <span className="text-ink font-medium">{nextBlock.title}</span>, {nextBlock.startTime}
                </p>
              )}
            </section>
          )}

          {/* Catch up (only rendered when overdue tasks or slipped blocks exist) */}
          {catchUpItems.length > 0 && (
            <section aria-label="Catch up" className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-ink flex items-center gap-2">
                  <span>Catch up</span>
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft tnum">
                    <span className="w-2 h-2 rounded-full bg-rose-400" aria-hidden="true" />
                    {catchUpItems.length}
                  </span>
                </h2>
              </div>

              <ul className="divide-y divide-line border-t border-b border-line">
                <AnimatePresence initial={false}>
                  {catchUpItems.map((item) => (
                    <CatchUpRow
                      key={`${item.kind}:${item.id}`}
                      item={item}
                      onMove={handleCatchUpMove}
                      onDone={handleCatchUpDone}
                      onDrop={handleCatchUpDrop}
                    />
                  ))}
                </AnimatePresence>
              </ul>
            </section>
          )}

          {/* 5. Tasks due today */}
          <section aria-label="Tasks due today" className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-ink">
                Tasks due today
              </h2>
              <button
                type="button"
                onClick={() => {
                  setQuickAddType('task');
                  setQuickAddOpen(true);
                }}
                className="min-h-[36px] px-2.5 rounded-control text-sm font-medium text-brand-400 hover:bg-rail transition-colors"
              >
                Add task
              </button>
            </div>

            {todayTasks.length === 0 ? (
              <div className="py-5 border-t border-line flex items-center justify-between gap-4">
                <p className="text-sm text-ink-soft">Nothing due today.</p>
                <button
                  type="button"
                  onClick={() => {
                    setQuickAddType('task');
                    setQuickAddOpen(true);
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-control border border-line bg-surface hover:bg-rail text-sm font-medium text-ink transition-colors"
                >
                  Add task
                </button>
              </div>
            ) : (
              <div>
                <ul className="divide-y divide-line border-t border-b border-line">
                  <AnimatePresence initial={false}>
                    {openTodayTasks.map((task) => (
                      <TodayTaskRow
                        key={task.id}
                        task={task}
                        onToggle={handleToggleTask}
                        onMove={handleOpenMoveTask}
                      />
                    ))}
                  </AnimatePresence>
                </ul>

                {openTodayTasks.length === 0 && completedTodayTasks.length > 0 && (
                  <p className="py-3 text-sm text-ink-soft">
                    All tasks for today are done.
                  </p>
                )}

                {completedTodayTasks.length > 0 && (
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() => setShowCompletedTasks((v) => !v)}
                      className="min-h-[36px] text-xs font-medium text-ink-soft hover:text-ink transition-colors tnum"
                    >
                      {showCompletedTasks
                        ? `Hide finished (${completedTodayTasks.length})`
                        : `Show finished (${completedTodayTasks.length})`}
                    </button>

                    {showCompletedTasks && (
                      <ul className="mt-1 divide-y divide-line border-t border-line">
                        {completedTodayTasks.map((task) => (
                          <TodayTaskRow
                            key={task.id}
                            task={task}
                            onToggle={handleToggleTask}
                            onMove={handleOpenMoveTask}
                          />
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 6. Habits today */}
          <section aria-label="Habits today" className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-ink">
                Habits today
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('habits')}
                className="min-h-[36px] px-2.5 rounded-control text-sm font-medium text-ink-soft hover:text-ink hover:bg-rail transition-colors"
              >
                All habits
              </button>
            </div>

            {todayHabits.length === 0 ? (
              <div className="py-5 border-t border-line flex items-center justify-between gap-4">
                <p className="text-sm text-ink-soft">
                  No habits yet. Start with one you can do daily.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuickAddType('habit');
                    setQuickAddOpen(true);
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-control border border-line bg-surface hover:bg-rail text-sm font-medium text-ink transition-colors shrink-0"
                >
                  Add habit
                </button>
              </div>
            ) : (
              <div className="divide-y divide-line border-t border-b border-line">
                {todayHabits.map((habit) => (
                  <TodayHabitRow
                    key={habit.id}
                    habit={habit}
                    occurrence={occMap.get(habit.id)}
                    streak={habitStreakMap.get(habit.id) ?? 0}
                    onToggle={handleToggleHabit}
                    onLog={handleLogHabit}
                  />
                ))}
              </div>
            )}
          </section>
        </div>

        {/* 6. Quiet Side Column (320px on desktop) */}
        <aside className="space-y-8 min-w-0">
          {/* Goals this month */}
          <section aria-label="Goals this month" className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-ink">
                Goals this month
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('goals')}
                className="min-h-[36px] text-sm font-medium text-ink-soft hover:text-ink transition-colors"
              >
                All goals
              </button>
            </div>

            {goalsForSideColumn.length === 0 ? (
              <div className="py-4 border-t border-line space-y-2.5">
                <p className="text-sm text-ink-soft">No active goals yet.</p>
                <button
                  type="button"
                  onClick={() => {
                    setQuickAddType('goal');
                    setQuickAddOpen(true);
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-control border border-line bg-surface hover:bg-rail text-sm font-medium text-ink transition-colors"
                >
                  Add goal
                </button>
              </div>
            ) : (
              <div className="divide-y divide-line border-t border-line">
                {goalsForSideColumn.map(({ goal, prog, pace }) => {
                  const paceHint =
                    pace.daysLeft < 0
                      ? 'Deadline passed.'
                      : pace.dailyNeeded !== null && pace.dailyNeeded > 0
                      ? `Do about ${formatPaceAmount(pace.dailyNeeded, goal.unit)} a day to stay on pace.`
                      : null;

                  return (
                    <div key={goal.id} className="py-3.5 space-y-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onNavigate('goals')}
                          className="text-sm font-medium text-ink hover:text-brand-400 text-left truncate transition-colors"
                        >
                          {goal.title}
                        </button>
                        <span className="text-xs font-medium text-ink tnum shrink-0">
                          {Math.round(prog.percentage)}%
                        </span>
                      </div>

                      <Waterline
                        percent={prog.percentage}
                        expectedPercent={pace.expectedPercent}
                        status={pace.status}
                        label={goal.title}
                      />

                      <div className="flex items-center justify-between gap-2 text-xs text-ink-soft">
                        <span>{PACE_COPY[pace.status]}</span>
                        <span className="tnum">
                          {prog.currentValue} of {goal.targetValue} {goal.unit}
                        </span>
                      </div>

                      {paceHint && (
                        <p className="text-xs text-ink-soft leading-relaxed">
                          {paceHint}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* What stands out (at most 2 items) */}
          {standOutItems.length > 0 && (
            <section aria-label="What stands out" className="space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-ink">
                What stands out
              </h2>
              <ul className="divide-y divide-line border-t border-line">
                {standOutItems.map((text) => (
                  <li key={text} className="py-2.5 text-sm text-ink-soft leading-relaxed">
                    {text}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Quiet utility links */}
          <div className="pt-2 border-t border-line flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            {settings.showProductivityScore && (
              <button
                type="button"
                onClick={() => setScoreModalOpen(true)}
                className="min-h-[36px] text-ink-soft hover:text-ink underline-offset-4 hover:underline transition-colors"
              >
                How is today scored?
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="min-h-[36px] text-ink-soft hover:text-ink underline-offset-4 hover:underline transition-colors"
            >
              Review today
            </button>
          </div>
        </aside>
      </div>

      {/* Move sheet for Catch up & Today tasks/blocks */}
      <RescheduleSheet
        open={Boolean(moveSubject)}
        title={
          moveSubject?.kind === 'task'
            ? moveSubject.task.title
            : moveSubject?.kind === 'block'
            ? moveSubject.block.title
            : 'Move item'
        }
        subtitle={
          moveSubject?.kind === 'task'
            ? 'Choose a new due date'
            : 'Choose a new day (placed in the first free slot)'
        }
        today={realToday}
        targets={rescheduleTargets}
        error={moveError}
        onConfirm={handleConfirmMove}
        onClose={() => {
          setMoveSubject(null);
          setMoveError(null);
        }}
      />

      {/* Block edit sheet when clicking a block in the Day Ribbon */}
      <TodayBlockSheet
        block={editingBlock}
        onClose={() => setEditingBlockId(null)}
        onSave={updateScheduleBlock}
        onStartTimer={handleStartBlockTimer}
        onMove={handleOpenMoveBlock}
        onReset={resetScheduleBlock}
        onDelete={(id) => setDeleteBlockId(id)}
      />

      {/* Quantity / duration habit input sheet */}
      <TodayHabitLogSheet
        habit={habitLogTarget}
        date={selectedDate}
        occurrence={habitLogTarget ? occMap.get(habitLogTarget.id) : undefined}
        onClose={() => setHabitLogTarget(null)}
        onSave={recordHabitOccurrence}
      />

      {/* Score transparency modal */}
      <ScoreModal
        isOpen={scoreModalOpen}
        onClose={() => setScoreModalOpen(false)}
        score={scoreResult.score}
        breakdown={scoreResult.breakdown}
        isInsufficientData={scoreResult.isInsufficientData}
      />

      {/* Delete schedule block confirmation */}
      <ConfirmModal
        isOpen={Boolean(deleteBlockId)}
        title="Delete block"
        message="Remove this scheduled block from today's plan? Linked tasks stay in your task list."
        confirmLabel="Delete"
        isDestructive
        onConfirm={async () => {
          if (deleteBlockId) {
            await deleteScheduleBlock(deleteBlockId);
            setDeleteBlockId(null);
          }
        }}
        onCancel={() => setDeleteBlockId(null)}
      />
    </div>
  );
});
