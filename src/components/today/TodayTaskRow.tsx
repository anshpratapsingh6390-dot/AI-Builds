import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check } from 'lucide-react';
import type { Task } from '../../types';
import { formatDuration } from '../../utils/dateUtils';
import { rowExit } from '../../design/motion';

const PRIORITY_LABEL: Record<Task['priority'], string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

const PRIORITY_TONE: Record<Task['priority'], string> = {
  urgent: 'text-rose-400',
  high: 'text-amber-400',
  medium: 'text-ink-soft',
  low: 'text-ink-soft',
};

export interface TodayTaskRowProps {
  task: Task;
  onToggle: (taskId: string) => void;
  onMove: (task: Task) => void;
}

export const TodayTaskRow = React.memo(function TodayTaskRow({
  task,
  onToggle,
  onMove,
}: TodayTaskRowProps) {
  const isDone = task.status === 'completed';
  const prevDoneRef = useRef(isDone);
  const [popping, setPopping] = useState(false);

  useEffect(() => {
    if (!prevDoneRef.current && isDone) {
      setPopping(true);
    }
    prevDoneRef.current = isDone;
  }, [isDone]);

  const handleCheck = () => {
    if (!isDone) {
      if (popping) return;
      setPopping(true);
      window.setTimeout(() => {
        onToggle(task.id);
      }, 160);
    } else {
      setPopping(false);
      onToggle(task.id);
    }
  };

  const movedCount = task.rescheduleHistory?.length ?? 0;

  return (
    <motion.li
      variants={rowExit}
      initial="initial"
      animate="animate"
      exit="exit"
      tabIndex={0}
      onKeyDown={(e) => {
        if (!isDone && (e.key === 'm' || e.key === 'M') && !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          onMove(task);
        }
      }}
      className="group flex items-center justify-between gap-3 py-2.5 overflow-hidden rounded-control outline-none focus-visible:outline-2"
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={handleCheck}
          aria-label={isDone ? `Mark "${task.title}" not done` : `Mark "${task.title}" done`}
          aria-pressed={isDone}
          className="min-w-[44px] min-h-[44px] -ml-2.5 flex items-center justify-center rounded-control shrink-0 focus-visible:outline-2"
        >
          <span
            className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${
              popping ? 'check-pop ' : ''
            }${
              isDone || popping
                ? 'bg-emerald-400 border-emerald-400 text-canvas'
                : 'border-neutral-600 group-hover:border-brand-400 text-transparent'
            }`}
          >
            <Check className="w-3 h-3 stroke-[2.5]" />
          </span>
        </button>

        <div className="min-w-0 flex-1">
          <span
            className={`block text-[15px] leading-snug truncate transition-colors duration-200 ${
              isDone ? 'line-through text-ink-soft' : 'text-ink font-medium'
            }`}
          >
            {task.title}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0 text-xs">
        {movedCount > 0 && (
          <span className="text-ink-soft tnum whitespace-nowrap">
            Moved {movedCount}×
          </span>
        )}
        {(task.priority === 'urgent' || task.priority === 'high') && (
          <span className={`font-medium ${PRIORITY_TONE[task.priority]}`}>
            {PRIORITY_LABEL[task.priority]}
          </span>
        )}
        {task.estimatedDuration > 0 && (
          <span className="text-ink-soft tnum whitespace-nowrap">
            {formatDuration(task.estimatedDuration)}
          </span>
        )}
        {!isDone && (
          <button
            type="button"
            onClick={() => onMove(task)}
            className="min-h-[32px] px-2 rounded-chip text-xs font-medium text-ink-soft hover:text-ink hover:bg-rail opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 transition-opacity"
          >
            Move
          </button>
        )}
      </div>
    </motion.li>
  );
});
