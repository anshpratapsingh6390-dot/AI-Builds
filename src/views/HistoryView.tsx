import React, { startTransition, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Save } from 'lucide-react';
import { useLifeOS } from '../context/LifeOSContext';
import { useUndoToast } from '../context/UndoToastContext';
import {
  addDays,
  formatDateIso,
  formatDuration,
  getEndOfWeek,
  getStartOfWeek,
  getTodayDateString,
  parseDate,
} from '../utils/dateUtils';
import {
  buildMonthReport,
  buildYearReport,
  type DataBundle,
} from '../design/analytics';
import {
  formatHoursOneDecimal,
  formatMonthHeading,
  formatMonthNameOnly,
} from '../design/progressHelpers';
import { bestWeekdayOf, buildDayPoint, formatShortDayHint } from '../design/uiHelpers';
import { SegmentedTabs, type SegmentedItem } from '../design/SegmentedTabs';

type ReviewTab = 'daily' | 'weekly' | 'monthly' | 'yearly';

const REVIEW_TABS: readonly SegmentedItem<ReviewTab>[] = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' },
] as const;

function shiftMonthIso(monthIso: string, delta: number): string {
  const [y, m] = monthIso.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const HistoryView: React.FC = React.memo(() => {
  const {
    dailyReviews,
    weeklyReviews,
    monthlyReviews,
    yearlyReviews,
    saveDailyReview,
    saveWeeklyReview,
    saveMonthlyReview,
    saveYearlyReview,
    tasks,
    habits,
    occurrences,
    scheduleBlocks,
    timeSessions,
    selectedDate,
    settings,
  } = useLifeOS();
  const { showToast } = useUndoToast();

  const todayStr = getTodayDateString();
  const [reviewType, setReviewType] = useState<ReviewTab>('daily');
  const [cursorDate, setCursorDate] = useState(selectedDate || todayStr);

  useEffect(() => {
    setCursorDate(selectedDate || todayStr);
  }, [selectedDate, todayStr]);

  const startWeek = formatDateIso(getStartOfWeek(parseDate(cursorDate), settings.weekStartDay));
  const endWeek = formatDateIso(getEndOfWeek(parseDate(cursorDate), settings.weekStartDay));
  const currentMonthStr = cursorDate.slice(0, 7);
  const currentYearStr = cursorDate.slice(0, 4);

  // Daily fields
  const [whatWentWell, setWhatWentWell] = useState('');
  const [whatDidNotGoWell, setWhatDidNotGoWell] = useState('');
  const [delaysReason, setDelaysReason] = useState('');
  const [whatLearned, setWhatLearned] = useState('');
  const [tomorrowImprovement, setTomorrowImprovement] = useState('');
  const [topPriorityTomorrow, setTopPriorityTomorrow] = useState('');

  // Weekly fields
  const [weeklyAchievements, setWeeklyAchievements] = useState('');
  const [weeklyObstacles, setWeeklyObstacles] = useState('');
  const [weeklyLessons, setWeeklyLessons] = useState('');
  const [nextWeekPriorities, setNextWeekPriorities] = useState('');

  // Monthly fields
  const [monthlyAchievements, setMonthlyAchievements] = useState('');
  const [monthlyMissed, setMonthlyMissed] = useState('');
  const [monthlyPriorities, setNextMonthPriorities] = useState('');

  // Yearly fields
  const [annualGoalReview, setAnnualGoalReview] = useState('');
  const [majorMilestones, setMajorMilestones] = useState('');
  const [habitsLongTerm, setHabitsLongTerm] = useState('');
  const [keyLessons, setKeyLessons] = useState('');
  const [nextYearPriorities, setNextYearPriorities] = useState('');

  // Populate existing review when switching date/period
  useEffect(() => {
    if (reviewType === 'daily') {
      const existing = dailyReviews.find((r) => r.date === cursorDate);
      setWhatWentWell(existing?.whatWentWell ?? '');
      setWhatDidNotGoWell(existing?.whatDidNotGoWell ?? '');
      setDelaysReason(existing?.delaysReason ?? '');
      setWhatLearned(existing?.whatLearned ?? '');
      setTomorrowImprovement(existing?.tomorrowImprovement ?? '');
      setTopPriorityTomorrow(existing?.topPriorityTomorrow ?? '');
    } else if (reviewType === 'weekly') {
      const existing = weeklyReviews.find((r) => r.weekStart === startWeek);
      setWeeklyAchievements(existing?.achievements ?? '');
      setWeeklyObstacles(existing?.obstacles ?? '');
      setWeeklyLessons(existing?.lessons ?? '');
      setNextWeekPriorities(existing?.nextWeekPriorities ?? '');
    } else if (reviewType === 'monthly') {
      const existing = monthlyReviews.find((r) => r.month === currentMonthStr);
      setMonthlyAchievements(existing?.achievements ?? '');
      setMonthlyMissed(existing?.missedTargets ?? '');
      setNextMonthPriorities(existing?.nextMonthPriorities ?? '');
    } else {
      const existing = yearlyReviews.find((r) => r.year === currentYearStr);
      setAnnualGoalReview(existing?.annualGoalReview ?? '');
      setMajorMilestones(existing?.majorMilestones ?? '');
      setHabitsLongTerm(existing?.habitsLongTerm ?? '');
      setKeyLessons(existing?.keyLessons ?? '');
      setNextYearPriorities(existing?.nextYearPriorities ?? '');
    }
  }, [
    reviewType,
    cursorDate,
    startWeek,
    currentMonthStr,
    currentYearStr,
    dailyReviews,
    weeklyReviews,
    monthlyReviews,
    yearlyReviews,
  ]);

  const dataset: DataBundle = useMemo(
    () => ({ tasks, habits, occurrences, scheduleBlocks, timeSessions }),
    [tasks, habits, occurrences, scheduleBlocks, timeSessions]
  );

  // Read-only evidence facts paired with each review tab
  const dailyEvidence = useMemo(() => {
    if (reviewType !== 'daily') return null;
    return buildDayPoint(cursorDate, dataset);
  }, [reviewType, cursorDate, dataset]);

  const weeklyEvidence = useMemo(() => {
    if (reviewType !== 'weekly') return null;
    const pts = Array.from({ length: 7 }, (_, i) =>
      buildDayPoint(formatDateIso(addDays(parseDate(startWeek), i)), dataset)
    );
    const tasksDue = pts.reduce((s, p) => s + p.tasksDue, 0);
    const tasksDone = pts.reduce((s, p) => s + p.tasksDone, 0);
    const habitsScheduled = pts.reduce((s, p) => s + p.habitsScheduled, 0);
    const habitsScore = pts.reduce((s, p) => s + p.habitsScore, 0);
    const trackedMin = pts.reduce((s, p) => s + p.trackedMin, 0);
    return {
      tasksDue,
      tasksDone,
      habitRate: habitsScheduled > 0 ? Math.round((habitsScore / habitsScheduled) * 100) : null,
      trackedMin,
    };
  }, [reviewType, startWeek, dataset]);

  const monthlyEvidence = useMemo(() => {
    if (reviewType !== 'monthly') return null;
    return buildMonthReport(currentMonthStr, dataset, todayStr);
  }, [reviewType, currentMonthStr, dataset, todayStr]);

  const yearlyEvidence = useMemo(() => {
    if (reviewType !== 'yearly') return null;
    return buildYearReport(Number(currentYearStr), dataset, todayStr);
  }, [reviewType, currentYearStr, dataset, todayStr]);

  const stepPeriod = (dir: -1 | 1) => {
    startTransition(() => {
      if (reviewType === 'daily') {
        setCursorDate(formatDateIso(addDays(parseDate(cursorDate), dir)));
      } else if (reviewType === 'weekly') {
        setCursorDate(formatDateIso(addDays(parseDate(cursorDate), dir * 7)));
      } else if (reviewType === 'monthly') {
        setCursorDate(`${shiftMonthIso(currentMonthStr, dir)}-01`);
      } else {
        setCursorDate(`${Number(currentYearStr) + dir}-01-01`);
      }
    });
  };

  const periodHeading =
    reviewType === 'daily'
      ? formatShortDayHint(cursorDate)
      : reviewType === 'weekly'
      ? `${formatShortDayHint(startWeek)} – ${formatShortDayHint(endWeek)}`
      : reviewType === 'monthly'
      ? formatMonthHeading(currentMonthStr)
      : currentYearStr;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reviewType === 'daily') {
      await saveDailyReview({
        date: cursorDate,
        whatWentWell,
        whatDidNotGoWell,
        delaysReason,
        whatLearned,
        tomorrowImprovement,
        topPriorityTomorrow,
      });
      showToast(`Saved daily review for ${formatShortDayHint(cursorDate)}.`, { durationMs: 4000 });
    } else if (reviewType === 'weekly') {
      await saveWeeklyReview({
        weekStart: startWeek,
        weekEnd: endWeek,
        achievements: weeklyAchievements,
        incompleteGoals: '',
        habitReflections: '',
        timeAnalysis: '',
        obstacles: weeklyObstacles,
        lessons: weeklyLessons,
        nextWeekPriorities,
      });
      showToast('Saved weekly review.', { durationMs: 4000 });
    } else if (reviewType === 'monthly') {
      await saveMonthlyReview({
        month: currentMonthStr,
        achievements: monthlyAchievements,
        goalPercentages: '',
        habitTrends: '',
        timeAllocation: '',
        missedTargets: monthlyMissed,
        comparisons: '',
        nextMonthPriorities: monthlyPriorities,
      });
      showToast(`Saved ${formatMonthHeading(currentMonthStr)} review.`, { durationMs: 4000 });
    } else {
      await saveYearlyReview({
        year: currentYearStr,
        annualGoalReview,
        majorMilestones,
        habitsLongTerm,
        totalTrackedSummary: yearlyEvidence
          ? formatHoursOneDecimal(yearlyEvidence.summary.trackedMin)
          : '',
        keyLessons,
        nextYearPriorities,
      });
      showToast(`Saved ${currentYearStr} review.`, { durationMs: 4000 });
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <header className="space-y-4 border-b border-line pb-5">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            Reviews
          </h1>
          <p className="text-[15px] text-ink-soft">
            Write down what worked and what slipped, right next to your actual numbers.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <SegmentedTabs
            items={REVIEW_TABS}
            value={reviewType}
            onChange={(next) => startTransition(() => setReviewType(next))}
            label="Review frequency"
            idPrefix="reviews-tab"
          />

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => stepPeriod(-1)}
              aria-label="Previous period"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-control border border-line hover:bg-rail text-ink-soft hover:text-ink transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="min-w-[140px] text-center text-sm font-medium text-ink tnum">
              {periodHeading}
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

      {/* Read-only Evidence Strip (prefilled from analytics report) */}
      <section aria-label="Period summary" className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-b border-line pb-5">
        {reviewType === 'daily' && dailyEvidence && (
          <>
            <div>
              <div className="text-xs text-ink-soft">Tasks done</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {dailyEvidence.tasksDone}/{dailyEvidence.tasksDue}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Habits kept</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {dailyEvidence.habitsScheduled > 0
                  ? `${Math.round((dailyEvidence.habitsScore / dailyEvidence.habitsScheduled) * 100)}%`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Time tracked</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {formatDuration(dailyEvidence.trackedMin)}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Day level</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {dailyEvidence.level !== null ? `${Math.round(dailyEvidence.level * 100)}%` : '—'}
              </div>
            </div>
          </>
        )}

        {reviewType === 'weekly' && weeklyEvidence && (
          <>
            <div>
              <div className="text-xs text-ink-soft">Tasks done</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {weeklyEvidence.tasksDone}/{weeklyEvidence.tasksDue}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Habits kept</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {weeklyEvidence.habitRate !== null ? `${weeklyEvidence.habitRate}%` : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Time tracked</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {formatHoursOneDecimal(weeklyEvidence.trackedMin)}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Week</div>
              <div className="text-sm font-medium text-ink tnum mt-1">{startWeek}</div>
            </div>
          </>
        )}

        {reviewType === 'monthly' && monthlyEvidence && (
          <>
            <div>
              <div className="text-xs text-ink-soft">Tasks done</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {monthlyEvidence.summary.taskRate !== null
                  ? `${Math.round(monthlyEvidence.summary.taskRate * 100)}%`
                  : '—'}
              </div>
              <div className="text-xs text-ink-soft tnum">
                {monthlyEvidence.summary.tasksDone} of {monthlyEvidence.summary.tasksDue}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Habits kept</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {monthlyEvidence.summary.habitRate !== null
                  ? `${Math.round(monthlyEvidence.summary.habitRate * 100)}%`
                  : '—'}
              </div>
              <div className="text-xs text-ink-soft tnum">
                {monthlyEvidence.summary.habitsScheduled} scheduled
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Time tracked</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {formatHoursOneDecimal(monthlyEvidence.summary.trackedMin)}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Average day</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {monthlyEvidence.summary.avgLevel !== null
                  ? `${Math.round(monthlyEvidence.summary.avgLevel * 100)}%`
                  : '—'}
              </div>
              {(() => {
                const best = bestWeekdayOf(monthlyEvidence.weekdays);
                return best ? (
                  <div className="text-xs text-ink-soft">Best: {best.label}s</div>
                ) : null;
              })()}
            </div>
          </>
        )}

        {reviewType === 'yearly' && yearlyEvidence && (
          <>
            <div>
              <div className="text-xs text-ink-soft">Tasks done</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {yearlyEvidence.summary.tasksDone}
              </div>
              <div className="text-xs text-ink-soft tnum">
                {yearlyEvidence.summary.taskRate !== null
                  ? `${Math.round(yearlyEvidence.summary.taskRate * 100)}%`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Habits kept</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {yearlyEvidence.summary.habitRate !== null
                  ? `${Math.round(yearlyEvidence.summary.habitRate * 100)}%`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Time tracked</div>
              <div className="font-display text-xl font-semibold text-ink tnum mt-0.5">
                {formatHoursOneDecimal(yearlyEvidence.summary.trackedMin)}
              </div>
            </div>
            <div>
              <div className="text-xs text-ink-soft">Strongest month</div>
              <div className="font-display text-xl font-semibold text-ink mt-0.5">
                {yearlyEvidence.bestMonth
                  ? formatMonthNameOnly(yearlyEvidence.bestMonth.month)
                  : '—'}
              </div>
            </div>
          </>
        )}
      </section>

      {/* Review Form */}
      <form onSubmit={(e) => void handleSave(e)} className="space-y-5">
        {reviewType === 'daily' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">What went well</span>
              <textarea
                rows={3}
                value={whatWentWell}
                onChange={(e) => setWhatWentWell(e.target.value)}
                placeholder="Completed deep work before noon..."
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">What did not go well</span>
              <textarea
                rows={3}
                value={whatDidNotGoWell}
                onChange={(e) => setWhatDidNotGoWell(e.target.value)}
                placeholder="Afternoon ran long..."
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Why things slipped</span>
              <textarea
                rows={2}
                value={delaysReason}
                onChange={(e) => setDelaysReason(e.target.value)}
                placeholder="Unplanned interruption..."
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">What you learned</span>
              <textarea
                rows={2}
                value={whatLearned}
                onChange={(e) => setWhatLearned(e.target.value)}
                placeholder="Leave a 30-minute buffer..."
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">One improvement for tomorrow</span>
              <input
                type="text"
                value={tomorrowImprovement}
                onChange={(e) => setTomorrowImprovement(e.target.value)}
                className="w-full px-3.5 py-2 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Top priority tomorrow</span>
              <input
                type="text"
                value={topPriorityTomorrow}
                onChange={(e) => setTopPriorityTomorrow(e.target.value)}
                className="w-full px-3.5 py-2 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
          </div>
        )}

        {reviewType === 'weekly' && (
          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Key achievements</span>
              <textarea
                rows={3}
                value={weeklyAchievements}
                onChange={(e) => setWeeklyAchievements(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Obstacles</span>
              <textarea
                rows={3}
                value={weeklyObstacles}
                onChange={(e) => setWeeklyObstacles(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Lessons</span>
              <textarea
                rows={2}
                value={weeklyLessons}
                onChange={(e) => setWeeklyLessons(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Priorities for next week</span>
              <textarea
                rows={2}
                value={nextWeekPriorities}
                onChange={(e) => setNextWeekPriorities(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
          </div>
        )}

        {reviewType === 'monthly' && (
          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Wins this month</span>
              <textarea
                rows={3}
                value={monthlyAchievements}
                onChange={(e) => setMonthlyAchievements(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Missed targets and why</span>
              <textarea
                rows={3}
                value={monthlyMissed}
                onChange={(e) => setMonthlyMissed(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Focus for next month</span>
              <textarea
                rows={3}
                value={monthlyPriorities}
                onChange={(e) => setNextMonthPriorities(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
          </div>
        )}

        {reviewType === 'yearly' && (
          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Goal review</span>
              <textarea
                rows={3}
                value={annualGoalReview}
                onChange={(e) => setAnnualGoalReview(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Major milestones</span>
              <textarea
                rows={3}
                value={majorMilestones}
                onChange={(e) => setMajorMilestones(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Long-term habits</span>
              <textarea
                rows={2}
                value={habitsLongTerm}
                onChange={(e) => setHabitsLongTerm(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Key lessons</span>
              <textarea
                rows={2}
                value={keyLessons}
                onChange={(e) => setKeyLessons(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-ink">Priorities for next year</span>
              <textarea
                rows={2}
                value={nextYearPriorities}
                onChange={(e) => setNextYearPriorities(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-control bg-canvas border border-line text-sm text-ink"
              />
            </label>
          </div>
        )}

        <div className="flex items-center justify-end pt-2">
          <button
            type="submit"
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors"
          >
            <Save className="w-4 h-4" />
            <span>Save review</span>
          </button>
        </div>
      </form>
    </div>
  );
});
