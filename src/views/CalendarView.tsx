import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react';
import { useLifeOS } from '../context/LifeOSContext';
import { formatDuration, getTodayDateString, parseDate } from '../utils/dateUtils';
import { calculateCreditedWorkingTime } from '../utils/rules';
import { buildMonthReport } from '../design/analytics';
import { TideMonth } from '../design/TideGrid';
import { formatShortDayHint } from '../design/uiHelpers';
import type { ViewType } from '../components/AppSidebar';

interface CalendarViewProps {
  onNavigate: (view: ViewType) => void;
}

export const CalendarView: React.FC<CalendarViewProps> = React.memo(({ onNavigate }) => {
  const {
    tasks,
    habits,
    occurrences,
    scheduleBlocks,
    timeSessions,
    settings,
    selectedDate,
    setSelectedDate,
  } = useLifeOS();

  const [currentYear, setCurrentYear] = useState(parseDate(selectedDate).getFullYear());
  const [currentMonth, setCurrentMonth] = useState(parseDate(selectedDate).getMonth());

  useEffect(() => {
    const parsed = parseDate(selectedDate);
    setCurrentYear(parsed.getFullYear());
    setCurrentMonth(parsed.getMonth());
  }, [selectedDate]);

  const todayStr = getTodayDateString();
  const monthIso = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;

  const monthReport = useMemo(
    () =>
      buildMonthReport(
        monthIso,
        { tasks, habits, occurrences, scheduleBlocks, timeSessions },
        todayStr
      ),
    [monthIso, todayStr, tasks, habits, occurrences, scheduleBlocks, timeSessions]
  );

  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear((y) => y - 1);
    } else {
      setCurrentMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear((y) => y + 1);
    } else {
      setCurrentMonth((m) => m + 1);
    }
  };

  const handleTodayMonth = () => {
    const today = new Date();
    setCurrentYear(today.getFullYear());
    setCurrentMonth(today.getMonth());
    setSelectedDate(todayStr);
  };

  const handleSelectDate = (date: string) => {
    if (date === selectedDate) {
      onNavigate('planner');
    } else {
      setSelectedDate(date);
    }
  };

  const { selTasks, selBlocks, selOccurrences, selTrackedMinutes } = useMemo(
    () => ({
      selTasks: tasks.filter((t) => t.dueDate === selectedDate && t.status !== 'cancelled'),
      selBlocks: scheduleBlocks
        .filter((b) => b.date === selectedDate && b.status !== 'cancelled')
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
      selOccurrences: occurrences.filter((o) => o.date === selectedDate),
      selTrackedMinutes: calculateCreditedWorkingTime(selectedDate, scheduleBlocks, timeSessions, tasks)
        .totalTrackedMinutes,
    }),
    [selectedDate, tasks, scheduleBlocks, occurrences, timeSessions]
  );

  const monthName = useMemo(
    () =>
      new Date(currentYear, currentMonth, 1).toLocaleDateString('en-GB', {
        month: 'long',
        year: 'numeric',
      }),
    [currentYear, currentMonth]
  );

  const completedHabits = selOccurrences.filter((o) => o.status === 'completed').length;

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-[28px] sm:text-[34px] font-semibold tracking-tight text-ink leading-tight">
            Calendar
          </h1>
          <p className="text-[15px] text-ink-soft">
            Select a day to inspect it, or select it again to open the day planner.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex items-center gap-1 rounded-control border border-line bg-panel p-1">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-chip text-ink-soft hover:text-ink hover:bg-rail transition-colors"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleTodayMonth}
              className="min-h-[36px] px-3 text-xs font-medium text-ink hover:bg-rail rounded-chip transition-colors"
            >
              Today
            </button>
            <button
              type="button"
              onClick={handleNextMonth}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-chip text-ink-soft hover:text-ink hover:bg-rail transition-colors"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <span className="font-display text-base font-semibold text-ink pl-1 tnum">
            {monthName}
          </span>
        </div>
      </div>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,680px)_minmax(260px,340px)] gap-8 items-start">
        {/* Left: TideMonth */}
        <div className="space-y-3">
          <TideMonth
            points={monthReport.points}
            today={todayStr}
            weekStartDay={settings.weekStartDay}
            selectedDate={selectedDate}
            onSelect={handleSelectDate}
          />
          <p className="text-xs text-ink-soft">
            Water level shows the share of each day's plan finished. Empty outline means nothing planned.
          </p>
        </div>

        {/* Right: Selected Day Inspector */}
        <aside className="space-y-5 lg:border-l lg:border-line lg:pl-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">
                {formatShortDayHint(selectedDate)}
              </h2>
              <p className="text-xs text-ink-soft tnum">
                {formatDuration(selTrackedMinutes)} tracked · {completedHabits} habits kept
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('planner')}
              className="min-h-[36px] inline-flex items-center gap-1 text-xs font-medium text-brand-400 hover:underline shrink-0"
            >
              <span>Open day</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Blocks */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-ink">
              Planned blocks ({selBlocks.length})
            </h3>
            {selBlocks.length === 0 ? (
              <p className="text-xs text-ink-soft">No blocks planned for this day.</p>
            ) : (
              <div className="divide-y divide-line border-t border-b border-line">
                {selBlocks.map((b) => (
                  <div key={b.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="block font-medium text-ink truncate">{b.title}</span>
                      <span className="text-ink-soft tnum">
                        {b.startTime}–{b.endTime}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 font-medium ${
                        b.status === 'completed' ? 'text-emerald-400' : 'text-ink-soft'
                      }`}
                    >
                      {b.status === 'completed' ? 'Done' : b.status === 'in_progress' ? 'In progress' : 'Planned'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Tasks */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-ink">
              Tasks due ({selTasks.length})
            </h3>
            {selTasks.length === 0 ? (
              <p className="text-xs text-ink-soft">No tasks due on this day.</p>
            ) : (
              <div className="divide-y divide-line border-t border-b border-line">
                {selTasks.map((t) => (
                  <div key={t.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`truncate ${
                        t.status === 'completed' ? 'line-through text-ink-soft' : 'text-ink font-medium'
                      }`}
                    >
                      {t.title}
                    </span>
                    <span className="text-ink-soft shrink-0 capitalize">{t.priority}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
});
