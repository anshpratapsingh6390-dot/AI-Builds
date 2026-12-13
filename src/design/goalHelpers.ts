import type { Goal, GoalHorizon } from '../types';
import type { GoalPaceDetail } from './uiHelpers';
import { parseDate } from '../utils/dateUtils';

export const HORIZON_ORDER: readonly GoalHorizon[] = [
  'yearly',
  'six_month',
  'monthly',
  'weekly',
  'custom',
] as const;

export const HORIZON_LABELS: Record<GoalHorizon, string> = {
  yearly: 'Year',
  six_month: '6 months',
  monthly: 'Month',
  weekly: 'Week',
  custom: 'Custom',
};

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function formatShortDate(iso: string): string {
  if (!iso || iso.length < 10) return iso;
  const d = parseDate(iso);
  return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`;
}

export function formatDeadlineLabel(targetDate: string, today: string): string {
  const short = formatShortDate(targetDate);
  const targetMs = parseDate(targetDate).getTime();
  const todayMs = parseDate(today).getTime();
  const diffDays = Math.round((targetMs - todayMs) / 86_400_000);
  if (diffDays > 1) return `${short}, ${diffDays} days left`;
  if (diffDays === 1) return `${short}, 1 day left`;
  if (diffDays === 0) return `${short}, due today`;
  const overdue = Math.abs(diffDays);
  return `${short}, ${overdue} ${overdue === 1 ? 'day' : 'days'} overdue`;
}

function formatAmountWithUnit(amount: number, unit: string): string {
  const cleanUnit = (unit || '').trim().toLowerCase();
  if (cleanUnit === 'hours' || cleanUnit === 'hour' || cleanUnit === 'hr' || cleanUnit === 'hrs') {
    if (amount < 1) {
      const mins = Math.max(1, Math.round(amount * 60));
      return `${mins} min`;
    }
    const rounded = Math.round(amount * 10) / 10;
    const str = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    return `${str} ${rounded === 1 ? 'hour' : 'hours'}`;
  }
  if (cleanUnit === 'minutes' || cleanUnit === 'minute' || cleanUnit === 'min' || cleanUnit === 'mins') {
    const mins = Math.max(1, Math.round(amount));
    return `${mins} min`;
  }
  const rounded = amount < 10 ? Math.round(amount * 10) / 10 : Math.round(amount);
  const str = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return unit.trim() ? `${str} ${unit.trim()}` : str;
}

/**
 * Returns the practical one-line "stay on pace" sentence for a goal row.
 * - Done goals: returns null (hidden)
 * - Overdue goals (daysLeft < 0): "Deadline passed."
 * - Target already reached while active: "Target reached."
 * - Due today (daysLeft === 0): "Finish about X today to stay on pace."
 * - Future / active window: "Do about X a day to stay on pace."
 */
export function formatStayOnPace(
  goal: Pick<Goal, 'status' | 'unit' | 'startDate' | 'targetDate'>,
  pace: GoalPaceDetail,
  today?: string
): string | null {
  if (goal.status === 'completed') {
    return null;
  }
  if (pace.daysLeft < 0) {
    return 'Deadline passed.';
  }
  if (pace.remainingValue <= 0 || pace.status === 'done') {
    return 'Target reached.';
  }
  if (pace.daysLeft === 0) {
    return `Finish about ${formatAmountWithUnit(pace.remainingValue, goal.unit)} today to stay on pace.`;
  }
  // If goal has not started yet, divide across its planned window length (or daysLeft if longer)
  const effectiveDays =
    today && today < goal.startDate
      ? Math.max(1, pace.daysTotal)
      : Math.max(1, pace.daysLeft);
  const perDay = pace.remainingValue / effectiveDays;
  return `Do about ${formatAmountWithUnit(perDay, goal.unit)} a day to stay on pace.`;
}

export interface GoalLadderNode {
  goal: Goal;
  children: GoalLadderNode[];
}

export interface GoalHorizonGroup {
  horizon: GoalHorizon;
  label: string;
  nodes: GoalLadderNode[];
}

/**
 * Groups filtered goals by horizon from longest to shortest (Year -> Custom)
 * and nests children under their parentGoalId when the parent is present in
 * the filtered list. Archived or filtered-out parents never hide active children.
 */
export function buildGoalLadder(goals: readonly Goal[]): GoalHorizonGroup[] {
  const byId = new Map<string, Goal>();
  for (const g of goals) byId.set(g.id, g);

  const childrenMap = new Map<string, Goal[]>();
  const roots: Goal[] = [];

  for (const g of goals) {
    if (g.parentGoalId && g.parentGoalId !== g.id && byId.has(g.parentGoalId)) {
      const list = childrenMap.get(g.parentGoalId);
      if (list) list.push(g);
      else childrenMap.set(g.parentGoalId, [g]);
    } else {
      roots.push(g);
    }
  }

  const visited = new Set<string>();
  const buildNode = (goal: Goal): GoalLadderNode => {
    visited.add(goal.id);
    const kids = (childrenMap.get(goal.id) ?? []).filter((c) => !visited.has(c.id));
    return {
      goal,
      children: kids.map(buildNode),
    };
  };

  // Group roots by horizon in HORIZON_ORDER
  const byHorizon = new Map<GoalHorizon, GoalLadderNode[]>();
  for (const h of HORIZON_ORDER) byHorizon.set(h, []);

  for (const r of roots) {
    const h: GoalHorizon = HORIZON_ORDER.includes(r.horizon) ? r.horizon : 'custom';
    byHorizon.get(h)!.push(buildNode(r));
  }

  // Catch any cycle orphans just in case
  for (const g of goals) {
    if (!visited.has(g.id)) {
      const h: GoalHorizon = HORIZON_ORDER.includes(g.horizon) ? g.horizon : 'custom';
      byHorizon.get(h)!.push(buildNode(g));
    }
  }

  const groups: GoalHorizonGroup[] = [];
  for (const h of HORIZON_ORDER) {
    const nodes = byHorizon.get(h)!;
    if (nodes.length > 0) {
      groups.push({ horizon: h, label: HORIZON_LABELS[h], nodes });
    }
  }
  return groups;
}

export function appendDeadlineNote(
  existingNotes: string | undefined,
  fromDate: string,
  toDate: string,
  reason: string
): string {
  const cleanReason = reason.trim() || 'Adjusted';
  const entry = `Deadline moved from ${formatShortDate(fromDate)} to ${formatShortDate(toDate)} (${cleanReason})`;
  const base = (existingNotes || '').trim();
  return base ? `${base}\n${entry}` : entry;
}
