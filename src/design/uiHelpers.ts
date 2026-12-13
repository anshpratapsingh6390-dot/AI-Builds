import type { Variants } from 'motion/react';
import type {
  Goal,
  Habit,
  HabitOccurrence,
  ScheduleBlock,
  ScheduleBlockStatus,
  TaskStatus,
} from '../types';
import { parseDate } from '../utils/dateUtils';
import {
  buildDaySeries,
  goalPace,
  habitConsistency,
  type DataBundle,
  type DayPoint,
  type PaceStatus,
  type WeekdayStat,
} from './analytics';
import { duration, tween } from './motion';
import { quickTargets, type RescheduleEntry } from './reschedule';
import type { RescheduleTarget } from './RescheduleSheet';

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const FULL_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** Formats "2026-12-13" -> "Sun, 13 Dec". */
export function formatShortDayHint(iso: string): string {
  if (!iso || iso.length < 10) return iso;
  const d = parseDate(iso);
  return `${SHORT_WEEKDAYS[d.getDay()]}, ${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`;
}

const TARGET_LABELS: Record<'tomorrow' | 'weekend' | 'next_week', string> = {
  tomorrow: 'Tomorrow',
  weekend: 'Weekend',
  next_week: 'Next week',
};

/** Wraps verbatim `quickTargets` into labeled `RescheduleTarget[]` for `RescheduleSheet`. */
export function toRescheduleTargets(
  today: string,
  weekStartDay: 0 | 1 = 1,
  includeToday = false
): RescheduleTarget[] {
  const base = quickTargets(today, weekStartDay).map((t) => ({
    id: t.id,
    label: TARGET_LABELS[t.id],
    date: t.date,
    hint: formatShortDayHint(t.date),
  }));
  if (!includeToday) return base;
  return [
    { id: 'today', label: 'Today', date: today, hint: formatShortDayHint(today) },
    ...base,
  ];
}

export interface RescheduleUndoSnapshot {
  kind: 'task' | 'block' | 'carry_over';
  taskBefore?: {
    id: string;
    dueDate?: string;
    status: TaskStatus;
    delayReason?: string;
    historyLength: number;
  };
  blocksBefore?: Array<{
    id: string;
    date: string;
    startTime: string;
    endTime: string;
    status: ScheduleBlockStatus;
    historyLength: number;
  }>;
}

export interface CarryOverPreview {
  moved: Array<{
    block: ScheduleBlock;
    startTime: string;
    endTime: string;
    patch: Partial<ScheduleBlock> & { rescheduleHistory: RescheduleEntry[] };
  }>;
  unplaced: Array<{ block: ScheduleBlock; error: string }>;
}

/** Right-side drawer slide variant (24px on X with the design pack tween). */
export const drawerVariants: Variants = {
  hidden: { opacity: 0, x: 24 },
  visible: { opacity: 1, x: 0, transition: tween.base },
  exit: { opacity: 0, x: 24, transition: { duration: duration.fast } },
};

export interface GoalPaceDetail {
  expectedPercent: number;
  delta: number;
  status: PaceStatus;
  daysLeft: number;
  daysTotal: number;
  remainingValue: number;
  dailyNeeded: number;
}

/** Computes verbatim `goalPace` plus day-window details for UI display. */
export function computeGoalPace(
  goal: Pick<Goal, 'startDate' | 'targetDate' | 'targetValue' | 'currentValue' | 'status'>,
  percent: number,
  today: string
): GoalPaceDetail {
  const effectivePercent = goal.status === 'completed' ? 100 : percent;
  const base = goalPace(goal.startDate, goal.targetDate, effectivePercent, today);
  const startMs = parseDate(goal.startDate).getTime();
  const targetMs = parseDate(goal.targetDate).getTime();
  const todayMs = parseDate(today).getTime();
  const daysTotal = Math.max(1, Math.round((targetMs - startMs) / 86_400_000));
  const daysLeft = Math.round((targetMs - todayMs) / 86_400_000);
  const remainingValue = Math.max(0, (goal.targetValue || 0) - (goal.currentValue || 0));
  const effectiveDays = today < goal.startDate ? daysTotal : Math.max(1, daysLeft);
  const dailyNeeded = remainingValue > 0 && daysLeft >= 0 ? remainingValue / effectiveDays : 0;
  return {
    ...base,
    daysLeft,
    daysTotal,
    remainingValue,
    dailyNeeded,
  };
}

export interface HabitStripSummary {
  habitId: string;
  name: string;
  scheduled: number;
  score: number;
  /** Whole percentage 0..100, or null when no days were scheduled. */
  rate: number | null;
  currentStreak: number;
  bestStreakInRange: number;
  points: DayPoint[];
}

/** Single-habit consistency + daily tide strip points using verbatim `analytics.ts`. */
export function buildHabitStrip(
  habit: Habit,
  occurrences: HabitOccurrence[],
  from: string,
  to: string,
  today: string
): HabitStripSummary {
  const [summary] = habitConsistency([habit], occurrences, from, to, today);
  const points = buildDaySeries(from, to, {
    tasks: [],
    habits: [habit],
    occurrences,
    timeSessions: [],
    scheduleBlocks: [],
  });

  // Compute current streak ending at the latest scheduled day <= today
  let currentStreak = 0;
  for (let i = points.length - 1; i >= 0; i--) {
    const p = points[i];
    if (p.date > today) continue;
    if (p.habitsScheduled === 0) continue; // unscheduled or skipped day does not break streak
    if (p.habitsScore >= 1) {
      currentStreak += 1;
    } else {
      break;
    }
  }

  return {
    habitId: habit.id,
    name: habit.name,
    scheduled: summary?.scheduled ?? 0,
    score: summary?.score ?? 0,
    rate: summary && summary.rate !== null ? Math.round(summary.rate * 100) : null,
    currentStreak,
    bestStreakInRange: summary?.bestStreak ?? 0,
    points,
  };
}

export function buildDayPoint(date: string, data: DataBundle): DayPoint {
  return buildDaySeries(date, date, data)[0];
}

export function bestWeekdayOf(
  weekdays: WeekdayStat[]
): { weekday: number; label: string; avgLevel: number; days: number } | null {
  const candidates = weekdays.filter((w) => w.avgLevel !== null && w.days > 0);
  if (candidates.length === 0) return null;
  const best = [...candidates].sort((a, b) => (b.avgLevel ?? 0) - (a.avgLevel ?? 0))[0];
  return {
    weekday: best.weekday,
    label: FULL_WEEKDAYS[best.weekday] ?? 'Day',
    avgLevel: best.avgLevel ?? 0,
    days: best.days,
  };
}
