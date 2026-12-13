import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Goal } from '../../types';
import { appendDeadlineNote, formatShortDate } from '../../design/goalHelpers';
import { scrimVariants, sheetVariants } from '../../design/motion';

const DEADLINE_REASONS = ['Scope grew', 'Lost time', 'Priority changed', 'Other'] as const;

export interface AdjustDeadlineSheetProps {
  goal: Goal | null;
  onSave: (goalId: string, newDate: string, nextNotes: string) => Promise<void>;
  onClose: () => void;
}

export const AdjustDeadlineSheet: React.FC<AdjustDeadlineSheetProps> = ({
  goal,
  onSave,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [newDate, setNewDate] = useState('');
  const [reason, setReason] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!goal) return;
    setNewDate(goal.targetDate);
    setReason('');
    setError(null);
    panelRef.current?.focus();
  }, [goal]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal) return;
    if (!newDate) {
      setError('Pick a new deadline date.');
      return;
    }
    if (goal.startDate && newDate < goal.startDate) {
      setError(`Deadline cannot be before the start date (${formatShortDate(goal.startDate)}).`);
      return;
    }
    const nextNotes =
      newDate !== goal.targetDate
        ? appendDeadlineNote(goal.notes, goal.targetDate, newDate, reason || 'Adjusted')
        : goal.notes || '';
    await onSave(goal.id, newDate, nextNotes);
    onClose();
  };

  return (
    <AnimatePresence>
      {goal && (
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
            ref={panelRef}
            variants={sheetVariants}
            role="dialog"
            aria-modal="true"
            aria-labelledby="adjust-deadline-title"
            tabIndex={-1}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            className="surface relative w-full max-w-md rounded-b-none sm:rounded-b-panel p-6 outline-none space-y-5"
          >
            <div>
              <h2 id="adjust-deadline-title" className="font-display text-lg font-semibold text-ink">
                Adjust deadline
              </h2>
              <p className="text-sm text-ink-soft truncate">
                {goal.title} · currently {formatShortDate(goal.targetDate)}
              </p>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div>
                <label htmlFor="adjust-deadline-date" className="block text-sm font-medium text-ink mb-1">
                  New deadline
                </label>
                <input
                  id="adjust-deadline-date"
                  type="date"
                  value={newDate}
                  onChange={(e) => {
                    setNewDate(e.target.value);
                    setError(null);
                  }}
                  className="w-full px-3.5 py-2 rounded-control bg-canvas border border-line text-ink text-sm tnum"
                />
              </div>

              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-ink">Why it moved (optional)</legend>
                <div className="flex flex-wrap gap-2">
                  {DEADLINE_REASONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={reason === r}
                      onClick={() => setReason(reason === r ? '' : r)}
                      className={`px-3 py-1.5 rounded-chip border text-xs transition-colors ${
                        reason === r
                          ? 'border-brand-400 bg-brand-950 text-ink font-medium'
                          : 'border-line text-ink-soft hover:text-ink'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </fieldset>

              {error && (
                <p role="alert" className="text-sm text-rose-400">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] px-4 py-2 rounded-control text-sm font-medium text-ink-soft hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors"
                >
                  Save deadline
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
