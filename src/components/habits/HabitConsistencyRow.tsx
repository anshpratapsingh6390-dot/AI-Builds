import React, { useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { Habit } from '../../types';
import type { HabitStripSummary } from '../../design/uiHelpers';
import { useReady } from '../../design/useReady';

export interface HabitConsistencyRowProps {
  habit: Habit;
  consistency: HabitStripSummary;
  today: string;
  onSelectHabit: (habit: Habit) => void;
  onSelectCell: (habit: Habit, date: string) => void;
}

function cellAriaLabel(habitName: string, date: string, level: number | null, isFuture: boolean): string {
  if (isFuture) return `${habitName}, ${date}: upcoming`;
  if (level === null) return `${habitName}, ${date}: skipped or not scheduled`;
  const pct = Math.round(level * 100);
  return `${habitName}, ${date}: ${pct}%`;
}

export const HabitConsistencyRow = React.memo(function HabitConsistencyRow({
  habit,
  consistency,
  today,
  onSelectHabit,
  onSelectCell,
}: HabitConsistencyRowProps) {
  const [focusedIndex, setFocusedIndex] = useState(() => Math.max(0, consistency.points.length - 1));
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const ready = useReady();

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLButtonElement>) => {
    const len = consistency.points.length;
    if (len === 0) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = Math.min(len - 1, idx + 1);
    else if (e.key === 'ArrowLeft') nextIdx = Math.max(0, idx - 1);
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = len - 1;

    if (nextIdx !== null && nextIdx !== idx) {
      e.preventDefault();
      setFocusedIndex(nextIdx);
      buttonRefs.current[nextIdx]?.focus();
    }
  };

  const clampedFocus = Math.min(focusedIndex, Math.max(0, consistency.points.length - 1));

  return (
    <div className="py-3.5 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <button
          type="button"
          onClick={() => onSelectHabit(habit)}
          className="text-[15px] font-medium text-ink hover:text-brand-400 transition-colors text-left truncate max-w-[260px]"
        >
          {habit.name}
          {habit.isArchived && (
            <span className="ml-2 text-xs font-normal text-ink-soft">Archived</span>
          )}
        </button>

        <div className="flex items-center gap-4 text-xs text-ink-soft tnum shrink-0">
          <span className="font-semibold text-ink">
            {consistency.rate !== null ? `${consistency.rate}%` : '—'}
          </span>
          <span>
            {consistency.currentStreak > 0 ? `${consistency.currentStreak}d current` : '0d current'}
          </span>
          <span>{consistency.bestStreakInRange}d best</span>
        </div>
      </div>

      {/* Horizontally scrollable tide strip container so page never overflows at 375px */}
      <div
        role="grid"
        aria-label={`${habit.name} consistency`}
        data-ready={ready}
        className="overflow-x-auto pb-1 -mx-1 px-1"
      >
        <div role="row" className="inline-flex items-center gap-[4px] min-w-max">
          {consistency.points.map((p, idx) => {
            const isFuture = p.date > today;
            const isEmpty = !isFuture && p.level === null;
            const style: CSSProperties = {
              ['--level' as string]: isFuture || p.level === null ? 0 : p.level,
              ['--i' as string]: idx,
            };
            const label = cellAriaLabel(habit.name, p.date, p.level, isFuture);

            return (
              <button
                key={p.date}
                ref={(el) => {
                  buttonRefs.current[idx] = el;
                }}
                type="button"
                role="gridcell"
                tabIndex={idx === clampedFocus ? 0 : -1}
                onFocus={() => setFocusedIndex(idx)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                onClick={() => !isFuture && onSelectCell(habit, p.date)}
                disabled={isFuture}
                aria-label={label}
                title={label}
                data-today={p.date === today}
                data-future={isFuture}
                data-empty={isEmpty}
                style={style}
                className="tide-cell w-6 h-6 sm:w-5 sm:h-5 shrink-0 disabled:cursor-default focus-visible:outline-2"
              >
                <span className="tide-cell__water" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
