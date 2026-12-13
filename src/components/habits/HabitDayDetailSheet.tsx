import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Habit, HabitOccurrence, HabitOccurrenceStatus } from '../../types';
import { formatShortDayHint } from '../../design/uiHelpers';
import { scrimVariants, sheetVariants } from '../../design/motion';

export const SKIP_REASONS = ['Sick', 'Travelling', 'Rest day', 'Other'] as const;

export interface HabitDayDetailSheetProps {
  habit: Habit | null;
  date: string | null;
  occurrence?: HabitOccurrence;
  initialMode?: 'default' | 'skip';
  onSave: (
    habitId: string,
    date: string,
    status: HabitOccurrenceStatus,
    qty?: number,
    duration?: number,
    notes?: string
  ) => Promise<void>;
  onClose: () => void;
}

export const HabitDayDetailSheet: React.FC<HabitDayDetailSheetProps> = ({
  habit,
  date,
  occurrence,
  initialMode = 'default',
  onSave,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<HabitOccurrenceStatus>('completed');
  const [amount, setAmount] = useState<number>(0);
  const [skipReason, setSkipReason] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  useEffect(() => {
    if (!habit || !date) return;
    if (initialMode === 'skip') {
      setStatus('skipped');
      setSkipReason(occurrence?.status === 'skipped' ? occurrence.notes || '' : '');
      setNotes(occurrence?.notes || '');
    } else if (occurrence) {
      setStatus(occurrence.status);
      const val =
        habit.targetType === 'duration'
          ? occurrence.completedDuration || occurrence.completedQuantity
          : occurrence.completedQuantity || occurrence.completedDuration;
      setAmount(val || (occurrence.status === 'completed' ? habit.targetQuantity : 0));
      setSkipReason(occurrence.status === 'skipped' ? occurrence.notes || '' : '');
      setNotes(occurrence.notes || '');
    } else {
      setStatus('completed');
      setAmount(habit.targetQuantity || 1);
      setSkipReason('');
      setNotes('');
    }
    panelRef.current?.focus();
  }, [habit, date, occurrence, initialMode]);

  const handleSave = async () => {
    if (!habit || !date) return;
    const isDuration = habit.targetType === 'duration';
    const isBinary = habit.targetType === 'binary';

    if (status === 'skipped') {
      const reasonText = skipReason || notes.trim() || 'Skipped';
      await onSave(habit.id, date, 'skipped', 0, 0, reasonText);
      onClose();
      return;
    }

    if (status === 'missed') {
      await onSave(habit.id, date, 'missed', 0, 0, notes.trim());
      onClose();
      return;
    }

    if (isBinary) {
      await onSave(habit.id, date, 'completed', 1, 0, notes.trim());
      onClose();
      return;
    }

    const numeric = Math.max(0, Number(amount) || 0);
    const computedStatus: HabitOccurrenceStatus =
      numeric >= habit.targetQuantity ? 'completed' : numeric > 0 ? 'partial' : 'missed';
    await onSave(
      habit.id,
      date,
      computedStatus,
      isDuration ? 0 : numeric,
      isDuration ? numeric : 0,
      notes.trim()
    );
    onClose();
  };

  return (
    <AnimatePresence>
      {habit && date && (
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
            aria-labelledby="day-detail-title"
            tabIndex={-1}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            className="surface relative w-full max-w-md rounded-b-none sm:rounded-b-panel p-6 outline-none space-y-4"
          >
            <div>
              <h2 id="day-detail-title" className="font-display text-lg font-semibold text-ink">
                Day detail
              </h2>
              <p className="text-sm text-ink-soft">
                {habit.name} · {formatShortDayHint(date)}
              </p>
            </div>

            {/* Status selector */}
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'completed', label: 'Done' },
                  ...(habit.targetType !== 'binary' ? [{ id: 'partial', label: 'Partial' }] : []),
                  { id: 'skipped', label: 'Skip' },
                  { id: 'missed', label: 'Not done' },
                ] as Array<{ id: HabitOccurrenceStatus; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={status === opt.id}
                  onClick={() => {
                    setStatus(opt.id);
                    if (opt.id === 'completed' && habit.targetType !== 'binary') {
                      setAmount(habit.targetQuantity);
                    }
                  }}
                  className={`px-3 py-1.5 rounded-control border text-sm transition-colors ${
                    status === opt.id
                      ? 'border-brand-400 bg-brand-950 text-ink font-medium'
                      : 'border-line text-ink-soft hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Quantity / Duration input */}
            {habit.targetType !== 'binary' && (status === 'completed' || status === 'partial') && (
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">
                  Logged {habit.unitOfMeasurement || (habit.targetType === 'duration' ? 'min' : 'units')}{' '}
                  (target {habit.targetQuantity})
                </label>
                <input
                  type="number"
                  min="0"
                  value={amount}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setAmount(next);
                    setStatus(next >= habit.targetQuantity ? 'completed' : next > 0 ? 'partial' : 'missed');
                  }}
                  className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm tnum"
                />
              </div>
            )}

            {/* Skip reason chips */}
            {status === 'skipped' && (
              <fieldset className="space-y-2">
                <legend className="text-xs font-medium text-ink-soft">
                  Reason (optional) — skipped days stay out of your rate
                </legend>
                <div className="flex flex-wrap gap-2">
                  {SKIP_REASONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={skipReason === r}
                      onClick={() => setSkipReason(skipReason === r ? '' : r)}
                      className={`px-3 py-1 rounded-chip border text-xs transition-colors ${
                        skipReason === r
                          ? 'border-brand-400 bg-brand-950 text-ink font-medium'
                          : 'border-line text-ink-soft hover:text-ink'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            {/* Notes */}
            <div>
              <label className="block text-xs font-medium text-ink-soft mb-1">
                Note (optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={status === 'skipped' ? 'Add details if helpful' : 'How did it go?'}
                className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 rounded-control text-sm font-medium text-ink-soft hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                className="min-h-[40px] px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors"
              >
                Save
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
