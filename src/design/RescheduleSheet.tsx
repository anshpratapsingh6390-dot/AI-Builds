import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RESCHEDULE_REASONS } from './reschedule';
import type { RescheduleReason } from './reschedule';
import { scrimVariants, sheetVariants } from './motion';

/**
 * "Move this" sheet for tasks, planner blocks and catch-up items.
 * Presentational: the parent builds `targets` (see quickTargets) and decides
 * what confirm does (planTaskReschedule / planBlockReschedule -> context).
 * `error` shows a plain-language reason when the move was rejected.
 */
export interface RescheduleTarget {
  id: string;
  label: string; // e.g. "Tomorrow"
  date: string; // YYYY-MM-DD
  hint?: string; // e.g. "Sun, 13 Dec"
}

export interface RescheduleSheetProps {
  open: boolean;
  title: string;
  subtitle?: string;
  today: string;
  targets: RescheduleTarget[];
  reasons?: readonly { id: RescheduleReason; label: string }[];
  error?: string | null;
  confirmLabel?: string;
  onConfirm: (choice: { date: string; reason?: RescheduleReason }) => void;
  onClose: () => void;
}

export function RescheduleSheet({
  open,
  title,
  subtitle,
  today,
  targets,
  reasons = RESCHEDULE_REASONS,
  error,
  confirmLabel = 'Move',
  onConfirm,
  onClose,
}: RescheduleSheetProps) {
  const [date, setDate] = useState(targets[0]?.date ?? today);
  const [reason, setReason] = useState<RescheduleReason | undefined>();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setDate(targets[0]?.date ?? today);
    setReason(undefined);
    panelRef.current?.focus();
    // Reset only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" initial="hidden" animate="visible" exit="exit">
          <motion.div variants={scrimVariants} className="absolute inset-0 bg-neutral-50/40" onClick={onClose} aria-hidden="true" />
          <motion.div
            ref={panelRef}
            variants={sheetVariants}
            role="dialog"
            aria-modal="true"
            aria-labelledby="reschedule-title"
            tabIndex={-1}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            className="surface relative w-full max-w-md rounded-b-none p-5 outline-none sm:rounded-b-panel"
          >
            <h2 id="reschedule-title" className="text-lg font-semibold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-ink-soft">{subtitle}</p>}

            <fieldset className="mt-4">
              <legend className="mb-2 text-sm font-medium text-ink">Move to</legend>
              <div className="flex flex-wrap gap-2">
                {targets.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={date === t.date}
                    onClick={() => setDate(t.date)}
                    className={`rounded-control border px-3 py-2 text-left text-sm transition-colors ${
                      date === t.date ? 'border-brand-400 bg-brand-950 text-ink' : 'border-line text-ink-soft hover:text-ink'
                    }`}
                  >
                    <span className="block font-medium">{t.label}</span>
                    {t.hint && <span className="block text-xs tnum">{t.hint}</span>}
                  </button>
                ))}
              </div>
              <label className="mt-3 block text-sm text-ink-soft">
                Pick a date
                <input
                  type="date"
                  min={today}
                  value={date}
                  onChange={(e) => e.target.value && setDate(e.target.value)}
                  className="mt-1 block w-full rounded-control border border-line bg-canvas px-3 py-2 text-ink"
                />
              </label>
            </fieldset>

            <fieldset className="mt-4">
              <legend className="mb-2 text-sm font-medium text-ink">What got in the way? <span className="font-normal text-ink-soft">Optional</span></legend>
              <div className="flex flex-wrap gap-2">
                {reasons.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={reason === r.id}
                    onClick={() => setReason(reason === r.id ? undefined : r.id)}
                    className={`rounded-full border px-3 py-1 text-sm transition-colors ${
                      reason === r.id ? 'border-brand-400 bg-brand-950 text-ink' : 'border-line text-ink-soft hover:text-ink'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </fieldset>

            {error && (
              <p role="alert" className="mt-4 rounded-control border border-rose-400/40 bg-rose-950 px-3 py-2 text-sm text-rose-300">
                {error}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded-control px-4 py-2 text-sm font-medium text-ink-soft hover:text-ink">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => onConfirm({ date, reason })}
                className="rounded-control bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              >
                {confirmLabel}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
