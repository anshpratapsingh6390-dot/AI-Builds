import type { Priority, ScheduleBlock, Task } from '../types';
import { addDays, calculateScheduleDuration, checkTimeOverlap, minutesToTime, parseDate, formatDateIso, timeToMinutes } from '../utils/dateUtils';

/**
 * Rescheduling rules for WOLI OS. Pure functions: they return PATCHES that the
 * UI applies through the existing context actions (updateTask,
 * updateScheduleBlock). Nothing here touches the database.
 *
 * Data change needed (non-indexed, so NO Dexie version bump):
 *   Task.rescheduleHistory?: RescheduleEntry[]
 *   ScheduleBlock.rescheduleHistory?: RescheduleEntry[]
 */
export type RescheduleReason = 'no_time' | 'blocked' | 'low_energy' | 'priority_changed' | 'other';

export const RESCHEDULE_REASONS: readonly { id: RescheduleReason; label: string }[] = [
  { id: 'no_time', label: 'Ran out of time' },
  { id: 'blocked', label: 'Waiting on something' },
  { id: 'low_energy', label: 'Low energy' },
  { id: 'priority_changed', label: 'Priorities changed' },
  { id: 'other', label: 'Something else' },
];

export interface RescheduleEntry {
  from?: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  reason?: RescheduleReason;
  at: string; // ISO timestamp
}
export interface WithHistory {
  rescheduleHistory?: RescheduleEntry[];
}

export const reasonLabel = (r?: RescheduleReason) => RESCHEDULE_REASONS.find((x) => x.id === r)?.label;

/* ------------------------------ quick targets ------------------------------ */

export interface QuickTarget {
  id: 'tomorrow' | 'weekend' | 'next_week';
  date: string; // YYYY-MM-DD. The UI renders the label from the date ("Sat, 19 Dec")
}

/** Dates are unique: if two shortcuts land on the same day, the earlier one wins. */
export function quickTargets(today: string, weekStartDay: 0 | 1 = 1): QuickTarget[] {
  const base = parseDate(today);
  const dow = base.getDay();
  const until = (target: number) => ((target - dow + 7) % 7) || 7; // strictly after today
  const at = (n: number) => formatDateIso(addDays(base, n));

  const all: QuickTarget[] = [
    { id: 'tomorrow', date: at(1) },
    { id: 'weekend', date: at(until(6)) },
    { id: 'next_week', date: at(until(weekStartDay)) },
  ];
  const seen = new Set<string>();
  return all.filter((t) => (seen.has(t.date) ? false : (seen.add(t.date), true)));
}

/* -------------------------------- catch-up -------------------------------- */

const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export const isOpenTask = (t: Pick<Task, 'status'>) => !['completed', 'cancelled', 'skipped'].includes(t.status);

export function isTaskOverdue(task: Task, today: string): boolean {
  return Boolean(task.dueDate) && (task.dueDate as string) < today && isOpenTask(task);
}

export interface CatchUpItem {
  kind: 'task' | 'block';
  id: string;
  title: string;
  date: string;
  daysLate: number;
  priority: Priority;
  durationMin: number;
}

const daysBetween = (a: string, b: string) => Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86_400_000);

/**
 * Things that slipped: overdue tasks plus past planner blocks that never got
 * done. A block that links to an overdue task replaces that task in the list
 * (one row per piece of work). Sorted: priority, then oldest first.
 */
export function getCatchUpItems(args: {
  tasks: Task[];
  scheduleBlocks: ScheduleBlock[];
  today: string;
  lookbackDays?: number;
}): CatchUpItem[] {
  const { tasks, scheduleBlocks, today, lookbackDays = 7 } = args;
  const earliest = formatDateIso(addDays(parseDate(today), -lookbackDays));
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  const blockItems: CatchUpItem[] = scheduleBlocks
    .filter((b) => b.date < today && b.date >= earliest && (b.status === 'scheduled' || b.status === 'in_progress'))
    .filter((b) => {
      const linked = b.linkedTaskId ? taskById.get(b.linkedTaskId) : undefined;
      return !linked || isOpenTask(linked); // stale block of a finished task is not "slipped"
    })
    .map((b) => ({
      kind: 'block' as const,
      id: b.id,
      title: b.title,
      date: b.date,
      daysLate: daysBetween(b.date, today),
      priority: b.priority,
      durationMin: b.plannedDuration,
    }));

  const coveredTaskIds = new Set(scheduleBlocks.filter((b) => blockItems.some((i) => i.id === b.id) && b.linkedTaskId).map((b) => b.linkedTaskId as string));

  const taskItems: CatchUpItem[] = tasks
    .filter((t) => isTaskOverdue(t, today) && !coveredTaskIds.has(t.id))
    .map((t) => ({
      kind: 'task' as const,
      id: t.id,
      title: t.title,
      date: t.dueDate as string,
      daysLate: daysBetween(t.dueDate as string, today),
      priority: t.priority,
      durationMin: t.estimatedDuration,
    }));

  return [...blockItems, ...taskItems].sort(
    (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || b.daysLate - a.daysLate,
  );
}

/* ------------------------------- free slots ------------------------------- */

const occupies = (b: ScheduleBlock) => b.status !== 'cancelled' && b.status !== 'skipped';

/**
 * First free slot on `date`, scanning forward in `stepMin` steps. Cancelled and
 * skipped blocks do not occupy time. Overnight spill from the previous day is
 * not considered (documented limitation).
 */
export function findFreeSlot(opts: {
  blocks: ScheduleBlock[];
  date: string;
  durationMin: number;
  dayStartHour: number;
  dayEndHour: number;
  notBeforeTime?: string;
  ignoreBlockId?: string;
  stepMin?: number;
}): { startTime: string; endTime: string } | null {
  const { blocks, date, durationMin, dayStartHour, dayEndHour, ignoreBlockId, stepMin = 15 } = opts;
  const dayStart = dayStartHour * 60;
  const dayEnd = dayEndHour * 60;
  if (durationMin <= 0 || durationMin > dayEnd - dayStart) return null;

  const floor = Math.max(dayStart, opts.notBeforeTime ? timeToMinutes(opts.notBeforeTime) : dayStart);
  const first = Math.ceil(floor / stepMin) * stepMin;
  const sameDay = blocks.filter((b) => b.date === date && b.id !== ignoreBlockId && occupies(b));

  for (let start = first; start + durationMin <= dayEnd; start += stepMin) {
    const s = minutesToTime(start);
    const e = minutesToTime(start + durationMin);
    const clash = sameDay.some((b) => checkTimeOverlap(s, e, b.startTime, b.endTime, false, b.endsNextDay));
    if (!clash) return { startTime: s, endTime: e };
  }
  return null;
}

/* -------------------------------- planning -------------------------------- */

export function planTaskReschedule(
  task: Task & WithHistory,
  toDate: string,
  reason: RescheduleReason | undefined,
  nowIso: string,
): Partial<Task> & { rescheduleHistory: RescheduleEntry[] } {
  const entry: RescheduleEntry = { from: task.dueDate, to: toDate, reason, at: nowIso };
  return {
    dueDate: toDate,
    delayReason: reasonLabel(reason) ?? task.delayReason,
    rescheduleHistory: [...(task.rescheduleHistory ?? []), entry],
  };
}

export type BlockPlan =
  | { ok: true; startTime: string; endTime: string; patch: Partial<ScheduleBlock> & { rescheduleHistory: RescheduleEntry[] } }
  | { ok: false; error: string };

export function planBlockReschedule(args: {
  block: ScheduleBlock & WithHistory;
  toDate: string;
  toStartTime?: string; // when omitted the first free slot is used
  blocks: ScheduleBlock[];
  dayStartHour: number;
  dayEndHour: number;
  reason?: RescheduleReason;
  nowIso: string;
}): BlockPlan {
  const { block, toDate, toStartTime, blocks, dayStartHour, dayEndHour, reason, nowIso } = args;

  if (block.status === 'completed') return { ok: false, error: 'Finished blocks stay where they happened.' };
  if (block.status === 'cancelled') return { ok: false, error: 'Cancelled blocks cannot be moved.' };
  if (block.endsNextDay) return { ok: false, error: 'Overnight blocks need to be edited by hand.' };

  const duration = Math.max(15, block.plannedDuration || calculateScheduleDuration(block.startTime, block.endTime, false));
  let startTime: string;
  let endTime: string;

  if (toStartTime) {
    const startMin = timeToMinutes(toStartTime);
    if (startMin + duration > 24 * 60) return { ok: false, error: 'That start time would run past midnight.' };
    startTime = minutesToTime(startMin);
    endTime = minutesToTime(startMin + duration);
    const clash = blocks.find(
      (b) => b.id !== block.id && b.date === toDate && occupies(b) && checkTimeOverlap(startTime, endTime, b.startTime, b.endTime, false, b.endsNextDay),
    );
    if (clash) return { ok: false, error: `Overlaps "${clash.title}" (${clash.startTime}–${clash.endTime}).` };
  } else {
    const slot =
      findFreeSlot({ blocks, date: toDate, durationMin: duration, dayStartHour, dayEndHour, notBeforeTime: block.startTime, ignoreBlockId: block.id }) ??
      findFreeSlot({ blocks, date: toDate, durationMin: duration, dayStartHour, dayEndHour, ignoreBlockId: block.id });
    if (!slot) return { ok: false, error: `No free ${duration}-minute slot on that day.` };
    ({ startTime, endTime } = slot);
  }

  if (toDate === block.date && startTime === block.startTime) return { ok: false, error: 'That is where it already is.' };

  const entry: RescheduleEntry = { from: block.date, to: toDate, reason, at: nowIso };
  return {
    ok: true,
    startTime,
    endTime,
    patch: {
      date: toDate,
      startTime,
      endTime,
      endsNextDay: false,
      endDate: undefined,
      status: 'scheduled',
      rescheduleHistory: [...(block.rescheduleHistory ?? []), entry],
    },
  };
}

export interface CarryOverResult {
  moved: { blockId: string; startTime: string; endTime: string; patch: Partial<ScheduleBlock> & { rescheduleHistory: RescheduleEntry[] } }[];
  unplaced: { blockId: string; error: string }[];
}

/** "Move everything that slipped onto <toDate>", one block after another, no overlaps. */
export function planCarryOver(args: {
  blocksToMove: (ScheduleBlock & WithHistory)[];
  allBlocks: ScheduleBlock[];
  toDate: string;
  dayStartHour: number;
  dayEndHour: number;
  reason?: RescheduleReason;
  nowIso: string;
}): CarryOverResult {
  const { blocksToMove, allBlocks, toDate, dayStartHour, dayEndHour, reason, nowIso } = args;
  const result: CarryOverResult = { moved: [], unplaced: [] };
  let working = [...allBlocks];

  const ordered = [...blocksToMove].sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
  for (const block of ordered) {
    const plan = planBlockReschedule({ block, toDate, blocks: working, dayStartHour, dayEndHour, reason, nowIso });
    if (!plan.ok) {
      result.unplaced.push({ blockId: block.id, error: plan.error });
      continue;
    }
    result.moved.push({ blockId: block.id, startTime: plan.startTime, endTime: plan.endTime, patch: plan.patch });
    working = working.map((b) => (b.id === block.id ? { ...b, ...plan.patch } : b));
  }
  return result;
}

export const countReschedules = (item: WithHistory) => item.rescheduleHistory?.length ?? 0;
