import {
  Goal,
  GoalActivityLink,
  GoalCompletionEvent,
  GoalCompletionType,
  GoalMilestone,
  GoalProgressMethod,
  GoalStatus,
  Habit,
  HabitOccurrence,
  ScheduleBlock,
  Task,
  TimeSession,
} from '../types';
import { formatDateIso, parseDate, timeToMinutes, calculateScheduleDuration, getTodayDateString } from './dateUtils';

/**
 * Extracts the LOCAL YYYY-MM-DD date of a TimeSession's startTime ISO string.
 * Prevents evening sessions (whose UTC timestamp falls on the next day) from
 * vanishing from today's Working Time and Time Log.
 */
export function getTimeSessionLocalDate(startTime?: string | null): string {
  if (!startTime) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(startTime)) return startTime;
  const parsed = new Date(startTime);
  if (!Number.isNaN(parsed.getTime())) {
    return formatDateIso(parsed);
  }
  return startTime.slice(0, 10);
}

/**
 * Computes proportional completion weight (0..1) for a habit occurrence, or null if skipped.
 * Mirrors occurrenceScore in src/design/analytics.ts so Today KPIs and Progress agree.
 */
export function getHabitOccurrenceCredit(habit: Habit, occ?: HabitOccurrence): number | null {
  if (!occ) return 0;
  switch (occ.status) {
    case 'completed':
      return 1;
    case 'skipped':
      return null;
    case 'missed':
      return 0;
    case 'partial': {
      const target = habit.targetQuantity || 0;
      if (target > 0 && habit.targetType === 'duration') {
        const val = occ.completedDuration || occ.completedQuantity || 0;
        return Math.max(0, Math.min(1, val / target));
      }
      if (target > 0 && (habit.targetType === 'quantity' || habit.targetType === 'count')) {
        const val = occ.completedQuantity || occ.completedDuration || 0;
        return Math.max(0, Math.min(1, val / target));
      }
      return 0.5;
    }
    default:
      return 0;
  }
}

/**
 * Checks if a habit is scheduled on a given date.
 */
export function isHabitScheduledOnDate(habit: Habit, dateStr: string): boolean {
  if (habit.isArchived) return false;
  if (habit.startDate && dateStr < habit.startDate) return false;
  if (habit.endDate && dateStr > habit.endDate) return false;

  const date = parseDate(dateStr);
  const dayOfWeek = date.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat

  switch (habit.frequency) {
    case 'daily':
      return true;
    case 'weekdays':
      return dayOfWeek >= 1 && dayOfWeek <= 5;
    case 'weekends':
      return dayOfWeek === 0 || dayOfWeek === 6;
    case 'custom_days':
      return habit.selectedWeekdays?.includes(dayOfWeek) ?? false;
    default:
      return true;
  }
}

/**
 * Calculates current streak and best streak for a habit.
 * Streak rules:
 * - Unscheduled days do NOT break a streak.
 * - If today is scheduled and not yet completed, it does not break the streak accumulated up to yesterday.
 * - If a past scheduled day has no completed occurrence, the streak is broken.
 */
export function calculateHabitStreak(
  habit: Habit,
  occurrences: HabitOccurrence[],
  referenceDateStr: string
): { currentStreak: number; bestStreak: number; totalCompletions: number } {
  const occMap = new Map<string, HabitOccurrence>();
  for (const occ of occurrences) {
    if (occ.habitId === habit.id) {
      occMap.set(occ.date, occ);
    }
  }

  // Count total completions across all time
  let totalCompletions = 0;
  for (const occ of occMap.values()) {
    if (occ.status === 'completed' || occ.status === 'partial') {
      totalCompletions++;
    }
  }

  const startDate = habit.startDate ? parseDate(habit.startDate) : parseDate('2020-01-01');
  const refDate = parseDate(referenceDateStr);

  // If start date is after reference date, streak is 0
  if (startDate > refDate) {
    return { currentStreak: 0, bestStreak: 0, totalCompletions };
  }

  // Calculate current streak going backward from referenceDate
  let currentStreak = 0;
  let curr = new Date(refDate.getTime());
  let checkedToday = false;

  while (curr >= startDate) {
    const dStr = formatDateIso(curr);
    const scheduled = isHabitScheduledOnDate(habit, dStr);

    if (scheduled) {
      const occ = occMap.get(dStr);
      const isCompleted = occ && occ.status === 'completed';
      const isSkipped = occ && occ.status === 'skipped';

      if (dStr === referenceDateStr && !checkedToday) {
        checkedToday = true;
        if (isCompleted) {
          currentStreak++;
        }
        // If not completed or skipped today, we don't break the streak yet
      } else if (!isSkipped) {
        if (isCompleted) {
          currentStreak++;
        } else {
          // Missed scheduled day -> breaks current streak
          break;
        }
      }
    }
    // If not scheduled or skipped, continue without breaking streak
    curr.setDate(curr.getDate() - 1);
  }

  // Calculate best streak across entire history up to referenceDate
  let bestStreak = 0;
  let runningStreak = 0;
  const loopDate = new Date(startDate.getTime());

  while (loopDate <= refDate) {
    const dStr = formatDateIso(loopDate);
    if (isHabitScheduledOnDate(habit, dStr)) {
      const occ = occMap.get(dStr);
      if (occ && occ.status === 'completed') {
        runningStreak++;
        if (runningStreak > bestStreak) {
          bestStreak = runningStreak;
        }
      } else if (occ && occ.status === 'skipped') {
        // Skipped days are neutral and do not break an active streak
      } else {
        runningStreak = 0;
      }
    }
    loopDate.setDate(loopDate.getDate() + 1);
  }

  bestStreak = Math.max(bestStreak, currentStreak);

  return { currentStreak, bestStreak, totalCompletions };
}

export interface DayConsistencyStatus {
  date: string;
  dayLabel: string;
  dayNum: number;
  isScheduled: boolean;
  isCompleted: boolean;
  isPartial: boolean;
  quantity?: number;
}

/**
 * Calculates 7-day habit consistency rate and chronological day breakdown.
 * Considers only scheduled days in the denominator according to the habit's frequency.
 */
export function calculate7DayHabitConsistency(
  habit: Habit,
  occurrences: HabitOccurrence[],
  referenceDateStr: string
): {
  scheduledDays: number;
  completedDays: number;
  rate: number;
  days: DayConsistencyStatus[];
} {
  const refDate = parseDate(referenceDateStr);
  const days: DayConsistencyStatus[] = [];
  let scheduledDays = 0;
  let completedWeight = 0;

  const occMap = new Map<string, HabitOccurrence>();
  for (const occ of occurrences) {
    if (occ.habitId === habit.id) {
      occMap.set(occ.date, occ);
    }
  }

  // 7 days ending on referenceDateStr (chronological from refDate - 6 to refDate)
  for (let i = 6; i >= 0; i--) {
    const d = new Date(refDate.getTime());
    d.setDate(d.getDate() - i);
    const dStr = formatDateIso(d);
    const dayLabel = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
    const isScheduled = isHabitScheduledOnDate(habit, dStr);
    const occ = occMap.get(dStr);
    const isCompleted = occ?.status === 'completed';
    const isPartial = occ?.status === 'partial';

    if (isScheduled) {
      const credit = getHabitOccurrenceCredit(habit, occ);
      if (credit !== null) {
        scheduledDays++;
        completedWeight += credit;
      }
    }

    days.push({
      date: dStr,
      dayLabel,
      dayNum: d.getDate(),
      isScheduled,
      isCompleted: !!isCompleted,
      isPartial: !!isPartial,
      quantity: occ?.completedQuantity,
    });
  }

  const rate = scheduledDays > 0 ? Math.min(100, Math.round((completedWeight / scheduledDays) * 100)) : 0;

  return {
    scheduledDays,
    completedDays: Math.floor(completedWeight),
    rate,
    days,
  };
}

/**
 * Task completion rate = Completed / Eligible Planned * 100.
 * Cancelled tasks are excluded from denominator.
 * Skipped tasks are included in denominator.
 */
export function calculateTaskCompletionRate(tasks: Task[]): {
  rate: number | null;
  totalPlanned: number;
  completed: number;
  inProgress: number;
  remaining: number;
  overdue: number;
} {
  const eligible = tasks.filter((t) => t.status !== 'cancelled');
  const totalPlanned = eligible.length;
  const completed = eligible.filter((t) => t.status === 'completed').length;
  const inProgress = eligible.filter((t) => t.status === 'in_progress').length;
  const remaining = eligible.filter((t) => t.status === 'not_started' || t.status === 'in_progress').length;
  
  // Overdue count: not completed/cancelled, and has dueDate < today
  const overdue = eligible.filter((t) => {
    if (t.status === 'completed' || t.status === 'skipped') return false;
    if (!t.dueDate) return false;
    return t.dueDate < formatDateIso(new Date());
  }).length;

  if (totalPlanned === 0) {
    return { rate: null, totalPlanned: 0, completed: 0, inProgress: 0, remaining: 0, overdue };
  }

  const rate = Math.round((completed / totalPlanned) * 100);
  return { rate, totalPlanned, completed, inProgress, remaining, overdue };
}

/**
 * Unified Credited Block Time details.
 */
export interface CreditedBlockTime {
  blockId: string;
  blockTitle: string;
  category: string;
  plannedMinutes: number;
  actualTimerMinutes: number;
  actualSpentMinutes: number;
  creditedMinutes: number;
  includeInWorkingTime: boolean;
  status: ScheduleBlock['status'];
  source: 'timer' | 'actual_recorded' | 'planned_completion' | 'excluded' | 'none';
}

/**
 * Unified Working Time Metrics for a single date.
 */
export interface DayWorkingTimeMetrics {
  totalTrackedMinutes: number;           // Total credited productive working time
  totalPlannedMinutes: number;           // Productive planned duration (activities with includeInWorkingTime)
  totalScheduledMinutes: number;         // Total planned duration of ALL scheduled activities (e.g. 5h)
  completedPlannedMinutes: number;       // Productive planned time of completed blocks
  remainingScheduledMinutes: number;     // Productive planned time of incomplete blocks
  varianceMinutes: number;               // Productive Time Variance = totalTrackedMinutes - totalPlannedMinutes
  scheduleCreditedMinutes: number;       // Productive credited time from schedule blocks
  standaloneSessionMinutes: number;      // Productive minutes from independent time sessions
  blockBreakdown: CreditedBlockTime[];
  categoryBreakdown: Map<string, number>;
}

/**
 * Calculates unified credited working time for a specific date according to strict rules:
 * Rule A: Completed and selected -> Credited = planned duration (if no timer) or timer duration
 * Rule B: Completed but not selected -> Credited = 0
 * Rule C: Incomplete but selected -> Credited = timer duration (if used) or 0
 * Rule D: Incomplete and not selected -> Credited = 0
 * Rule E: Completed and selected with timer -> Credited = timer duration (no double counting)
 * Standalone sessions and manual entries: Credited without double counting.
 */
export function calculateCreditedWorkingTime(
  dateStr: string,
  scheduleBlocks: ScheduleBlock[],
  timeSessions: TimeSession[],
  tasks: Task[] = []
): DayWorkingTimeMetrics {
  // 1. Filter schedule blocks for dateStr (excluding cancelled)
  const dayBlocks = scheduleBlocks.filter(
    (b) => b.date === dateStr && b.status !== 'cancelled'
  );

  // 2. Filter time sessions for dateStr (using local date so evening sessions don't cross UTC midnight)
  const daySessions = timeSessions.filter((s) => {
    if (s.startTime && getTimeSessionLocalDate(s.startTime) === dateStr) return true;
    if ((s as any).date && (s as any).date === dateStr) return true;
    return false;
  });

  const seenSessionIds = new Set<string>();
  const categoryBreakdown = new Map<string, number>();

  let totalScheduledMinutes = 0;
  let totalPlannedMinutes = 0; // Productive planned duration
  let completedPlannedMinutes = 0;
  let remainingScheduledMinutes = 0;
  let scheduleCreditedMinutes = 0;

  const blockBreakdown: CreditedBlockTime[] = [];

  for (const block of dayBlocks) {
    const isIncluded = block.includeInWorkingTime !== false; // Default true for legacy records

    const planned =
      block.plannedDuration ||
      calculateScheduleDuration(block.startTime, block.endTime, block.endsNextDay);
    
    totalScheduledMinutes += planned;

    if (isIncluded) {
      totalPlannedMinutes += planned;
      if (block.status === 'completed') {
        completedPlannedMinutes += planned;
      } else {
        remainingScheduledMinutes += planned;
      }
    }

    // Find time sessions matching this block (via block id, linked task id, or matching title)
    const matchingSessions = daySessions.filter(
      (s) =>
        s.linkedScheduleBlockId === block.id ||
        (block.linkedTaskId && s.linkedTaskId === block.linkedTaskId) ||
        s.title.trim().toLowerCase() === block.title.trim().toLowerCase()
    );

    // Mark sessions as seen so they are never treated as standalone sessions
    matchingSessions.forEach((s) => seenSessionIds.add(s.id));
    const timerMins = matchingSessions.reduce(
      (sum, s) => sum + (s.durationMinutes ?? (s as any).duration ?? 0),
      0
    );

    const actualRecorded = timerMins > 0 ? timerMins : (block.actualDuration || 0);
    const actualSpent = actualRecorded > 0 ? actualRecorded : (block.status === 'completed' ? planned : 0);

    let credited = 0;
    let source: CreditedBlockTime['source'] = 'none';

    if (!isIncluded) {
      // RULE B & RULE D: Excluded from working time
      credited = 0;
      source = 'excluded';
    } else {
      // RULE A, C, E: Included in working time
      if (block.status === 'completed') {
        if (actualRecorded > 0) {
          // Rule E: Completed with timer / actual recorded
          credited = actualRecorded;
          source = timerMins > 0 ? 'timer' : 'actual_recorded';
        } else {
          // Rule A: Completed without timer
          credited = planned;
          source = 'planned_completion';
        }
      } else {
        // Incomplete block
        if (actualRecorded > 0) {
          // Rule C: Incomplete with timer
          credited = actualRecorded;
          source = timerMins > 0 ? 'timer' : 'actual_recorded';
        } else {
          // Rule C: Incomplete without timer
          credited = 0;
          source = 'none';
        }
      }
    }

    scheduleCreditedMinutes += credited;
    if (credited > 0) {
      const prevCat = categoryBreakdown.get(block.category) || 0;
      categoryBreakdown.set(block.category, prevCat + credited);
    }

    blockBreakdown.push({
      blockId: block.id,
      blockTitle: block.title,
      category: block.category,
      plannedMinutes: planned,
      actualTimerMinutes: timerMins,
      actualSpentMinutes: actualSpent,
      creditedMinutes: credited,
      includeInWorkingTime: isIncluded,
      status: block.status,
      source,
    });
  }

  // 3. Independent / Standalone time sessions
  let standaloneSessionMinutes = 0;
  for (const s of daySessions) {
    if (!seenSessionIds.has(s.id)) {
      seenSessionIds.add(s.id);
      const sessionMins = s.durationMinutes ?? (s as any).duration ?? 0;
      standaloneSessionMinutes += sessionMins;
      const prevCat = categoryBreakdown.get(s.category) || 0;
      categoryBreakdown.set(s.category, prevCat + sessionMins);
    }
  }

  const totalTrackedMinutes = scheduleCreditedMinutes + standaloneSessionMinutes;
  const varianceMinutes = totalTrackedMinutes - totalPlannedMinutes;

  return {
    totalTrackedMinutes,
    totalPlannedMinutes,
    totalScheduledMinutes,
    completedPlannedMinutes,
    remainingScheduledMinutes,
    varianceMinutes,
    scheduleCreditedMinutes,
    standaloneSessionMinutes,
    blockBreakdown,
    categoryBreakdown,
  };
}

/**
 * Aggregates credited working time across a date range.
 */
export function calculatePeriodWorkingTime(
  startDateStr: string,
  endDateStr: string,
  scheduleBlocks: ScheduleBlock[],
  timeSessions: TimeSession[],
  tasks: Task[] = []
): {
  totalTrackedMinutes: number;
  totalPlannedMinutes: number;
  totalScheduledMinutes: number;
  varianceMinutes: number;
  categoryBreakdown: Map<string, number>;
  dayBreakdown: Map<string, DayWorkingTimeMetrics>;
} {
  const dayBreakdown = new Map<string, DayWorkingTimeMetrics>();
  const categoryBreakdown = new Map<string, number>();
  let totalTrackedMinutes = 0;
  let totalPlannedMinutes = 0;
  let totalScheduledMinutes = 0;

  const dates = new Set<string>();
  scheduleBlocks.forEach((b) => {
    if (b.date >= startDateStr && b.date <= endDateStr) dates.add(b.date);
  });
  timeSessions.forEach((s) => {
    const d = getTimeSessionLocalDate(s.startTime);
    if (d >= startDateStr && d <= endDateStr) dates.add(d);
  });

  if (dates.size === 0) {
    dates.add(startDateStr);
  }

  for (const d of dates) {
    const dayMetrics = calculateCreditedWorkingTime(d, scheduleBlocks, timeSessions, tasks);
    dayBreakdown.set(d, dayMetrics);
    totalTrackedMinutes += dayMetrics.totalTrackedMinutes;
    totalPlannedMinutes += dayMetrics.totalPlannedMinutes;
    totalScheduledMinutes += dayMetrics.totalScheduledMinutes;

    dayMetrics.categoryBreakdown.forEach((mins, cat) => {
      const prev = categoryBreakdown.get(cat) || 0;
      categoryBreakdown.set(cat, prev + mins);
    });
  }

  return {
    totalTrackedMinutes,
    totalPlannedMinutes,
    totalScheduledMinutes,
    varianceMinutes: totalTrackedMinutes - totalPlannedMinutes,
    categoryBreakdown,
    dayBreakdown,
  };
}

/**
 * Schedule Adherence:
 * Evaluates whether planned schedule blocks were executed with actual duration recorded,
 * or completed on time without severe variance.
 */
export function calculateScheduleAdherence(
  blocks: ScheduleBlock[],
  timeSessions: TimeSession[] = []
): {
  adherenceRate: number | null;
  totalPlannedMinutes: number;
  totalActualMinutes: number;
  varianceMinutes: number;
  completedBlocks: number;
  totalBlocks: number;
} {
  const eligible = blocks.filter((b) => b.status !== 'cancelled');
  if (eligible.length === 0) {
    return {
      adherenceRate: null,
      totalPlannedMinutes: 0,
      totalActualMinutes: 0,
      varianceMinutes: 0,
      completedBlocks: 0,
      totalBlocks: 0,
    };
  }

  let totalPlannedMinutes = 0;
  let totalActualMinutes = 0;
  let successfulBlocks = 0;

  for (const block of eligible) {
    const planned = block.plannedDuration || Math.max(0, timeToMinutes(block.endTime) - timeToMinutes(block.startTime));
    
    // Find matching sessions if timeSessions provided
    const matchingSessions = timeSessions.filter(
      (s) =>
        s.linkedScheduleBlockId === block.id ||
        (block.linkedTaskId && s.linkedTaskId === block.linkedTaskId)
    );
    const timerMins = matchingSessions.reduce((sum, s) => sum + s.durationMinutes, 0);
    const actualWorked = timerMins > 0 ? timerMins : (block.actualDuration || 0);

    const actual = block.status === 'completed'
      ? (actualWorked > 0 ? actualWorked : planned)
      : actualWorked;

    totalPlannedMinutes += planned;
    totalActualMinutes += actual;

    if (block.status === 'completed') {
      successfulBlocks++;
    } else if (actual > 0 && planned > 0) {
      // Partial credit if worked at least 70% of planned
      const ratio = Math.min(actual / planned, 1);
      if (ratio >= 0.7) {
        successfulBlocks += 0.8;
      }
    }
  }

  const adherenceRate = Math.min(100, Math.round((successfulBlocks / eligible.length) * 100));
  const varianceMinutes = totalActualMinutes - totalPlannedMinutes;

  return {
    adherenceRate,
    totalPlannedMinutes,
    totalActualMinutes,
    varianceMinutes,
    completedBlocks: eligible.filter((b) => b.status === 'completed').length,
    totalBlocks: eligible.length,
  };
}

/**
 * Habit completion rate for a set of habits on a specific date (or date range).
 */
export function calculateHabitCompletionRate(
  habits: Habit[],
  occurrences: HabitOccurrence[],
  dateStr: string
): { rate: number | null; scheduledCount: number; completedCount: number } {
  const scheduled = habits.filter((h) => isHabitScheduledOnDate(h, dateStr));
  if (scheduled.length === 0) {
    return { rate: null, scheduledCount: 0, completedCount: 0 };
  }

  const occMap = new Map<string, HabitOccurrence>();
  for (const occ of occurrences) {
    if (occ.date === dateStr) {
      occMap.set(occ.habitId, occ);
    }
  }

  let eligibleCount = 0;
  let totalWeight = 0;
  let completedCount = 0;
  for (const h of scheduled) {
    const occ = occMap.get(h.id);
    const credit = getHabitOccurrenceCredit(h, occ);
    if (credit === null) continue; // Skipped habits stay out of the rate denominator
    eligibleCount++;
    totalWeight += credit;
    if (occ?.status === 'completed') {
      completedCount++;
    }
  }

  if (eligibleCount === 0) {
    return { rate: null, scheduledCount: 0, completedCount: 0 };
  }

  const rate = Math.round((totalWeight / eligibleCount) * 100);
  return { rate, scheduledCount: eligibleCount, completedCount };
}

/**
 * Unified Productivity Score Engine:
 * Formula: w1*taskRate + w2*habitRate + w3*adherence
 * Configurable weights that sum to 100.
 * Transparent handling of missing components.
 */
export function calculateProductivityScore(
  taskRate: number | null,
  habitRate: number | null,
  adherenceRate: number | null,
  weights = { taskRate: 40, habitRate: 30, scheduleAdherence: 30 }
): {
  score: number | null;
  breakdown: { label: string; rawValue: number | null; weight: number; effectiveWeight: number }[];
  isInsufficientData: boolean;
  message?: string;
} {
  const components = [
    { label: 'Tasks', value: taskRate, weight: weights.taskRate },
    { label: 'Habits', value: habitRate, weight: weights.habitRate },
    { label: 'Schedule', value: adherenceRate, weight: weights.scheduleAdherence },
  ];

  const available = components.filter((c) => c.value !== null);

  if (available.length === 0) {
    return {
      score: null,
      breakdown: components.map((c) => ({
        label: c.label,
        rawValue: null,
        weight: c.weight,
        effectiveWeight: 0,
      })),
      isInsufficientData: true,
      message: 'Insufficient data to compute score (no planned tasks, habits, or schedule).',
    };
  }

  const totalAvailableWeight = available.reduce((sum, c) => sum + c.weight, 0);

  if (totalAvailableWeight === 0) {
    return {
      score: null,
      breakdown: components.map((c) => ({
        label: c.label,
        rawValue: c.value,
        weight: c.weight,
        effectiveWeight: 0,
      })),
      isInsufficientData: true,
      message: 'Active weights sum to zero.',
    };
  }

  // Normalize available weights proportionally to 100%
  let weightedSum = 0;
  const breakdown = components.map((c) => {
    if (c.value === null) {
      return {
        label: c.label,
        rawValue: null,
        weight: c.weight,
        effectiveWeight: 0,
      };
    }
    const effectiveWeight = Math.round((c.weight / totalAvailableWeight) * 100);
    weightedSum += c.value * (c.weight / totalAvailableWeight);
    return {
      label: c.label,
      rawValue: c.value,
      weight: c.weight,
      effectiveWeight,
    };
  });

  const finalScore = Math.min(100, Math.max(0, Math.round(weightedSum)));

  return {
    score: finalScore,
    breakdown,
    isInsufficientData: false,
  };
}

/**
 * Normalizes a task/activity title for reliable case-insensitive, whitespace-trimmed matching.
 */
export function normalizeActivityName(name?: string): string {
  return (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Returns whether Daily Planner task-name synchronization is active on this goal.
 */
export function isGoalPlannerNameSyncEnabled(goal: Goal): boolean {
  if (goal.enablePlannerNameSync === false) return false;
  if (goal.syncMethod === 'manual_links' || goal.syncMethod === 'category') return false;
  return true;
}

/**
 * Returns deduplicated display task names/aliases configured on a goal.
 */
export function getGoalMatchingTaskNames(goal: Goal): string[] {
  if (!isGoalPlannerNameSyncEnabled(goal)) return [];
  const rawList = Array.isArray(goal.matchingTaskNames) ? goal.matchingTaskNames : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of rawList) {
    const cleaned = (raw || '').trim().replace(/\s+/g, ' ');
    const norm = cleaned.toLowerCase();
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    result.push(cleaned);
  }
  return result;
}

/**
 * Checks whether a Daily Planner activity title matches any configured name/alias on the goal.
 * Exact normalized match (case-insensitive, trimmed, collapsed internal whitespace).
 */
export function doesBlockMatchGoalByName(blockTitle: string, goal: Goal): boolean {
  if (!isGoalPlannerNameSyncEnabled(goal)) return false;
  const blockNorm = normalizeActivityName(blockTitle);
  if (!blockNorm) return false;
  const configured = getGoalMatchingTaskNames(goal);
  return configured.some((candidate) => normalizeActivityName(candidate) === blockNorm);
}

/**
 * Returns all eligible (non-cancelled, within goal date window) Daily Planner blocks
 * connected to a goal either via explicit ID linkage or configured matching task names/aliases.
 */
export function getMatchingScheduleBlocksForGoal(
  goal: Goal,
  scheduleBlocks: ScheduleBlock[] = []
): ScheduleBlock[] {
  const explicitBlockIds = new Set<string>(goal.linkedScheduleBlockIds || []);
  const explicitTaskIds = new Set<string>(goal.linkedTaskIds || []);

  const matched: ScheduleBlock[] = [];
  const seen = new Set<string>();

  for (const b of scheduleBlocks) {
    if (b.status === 'cancelled') continue;
    if (seen.has(b.id)) continue;

    if (goal.startDate && b.date && b.date < goal.startDate) continue;
    if (goal.targetDate && b.date && b.date > goal.targetDate) continue;

    const isDirect = b.linkedGoalId === goal.id || explicitBlockIds.has(b.id);
    const isTask = Boolean(b.linkedTaskId && explicitTaskIds.has(b.linkedTaskId));
    const isName = doesBlockMatchGoalByName(b.title, goal);

    if (isDirect || isTask || isName) {
      seen.add(b.id);
      matched.push(b);
    }
  }

  return matched;
}

/**
 * Evaluates goal status according to centralized rules:
 * Rule 1 — Archived takes highest precedence.
 * Rule 2 — Persisted Manual Completion (completedByAction / completionType === 'manual') always remains 'completed'
 *          even after deadline passes or <100% until explicitly reopened.
 * Rule 2b — Automatic Completion stays 'completed' while target remains achieved;
 *           if linked work is reopened/edited/deleted so currentValue < targetValue, it automatically reverts!
 * Rule 3 — Failed Goal Protection: A goal already marked 'failed' past its deadline must NOT
 *          be silently turned into 'completed' when activities are added unless explicitly completed,
 *          retried, or its deadline is extended.
 * Rule 4 — Automatic Completion: If target achieved (currentValue >= targetValue) -> 'completed'.
 * Rule 5 — Paused: Respect explicit 'paused'.
 * Rule 6 — Failed: If referenceDateStr > goal.targetDate and target not achieved -> 'failed'.
 * Rule 7 — Upcoming: If referenceDateStr < goal.startDate -> 'upcoming'.
 * Rule 8 — Active: Otherwise -> 'active'.
 */
export function evaluateGoalStatus(
  goal: Goal,
  progress: { currentValue: number; isCompleted: boolean },
  referenceDateStr: string = getTodayDateString()
): GoalStatus {
  // Rule 1 — Explicitly archived
  if (goal.isArchived || goal.status === 'archived') {
    return 'archived';
  }

  const targetThreshold = goal.targetValue > 0 ? goal.targetValue : 1;
  const targetReached = progress.isCompleted || progress.currentValue >= targetThreshold;

  // Rule 2 — Manual completion stays permanently completed until explicitly reopened
  if (
    goal.status === 'completed' &&
    (goal.completedByAction === true || goal.completionType === 'manual')
  ) {
    return 'completed';
  }

  // Rule 2b — Automatic completion stays completed only while target remains reached;
  // if underlying tasks are reopened/edited/deleted so progress < 100%, revert cleanly.
  if (goal.status === 'completed') {
    if (targetReached) {
      return 'completed';
    }
  }

  // Rule 3 — Failed goal protection: adding late work to a past-deadline failed goal
  // must not silently mark it completed without explicit user action / retry / deadline extension.
  if (goal.status === 'failed' && goal.targetDate && referenceDateStr > goal.targetDate) {
    return 'failed';
  }

  // Rule 4 — Automatic target completion
  if (targetReached) {
    return 'completed';
  }

  // Rule 5 — Explicitly paused by user
  if (goal.status === 'paused') {
    return 'paused';
  }

  // Rule 6 — Missed deadline
  if (goal.targetDate && referenceDateStr > goal.targetDate) {
    return 'failed';
  }

  // Rule 7 — Upcoming
  if (goal.startDate && referenceDateStr < goal.startDate) {
    return 'upcoming';
  }

  // Rule 8 — Active
  return 'active';
}

export interface GoalProgressResult {
  targetValue: number;
  currentValue: number;
  percentage: number;
  remaining: number;
  isCompleted: boolean;
  targetAchieved: boolean;
  paceStatus: 'ahead' | 'on_track' | 'behind' | 'completed' | 'not_started';
  status: GoalStatus;
  completionType?: GoalCompletionType;
  completedAt?: string;
  totalEligibleActualMinutes: number;
  matchedScheduleBlockIds: string[];
  matchedRecordsCount: number;
  completedMatchedRecordsCount: number;
  daysOverdue?: number;
  deadlineDate: string;
}

/**
 * Returns true when a category represents productive work by default
 * (used as initial default for "Count toward Working Time" on new Daily Planner blocks).
 */
export function isProductiveCategoryDefault(category?: string): boolean {
  const norm = (category || '').trim().toLowerCase();
  if (!norm) return true;
  return !['break', 'personal', 'sleep', 'rest', 'meal', 'leisure', 'relaxation'].includes(norm);
}

/**
 * Picks a sensible productive default category (e.g. Work or Study) instead of alphabetically-first "Break".
 */
export function getDefaultProductiveCategory(categories: { name: string }[] = []): string {
  const preferred = ['work', 'study', 'coding'];
  for (const target of preferred) {
    const found = categories.find((c) => c.name.trim().toLowerCase() === target);
    if (found) return found.name;
  }
  const firstProductive = categories.find((c) => isProductiveCategoryDefault(c.name));
  return firstProductive?.name || categories[0]?.name || 'Work';
}

/**
 * Resolves the effective GoalProgressMethod for a goal, matching calculateGoalProgress.
 */
export function getGoalEffectiveProgressMethod(goal: Goal): GoalProgressMethod {
  return (
    goal.progressMethod ||
    (goal.goalType === 'duration' || (goal.unit && goal.unit.toLowerCase().includes('hour'))
      ? 'automatic_time'
      : 'manual')
  );
}

/**
 * Returns non-cancelled schedule blocks explicitly linked to a goal (via linkedGoalId or linkedScheduleBlockIds)
 * whose date falls outside [goal.startDate, goal.targetDate].
 */
export function getOutOfWindowLinkedBlocksForGoal(
  goal: Pick<Goal, 'id' | 'startDate' | 'targetDate' | 'linkedScheduleBlockIds'>,
  scheduleBlocks: ScheduleBlock[] = []
): ScheduleBlock[] {
  const explicitBlockIds = new Set<string>(goal.linkedScheduleBlockIds || []);
  const outOfWindow: ScheduleBlock[] = [];
  const seen = new Set<string>();

  for (const b of scheduleBlocks) {
    if (b.status === 'cancelled') continue;
    if (seen.has(b.id)) continue;
    const isDirect = b.linkedGoalId === goal.id || explicitBlockIds.has(b.id);
    if (!isDirect || !b.date) continue;

    const beforeStart = Boolean(goal.startDate && b.date < goal.startDate);
    const afterEnd = Boolean(goal.targetDate && b.date > goal.targetDate);
    if (beforeStart || afterEnd) {
      seen.add(b.id);
      outOfWindow.push(b);
    }
  }

  return outOfWindow;
}

/**
 * Derives goal progress from linked records and configured Daily Planner task-name rules
 * without duplicate counting, while supporting intentional multi-goal matches.
 */
export function calculateGoalProgress(
  goal: Goal,
  timeSessions: TimeSession[],
  tasks: Task[],
  occurrences: HabitOccurrence[],
  milestones: GoalMilestone[],
  scheduleBlocks: ScheduleBlock[] = [],
  referenceDateStr: string = getTodayDateString()
): GoalProgressResult {
  let currentValue = goal.currentValue;
  let totalEligibleActualMinutes = 0;
  const matchedScheduleBlockIds: string[] = [];
  let completedMatchedRecordsCount = 0;

  const method = getGoalEffectiveProgressMethod(goal);

  switch (method) {
    case 'automatic_time': {
      // 1. Build set of explicitly linked task IDs, schedule block IDs, and habit IDs
      const explicitlyLinkedTaskIds = new Set<string>();
      if (Array.isArray(goal.linkedTaskIds)) {
        goal.linkedTaskIds.forEach((id) => explicitlyLinkedTaskIds.add(id));
      }
      tasks.forEach((t) => {
        if (t.linkedGoalId === goal.id) {
          explicitlyLinkedTaskIds.add(t.id);
        }
      });

      const explicitlyLinkedBlockIds = new Set<string>();
      if (Array.isArray(goal.linkedScheduleBlockIds)) {
        goal.linkedScheduleBlockIds.forEach((id) => explicitlyLinkedBlockIds.add(id));
      }
      scheduleBlocks.forEach((b) => {
        if (b.linkedGoalId === goal.id) {
          explicitlyLinkedBlockIds.add(b.id);
        }
      });

      const explicitlyLinkedHabitIds = new Set<string>();
      if (Array.isArray(goal.linkedHabitIds)) {
        goal.linkedHabitIds.forEach((id) => explicitlyLinkedHabitIds.add(id));
      }

      const configuredMatchNames = getGoalMatchingTaskNames(goal);
      const hasPlannerNameSync = configuredMatchNames.length > 0;

      // Identify schedule blocks that match by configured task name / alias within goal date window
      const matchedByNameBlockIds = new Set<string>();
      if (hasPlannerNameSync) {
        scheduleBlocks.forEach((b) => {
          if (b.status === 'cancelled') return;
          if (goal.startDate && b.date && b.date < goal.startDate) return;
          if (goal.targetDate && b.date && b.date > goal.targetDate) return;
          if (doesBlockMatchGoalByName(b.title, goal)) {
            matchedByNameBlockIds.add(b.id);
          }
        });
      }

      const seenSessions = new Set<string>();
      const sessionMinutesByTask = new Map<string, number>();
      let totalMinutes = 0;

      // Only fall back to category/title heuristic when no explicit links and no planner name-sync config exist
      const hasExplicitLinks =
        explicitlyLinkedTaskIds.size > 0 ||
        explicitlyLinkedBlockIds.size > 0 ||
        explicitlyLinkedHabitIds.size > 0 ||
        hasPlannerNameSync;

      const allowExplicitCategories =
        goal.syncMethod !== 'daily_planner_name' &&
        goal.syncMethod !== 'manual_links' &&
        !hasPlannerNameSync;

      const allowCategoryFallback =
        goal.syncMethod === 'category' ||
        (!goal.syncMethod && !hasExplicitLinks);

      // Identify schedule blocks excluded from working time
      const excludedBlockIds = new Set(
        scheduleBlocks.filter((b) => b.includeInWorkingTime === false).map((b) => b.id)
      );
      // Only treat a task as excluded via schedule blocks if it has linked blocks and ALL of them are excluded
      const taskHasIncludedBlock = new Set<string>();
      const taskHasExcludedBlock = new Set<string>();
      scheduleBlocks.forEach((b) => {
        if (!b.linkedTaskId) return;
        if (b.includeInWorkingTime === false) {
          taskHasExcludedBlock.add(b.linkedTaskId);
        } else {
          taskHasIncludedBlock.add(b.linkedTaskId);
        }
      });
      const excludedTaskIds = new Set(
        Array.from(taskHasExcludedBlock).filter((tid) => !taskHasIncludedBlock.has(tid))
      );

      // 2. Sum durations from Time Sessions
      for (const s of timeSessions) {
        if (seenSessions.has(s.id)) continue;

        // Skip sessions linked to schedule activities excluded from working time
        if (
          (s.linkedScheduleBlockId && excludedBlockIds.has(s.linkedScheduleBlockId)) ||
          (s.linkedTaskId && excludedTaskIds.has(s.linkedTaskId))
        ) {
          seenSessions.add(s.id);
          continue;
        }

        // Check date window (using local date)
        const sessionDate = getTimeSessionLocalDate(s.startTime);
        if (goal.startDate && sessionDate < goal.startDate) continue;
        if (goal.targetDate && sessionDate > goal.targetDate) continue;

        const isDirectGoal = s.linkedGoalId === goal.id;
        const isLinkedTask = Boolean(s.linkedTaskId && explicitlyLinkedTaskIds.has(s.linkedTaskId));
        const isLinkedBlock = Boolean(
          s.linkedScheduleBlockId &&
            (explicitlyLinkedBlockIds.has(s.linkedScheduleBlockId) ||
              matchedByNameBlockIds.has(s.linkedScheduleBlockId))
        );
        const isLinkedHabit = Boolean(s.linkedHabitId && explicitlyLinkedHabitIds.has(s.linkedHabitId));
        const isAssignedToOtherGoal = Boolean(s.linkedGoalId && s.linkedGoalId !== goal.id);
        const isCategoryMatch =
          allowExplicitCategories &&
          !isAssignedToOtherGoal &&
          Boolean(
            (goal.linkedCategories && goal.linkedCategories.length > 0 && goal.linkedCategories.includes(s.category)) ||
              (allowCategoryFallback && goal.category && s.category === goal.category)
          );

        if (isDirectGoal || isLinkedTask || isLinkedBlock || isLinkedHabit || isCategoryMatch) {
          seenSessions.add(s.id);
          totalMinutes += s.durationMinutes;

          if (s.linkedTaskId) {
            sessionMinutesByTask.set(
              s.linkedTaskId,
              (sessionMinutesByTask.get(s.linkedTaskId) || 0) + s.durationMinutes
            );
          }
        }
      }

      // 3. Process explicit Tasks' recorded actual duration or completion planned duration without double counting
      const remainingTaskCreditToDeduct = new Map<string, number>();
      for (const t of tasks) {
        if (!explicitlyLinkedTaskIds.has(t.id)) continue;
        if (t.status === 'cancelled') continue;
        if (excludedTaskIds.has(t.id)) continue;

        const sessionMins = sessionMinutesByTask.get(t.id) || 0;
        let taskCredited = t.actualDuration || 0;
        if (t.status === 'completed' && taskCredited === 0) {
          taskCredited = t.estimatedDuration || 0;
        }

        if (taskCredited > sessionMins) {
          totalMinutes += taskCredited - sessionMins;
        }
        remainingTaskCreditToDeduct.set(t.id, Math.max(taskCredited, sessionMins));
      }

      // 4. Process schedule blocks linked to goal, linked tasks, or matching configured task names/aliases
      const seenBlockIds = new Set<string>();
      for (const b of scheduleBlocks) {
        if (b.status === 'cancelled') continue;
        if (seenBlockIds.has(b.id)) continue;

        if (goal.startDate && b.date && b.date < goal.startDate) continue;
        if (goal.targetDate && b.date && b.date > goal.targetDate) continue;

        const isBlockDirectGoal = b.linkedGoalId === goal.id || explicitlyLinkedBlockIds.has(b.id);
        const isBlockLinkedTask = Boolean(b.linkedTaskId && explicitlyLinkedTaskIds.has(b.linkedTaskId));
        const isBlockMatchedByName = matchedByNameBlockIds.has(b.id);
        const isBlockTitleMatch =
          !hasExplicitLinks &&
          goal.syncMethod !== 'manual_links' &&
          normalizeActivityName(b.title) === normalizeActivityName(goal.title);
        const isAssignedToOtherGoal = Boolean(b.linkedGoalId && b.linkedGoalId !== goal.id);
        const isBlockCategoryMatch =
          allowExplicitCategories &&
          !isAssignedToOtherGoal &&
          Boolean(
            (goal.linkedCategories && goal.linkedCategories.length > 0 && goal.linkedCategories.includes(b.category)) ||
              (allowCategoryFallback && goal.category && b.category === goal.category)
          );

        if (
          isBlockDirectGoal ||
          isBlockLinkedTask ||
          isBlockMatchedByName ||
          isBlockTitleMatch ||
          isBlockCategoryMatch
        ) {
          seenBlockIds.add(b.id);
          matchedScheduleBlockIds.push(b.id);

          // Excluded from working time -> visible as matched record if needed, but 0 credited duration!
          if (b.includeInWorkingTime === false) {
            continue;
          }

          const matchingSessions = timeSessions.filter(
            (s) =>
              (s.linkedScheduleBlockId === b.id || (b.linkedTaskId && s.linkedTaskId === b.linkedTaskId)) &&
              seenSessions.has(s.id)
          );
          const blockSessionMins = matchingSessions.reduce((sum, s) => sum + s.durationMinutes, 0);

          const planned =
            b.plannedDuration ||
            calculateScheduleDuration(b.startTime, b.endTime, b.endsNextDay);
          const actualWorked = blockSessionMins > 0 ? blockSessionMins : (b.actualDuration || 0);

          let blockCredited = 0;
          if (b.status === 'completed') {
            completedMatchedRecordsCount++;
            blockCredited = actualWorked > 0 ? actualWorked : planned;
          } else if (b.date && b.date > referenceDateStr && b.isRecurring) {
            // Do not prematurely credit uncompleted future recurring occurrences
            blockCredited = 0;
          } else {
            blockCredited = actualWorked;
          }

          if (b.linkedTaskId && explicitlyLinkedTaskIds.has(b.linkedTaskId)) {
            const remainingTaskCredit = remainingTaskCreditToDeduct.get(b.linkedTaskId) || 0;
            const deduct = Math.min(blockCredited, remainingTaskCredit);
            remainingTaskCreditToDeduct.set(b.linkedTaskId, remainingTaskCredit - deduct);
            if (blockCredited > deduct) {
              totalMinutes += blockCredited - deduct;
            }
          } else {
            if (blockCredited > blockSessionMins) {
              totalMinutes += blockCredited - blockSessionMins;
            }
          }
        }
      }

      totalEligibleActualMinutes = totalMinutes;

      // Convert to hours if goal unit is hours
      const unitLower = (goal.unit || '').toLowerCase().trim();
      const isHours = unitLower === 'hours' || unitLower === 'hour' || unitLower === 'h' || unitLower === 'hrs' || unitLower === 'hr';
      const isMinutes = unitLower === 'minutes' || unitLower === 'minute' || unitLower === 'm' || unitLower === 'min' || unitLower === 'mins';

      if (isHours || (!isMinutes && goal.goalType === 'duration')) {
        currentValue = Math.round((totalMinutes / 60) * 100) / 100;
      } else {
        currentValue = totalMinutes;
      }
      break;
    }

    case 'automatic_tasks': {
      const explicitlyLinkedTaskIds = new Set<string>();
      if (Array.isArray(goal.linkedTaskIds)) {
        goal.linkedTaskIds.forEach((id) => explicitlyLinkedTaskIds.add(id));
      }
      tasks.forEach((t) => {
        if (t.linkedGoalId === goal.id) {
          explicitlyLinkedTaskIds.add(t.id);
        }
      });

      const linked = tasks.filter((t) => {
        if (!explicitlyLinkedTaskIds.has(t.id)) return false;
        return t.status === 'completed';
      });
      currentValue = linked.length;
      break;
    }

    case 'automatic_habits': {
      const explicitlyLinkedHabitIds = new Set<string>();
      if (Array.isArray(goal.linkedHabitIds)) {
        goal.linkedHabitIds.forEach((id) => explicitlyLinkedHabitIds.add(id));
      }

      const linked = occurrences.filter((occ) => {
        if (!explicitlyLinkedHabitIds.has(occ.habitId)) return false;
        if (goal.startDate && occ.date < goal.startDate) return false;
        if (goal.targetDate && occ.date > goal.targetDate) return false;
        return occ.status === 'completed';
      });
      currentValue = linked.length;
      break;
    }

    case 'milestones': {
      const goalMilestones = milestones.filter((m) => m.goalId === goal.id);
      if (goalMilestones.length === 0) {
        currentValue = 0;
      } else {
        const totalWeight = goalMilestones.reduce((sum, m) => sum + (m.weight || 1), 0);
        const completedWeight = goalMilestones
          .filter((m) => m.isCompleted)
          .reduce((sum, m) => sum + (m.weight || 1), 0);
        currentValue = totalWeight > 0 ? Math.round((completedWeight / totalWeight) * 100) : 0;
      }
      break;
    }

    case 'manual':
    default:
      currentValue = goal.currentValue;
      break;
  }

  const target = goal.targetValue > 0 ? goal.targetValue : 1;
  const rawPct = (currentValue / target) * 100;
  // Never falsify or fabricate percentage when manually completed below target
  const percentage = Math.min(100, Math.max(0, Math.round(rawPct * 100) / 100));
  const remaining = Math.max(0, Math.round((target - currentValue) * 100) / 100);
  const targetAchieved = currentValue >= target;

  // Evaluate intelligent goal status (passing targetAchieved as isCompleted threshold)
  const evaluatedStatus = evaluateGoalStatus(
    goal,
    { currentValue, isCompleted: targetAchieved },
    referenceDateStr
  );
  const isCompleted = evaluatedStatus === 'completed';

  // Pace status calculation
  let paceStatus: 'ahead' | 'on_track' | 'behind' | 'completed' | 'not_started' = 'not_started';
  if (isCompleted) {
    paceStatus = 'completed';
  } else if (currentValue === 0) {
    paceStatus = 'not_started';
  } else if (goal.startDate && goal.targetDate) {
    const start = parseDate(goal.startDate).getTime();
    const end = parseDate(goal.targetDate).getTime();
    const now = parseDate(referenceDateStr).getTime();
    const totalDuration = end - start;
    const elapsed = now - start;

    if (totalDuration > 0 && elapsed > 0) {
      const expectedProgress = Math.min(1, elapsed / totalDuration);
      const actualProgress = currentValue / target;
      if (actualProgress >= expectedProgress + 0.1) {
        paceStatus = 'ahead';
      } else if (actualProgress >= expectedProgress - 0.1) {
        paceStatus = 'on_track';
      } else {
        paceStatus = 'behind';
      }
    } else {
      const actualProgress = currentValue / target;
      paceStatus = actualProgress >= 0.1 ? 'ahead' : 'on_track';
    }
  } else {
    paceStatus = 'on_track';
  }

  let daysOverdue: number | undefined;
  if (evaluatedStatus === 'failed' && goal.targetDate && referenceDateStr > goal.targetDate) {
    const dTarget = parseDate(goal.targetDate).getTime();
    const dRef = parseDate(referenceDateStr).getTime();
    daysOverdue = Math.max(1, Math.round((dRef - dTarget) / (1000 * 60 * 60 * 24)));
  }

  const completionType: GoalCompletionType | undefined = isCompleted
    ? goal.completionType || (goal.completedByAction ? 'manual' : 'automatic')
    : undefined;

  return {
    targetValue: goal.targetValue || 1,
    currentValue,
    percentage,
    remaining,
    isCompleted,
    targetAchieved,
    paceStatus,
    status: evaluatedStatus,
    completionType,
    completedAt: isCompleted ? goal.completedAt : undefined,
    totalEligibleActualMinutes,
    matchedScheduleBlockIds,
    matchedRecordsCount: matchedScheduleBlockIds.length,
    completedMatchedRecordsCount,
    daysOverdue,
    deadlineDate: goal.targetDate,
  };
}

/**
 * Builds structured GoalActivityLink metadata preserving original linkedAt timestamps.
 */
export function buildGoalActivityLinks(
  goalId: string,
  scheduleBlockIds: string[],
  taskIds: string[],
  existingLinks: GoalActivityLink[] = [],
  nowIso: string = new Date().toISOString()
): GoalActivityLink[] {
  const existingMap = new Map<string, GoalActivityLink>();
  existingLinks.forEach((l) => {
    existingMap.set(`${l.sourceType}:${l.activityId}`, l);
  });

  const links: GoalActivityLink[] = [];
  const seen = new Set<string>();

  scheduleBlockIds.forEach((id) => {
    const key = `planner:${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    const prev = existingMap.get(key);
    links.push(prev || { goalId, activityId: id, sourceType: 'planner', linkedAt: nowIso });
  });

  taskIds.forEach((id) => {
    const key = `task:${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    const prev = existingMap.get(key);
    links.push(prev || { goalId, activityId: id, sourceType: 'task', linkedAt: nowIso });
  });

  return links;
}

/**
 * Prepares the idempotent database patch for completing a goal (Manual or Automatic).
 * Preserves actual measured progressAtCompletion without fabricating missing progress.
 */
export function prepareGoalCompletionPatch(
  goal: Goal,
  progress: { currentValue: number; targetValue: number },
  completionType: GoalCompletionType,
  nowIso: string = new Date().toISOString(),
  notes?: string
): Partial<Goal> {
  const history = Array.isArray(goal.completionHistory) ? [...goal.completionHistory] : [];

  // Prevent duplicate open completion entries if already completed without a subsequent reopen
  const lastEvent = history[history.length - 1];
  const alreadyCompletedOpen =
    goal.status === 'completed' && lastEvent && !lastEvent.reopenedAt;

  if (!alreadyCompletedOpen) {
    const newEvent: GoalCompletionEvent = {
      id: `gcomp-${goal.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      goalId: goal.id,
      goalTitle: goal.title,
      completionType,
      completedAt: nowIso,
      progressAtCompletion: progress.currentValue,
      targetAtCompletion: progress.targetValue || goal.targetValue,
      unit: goal.unit,
      notes,
    };
    history.push(newEvent);
  }

  return {
    status: 'completed',
    completionType,
    completedAt: alreadyCompletedOpen ? goal.completedAt || nowIso : nowIso,
    completedByAction: completionType === 'manual',
    progressAtCompletion: progress.currentValue,
    targetAtCompletion: progress.targetValue || goal.targetValue,
    completionHistory: history,
    updatedAt: nowIso,
  };
}

/**
 * Prepares the database patch to reopen a completed goal while preserving historical completion events.
 */
export function prepareGoalReopenPatch(
  goal: Goal,
  referenceDateStr: string = getTodayDateString(),
  nowIso: string = new Date().toISOString()
): Partial<Goal> {
  const history = Array.isArray(goal.completionHistory)
    ? goal.completionHistory.map((ev, idx, arr) =>
        idx === arr.length - 1 && !ev.reopenedAt ? { ...ev, reopenedAt: nowIso } : ev
      )
    : [];

  let nextStatus: GoalStatus = 'active';
  if (goal.startDate && referenceDateStr < goal.startDate) {
    nextStatus = 'upcoming';
  } else if (goal.targetDate && referenceDateStr > goal.targetDate) {
    nextStatus = 'failed';
  }

  return {
    status: nextStatus,
    completionType: undefined,
    completedAt: undefined,
    completedByAction: false,
    completionHistory: history,
    updatedAt: nowIso,
  };
}

export interface UnifiedActivityItem {
  id: string;
  title: string;
  sourceType: 'planner' | 'task';
  category: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  timeRange?: string;
  endsNextDay?: boolean;
  isRecurring?: boolean;
  recurrenceRule?: ScheduleBlock['recurrenceRule'];
  status: string;
  isCompleted: boolean;
  actualDurationMinutes: number;
  plannedDurationMinutes: number;
  includeInWorkingTime: boolean;
  isLinked: boolean;
  linkedGoalId?: string;
  linkedTaskId?: string;
}

/**
 * Single source of truth activity formatter from ScheduleBlocks & Tasks.
 */
export function buildUnifiedActivityItems(params: {
  scheduleBlocks: ScheduleBlock[];
  tasks: Task[];
  timeSessions: TimeSession[];
  linkedScheduleBlockIds: string[];
  linkedTaskIds: string[];
}): UnifiedActivityItem[] {
  const { scheduleBlocks, tasks, timeSessions, linkedScheduleBlockIds, linkedTaskIds } = params;
  const blockIdSet = new Set(linkedScheduleBlockIds);
  const taskIdSet = new Set(linkedTaskIds);
  const list: UnifiedActivityItem[] = [];

  scheduleBlocks.forEach((b) => {
    if (b.status === 'cancelled') return;

    const matchingSessions = timeSessions.filter(
      (s) => s.linkedScheduleBlockId === b.id || (b.linkedTaskId && s.linkedTaskId === b.linkedTaskId)
    );
    const timerMins = matchingSessions.reduce((sum, s) => sum + s.durationMinutes, 0);
    const planned = b.plannedDuration || calculateScheduleDuration(b.startTime, b.endTime, b.endsNextDay);
    const actualWorked = timerMins > 0 ? timerMins : (b.actualDuration || 0);
    const eligibleActual =
      b.status === 'completed'
        ? actualWorked > 0
          ? actualWorked
          : planned
        : actualWorked;

    list.push({
      id: b.id,
      title: b.title,
      sourceType: 'planner',
      category: b.category,
      date: b.date,
      startTime: b.startTime,
      endTime: b.endTime,
      timeRange: `${b.startTime} – ${b.endTime}`,
      endsNextDay: b.endsNextDay,
      isRecurring: b.isRecurring,
      recurrenceRule: b.recurrenceRule,
      status: b.status,
      isCompleted: b.status === 'completed',
      actualDurationMinutes: eligibleActual,
      plannedDurationMinutes: planned,
      includeInWorkingTime: b.includeInWorkingTime !== false,
      isLinked: blockIdSet.has(b.id),
      linkedGoalId: b.linkedGoalId,
      linkedTaskId: b.linkedTaskId,
    });
  });

  tasks.forEach((t) => {
    if (t.status === 'cancelled') return;

    const sessionMins = timeSessions
      .filter((s) => s.linkedTaskId === t.id)
      .reduce((sum, s) => sum + s.durationMinutes, 0);

    const actualWorked = sessionMins > 0 ? sessionMins : (t.actualDuration || 0);
    const eligibleActual =
      t.status === 'completed'
        ? actualWorked > 0
          ? actualWorked
          : t.estimatedDuration || 0
        : actualWorked;

    list.push({
      id: t.id,
      title: t.title,
      sourceType: 'task',
      category: t.category,
      date: t.dueDate,
      status: t.status,
      isCompleted: t.status === 'completed',
      actualDurationMinutes: eligibleActual,
      plannedDurationMinutes: t.estimatedDuration || 0,
      includeInWorkingTime: true,
      isLinked: taskIdSet.has(t.id),
      linkedGoalId: t.linkedGoalId,
    });
  });

  return list;
}

export interface GoalSyncReconciliationResult {
  reconciledBlockIds: string[];
  reconciledTaskIds: string[];
  fetchedPlannerCount: number;
  fetchedTasksCount: number;
  alreadyLinkedCount: number;
  newlyAvailableCount: number;
  removedOrphanCount: number;
  progress: GoalProgressResult;
}

/**
 * Central reconciliation helper used by Sync Activities & live state synchronization.
 * Safely merges bidirectional ID links, prunes dangling IDs of deleted activities
 * without resetting progress or causing duplicates, and computes unified progress.
 */
export function reconcileGoalActivityLinks(params: {
  goal: Goal;
  selectedBlockIds?: string[];
  selectedTaskIds?: string[];
  scheduleBlocks: ScheduleBlock[];
  tasks: Task[];
  timeSessions: TimeSession[];
  occurrences: HabitOccurrence[];
  milestones: GoalMilestone[];
  referenceDateStr?: string;
}): GoalSyncReconciliationResult {
  const {
    goal,
    selectedBlockIds,
    selectedTaskIds,
    scheduleBlocks,
    tasks,
    timeSessions,
    occurrences,
    milestones,
    referenceDateStr = getTodayDateString(),
  } = params;

  const liveBlockIds = new Set(scheduleBlocks.filter((b) => b.status !== 'cancelled').map((b) => b.id));
  const liveTaskIds = new Set(tasks.filter((t) => t.status !== 'cancelled').map((t) => t.id));

  const baseBlockIds = selectedBlockIds ?? (Array.isArray(goal.linkedScheduleBlockIds) ? goal.linkedScheduleBlockIds : []);
  const baseTaskIds = selectedTaskIds ?? (Array.isArray(goal.linkedTaskIds) ? goal.linkedTaskIds : []);

  const reconciledBlockSet = new Set<string>();
  let removedOrphanCount = 0;

  baseBlockIds.forEach((id) => {
    if (liveBlockIds.has(id)) {
      reconciledBlockSet.add(id);
    } else {
      removedOrphanCount++;
    }
  });
  scheduleBlocks.forEach((b) => {
    if (b.status !== 'cancelled' && b.linkedGoalId === goal.id) {
      reconciledBlockSet.add(b.id);
    }
  });

  const reconciledTaskSet = new Set<string>();
  baseTaskIds.forEach((id) => {
    if (liveTaskIds.has(id)) {
      reconciledTaskSet.add(id);
    } else {
      removedOrphanCount++;
    }
  });
  tasks.forEach((t) => {
    if (t.status !== 'cancelled' && t.linkedGoalId === goal.id) {
      reconciledTaskSet.add(t.id);
    }
  });

  const reconciledBlockIds = Array.from(reconciledBlockSet);
  const reconciledTaskIds = Array.from(reconciledTaskSet);

  const syntheticGoal: Goal = {
    ...goal,
    linkedScheduleBlockIds: reconciledBlockIds,
    linkedTaskIds: reconciledTaskIds,
  };

  const progress = calculateGoalProgress(
    syntheticGoal,
    timeSessions,
    tasks,
    occurrences,
    milestones,
    scheduleBlocks,
    referenceDateStr
  );

  const fetchedPlannerCount = liveBlockIds.size;
  const fetchedTasksCount = liveTaskIds.size;
  const alreadyLinkedCount = reconciledBlockIds.length + reconciledTaskIds.length;
  const newlyAvailableCount = Math.max(0, fetchedPlannerCount + fetchedTasksCount - alreadyLinkedCount);

  return {
    reconciledBlockIds,
    reconciledTaskIds,
    fetchedPlannerCount,
    fetchedTasksCount,
    alreadyLinkedCount,
    newlyAvailableCount,
    removedOrphanCount,
    progress,
  };
}

export interface GoalFailureAnalysis {
  goalId: string;
  goalTitle: string;
  targetValue: number;
  currentValue: number;
  achievedValue?: number;
  remaining: number;
  deficit?: number;
  percentage: number;
  completionRate?: number;
  unit: string;
  startDate: string;
  targetDate: string;
  daysDuration: number;
  totalActivitiesLinked: number;
  completedActivitiesCount: number;
  incompleteActivitiesCount: number;
  totalPlannedMinutes: number;
  totalActualMinutes: number;
  activeWorkDaysCount: number;
  firstActivityDate?: string;
  lastActivityDate?: string;
  startedLate: boolean;
  underScheduled: boolean;
  executionDeficit: boolean;
  summary?: string;
  observations: string[];
  incompleteActivities: {
    id: string;
    title: string;
    type: 'task' | 'schedule';
    date?: string;
    plannedMinutes: number;
    actualMinutes: number;
    status: string;
  }[];
  uncompletedActivities?: {
    id: string;
    title: string;
    type: 'task' | 'schedule';
    date?: string;
    plannedMinutes: number;
    actualMinutes: number;
    status: string;
  }[];
  isInsufficientData: boolean;
}

/**
 * Generates factual failure analysis based strictly on available application data.
 */
export function analyzeGoalFailure(
  goal: Goal,
  progress: { currentValue: number; percentage: number; remaining: number; isCompleted: boolean },
  scheduleBlocks: ScheduleBlock[] = [],
  tasks: Task[] = [],
  timeSessions: TimeSession[] = []
): GoalFailureAnalysis {
  const explicitlyLinkedTaskIds = new Set(goal.linkedTaskIds || []);
  tasks.forEach((t) => {
    if (t.linkedGoalId === goal.id) explicitlyLinkedTaskIds.add(t.id);
  });

  const explicitlyLinkedBlockIds = new Set(goal.linkedScheduleBlockIds || []);
  scheduleBlocks.forEach((b) => {
    if (b.linkedGoalId === goal.id || doesBlockMatchGoalByName(b.title, goal)) {
      if (
        (!goal.startDate || !b.date || b.date >= goal.startDate) &&
        (!goal.targetDate || !b.date || b.date <= goal.targetDate)
      ) {
        explicitlyLinkedBlockIds.add(b.id);
      }
    }
  });

  const linkedTasks = tasks.filter((t) => explicitlyLinkedTaskIds.has(t.id));
  const linkedBlocks = scheduleBlocks.filter(
    (b) => b.status !== 'cancelled' && explicitlyLinkedBlockIds.has(b.id) && b.includeInWorkingTime !== false
  );
  const relevantSessions = timeSessions.filter(
    (s) =>
      s.linkedGoalId === goal.id ||
      (s.linkedTaskId && explicitlyLinkedTaskIds.has(s.linkedTaskId)) ||
      (s.linkedScheduleBlockId && explicitlyLinkedBlockIds.has(s.linkedScheduleBlockId))
  );

  const totalActivitiesLinked = linkedTasks.length + linkedBlocks.length;
  const completedTasks = linkedTasks.filter((t) => t.status === 'completed');
  const completedBlocks = linkedBlocks.filter((b) => b.status === 'completed');
  const completedActivitiesCount = completedTasks.length + completedBlocks.length;
  const incompleteActivitiesCount = totalActivitiesLinked - completedActivitiesCount;

  let totalPlannedMinutes = 0;
  let totalActualMinutes = 0;
  const workDates = new Set<string>();

  linkedTasks.forEach((t) => {
    totalPlannedMinutes += t.estimatedDuration || 0;
    totalActualMinutes += t.actualDuration || 0;
    if (t.dueDate) workDates.add(t.dueDate);
  });

  linkedBlocks.forEach((b) => {
    const planned = b.plannedDuration || calculateScheduleDuration(b.startTime, b.endTime, b.endsNextDay);
    totalPlannedMinutes += planned;
    const actual = b.actualDuration || 0;
    totalActualMinutes += actual;
    if (b.date) workDates.add(b.date);
  });

  relevantSessions.forEach((s) => {
    const d = getTimeSessionLocalDate(s.startTime);
    workDates.add(d);
    totalActualMinutes += s.durationMinutes || 0;
  });

  const incompleteActivities: GoalFailureAnalysis['incompleteActivities'] = [];
  linkedTasks
    .filter((t) => t.status !== 'completed')
    .forEach((t) => {
      incompleteActivities.push({
        id: t.id,
        title: t.title,
        type: 'task',
        date: t.dueDate,
        plannedMinutes: t.estimatedDuration || 0,
        actualMinutes: t.actualDuration || 0,
        status: t.status,
      });
    });

  linkedBlocks
    .filter((b) => b.status !== 'completed')
    .forEach((b) => {
      incompleteActivities.push({
        id: b.id,
        title: b.title,
        type: 'schedule',
        date: b.date,
        plannedMinutes: b.plannedDuration || 0,
        actualMinutes: b.actualDuration || 0,
        status: b.status,
      });
    });

  const startD = goal.startDate ? parseDate(goal.startDate) : new Date();
  const endD = goal.targetDate ? parseDate(goal.targetDate) : new Date();
  const daysDuration = Math.max(1, Math.round((endD.getTime() - startD.getTime()) / (1000 * 60 * 60 * 24)));

  const sortedDates = Array.from(workDates).sort();
  const firstActivityDate = sortedDates[0];
  const lastActivityDate = sortedDates[sortedDates.length - 1];

  let startedLate = false;
  if (firstActivityDate && goal.startDate) {
    const firstD = parseDate(firstActivityDate);
    const daysToFirst = (firstD.getTime() - startD.getTime()) / (1000 * 60 * 60 * 24);
    if (daysToFirst > Math.max(3, daysDuration * 0.4)) {
      startedLate = true;
    }
  }

  const targetMinutes = goal.targetValue * (goal.unit?.toLowerCase().includes('hour') ? 60 : 1);
  const underScheduled = goal.progressMethod === 'automatic_time' && totalPlannedMinutes < targetMinutes;
  const executionDeficit = totalActualMinutes < totalPlannedMinutes && totalPlannedMinutes > 0;

  const observations: string[] = [];
  const isInsufficientData = totalActivitiesLinked === 0 && relevantSessions.length === 0 && progress.currentValue === 0;

  if (isInsufficientData) {
    observations.push('Insufficient historical data to identify the reason for failure.');
  } else {
    observations.push(
      `You achieved only ${progress.percentage.toFixed(1)}% of your target (${progress.currentValue} ${goal.unit} of ${goal.targetValue} ${goal.unit} target).`
    );

    if (progress.remaining > 0) {
      observations.push(`Target remaining: ${progress.remaining} ${goal.unit} missed before the deadline.`);
    }

    if (underScheduled) {
      const scheduledH = (totalPlannedMinutes / 60).toFixed(1);
      observations.push(
        `Insufficient scheduled productive hours: You planned ${scheduledH}h of activities, lower than the ${goal.targetValue}h target.`
      );
    }

    if (executionDeficit) {
      const planH = (totalPlannedMinutes / 60).toFixed(1);
      const actH = (totalActualMinutes / 60).toFixed(1);
      observations.push(
        `Recorded productive time was lower than planned: Planned ${planH}h but recorded ${actH}h of actual productive time.`
      );
    }

    if (incompleteActivitiesCount > 0) {
      observations.push(
        `${incompleteActivitiesCount} of ${totalActivitiesLinked} linked activities remained incomplete when deadline passed.`
      );
    }

    if (startedLate && firstActivityDate) {
      observations.push(
        `Late start: First recorded activity was on ${firstActivityDate}, significantly after the start date (${goal.startDate}).`
      );
    }

    if (sortedDates.length > 0) {
      observations.push(
        `Consistency: Productive activity was recorded on ${sortedDates.length} day(s) during the ${daysDuration}-day goal window.`
      );
    }
  }

  return {
    goalId: goal.id,
    goalTitle: goal.title,
    targetValue: goal.targetValue,
    currentValue: progress.currentValue,
    remaining: progress.remaining,
    percentage: progress.percentage,
    unit: goal.unit,
    startDate: goal.startDate,
    targetDate: goal.targetDate,
    daysDuration,
    achievedValue: progress.currentValue,
    deficit: progress.remaining,
    completionRate: progress.percentage,
    totalActivitiesLinked,
    completedActivitiesCount,
    incompleteActivitiesCount,
    totalPlannedMinutes,
    totalActualMinutes,
    activeWorkDaysCount: sortedDates.length,
    firstActivityDate,
    lastActivityDate,
    startedLate,
    underScheduled,
    executionDeficit,
    summary: isInsufficientData
      ? 'Insufficient historical data to identify the reason for failure.'
      : observations[0] || '',
    observations,
    incompleteActivities,
    uncompletedActivities: incompleteActivities,
    isInsufficientData,
  };
}

/**
 * Deterministic, rule-based productivity insights engine.
 * Never invents explanations or relies on external APIs.
 */
export function generateDeterministicInsights(params: {
  todayTasksCompleted: number;
  todayTasksPlanned: number;
  todayHabitsCompleted: number;
  todayHabitsScheduled: number;
  todayTrackedMinutes: number;
  todayPlannedMinutes: number;
  weeklyTaskRate?: number | null;
  prevWeeklyTaskRate?: number | null;
  weeklyTrackedHours?: number;
  prevWeeklyTrackedHours?: number;
  topHabitStreak?: { name: string; streak: number };
  activeGoals?: { title: string; remaining: number; unit: string }[];
}): string[] {
  const insights: string[] = [];

  // Tasks insight
  if (params.todayTasksPlanned > 0) {
    insights.push(
      `You completed ${params.todayTasksCompleted} of your ${params.todayTasksPlanned} planned tasks today (${Math.round((params.todayTasksCompleted / params.todayTasksPlanned) * 100)}%).`
    );
  }

  // Time insight
  if (params.todayPlannedMinutes > 0 || params.todayTrackedMinutes > 0) {
    const plannedH = (params.todayPlannedMinutes / 60).toFixed(1);
    const actualH = (params.todayTrackedMinutes / 60).toFixed(1);
    const diff = params.todayTrackedMinutes - params.todayPlannedMinutes;
    if (params.todayPlannedMinutes > 0) {
      insights.push(
        `You planned ${plannedH}h of activity and recorded ${actualH}h (${diff >= 0 ? '+' : ''}${(diff / 60).toFixed(1)}h variance).`
      );
    } else {
      insights.push(`You tracked ${actualH}h of productive time today.`);
    }
  }

  // Habits insight
  if (params.todayHabitsScheduled > 0) {
    const habitRate = Math.round((params.todayHabitsCompleted / params.todayHabitsScheduled) * 100);
    insights.push(`Habit completion for today is ${habitRate}% (${params.todayHabitsCompleted}/${params.todayHabitsScheduled} completed).`);
  }

  // Streak insight
  if (params.topHabitStreak && params.topHabitStreak.streak >= 3) {
    insights.push(`"${params.topHabitStreak.name}" is on an active streak of ${params.topHabitStreak.streak} consecutive scheduled days.`);
  }

  // Trend comparison
  if (
    params.weeklyTrackedHours !== undefined &&
    params.prevWeeklyTrackedHours !== undefined &&
    params.prevWeeklyTrackedHours > 0
  ) {
    const change = Math.round(
      ((params.weeklyTrackedHours - params.prevWeeklyTrackedHours) / params.prevWeeklyTrackedHours) * 100
    );
    if (change > 0) {
      insights.push(`Tracked productive time is up by ${change}% compared with the previous week.`);
    } else if (change < 0) {
      insights.push(`Tracked productive time declined by ${Math.abs(change)}% compared with the previous week.`);
    }
  }

  // Goal pacing
  if (params.activeGoals && params.activeGoals.length > 0) {
    const g = params.activeGoals[0];
    insights.push(`You have ${g.remaining} ${g.unit} remaining to achieve "${g.title}".`);
  }

  return insights;
}
