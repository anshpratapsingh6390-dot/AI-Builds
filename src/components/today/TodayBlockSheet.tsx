import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { ScheduleBlock } from '../../types';
import { calculateScheduleDuration, formatDuration } from '../../utils/dateUtils';
import { scrimVariants, sheetVariants } from '../../design/motion';

export interface TodayBlockSheetProps {
  block: ScheduleBlock | null;
  onClose: () => void;
  onSave: (id: string, patch: Partial<ScheduleBlock>) => Promise<void> | void;
  onStartTimer: (block: ScheduleBlock) => void;
  onMove: (block: ScheduleBlock) => void;
  onReset: (id: string) => void;
  onDelete: (id: string) => void;
}

export const TodayBlockSheet = React.memo(function TodayBlockSheet({
  block,
  onClose,
  onSave,
  onStartTimer,
  onMove,
  onReset,
  onDelete,
}: TodayBlockSheetProps) {
  const [title, setTitle] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [includeInWorkingTime, setIncludeInWorkingTime] = useState(true);

  useEffect(() => {
    if (!block) return;
    setTitle(block.title);
    setStartTime(block.startTime);
    setEndTime(block.endTime);
    setIncludeInWorkingTime(block.includeInWorkingTime !== false);
  }, [block]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!block || !title.trim()) return;
    const plannedDuration = calculateScheduleDuration(startTime, endTime, false);
    await onSave(block.id, {
      title: title.trim(),
      startTime,
      endTime,
      plannedDuration,
      includeInWorkingTime,
    });
    onClose();
  };

  const isCompleted = block?.status === 'completed';

  return (
    <AnimatePresence>
      {block && (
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
            aria-labelledby="today-block-sheet-title"
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            className="surface relative w-full max-w-md rounded-b-none p-5 sm:rounded-b-panel"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="today-block-sheet-title" className="font-display text-lg font-semibold text-ink">
                  Edit block
                </h2>
                <p className="text-xs text-ink-soft tnum">
                  {block.date} ({formatDuration(block.plannedDuration)})
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[36px] px-2.5 rounded-control text-xs font-medium text-ink-soft hover:text-ink hover:bg-rail"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              <label className="block text-xs font-medium text-ink-soft">
                Title
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 block w-full rounded-control border border-line bg-canvas px-3 py-2 text-sm text-ink"
                  required
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-ink-soft">
                  Start
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="mt-1 block w-full rounded-control border border-line bg-canvas px-3 py-2 text-sm text-ink tnum"
                    required
                  />
                </label>
                <label className="block text-xs font-medium text-ink-soft">
                  End
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="mt-1 block w-full rounded-control border border-line bg-canvas px-3 py-2 text-sm text-ink tnum"
                    required
                  />
                </label>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInWorkingTime}
                  onChange={(e) => setIncludeInWorkingTime(e.target.checked)}
                  className="w-4 h-4 rounded-chip accent-brand-600"
                />
                <span>Count toward working time</span>
              </label>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line">
                {!isCompleted && (
                  <button
                    type="button"
                    onClick={() => {
                      onStartTimer(block);
                      onClose();
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-control border border-line bg-canvas hover:bg-rail text-xs font-medium text-ink"
                  >
                    Start timer
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void onSave(block.id, {
                      status: isCompleted ? 'scheduled' : 'completed',
                      actualDuration: isCompleted
                        ? 0
                        : block.actualDuration > 0
                        ? block.actualDuration
                        : block.plannedDuration,
                    });
                    onClose();
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-control border border-line bg-canvas hover:bg-rail text-xs font-medium text-ink"
                >
                  {isCompleted ? 'Mark not done' : 'Mark done'}
                </button>
                {!isCompleted && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onMove(block);
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-control border border-line bg-canvas hover:bg-rail text-xs font-medium text-ink"
                  >
                    Move
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onReset(block.id);
                    onClose();
                  }}
                  className="min-h-[36px] px-2.5 py-1.5 rounded-control text-xs font-medium text-ink-soft hover:text-ink hover:bg-rail"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onDelete(block.id);
                  }}
                  className="min-h-[36px] px-2.5 py-1.5 rounded-control text-xs font-medium text-rose-400 hover:bg-rose-950/60 ml-auto"
                >
                  Delete
                </button>
              </div>

              <div className="flex justify-end gap-2 pt-2">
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
