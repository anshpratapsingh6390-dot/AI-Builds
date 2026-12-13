import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Habit, HabitOccurrence, HabitOccurrenceStatus } from '../../types';
import { scrimVariants, sheetVariants } from '../../design/motion';

export interface TodayHabitLogSheetProps {
  habit: Habit | null;
  date: string;
  occurrence?: HabitOccurrence;
  onClose: () => void;
  onSave: (
    habitId: string,
    date: string,
    status: HabitOccurrenceStatus,
    completedQuantity: number,
    completedDuration: number
  ) => Promise<void> | void;
}

export const TodayHabitLogSheet = React.memo(function TodayHabitLogSheet({
  habit,
  date,
  occurrence,
  onClose,
  onSave,
}: TodayHabitLogSheetProps) {
  const [amount, setAmount] = useState(0);

  useEffect(() => {
    if (!habit) return;
    if (occurrence) {
      const current =
        habit.targetType === 'duration'
          ? occurrence.completedDuration || occurrence.completedQuantity
          : occurrence.completedQuantity || occurrence.completedDuration;
      setAmount(current);
    } else {
      setAmount(habit.targetQuantity);
    }
  }, [habit, occurrence]);

  const handleSave = async (val: number) => {
    if (!habit) return;
    const clean = Math.max(0, Number.isFinite(val) ? val : 0);
    const isDuration = habit.targetType === 'duration';
    const target = habit.targetQuantity || 1;
    const status: HabitOccurrenceStatus =
      clean >= target ? 'completed' : clean > 0 ? 'partial' : 'missed';
    await onSave(
      habit.id,
      date,
      status,
      isDuration ? 0 : clean,
      isDuration ? clean : 0
    );
    onClose();
  };

  return (
    <AnimatePresence>
      {habit && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
          initial="hidden"
          animate="visible"
          exit="exit"
        >
          <motion.div
            variants={scrimVariants}
            className="absolute inset-0 bg-neutral-50/40"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            variants={sheetVariants}
            role="dialog"
            aria-modal="true"
            aria-labelledby="today-habit-sheet-title"
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            className="surface relative w-full max-w-sm rounded-b-none p-5 sm:rounded-b-panel"
          >
            <h2 id="today-habit-sheet-title" className="font-display text-lg font-semibold text-ink">
              {habit.name}
            </h2>
            <p className="mt-0.5 text-xs text-ink-soft tnum">
              Target: {habit.targetQuantity} {habit.unitOfMeasurement}
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSave(amount);
              }}
              className="mt-4 space-y-4"
            >
              <label className="block text-sm text-ink-soft">
                Amount completed ({habit.unitOfMeasurement})
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  className="mt-1 block w-full rounded-control border border-line bg-canvas px-3 py-2 text-ink tnum"
                  autoFocus
                />
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleSave(habit.targetQuantity)}
                  className="min-h-[36px] px-3 py-1.5 rounded-control border border-line bg-canvas hover:bg-rail text-xs font-medium text-ink"
                >
                  Mark full ({habit.targetQuantity})
                </button>
                <button
                  type="button"
                  onClick={() => void handleSave(0)}
                  className="min-h-[36px] px-3 py-1.5 rounded-control border border-line bg-canvas hover:bg-rail text-xs font-medium text-ink-soft hover:text-ink"
                >
                  Clear
                </button>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] px-4 py-2 rounded-control text-sm font-medium text-ink-soft hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-sm font-medium text-white"
                >
                  Save
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
