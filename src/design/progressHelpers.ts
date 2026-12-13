import {
  previousMonth,
  type DayPoint,
  type MonthReport,
  type RescheduleStats,
  type YearReport,
} from './analytics';
import type { RescheduleReason } from './reschedule';
import { bestWeekdayOf } from './uiHelpers';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const REASON_PHRASES: Record<RescheduleReason, string> = {
  no_time: 'you ran out of time',
  blocked: 'you were waiting on something',
  low_energy: 'of low energy',
  priority_changed: 'priorities changed',
  other: 'of other reasons',
};

export function formatMonthHeading(monthIso: string): string {
  const [y, m] = monthIso.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthIso;
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

export function formatMonthNameOnly(monthIso: string): string {
  const [, m] = monthIso.split('-').map(Number);
  if (!m || m < 1 || m > 12) return monthIso;
  return MONTH_NAMES[m - 1];
}

export function formatHoursOneDecimal(minutes: number): string {
  const hrs = minutes / 60;
  if (hrs === 0) return '0 h';
  if (hrs < 1) return `${Math.round(minutes)} m`;
  const rounded = Math.round(hrs * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} h`;
}

export interface DeltaPresentation {
  direction: 'up' | 'down' | 'flat' | 'none';
  text: string;
}

/** Formats a rate delta (in whole percentage points, e.g. +8 or -3). */
export function formatPointDelta(deltaPoints: number | null, prevMonthName: string): DeltaPresentation {
  if (deltaPoints === null) {
    return { direction: 'none', text: 'Not enough data' };
  }
  const rounded = Math.round(deltaPoints);
  if (rounded === 0) {
    return { direction: 'flat', text: `No change vs ${prevMonthName}` };
  }
  const abs = Math.abs(rounded);
  const unit = abs === 1 ? 'point' : 'points';
  return rounded > 0
    ? { direction: 'up', text: `Up ${abs} ${unit} vs ${prevMonthName}` }
    : { direction: 'down', text: `Down ${abs} ${unit} vs ${prevMonthName}` };
}

export function formatMinutesDelta(
  deltaMinutes: number,
  prevMinutes: number,
  prevMonthName: string
): DeltaPresentation {
  if (prevMinutes === 0 && deltaMinutes === 0) {
    return { direction: 'none', text: 'Not enough data' };
  }
  if (prevMinutes === 0) {
    return { direction: 'none', text: `No time logged in ${prevMonthName}` };
  }
  if (Math.abs(deltaMinutes) < 15) {
    return { direction: 'flat', text: `No change vs ${prevMonthName}` };
  }
  const hours = Math.round((Math.abs(deltaMinutes) / 60) * 10) / 10;
  const label = hours < 1 ? `${Math.round(Math.abs(deltaMinutes))} min` : `${hours} h`;
  return deltaMinutes > 0
    ? { direction: 'up', text: `Up ${label} vs ${prevMonthName}` }
    : { direction: 'down', text: `Down ${label} vs ${prevMonthName}` };
}

/**
 * Generates one plain-language insight sentence for a month.
 * Never states a trend from fewer than 7 active days.
 */
export function formatMonthInsight(report: MonthReport): string {
  if (report.summary.activeDays < 7) {
    return 'Not enough days yet to compare with last month.';
  }

  const parts: string[] = [];
  const bestDay = bestWeekdayOf(report.weekdays);
  if (bestDay) {
    parts.push(`Your best days were ${bestDay.label}s.`);
  }

  const prevName = formatMonthNameOnly(previousMonth(report.month));
  const habitDeltaPts = report.delta.habitRate !== null ? Math.round(report.delta.habitRate * 100) : null;
  const taskDeltaPts = report.delta.taskRate !== null ? Math.round(report.delta.taskRate * 100) : null;

  if (habitDeltaPts !== null && report.previous.activeDays >= 7) {
    if (habitDeltaPts === 0) {
      parts.push(`Habit consistency saw no change compared with ${prevName}.`);
    } else if (habitDeltaPts > 0) {
      parts.push(`Habit consistency is up ${habitDeltaPts} points on ${prevName}.`);
    } else {
      parts.push(`Habit consistency is down ${Math.abs(habitDeltaPts)} points on ${prevName}.`);
    }
  } else if (taskDeltaPts !== null && report.previous.activeDays >= 7) {
    if (taskDeltaPts === 0) {
      parts.push(`Task completion matched ${prevName}.`);
    } else if (taskDeltaPts > 0) {
      parts.push(`Task completion is up ${taskDeltaPts} points on ${prevName}.`);
    } else {
      parts.push(`Task completion is down ${Math.abs(taskDeltaPts)} points on ${prevName}.`);
    }
  } else if (parts.length === 0) {
    parts.push(
      `You logged ${report.summary.activeDays} active days in ${formatMonthNameOnly(report.month)}.`
    );
  }

  return parts.join(' ');
}

export function formatYearInsight(report: YearReport): string {
  if (report.summary.activeDays < 7) {
    return `Not enough tracked days in ${report.year} yet for a yearly summary.`;
  }

  const parts: string[] = [];
  if (report.bestMonth) {
    parts.push(`Your strongest month was ${formatMonthNameOnly(report.bestMonth.month)}.`);
  }

  const hours = Math.round(report.summary.trackedMin / 60);
  if (report.summary.trackedMin > 0) {
    if (report.previous.trackedMin > 0) {
      const pctDiff = Math.round(
        ((report.summary.trackedMin - report.previous.trackedMin) / report.previous.trackedMin) * 100
      );
      if (pctDiff === 0) {
        parts.push(`You tracked ${hours} hours, matching last year.`);
      } else if (pctDiff > 0) {
        parts.push(`You tracked ${hours} hours, ${pctDiff}% more than last year.`);
      } else {
        parts.push(`You tracked ${hours} hours, ${Math.abs(pctDiff)}% less than last year.`);
      }
    } else {
      parts.push(`You tracked ${hours} hours in ${report.year}.`);
    }
  }

  if (parts.length === 0) {
    return `You tracked ${report.summary.activeDays} active days in ${report.year}.`;
  }
  return parts.join(' ');
}

export function formatRescheduleSentence(
  stats: RescheduleStats,
  periodLabel: string
): string | null {
  if (stats.count === 0) return null;
  const subject = `${stats.count} ${stats.count === 1 ? 'plan' : 'plans'}`;
  const top = stats.topReason && stats.topReason !== 'unspecified' ? stats.topReason : undefined;
  const reasonSuffix = top ? `, most often because ${REASON_PHRASES[top]}` : '';
  return `You moved ${subject} ${periodLabel}${reasonSuffix}.`;
}

/**
 * Builds a UTF-8 CSV with BOM (\uFEFF) so Excel and Sheets open it cleanly.
 */
export function buildReportCsv(points: readonly DayPoint[]): string {
  const header =
    'date,tasks_due,tasks_done,habits_scheduled,habit_score,minutes_tracked,minutes_planned,level';
  const rows = points.map((p) =>
    [
      p.date,
      p.tasksDue,
      p.tasksDone,
      p.habitsScheduled,
      Number.isInteger(p.habitsScore) ? p.habitsScore : p.habitsScore.toFixed(2),
      Math.round(p.trackedMin),
      Math.round(p.plannedMin),
      p.level === null ? '' : p.level.toFixed(2),
    ].join(',')
  );
  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}
