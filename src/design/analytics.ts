import type { Habit, HabitOccurrence, ScheduleBlock, Task, TimeSession } from '../types';
import { addDays, formatDateIso, getMonthRange, getMonthString, parseDate } from '../utils/dateUtils';
import type { RescheduleEntry, RescheduleReason, WithHistory } from './reschedule';

/**
 * Month and year reports. Pure selectors over data already held in
 * LifeOSContext; call them inside useMemo in the view. No database access.
 *
 * Definitions (keep them identical everywhere, including the AI assistant):
 *  - Habit day score: completed = 1, partial = progress / target (0.5 when the
 *    habit has no numeric target), missed or no record = 0, skipped = excluded.
 *  - Task day: tasks with dueDate == that day (not cancelled/skipped) are "due";
 *    "done" = completed. Dates are LOCAL dates, never `toISOString().slice(0,10)`.
 *  - Level (0..1, the water level in a tide cell): mean of the available
 *    signals {habit rate, task rate}. null when the day had neither.
 *  - Archived habits only count on days that have a recorded occurrence.
 */
export interface DataBundle {
  tasks: Task[];
  habits: Habit[];
  occurrences: HabitOccurrence[];
  timeSessions: TimeSession[];
  scheduleBlocks: ScheduleBlock[];
}

export interface DayPoint {
  date: string;
  tasksDue: number;
  tasksDone: number;
  habitsScheduled: number;
  habitsScore: number; // sum of habit day scores
  trackedMin: number;
  plannedMin: number;
  level: number | null;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const localDate = (iso: string) => formatDateIso(new Date(iso));

export function occurrenceScore(habit: Habit, occ?: HabitOccurrence): number | null {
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
      if (target > 0 && habit.targetType === 'duration') return clamp01(occ.completedDuration / target);
      if (target > 0 && (habit.targetType === 'quantity' || habit.targetType === 'count')) return clamp01(occ.completedQuantity / target);
      return 0.5;
    }
  }
}

function scheduledIgnoringArchive(habit: Habit, date: string): boolean {
  if (habit.startDate && date < habit.startDate) return false;
  if (habit.endDate && date > habit.endDate) return false;
  const dow = parseDate(date).getDay();
  switch (habit.frequency) {
    case 'weekdays': return dow >= 1 && dow <= 5;
    case 'weekends': return dow === 0 || dow === 6;
    case 'custom_days': return habit.selectedWeekdays?.includes(dow) ?? false;
    default: return true;
  }
}

export function buildDaySeries(from: string, to: string, data: DataBundle): DayPoint[] {
  const dueByDate = new Map<string, Task[]>();
  for (const t of data.tasks) {
    if (!t.dueDate || t.status === 'cancelled' || t.status === 'skipped') continue;
    (dueByDate.get(t.dueDate) ?? dueByDate.set(t.dueDate, []).get(t.dueDate)!).push(t);
  }
  const occ = new Map<string, HabitOccurrence>();
  for (const o of data.occurrences) occ.set(`${o.habitId}|${o.date}`, o);

  const tracked = new Map<string, number>();
  for (const s of data.timeSessions) {
    const d = localDate(s.startTime);
    tracked.set(d, (tracked.get(d) ?? 0) + s.durationMinutes);
  }
  const planned = new Map<string, number>();
  for (const b of data.scheduleBlocks) {
    if (b.status === 'cancelled' || b.status === 'skipped') continue;
    planned.set(b.date, (planned.get(b.date) ?? 0) + b.plannedDuration);
  }

  const points: DayPoint[] = [];
  for (let d = parseDate(from), end = parseDate(to); d <= end; d = addDays(d, 1)) {
    const date = formatDateIso(d);
    const due = dueByDate.get(date) ?? [];
    const tasksDone = due.filter((t) => t.status === 'completed').length;

    let habitsScheduled = 0;
    let habitsScore = 0;
    for (const h of data.habits) {
      const record = occ.get(`${h.id}|${date}`);
      const counts = h.isArchived ? Boolean(record) : scheduledIgnoringArchive(h, date);
      if (!counts) continue;
      const score = occurrenceScore(h, record);
      if (score === null) continue;
      habitsScheduled += 1;
      habitsScore += score;
    }

    const signals: number[] = [];
    if (habitsScheduled > 0) signals.push(habitsScore / habitsScheduled);
    if (due.length > 0) signals.push(tasksDone / due.length);

    points.push({
      date,
      tasksDue: due.length,
      tasksDone,
      habitsScheduled,
      habitsScore,
      trackedMin: tracked.get(date) ?? 0,
      plannedMin: planned.get(date) ?? 0,
      level: signals.length ? signals.reduce((a, b) => a + b, 0) / signals.length : null,
    });
  }
  return points;
}

export interface PeriodSummary {
  days: number; // days counted (future days excluded)
  activeDays: number;
  tasksDue: number;
  tasksDone: number;
  taskRate: number | null;
  habitsScheduled: number;
  habitRate: number | null;
  trackedMin: number;
  plannedMin: number;
  avgLevel: number | null;
  bestDay?: DayPoint;
}

export function summarize(points: DayPoint[], today: string): PeriodSummary {
  const counted = points.filter((p) => p.date <= today);
  const sum = (f: (p: DayPoint) => number) => counted.reduce((a, p) => a + f(p), 0);
  const tasksDue = sum((p) => p.tasksDue);
  const tasksDone = sum((p) => p.tasksDone);
  const habitsScheduled = sum((p) => p.habitsScheduled);
  const levels = counted.map((p) => p.level).filter((l): l is number => l !== null);
  const best = counted.filter((p) => p.level !== null).sort((a, b) => (b.level as number) - (a.level as number))[0];

  return {
    days: counted.length,
    activeDays: counted.filter((p) => p.level !== null || p.trackedMin > 0).length,
    tasksDue,
    tasksDone,
    taskRate: tasksDue ? tasksDone / tasksDue : null,
    habitsScheduled,
    habitRate: habitsScheduled ? sum((p) => p.habitsScore) / habitsScheduled : null,
    trackedMin: sum((p) => p.trackedMin),
    plannedMin: sum((p) => p.plannedMin),
    avgLevel: levels.length ? levels.reduce((a, b) => a + b, 0) / levels.length : null,
    bestDay: best,
  };
}

const diff = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);

export interface WeekdayStat { weekday: number; avgLevel: number | null; days: number } // 0 = Sunday

export function weekdayProfile(points: DayPoint[], today: string): WeekdayStat[] {
  const buckets = Array.from({ length: 7 }, (_, weekday) => ({ weekday, total: 0, days: 0 }));
  for (const p of points) {
    if (p.date > today || p.level === null) continue;
    const b = buckets[parseDate(p.date).getDay()];
    b.total += p.level;
    b.days += 1;
  }
  return buckets.map((b) => ({ weekday: b.weekday, days: b.days, avgLevel: b.days ? b.total / b.days : null }));
}

export interface MonthReport {
  month: string; // YYYY-MM
  points: DayPoint[];
  summary: PeriodSummary;
  previous: PeriodSummary;
  delta: { avgLevel: number | null; taskRate: number | null; habitRate: number | null; trackedMin: number };
  weekdays: WeekdayStat[];
}

export const previousMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return getMonthString(new Date(y, m - 2, 1));
};

export function buildMonthReport(month: string, data: DataBundle, today: string): MonthReport {
  const { startDate, endDate } = getMonthRange(month);
  const prev = getMonthRange(previousMonth(month));
  const points = buildDaySeries(startDate, endDate, data);
  const summary = summarize(points, today);
  const previous = summarize(buildDaySeries(prev.startDate, prev.endDate, data), today);
  return {
    month,
    points,
    summary,
    previous,
    delta: {
      avgLevel: diff(summary.avgLevel, previous.avgLevel),
      taskRate: diff(summary.taskRate, previous.taskRate),
      habitRate: diff(summary.habitRate, previous.habitRate),
      trackedMin: summary.trackedMin - previous.trackedMin,
    },
    weekdays: weekdayProfile(points, today),
  };
}

export interface YearReport {
  year: number;
  months: { month: string; points: DayPoint[]; summary: PeriodSummary }[];
  summary: PeriodSummary;
  previous: PeriodSummary;
  bestMonth?: { month: string; avgLevel: number };
}

export function buildYearReport(year: number, data: DataBundle, today: string): YearReport {
  const points = buildDaySeries(`${year}-01-01`, `${year}-12-31`, data);
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    const monthPoints = points.filter((p) => p.date.startsWith(month));
    return { month, points: monthPoints, summary: summarize(monthPoints, today) };
  });
  const best = months.filter((m) => m.summary.avgLevel !== null).sort((a, b) => (b.summary.avgLevel as number) - (a.summary.avgLevel as number))[0];
  return {
    year,
    months,
    summary: summarize(points, today),
    previous: summarize(buildDaySeries(`${year - 1}-01-01`, `${year - 1}-12-31`, data), today),
    bestMonth: best ? { month: best.month, avgLevel: best.summary.avgLevel as number } : undefined,
  };
}

/* ------------------------------ habit detail ------------------------------ */

export interface HabitConsistency {
  habitId: string;
  name: string;
  scheduled: number;
  score: number;
  rate: number | null;
  bestStreak: number; // consecutive SCHEDULED days fully completed; unscheduled days do not break it
}

export function habitConsistency(habits: Habit[], occurrences: HabitOccurrence[], from: string, to: string, today: string): HabitConsistency[] {
  const occ = new Map(occurrences.map((o) => [`${o.habitId}|${o.date}`, o]));
  const last = to < today ? to : today;

  return habits.map((h) => {
    let scheduled = 0;
    let score = 0;
    let run = 0;
    let best = 0;
    for (let d = parseDate(from), end = parseDate(last); d <= end; d = addDays(d, 1)) {
      const date = formatDateIso(d);
      const record = occ.get(`${h.id}|${date}`);
      if (!(h.isArchived ? Boolean(record) : scheduledIgnoringArchive(h, date))) continue;
      const s = occurrenceScore(h, record);
      if (s === null) continue;
      scheduled += 1;
      score += s;
      run = s >= 1 ? run + 1 : 0;
      best = Math.max(best, run);
    }
    return { habitId: h.id, name: h.name, scheduled, score, rate: scheduled ? score / scheduled : null, bestStreak: best };
  });
}

/* --------------------------------- goals ---------------------------------- */

export type PaceStatus = 'ahead' | 'on_track' | 'behind' | 'at_risk' | 'done';

/** Where you "should" be today on a straight line from start to deadline. */
export function goalPace(startDate: string, targetDate: string, percent: number, today: string) {
  const total = parseDate(targetDate).getTime() - parseDate(startDate).getTime();
  const elapsed = parseDate(today).getTime() - parseDate(startDate).getTime();
  const expectedPercent = total <= 0 ? 100 : Math.max(0, Math.min(100, (elapsed / total) * 100));
  const delta = percent - expectedPercent;
  const status: PaceStatus = percent >= 100 ? 'done' : delta >= 5 ? 'ahead' : delta > -5 ? 'on_track' : delta > -20 ? 'behind' : 'at_risk';
  return { expectedPercent, delta, status };
}

/* ------------------------------- rescheduling ------------------------------ */

export interface RescheduleStats {
  count: number;
  byReason: Partial<Record<RescheduleReason | 'unspecified', number>>;
  topReason?: RescheduleReason | 'unspecified';
}

export function rescheduleStats(items: WithHistory[], from: string, to: string): RescheduleStats {
  const byReason: RescheduleStats['byReason'] = {};
  let count = 0;
  for (const item of items) {
    for (const e of (item.rescheduleHistory ?? []) as RescheduleEntry[]) {
      const d = localDate(e.at);
      if (d < from || d > to) continue;
      count += 1;
      const key = e.reason ?? 'unspecified';
      byReason[key] = (byReason[key] ?? 0) + 1;
    }
  }
  const top = (Object.entries(byReason) as [RescheduleStats['topReason'] & string, number][]).sort((a, b) => b[1] - a[1])[0];
  return { count, byReason, topReason: top?.[0] };
}
