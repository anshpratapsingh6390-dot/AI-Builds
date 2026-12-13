import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { Habit, HabitOccurrence } from '../../types';

export interface TodayHabitRowProps {
  habit: Habit;
  occurrence?: HabitOccurrence;
  streak: number;
  onActivate: (habit: Habit) => void;
}

export const TodayHabitRow = React.memo(function TodayHabitRow({
  habit,
  occurrence,
  streak,
  onActivate,
}: TodayHabitRowProps) {
  const isDone = occurrence?.status === 'completed';
  const isPartial = occurrence?.status === 'partial';
  const isSkipped = occurrence?.status === 'skipped';
  const prevDoneRef = useRef(isDone);
  const [justChecked, setJustChecked] = useState(false);

  useEffect(() => {
    if (!prevDoneRef.current && isDone) {
      setJustChecked(true);
    } else if (!isDone) {
      setJustChecked(false);
    }
    prevDoneRef.current = isDone;
  }, [isDone]);

  const progressText =
    habit.targetType !== 'binary'
      ? isPartial && occurrence
        ? `${habit.targetType === 'duration' ? occurrence.completedDuration : occurrence.completedQuantity} of ${habit.targetQuantity} ${habit.unitOfMeasurement}`
        : `${habit.targetQuantity} ${habit.unitOfMeasurement}`
      : null;

  return (
    <div className="group flex items-center justify-between gap-3 py-2.5">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onActivate(habit)}
          aria-label={
            habit.targetType === 'binary'
              ? isDone
                ? `Unmark habit ${habit.name}`
                : `Complete habit ${habit.name}`
              : `Log progress for ${habit.name}`
          }
          aria-pressed={isDone}
          className="min-w-[44px] min-h-[44px] -ml-2.5 flex items-center justify-center rounded-control shrink-0 focus-visible:outline-2"
        >
          <span
            className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${
              justChecked ? 'check-pop ' : ''
            }${
              isDone
                ? 'bg-emerald-400 border-emerald-400 text-canvas'
                : isPartial
                ? 'bg-amber-950 border-amber-400 text-amber-400'
                : isSkipped
                ? 'border-dashed border-line text-ink-soft'
                : 'border-neutral-600 group-hover:border-brand-400 text-transparent'
            }`}
          >
            <Check className="w-3 h-3 stroke-[2.5]" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onActivate(habit)}
          className="min-w-0 flex-1 text-left py-1 rounded-chip"
        >
          <span
            className={`block text-[15px] leading-snug truncate transition-colors duration-200 ${
              isDone
                ? 'line-through text-ink-soft'
                : isSkipped
                ? 'text-ink-soft'
                : 'text-ink font-medium'
            }`}
          >
            {habit.name}
          </span>
          {progressText && (
            <span className="block text-xs text-ink-soft tnum">
              {progressText}
            </span>
          )}
        </button>
      </div>

      <div className="shrink-0 text-xs text-ink-soft tnum whitespace-nowrap">
        {isSkipped ? (
          <span>Skipped</span>
        ) : streak > 0 ? (
          <span className="text-amber-400 font-medium">
            {streak}-day streak
          </span>
        ) : (
          <span>Not started</span>
        )}
      </div>
    </div>
  );
});
