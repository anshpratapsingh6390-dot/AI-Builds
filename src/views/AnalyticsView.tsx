import React, { startTransition, useCallback, useDeferredValue, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  X,
} from 'lucide-react';
import { useLifeOS } from '../context/LifeOSContext';
import {
  calculateGoalProgress,
  calculatePeriodWorkingTime,
  isHabitScheduledOnDate,
} from '../utils/rules';
import {
  addDays,
  formatDateIso,
  formatDuration,
  getEndOfWeek,
  getMonthRange,
  getSixMonthRange,
  getStartOfWeek,
  getTodayDateString,
  parseDate,
} from '../utils/dateUtils';
import {
  buildMonthReport,
  buildYearReport,
  occurrenceScore,
  previousMonth,
  rescheduleStats,
  type DataBundle,
  type DayPoint,
  type YearReport,
} from '../design/analytics';
import {
  buildReportCsv,
  formatHoursOneDecimal,
  formatMinutesDelta,
  formatMonthHeading,
  formatMonthInsight,
  formatMonthNameOnly,
  formatPointDelta,
  formatRescheduleSentence,
  formatYearInsight,
  type DeltaPresentation,
} from '../design/progressHelpers';
import { SegmentedTabs, type SegmentedItem } from '../design/SegmentedTabs';
import { TideMonth, TideYear } from '../design/TideGrid';
import { Waterline, PACE_COPY } from '../design/Waterline';
import {
  buildDayPoint,
  buildHabitStrip,
  computeGoalPace,
  formatShortDayHint,
  FULL_WEEKDAYS,
} from '../design/uiHelpers';
import { useReady } from '../design/useReady';

const YEAR_SKELETON_ROWS = Array.from({ length: 12 }, (_, n) => `year-skel-${n}`);

type ProgressPeriod = 'day' | 'week' | 'month' | 'six_month' | 'year';

const PERIOD_TABS: readonly SegmentedItem<ProgressPeriod>[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'six_month', label: '6 months' },
  { id: 'year', label: 'Year' },
] as const;

function DeltaBadge({ delta }: { delta: DeltaPresentation }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-ink-soft">
      {delta.direction === 'up' && (
        <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
      )}
      {delta.direction === 'down' && (
        <ArrowDownRight className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
      )}
      {delta.direction === 'flat' && (
        <Minus className="w-3.5 h-3.5 text-ink-soft shrink-0" aria-hidden="true" />
      )}
      <span>{delta.text}</span>
    </span>
  );
}

function shiftMonth(monthIso: string, deltaMonths: number): string {
  const [y, m] = monthIso.split('-').map(Number);
  const d = new Date(y, m - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const AnalyticsView: React.FC = React.memo(() => {
  const {
    tasks,
    habits,
    occurrences,
    scheduleBlocks,
    timeSessions,
    goals,
    milestones,
    dailyReviews,
    selectedDate,
    settings,
  } = useLifeOS();

  const todayStr = getTodayDateString();
  const [period, setPeriod] = useState<ProgressPeriod>('month');
  const [cursorDate, setCursorDate] = useState<string>(selectedDate || todayStr);
  const [inspectedDay, setInspectedDay] = useState<string | null>(null);
  const ready = useReady();
  const deferredPeriod = useDeferredValue(period);
  const deferredCursorDate = useDeferredValue(cursorDate);

  // Sync cursor month/year if user jumps from elsewhere
  useEffect(() => {
    setCursorDate(selectedDate || todayStr);
  }, [selectedDate, todayStr]);

  const dataset: DataBundle = useMemo(
    () => ({ tasks, habits, occurrences, scheduleBlocks, timeSessions }),
    [tasks, habits, occurrences, scheduleBlocks, timeSessions]
  );

  const activeMonthIso = deferredCursorDate.slice(0, 7);
  const activeYearStr = deferredCursorDate.slice(0, 4);

  // Month report (only computed when deferredPeriod === 'month')
  const monthReport = useMemo(() => {
    if (deferredPeriod !== 'month') return null;
    return buildMonthReport(activeMonthIso, dataset, todayStr);
  }, [deferredPeriod, activeMonthIso, dataset, todayStr]);

  const monthReschedules = useMemo(() => {
    if (deferredPeriod !== 'month') return null;
    const { startDate, endDate } = getMonthRange(activeMonthIso);
    return rescheduleStats([...tasks, ...scheduleBlocks], startDate, endDate);
  }, [deferredPeriod, activeMonthIso, tasks, scheduleBlocks]);

  // Year report computed once per data/year change via requestIdleCallback when viewing Year
  const [yearReport, setYearReport] = useState<YearReport | null>(null);
  const [yearComputing, setYearComputing] = useState(false);

  useEffect(() => {
    if (period !== 'year') return;
    let cancelled = false;
    setYearComputing(true);
    const compute = () => {
      if (cancelled) return;
      const rep = buildYearReport(Number(activeYearStr), dataset, todayStr);
      if (!cancelled) {
        setYearReport(rep);
        setYearComputing(false);
      }
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(compute, { timeout: 120 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(id);
      };
    }
    const tid = window.setTimeout(compute, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(tid);
    };
  }, [period, activeYearStr, dataset, todayStr]);

  // Habit consistency strips for Month view (sorted weakest first)
  const monthHabitRows = useMemo(() => {
    if (deferredPeriod !== 'month') return [];
    const { startDate, endDate } = getMonthRange(activeMonthIso);
    return habits
      .filter((h) => !h.isArchived || occurrences.some((o) => o.habitId === h.id && o.date >= startDate && o.date <= endDate))
      .map((habit) => ({
        habit,
        consistency: buildHabitStrip(habit, occurrences, startDate, endDate, todayStr),
      }))
      .sort((a, b) => {
        const ra = a.consistency.rate ?? 101;
        const rb = b.consistency.rate ?? 101;
        return ra - rb;
      });
  }, [deferredPeriod, activeMonthIso, habits, occurrences, todayStr]);

  // Goals this month with pace + movement since the 1st of the month
  const monthGoals = useMemo(() => {
    if (deferredPeriod !== 'month') return [];
    const { startDate, endDate } = getMonthRange(activeMonthIso);
    const prevDay = formatDateIso(addDays(parseDate(startDate), -1));
    const evalEnd = endDate < todayStr ? endDate : todayStr;
    return goals
      .filter((g) => !g.isArchived && g.status !== 'archived' && g.startDate <= endDate && g.targetDate >= startDate)
      .map((goal) => {
        const currentProg = calculateGoalProgress(
          goal,
          timeSessions,
          tasks,
          occurrences,
          milestones,
          scheduleBlocks,
          evalEnd
        );
        const startProg = calculateGoalProgress(
          goal,
          timeSessions,
          tasks,
          occurrences,
          milestones,
          scheduleBlocks,
          prevDay
        );
        const pace = computeGoalPace(
          {
            startDate: goal.startDate,
            targetDate: goal.targetDate,
            targetValue: currentProg.targetValue,
            currentValue: currentProg.currentValue,
            status: currentProg.status,
          },
          currentProg.percentage,
          evalEnd
        );
        const deltaSinceFirst = Math.round(currentProg.percentage - startProg.percentage);
        return { goal, progress: currentProg, pace, deltaSinceFirst };
      });
  }, [deferredPeriod, activeMonthIso, goals, timeSessions, tasks, occurrences, milestones, scheduleBlocks, todayStr]);

  // Goals completed in the shown year
  const completedYearGoals = useMemo(() => {
    if (deferredPeriod !== 'year') return [];
    const list: Array<{ id: string; title: string; category: string; completedAt: string }> = [];
    for (const g of goals) {
      const history = g.completionHistory || [];
      const yearEvents = history.filter((ev) => ev.completedAt?.slice(0, 4) === activeYearStr);
      if (yearEvents.length > 0) {
        const latest = yearEvents[yearEvents.length - 1];
        list.push({
          id: `${g.id}-${latest.id}`,
          title: g.title,
          category: g.category,
          completedAt: latest.completedAt.slice(0, 10),
        });
      } else if (g.status === 'completed' && (g.completedAt || g.updatedAt)?.slice(0, 4) === activeYearStr) {
        list.push({
          id: g.id,
          title: g.title,
          category: g.category,
          completedAt: (g.completedAt || g.updatedAt).slice(0, 10),
        });
      }
    }
    return list.sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  }, [deferredPeriod, goals, activeYearStr]);

  // Active window start/end + points for Day / Week / 6 months + category breakdown
  const { periodLabel, windowStart, windowEnd, windowPoints } = useMemo(() => {
    const ref = parseDate(deferredCursorDate);
    if (deferredPeriod === 'day') {
      return {
        periodLabel: formatShortDayHint(deferredCursorDate),
        windowStart: deferredCursorDate,
        windowEnd: deferredCursorDate,
        windowPoints: [buildDayPoint(deferredCursorDate, dataset)],
      };
    }
    if (deferredPeriod === 'week') {
      const start = getStartOfWeek(ref, settings.weekStartDay);
      const end = getEndOfWeek(ref, settings.weekStartDay);
      const startIso = formatDateIso(start);
      const endIso = formatDateIso(end);
      const pts: DayPoint[] = Array.from({ length: 7 }, (_, i) =>
        buildDayPoint(formatDateIso(addDays(start, i)), dataset)
      );
      return {
        periodLabel: `${formatShortDayHint(startIso)} – ${formatShortDayHint(endIso)}`,
        windowStart: startIso,
        windowEnd: endIso,
        windowPoints: pts,
      };
    }
    if (deferredPeriod === 'six_month') {
      const half: 1 | 2 = ref.getMonth() < 6 ? 1 : 2;
      const range = getSixMonthRange(ref.getFullYear(), half);
      const pts: DayPoint[] = [];
      let cur = parseDate(range.startDate);
      const endObj = parseDate(range.endDate);
      while (cur <= endObj) {
        pts.push(buildDayPoint(formatDateIso(cur), dataset));
        cur = addDays(cur, 1);
      }
      return {
        periodLabel: range.label,
        windowStart: range.startDate,
        windowEnd: range.endDate,
        windowPoints: pts,
      };
    }
    if (deferredPeriod === 'month') {
      const range = getMonthRange(activeMonthIso);
      return {
        periodLabel: formatMonthHeading(activeMonthIso),
        windowStart: range.startDate,
        windowEnd: range.endDate,
        windowPoints: monthReport?.points ?? [],
      };
    }
    // year
    const allYearPoints = yearReport ? yearReport.months.flatMap((m) => m.points) : [];
    return {
      periodLabel: activeYearStr,
      windowStart: `${activeYearStr}-01-01`,
      windowEnd: `${activeYearStr}-12-31`,
      windowPoints: allYearPoints,
    };
  }, [deferredPeriod, deferredCursorDate, dataset, settings.weekStartDay, activeMonthIso, activeYearStr, monthReport, yearReport]);

  // Where your time went (ranked horizontal bars)
  const categoryBreakdown = useMemo(() => {
    const wt = calculatePeriodWorkingTime(windowStart, windowEnd, scheduleBlocks, timeSessions, tasks);
    const total = wt.totalTrackedMinutes || 0;
    return Array.from(wt.categoryBreakdown.entries())
      .filter(([, mins]) => mins > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([category, minutes]) => ({
        category,
        minutes,
        percentage: total > 0 ? Math.round((minutes / total) * 100) : 0,
      }));
  }, [windowStart, windowEnd, scheduleBlocks, timeSessions, tasks]);

  // Step period backward/forward
  const stepPeriod = useCallback(
    (dir: -1 | 1) => {
      startTransition(() => {
        setInspectedDay(null);
        const curMonth = cursorDate.slice(0, 7);
        const curYear = cursorDate.slice(0, 4);
        if (period === 'day') {
          setCursorDate(formatDateIso(addDays(parseDate(cursorDate), dir)));
        } else if (period === 'week') {
          setCursorDate(formatDateIso(addDays(parseDate(cursorDate), dir * 7)));
        } else if (period === 'month') {
          setCursorDate(`${shiftMonth(curMonth, dir)}-01`);
        } else if (period === 'six_month') {
          setCursorDate(`${shiftMonth(curMonth, dir * 6)}-01`);
        } else {
          const nextYear = Number(curYear) + dir;
          setCursorDate(`${nextYear}-01-01`);
        }
      });
    },
    [period, cursorDate]
  );

  // Download CSV (UTF-8 with BOM)
  const handleDownloadCsv = useCallback(() => {
    const pts =
      period === 'month' && monthReport
        ? monthReport.points
        : period === 'year' && yearReport
        ? yearReport.months.flatMap((m) => m.points)
        : windowPoints;
    const csv = buildReportCsv(pts);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = period === 'month' ? activeMonthIso : period === 'year' ? activeYearStr : cursorDate;
    a.download = `woli-progress-${period}-${slug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [period, monthReport, yearReport, windowPoints, activeMonthIso, activeYearStr, cursorDate]);

  // Inspected day detail data (for Month TideMonth click)
  const inspectedDayData = useMemo(() => {
    if (!inspectedDay) return null;
    const dayTasks = tasks.filter((t) => t.dueDate === inspectedDay && t.status !== 'cancelled');
    const dayHabits = habits
      .filter((h) => !h.isArchived && isHabitScheduledOnDate(h, inspectedDay))
      .map((h) => {
        const occ = occurrences.find((o) => o.habitId === h.id && o.date === inspectedDay);
        return { habit: h, occ, score: occurrenceScore(h, occ) };
      });
    const review = dailyReviews.find((r) => r.date === inspectedDay) ?? null;
    const point = monthReport?.points.find((p) => p.date === inspectedDay) ?? buildDayPoint(inspectedDay, dataset);
    return { date: inspectedDay, point, dayTasks, dayHabits, review };
  }, [inspectedDay, tasks, habits, occurrences, dailyReviews, monthReport, dataset]);

  const maxCategoryMinutes = categoryBreakdown[0]?.minutes || 1;

  // Compact stats for Day / Week / 6 months
  const windowSummary = useMemo(() => {
    if (period === 'month' || period === 'year') return null;
    const past = windowPoints.filter((p) => p.date <= todayStr);
    const tasksDue = past.reduce((s, p) => s + p.tasksDue, 0);
    const tasksDone = past.reduce((s, p) => s + p.tasksDone, 0);
    const habitsScheduled = past.reduce((s, p) => s + p.habitsScheduled, 0);
    const habitsScore = past.reduce((s, p) => s + p.habitsScore, 0);
    const trackedMin = past.reduce((s, p) => s + p.trackedMin, 0);
    const levelDays = past.filter((p) => p.level !== null);
    const avgLevel =
      levelDays.length > 0
        ? Math.round((levelDays.reduce((s, p) => s + (p.level ?? 0), 0) / levelDays.length) * 100)
        : null;
    return {
      tasksDue,
      tasksDone,
      taskRate: tasksDue > 0 ? Math.round((tasksDone / tasksDue) * 100) : null,
      habitRate: habitsScheduled > 0 ? Math.round((habitsScore / habitsScheduled) * 100) : null,
      trackedMin,
      avgLevel,
    };
  }, [period, windowPoints, todayStr]);

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-12">
      {/* Header & Controls */}
      <header className="space-y-4 border-b border-line pb-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
              Progress
            </h1>
            <p className="text-[15px] text-ink-soft">
              {period === 'month' && monthReport
                ? formatMonthInsight(monthReport)
                : period === 'year' && yearReport
                ? formatYearInsight(yearReport)
                : `Summary for ${periodLabel}.`}
            </p>
          </div>

          <button
            type="button"
            onClick={handleDownloadCsv}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control border border-line bg-canvas hover:bg-rail text-sm font-medium text-ink transition-colors self-start sm:self-auto shrink-0"
          >
            <Download className="w-4 h-4 text-ink-soft" />
            <span>Download CSV</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="overflow-x-auto pb-1">
            <SegmentedTabs
              items={PERIOD_TABS}
              value={period}
              onChange={(next) => {
                startTransition(() => {
                  setInspectedDay(null);
                  setPeriod(next);
                });
              }}
              label="Progress timeframe"
              idPrefix="progress-period"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => stepPeriod(-1)}
              aria-label="Previous period"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-control border border-line hover:bg-rail text-ink-soft hover:text-ink transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="min-w-[132px] text-center text-sm font-medium text-ink tnum">
              {periodLabel}
            </span>
            <button
              type="button"
              onClick={() => stepPeriod(1)}
              aria-label="Next period"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-control border border-line hover:bg-rail text-ink-soft hover:text-ink transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* MONTH VIEW */}
      {period === 'month' && monthReport && (
        <div className="space-y-10">
          {/* TideMonth + 4 inline figures */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 space-y-2">
              <TideMonth
                points={monthReport.points}
                today={todayStr}
                weekStartDay={settings.weekStartDay}
                selectedDate={inspectedDay ?? undefined}
                onSelect={(d) => setInspectedDay((prev) => (prev === d ? null : d))}
              />
              <p className="text-xs text-ink-soft">
                Select any day to inspect its tasks, habits, tracked time, and review note.
              </p>
            </div>

            <div className="lg:col-span-5 divide-y divide-line border-y border-line">
              {(() => {
                const prevName = formatMonthNameOnly(previousMonth(monthReport.month));
                const s = monthReport.summary;
                const d = monthReport.delta;
                const figures = [
                  {
                    label: 'Tasks done',
                    value: s.taskRate !== null ? `${Math.round(s.taskRate * 100)}%` : '—',
                    sub: `${s.tasksDone} of ${s.tasksDue}`,
                    delta: formatPointDelta(d.taskRate !== null ? d.taskRate * 100 : null, prevName),
                  },
                  {
                    label: 'Habits kept',
                    value: s.habitRate !== null ? `${Math.round(s.habitRate * 100)}%` : '—',
                    sub: `${s.habitsScheduled} scheduled`,
                    delta: formatPointDelta(d.habitRate !== null ? d.habitRate * 100 : null, prevName),
                  },
                  {
                    label: 'Time tracked',
                    value: formatHoursOneDecimal(s.trackedMin),
                    sub:
                      s.plannedMin > 0
                        ? `${formatHoursOneDecimal(s.plannedMin)} planned`
                        : 'Logged work',
                    delta: formatMinutesDelta(
                      d.trackedMin,
                      monthReport.previous.trackedMin,
                      prevName
                    ),
                  },
                  {
                    label: 'Average day',
                    value: s.avgLevel !== null ? `${Math.round(s.avgLevel * 100)}%` : '—',
                    sub: `${s.activeDays} active days`,
                    delta: formatPointDelta(d.avgLevel !== null ? d.avgLevel * 100 : null, prevName),
                  },
                ];

                return figures.map((f) => (
                  <div key={f.label} className="py-3.5 flex items-baseline justify-between gap-4">
                    <div className="space-y-0.5">
                      <div className="text-sm font-medium text-ink">{f.label}</div>
                      <DeltaBadge delta={f.delta} />
                    </div>
                    <div className="text-right tnum shrink-0">
                      <div className="font-display text-2xl font-semibold text-ink">
                        {f.value}
                      </div>
                      <div className="text-xs text-ink-soft">{f.sub}</div>
                    </div>
                  </div>
                ));
              })()}
            </div>
          </section>

          {/* Inspected day side panel (inline drawer when a TideMonth cell is selected) */}
          {inspectedDayData && (
            <section
              aria-label={`Details for ${inspectedDayData.date}`}
              className="surface p-5 space-y-4 border border-line"
            >
              <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-ink">
                    {formatShortDayHint(inspectedDayData.date)}
                  </h2>
                  <p className="text-xs text-ink-soft tnum">
                    {inspectedDayData.point.level !== null
                      ? `${Math.round(inspectedDayData.point.level * 100)}% day`
                      : 'Nothing planned'}{' '}
                    · {formatDuration(inspectedDayData.point.trackedMin)} tracked
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedDay(null)}
                  aria-label="Close day detail"
                  className="p-1.5 rounded-chip text-ink-soft hover:text-ink hover:bg-rail"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-ink-soft">
                    Tasks ({inspectedDayData.point.tasksDone}/{inspectedDayData.point.tasksDue})
                  </h3>
                  {inspectedDayData.dayTasks.length === 0 ? (
                    <p className="text-xs text-ink-soft">No tasks due.</p>
                  ) : (
                    <ul className="space-y-1">
                      {inspectedDayData.dayTasks.map((t) => (
                        <li
                          key={t.id}
                          className={`text-xs truncate ${
                            t.status === 'completed' ? 'line-through text-ink-soft' : 'text-ink'
                          }`}
                        >
                          {t.title}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-ink-soft">Habits</h3>
                  {inspectedDayData.dayHabits.length === 0 ? (
                    <p className="text-xs text-ink-soft">No habits scheduled.</p>
                  ) : (
                    <ul className="space-y-1">
                      {inspectedDayData.dayHabits.map(({ habit, occ, score }) => (
                        <li key={habit.id} className="text-xs flex justify-between gap-2">
                          <span className="text-ink truncate">{habit.name}</span>
                          <span className="text-ink-soft tnum shrink-0">
                            {occ?.status === 'skipped'
                              ? 'Skipped'
                              : score !== null
                              ? `${Math.round(score * 100)}%`
                              : '—'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-ink-soft">Daily review note</h3>
                  {inspectedDayData.review?.whatWentWell ? (
                    <p className="text-xs text-ink leading-relaxed">
                      {inspectedDayData.review.whatWentWell}
                    </p>
                  ) : (
                    <p className="text-xs text-ink-soft">No review written for this day.</p>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Weekday profile (7 horizontal bars) */}
          <section className="space-y-3 border-t border-line pt-6">
            <h2 className="font-display text-lg font-semibold text-ink">Weekday profile</h2>
            <div className="space-y-2.5 max-w-2xl">
              {(settings.weekStartDay === 1
                ? [...monthReport.weekdays.slice(1), monthReport.weekdays[0]]
                : monthReport.weekdays
              ).map((w) => {
                const pct = w.avgLevel !== null ? Math.round(w.avgLevel * 100) : null;
                const label = FULL_WEEKDAYS[w.weekday] ?? 'Day';
                return (
                  <div key={w.weekday} className="grid grid-cols-12 items-center gap-3 text-sm">
                    <span className="col-span-3 sm:col-span-2 text-ink-soft">{label.slice(0, 3)}</span>
                    <div className="relative col-span-7 sm:col-span-8 h-2 rounded-full bg-rail overflow-hidden" data-ready={ready}>
                      <div
                        className="waterline__fill h-full rounded-full bg-brand-400"
                        style={{ '--w': `${pct ?? 0}%` } as CSSProperties}
                      />
                    </div>
                    <span className="col-span-2 text-right text-xs text-ink tnum">
                      {pct !== null ? `${pct}%` : '—'}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Habit consistency (sorted weakest first) */}
          {monthHabitRows.length > 0 && (
            <section className="space-y-3 border-t border-line pt-6">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-display text-lg font-semibold text-ink">Habit consistency</h2>
                <span className="text-xs text-ink-soft">Weakest first</span>
              </div>
              <div className="divide-y divide-line border-y border-line">
                {monthHabitRows.map(({ habit, consistency }) => (
                  <div key={habit.id} className="py-3 space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-ink truncate">{habit.name}</span>
                      <span className="text-xs font-semibold text-ink tnum shrink-0">
                        {consistency.rate !== null ? `${consistency.rate}%` : '—'}
                      </span>
                    </div>
                    <div className="overflow-x-auto pb-1">
                      <div className="inline-flex items-center gap-[3px] min-w-max" data-ready={ready}>
                        {consistency.points.map((p, idx) => {
                          const isFuture = p.date > todayStr;
                          const isEmpty = !isFuture && p.level === null;
                          const pct = p.level !== null ? Math.round(p.level * 100) : null;
                          return (
                            <span
                              key={p.date}
                              aria-label={`${habit.name}, ${p.date}: ${
                                isFuture ? 'upcoming' : pct !== null ? `${pct}%` : 'skipped or off'
                              }`}
                              title={`${p.date}: ${pct !== null ? `${pct}%` : '—'}`}
                              data-today={p.date === todayStr}
                              data-future={isFuture}
                              data-empty={isEmpty}
                              style={
                                {
                                  '--level': isFuture || p.level === null ? 0 : p.level,
                                  '--i': idx,
                                } as CSSProperties
                              }
                              className="tide-cell w-4 h-4 shrink-0"
                            >
                              <span className="tide-cell__water" aria-hidden="true" />
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Goals this month */}
          {monthGoals.length > 0 && (
            <section className="space-y-3 border-t border-line pt-6">
              <h2 className="font-display text-lg font-semibold text-ink">Goals this month</h2>
              <div className="divide-y divide-line border-y border-line">
                {monthGoals.map(({ goal, progress, pace, deltaSinceFirst }) => (
                  <div key={goal.id} className="py-3.5 space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-ink">{goal.title}</span>
                      <div className="flex items-center gap-3 text-xs tnum">
                        <span className="font-semibold text-ink">{Math.round(progress.percentage)}%</span>
                        <span className="text-ink-soft">{PACE_COPY[pace.status]}</span>
                        {deltaSinceFirst !== 0 && (
                          <span className="text-ink-soft">
                            {deltaSinceFirst > 0 ? `+${deltaSinceFirst}` : deltaSinceFirst} pts since 1st
                          </span>
                        )}
                      </div>
                    </div>
                    <Waterline
                      percent={progress.percentage}
                      expectedPercent={pace.expectedPercent}
                      status={pace.status}
                      label={goal.title}
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Where your time went (ranked horizontal bars, no pie) */}
          <section className="space-y-3 border-t border-line pt-6">
            <h2 className="font-display text-lg font-semibold text-ink">Where your time went</h2>
            {categoryBreakdown.length === 0 ? (
              <p className="text-sm text-ink-soft">No working time logged in this period.</p>
            ) : (
              <div className="space-y-3 max-w-2xl">
                {categoryBreakdown.map((item) => (
                  <div key={item.category} className="space-y-1">
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="text-ink font-medium">{item.category}</span>
                      <span className="text-xs text-ink-soft tnum">
                        {formatDuration(item.minutes)} ({item.percentage}%)
                      </span>
                    </div>
                    <div className="relative h-2 rounded-full bg-rail overflow-hidden" data-ready={ready}>
                      <div
                        className="waterline__fill h-full rounded-full bg-brand-500"
                        style={{ '--w': `${Math.max(2, Math.round((item.minutes / maxCategoryMinutes) * 100))}%` } as CSSProperties}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Plans that moved (hidden when count is 0) */}
          {(() => {
            const moveSentence = monthReschedules
              ? formatRescheduleSentence(monthReschedules, 'this month')
              : null;
            if (!moveSentence) return null;
            return (
              <section className="space-y-1.5 border-t border-line pt-6">
                <h2 className="font-display text-lg font-semibold text-ink">Plans that moved</h2>
                <p className="text-sm text-ink-soft">{moveSentence}</p>
              </section>
            );
          })()}
        </div>
      )}

      {/* YEAR VIEW */}
      {period === 'year' && (
        <div className="space-y-10">
          {yearComputing || !yearReport ? (
            <div className="space-y-2 py-4" aria-busy="true" aria-label="Loading yearly report">
              {YEAR_SKELETON_ROWS.map((rowKey) => (
                <div key={rowKey} className="h-4 rounded-chip bg-rail opacity-60" />
              ))}
            </div>
          ) : (
            <>
              {/* Full-width TideYear (scrolls horizontally on 375px inside its own container) */}
              <section className="space-y-2">
                <TideYear
                  months={yearReport.months.map((m) => ({
                    month: m.month,
                    label: formatMonthNameOnly(m.month).slice(0, 3),
                    points: m.points,
                  }))}
                  today={todayStr}
                  onSelectMonth={(monthIso) => {
                    startTransition(() => {
                      setCursorDate(`${monthIso}-01`);
                      setPeriod('month');
                    });
                  }}
                />
                <p className="text-xs text-ink-soft">
                  Select a month label to open that month in detail.
                </p>
              </section>

              {/* Month table */}
              <section className="space-y-3 border-t border-line pt-6">
                <h2 className="font-display text-lg font-semibold text-ink">By month</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-line text-xs text-ink-soft">
                        <th className="py-2 pr-4 font-medium">Month</th>
                        <th className="py-2 px-3 font-medium">Average day</th>
                        <th className="py-2 px-3 font-medium text-right">Tasks done</th>
                        <th className="py-2 px-3 font-medium text-right">Habit rate</th>
                        <th className="py-2 pl-3 font-medium text-right">Hours tracked</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {yearReport.months.map((m) => {
                        const avgPct =
                          m.summary.avgLevel !== null ? Math.round(m.summary.avgLevel * 100) : null;
                        const habitPct =
                          m.summary.habitRate !== null
                            ? Math.round(m.summary.habitRate * 100)
                            : null;
                        return (
                          <tr
                            key={m.month}
                            onClick={() => {
                              startTransition(() => {
                                setCursorDate(`${m.month}-01`);
                                setPeriod('month');
                              });
                            }}
                            className="hover:bg-rail/50 cursor-pointer transition-colors"
                          >
                            <td className="py-2.5 pr-4 font-medium text-ink">
                              {formatMonthNameOnly(m.month)}
                            </td>
                            <td className="py-2.5 px-3 min-w-[140px]">
                              <div className="flex items-center gap-2.5">
                                <div className="relative flex-1 h-1.5 rounded-full bg-rail overflow-hidden max-w-[96px]" data-ready={ready}>
                                  <div
                                    className="waterline__fill h-full rounded-full bg-brand-400"
                                    style={{ '--w': `${avgPct ?? 0}%` } as CSSProperties}
                                  />
                                </div>
                                <span className="text-xs text-ink tnum w-9 text-right">
                                  {avgPct !== null ? `${avgPct}%` : '—'}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right text-ink tnum">
                              {m.summary.tasksDue > 0
                                ? `${m.summary.tasksDone}/${m.summary.tasksDue}`
                                : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right text-ink tnum">
                              {habitPct !== null ? `${habitPct}%` : '—'}
                            </td>
                            <td className="py-2.5 pl-3 text-right text-ink tnum">
                              {formatHoursOneDecimal(m.summary.trackedMin)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Year-over-year comparison */}
              <section className="space-y-3 border-t border-line pt-6">
                <h2 className="font-display text-lg font-semibold text-ink">
                  {yearReport.year} compared with {yearReport.year - 1}
                </h2>
                <div className="divide-y divide-line border-y border-line max-w-xl text-sm">
                  {[
                    {
                      label: 'Average day',
                      curr:
                        yearReport.summary.avgLevel !== null
                          ? `${Math.round(yearReport.summary.avgLevel * 100)}%`
                          : '—',
                      prev:
                        yearReport.previous.avgLevel !== null
                          ? `${Math.round(yearReport.previous.avgLevel * 100)}%`
                          : '—',
                    },
                    {
                      label: 'Tasks done',
                      curr: `${yearReport.summary.tasksDone}`,
                      prev: `${yearReport.previous.tasksDone}`,
                    },
                    {
                      label: 'Habit rate',
                      curr:
                        yearReport.summary.habitRate !== null
                          ? `${Math.round(yearReport.summary.habitRate * 100)}%`
                          : '—',
                      prev:
                        yearReport.previous.habitRate !== null
                          ? `${Math.round(yearReport.previous.habitRate * 100)}%`
                          : '—',
                    },
                    {
                      label: 'Hours tracked',
                      curr: formatHoursOneDecimal(yearReport.summary.trackedMin),
                      prev: formatHoursOneDecimal(yearReport.previous.trackedMin),
                    },
                  ].map((row) => (
                    <div key={row.label} className="py-3 grid grid-cols-3 items-baseline gap-2">
                      <span className="text-ink-soft">{row.label}</span>
                      <span className="text-right font-semibold text-ink tnum">{row.curr}</span>
                      <span className="text-right text-ink-soft tnum">{row.prev}</span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Goals completed this year */}
              <section className="space-y-3 border-t border-line pt-6">
                <h2 className="font-display text-lg font-semibold text-ink">
                  Goals completed in {yearReport.year}
                </h2>
                {completedYearGoals.length === 0 ? (
                  <p className="text-sm text-ink-soft">No goals completed in {yearReport.year} yet.</p>
                ) : (
                  <ul className="divide-y divide-line border-y border-line max-w-2xl">
                    {completedYearGoals.map((g) => (
                      <li
                        key={g.id}
                        className="py-2.5 flex items-baseline justify-between gap-4 text-sm"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-ink">{g.title}</span>
                          <span className="ml-2 text-xs text-ink-soft">{g.category}</span>
                        </div>
                        <span className="text-xs text-ink-soft tnum shrink-0">
                          {formatShortDayHint(g.completedAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* DAY / WEEK / 6 MONTHS VIEWS (restyled cleanly without cards/pies) */}
      {(period === 'day' || period === 'week' || period === 'six_month') && windowSummary && (
        <div className="space-y-8">
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-6 border-b border-line pb-6">
            <div>
              <div className="text-xs text-ink-soft">Tasks done</div>
              <div className="font-display text-2xl font-semibold text-ink tnum mt-1">
                {windowSummary.taskRate !== null ? `${windowSummary.taskRate}%` : '—'}
              </div>
              <div className="text-xs text-ink-soft tnum">
                {windowSummary.tasksDone} of {windowSummary.tasksDue}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Habits kept</div>
              <div className="font-display text-2xl font-semibold text-ink tnum mt-1">
                {windowSummary.habitRate !== null ? `${windowSummary.habitRate}%` : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Time tracked</div>
              <div className="font-display text-2xl font-semibold text-ink tnum mt-1">
                {formatHoursOneDecimal(windowSummary.trackedMin)}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Average day</div>
              <div className="font-display text-2xl font-semibold text-ink tnum mt-1">
                {windowSummary.avgLevel !== null ? `${windowSummary.avgLevel}%` : '—'}
              </div>
            </div>
          </section>

          {/* Daily tide bar strip for Week */}
          {period === 'week' && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-semibold text-ink">Each day</h2>
              <div className="divide-y divide-line border-y border-line max-w-2xl">
                {windowPoints.map((p) => (
                  <div key={p.date} className="py-2.5 grid grid-cols-12 items-center gap-3 text-sm">
                    <span className="col-span-4 text-ink-soft">{formatShortDayHint(p.date)}</span>
                    <div className="relative col-span-5 h-2 rounded-full bg-rail overflow-hidden" data-ready={ready}>
                      <div
                        className="waterline__fill h-full rounded-full bg-brand-400"
                        style={{ '--w': `${p.level !== null ? Math.round(p.level * 100) : 0}%` } as CSSProperties}
                      />
                    </div>
                    <span className="col-span-3 text-right text-xs text-ink tnum">
                      {p.level !== null ? `${Math.round(p.level * 100)}%` : '—'} ·{' '}
                      {formatDuration(p.trackedMin)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Where your time went */}
          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold text-ink">Where your time went</h2>
            {categoryBreakdown.length === 0 ? (
              <p className="text-sm text-ink-soft">No working time logged in this period.</p>
            ) : (
              <div className="space-y-3 max-w-2xl">
                {categoryBreakdown.map((item) => (
                  <div key={item.category} className="space-y-1">
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="text-ink font-medium">{item.category}</span>
                      <span className="text-xs text-ink-soft tnum">
                        {formatDuration(item.minutes)} ({item.percentage}%)
                      </span>
                    </div>
                    <div className="relative h-2 rounded-full bg-rail overflow-hidden" data-ready={ready}>
                      <div
                        className="waterline__fill h-full rounded-full bg-brand-500"
                        style={
                          {
                            '--w': `${Math.max(2, Math.round((item.minutes / maxCategoryMinutes) * 100))}%`,
                          } as CSSProperties
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
});
