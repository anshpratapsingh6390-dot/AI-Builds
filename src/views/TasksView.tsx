import React, { startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Plus,
  Search,
  Check,
  Trash2,
  Edit2,
  RotateCcw,
  CalendarDays,
  Target,
} from 'lucide-react';
import { useLifeOS } from '../context/LifeOSContext';
import { useUndoToast } from '../context/UndoToastContext';
import { Priority, Task, TaskStatus } from '../types';
import { formatDuration, getTodayDateString } from '../utils/dateUtils';
import { ConfirmModal } from '../components/ConfirmModal';
import { SegmentedTabs } from '../design/SegmentedTabs';
import { RescheduleSheet } from '../design/RescheduleSheet';
import type { RescheduleReason } from '../design/reschedule';
import { formatShortDayHint, toRescheduleTargets } from '../design/uiHelpers';
import { rowExit } from '../design/motion';

const PRIORITY_LABEL: Record<Priority, string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

const PRIORITY_TONE: Record<Priority, string> = {
  urgent: 'text-rose-400',
  high: 'text-amber-400',
  medium: 'text-ink-soft',
  low: 'text-ink-soft',
};

interface TaskRowProps {
  task: Task;
  todayStr: string;
  goalTitle?: string;
  selected: boolean;
  onToggleSelect: (id: string) => void;
  onToggleStatus: (id: string) => void;
  onMove: (task: Task, triggerEl: HTMLElement | null) => void;
  onEdit: (task: Task) => void;
  onReset: (id: string) => void;
  onDelete: (id: string) => void;
}

const TaskListRow = React.memo(function TaskListRow({
  task,
  todayStr,
  goalTitle,
  selected,
  onToggleSelect,
  onToggleStatus,
  onMove,
  onEdit,
  onReset,
  onDelete,
}: TaskRowProps) {
  const rowRef = useRef<HTMLLIElement>(null);
  const isCompleted = task.status === 'completed';
  const prevCompletedRef = useRef(isCompleted);
  const [justChecked, setJustChecked] = useState(false);

  useEffect(() => {
    if (!prevCompletedRef.current && isCompleted) {
      setJustChecked(true);
    } else if (!isCompleted) {
      setJustChecked(false);
    }
    prevCompletedRef.current = isCompleted;
  }, [isCompleted]);

  const isOpen = !isCompleted && task.status !== 'cancelled' && task.status !== 'skipped';
  const isCatchUp = Boolean(task.dueDate && task.dueDate < todayStr && isOpen);
  const movedCount = task.rescheduleHistory?.length ?? 0;

  return (
    <motion.li
      ref={rowRef}
      variants={rowExit}
      initial="initial"
      animate="animate"
      exit="exit"
      tabIndex={0}
      onKeyDown={(e) => {
        if (isOpen && (e.key === 'm' || e.key === 'M') && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const targetTag = (e.target as HTMLElement)?.tagName;
          if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') return;
          e.preventDefault();
          onMove(task, rowRef.current);
        }
      }}
      className="[content-visibility:auto] [contain-intrinsic-size:auto_56px] group flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-3 overflow-hidden outline-none focus-visible:outline-2 rounded-control"
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        {isOpen && (
          <label className="min-w-[28px] min-h-[44px] flex items-center justify-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect(task.id)}
              aria-label={`Select "${task.title}"`}
              className="h-4 w-4 rounded-chip border-line accent-brand-600 cursor-pointer"
            />
          </label>
        )}

        <button
          type="button"
          onClick={() => onToggleStatus(task.id)}
          aria-label={isCompleted ? `Mark "${task.title}" not done` : `Mark "${task.title}" done`}
          aria-pressed={isCompleted}
          className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-control shrink-0"
        >
          <span
            className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${
              justChecked ? 'check-pop ' : ''
            }${
              isCompleted
                ? 'bg-emerald-400 border-emerald-400 text-canvas'
                : 'border-neutral-600 group-hover:border-brand-400 text-transparent'
            }`}
          >
            <Check className="w-3 h-3 stroke-[2.5]" />
          </span>
        </button>

        <div className="min-w-0 flex-1 pt-2">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <span
              className={`text-[15px] leading-snug transition-colors duration-200 ${
                isCompleted ? 'line-through text-ink-soft' : 'text-ink font-medium'
              }`}
            >
              {task.title}
            </span>
            {(task.priority === 'urgent' || task.priority === 'high') && (
              <span className={`text-xs font-medium ${PRIORITY_TONE[task.priority]}`}>
                {PRIORITY_LABEL[task.priority]}
              </span>
            )}
            {movedCount > 0 && (
              <span className="text-xs text-ink-soft tnum">Moved {movedCount}×</span>
            )}
          </div>

          {task.description && (
            <p className="text-[13px] text-ink-soft mt-0.5 line-clamp-2 max-w-[65ch]">
              {task.description}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-ink-soft">
            <span>{task.category}</span>
            {task.dueDate && (
              <span className={`tnum ${isCatchUp ? 'text-rose-400 font-medium' : ''}`}>
                {formatShortDayHint(task.dueDate)}
                {isCatchUp ? ' · Catch up' : ''}
              </span>
            )}
            {task.estimatedDuration > 0 && (
              <span className="tnum">
                {formatDuration(task.estimatedDuration)}
                {task.actualDuration > 0 ? ` · ${formatDuration(task.actualDuration)} tracked` : ''}
              </span>
            )}
            {goalTitle && (
              <span className="inline-flex items-center gap-1 text-violet-400">
                <Target className="w-3 h-3" />
                <span>{goalTitle}</span>
              </span>
            )}
            {task.tags && task.tags.length > 0 && (
              <span className="text-ink-soft">{task.tags.map((tag) => `#${tag}`).join(' ')}</span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 self-end sm:self-center shrink-0">
        {isOpen && (
          <button
            type="button"
            onClick={(e) => onMove(task, e.currentTarget)}
            className="min-h-[36px] px-2.5 rounded-control text-xs font-medium text-ink-soft hover:text-ink hover:bg-rail transition-colors inline-flex items-center gap-1"
            title="Move task (M)"
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>Move</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onEdit(task)}
          aria-label={`Edit "${task.title}"`}
          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-control text-ink-soft hover:text-ink hover:bg-rail transition-colors"
          title="Edit task"
        >
          <Edit2 className="w-3.5 h-3.5" />
        </button>
        {isCompleted && (
          <button
            type="button"
            onClick={() => onReset(task.id)}
            aria-label={`Reset "${task.title}"`}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-control text-ink-soft hover:text-ink hover:bg-rail transition-colors"
            title="Reset task"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => onDelete(task.id)}
          aria-label={`Delete "${task.title}"`}
          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-control text-ink-soft hover:text-rose-400 hover:bg-rail transition-colors"
          title="Delete task"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </motion.li>
  );
});

export const TasksView: React.FC = React.memo(() => {
  const {
    tasks,
    categories,
    goals,
    settings,
    updateTask,
    deleteTask,
    resetTask,
    toggleTaskStatus,
    rescheduleTask,
    setQuickAddOpen,
    setQuickAddType,
  } = useLifeOS();
  const { showToast } = useUndoToast();

  const [activeTab, setActiveTab] = useState<'all' | 'today' | 'upcoming' | 'catch_up' | 'completed'>('all');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedPriority, setSelectedPriority] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'dueDate' | 'priority' | 'created'>('dueDate');

  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [deleteTaskId, setDeleteTaskId] = useState<string | null>(null);

  // Selection for multi-select "Move selected"
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Move sheet state
  const [moveTargets, setMoveTargets] = useState<Task[] | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const todayStr = getTodayDateString();

  const goalTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of goals) map.set(g.id, g.title);
    return map;
  }, [goals]);

  const counts = useMemo(() => {
    let today = 0;
    let upcoming = 0;
    let catchUp = 0;
    let completed = 0;
    let open = 0;
    for (const t of tasks) {
      if (t.dueDate === todayStr && t.status !== 'cancelled' && t.status !== 'skipped') today++;
      if (t.status === 'completed') {
        completed++;
      } else if (t.status !== 'cancelled' && t.status !== 'skipped') {
        open++;
        if (t.dueDate) {
          if (t.dueDate > todayStr) upcoming++;
          else if (t.dueDate < todayStr) catchUp++;
        }
      }
    }
    return { total: tasks.length, open, today, upcoming, catchUp, completed };
  }, [tasks, todayStr]);

  const tabItems = useMemo(
    () => [
      { id: 'all', label: 'All', count: counts.total },
      { id: 'today', label: 'Today', count: counts.today },
      { id: 'upcoming', label: 'Upcoming', count: counts.upcoming },
      { id: 'catch_up', label: 'Catch up', count: counts.catchUp },
      { id: 'completed', label: 'Done', count: counts.completed },
    ],
    [counts]
  );

  const sortedTasks = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const filtered = tasks.filter((t) => {
      if (q) {
        const matchTitle = t.title.toLowerCase().includes(q);
        const matchDesc = t.description?.toLowerCase().includes(q);
        const matchTags = (t.tags || []).some((tag) => tag.toLowerCase().includes(q));
        if (!matchTitle && !matchDesc && !matchTags) return false;
      }
      if (selectedCategory !== 'all' && t.category !== selectedCategory) return false;
      if (selectedPriority !== 'all' && t.priority !== selectedPriority) return false;

      switch (activeTab) {
        case 'today':
          return t.dueDate === todayStr && t.status !== 'cancelled' && t.status !== 'skipped';
        case 'upcoming':
          return Boolean(t.dueDate && t.dueDate > todayStr && t.status !== 'completed' && t.status !== 'cancelled' && t.status !== 'skipped');
        case 'catch_up':
          return Boolean(t.dueDate && t.dueDate < todayStr && t.status !== 'completed' && t.status !== 'cancelled' && t.status !== 'skipped');
        case 'completed':
          return t.status === 'completed';
        case 'all':
        default:
          return true;
      }
    });

    const pWeights: Record<Priority, number> = { urgent: 4, high: 3, medium: 2, low: 1 };
    return [...filtered].sort((a, b) => {
      if (sortBy === 'priority') {
        return (pWeights[b.priority] || 0) - (pWeights[a.priority] || 0);
      }
      if (sortBy === 'dueDate') {
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return a.dueDate.localeCompare(b.dueDate);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [tasks, deferredSearch, selectedCategory, selectedPriority, activeTab, todayStr, sortBy]);

  const rescheduleChoices = useMemo(() => {
    const hasPast = (moveTargets || []).some((t) => t.dueDate && t.dueDate < todayStr);
    return toRescheduleTargets(todayStr, settings.weekStartDay, hasPast);
  }, [todayStr, settings.weekStartDay, moveTargets]);

  const handleToggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleOpenMove = useCallback((task: Task, triggerEl: HTMLElement | null) => {
    returnFocusRef.current = triggerEl;
    setMoveError(null);
    setMoveTargets([task]);
  }, []);

  const handleOpenMoveSelected = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const chosen = tasks.filter(
        (t) => selectedIds.has(t.id) && t.status !== 'completed' && t.status !== 'cancelled'
      );
      if (chosen.length === 0) return;
      returnFocusRef.current = e.currentTarget;
      setMoveError(null);
      setMoveTargets(chosen);
    },
    [tasks, selectedIds]
  );

  const handleCloseMove = useCallback(() => {
    setMoveTargets(null);
    setMoveError(null);
    const el = returnFocusRef.current;
    if (el && el.isConnected) {
      window.setTimeout(() => el.focus(), 0);
    }
  }, []);

  const handleConfirmMove = useCallback(
    async ({ date, reason }: { date: string; reason?: RescheduleReason }) => {
      if (!moveTargets || moveTargets.length === 0) return;
      setMoveError(null);

      if (moveTargets.length === 1) {
        const res = await rescheduleTask(moveTargets[0].id, date, reason);
        if (!res.ok) {
          setMoveError(res.error);
          return;
        }
        handleCloseMove();
        showToast(`Moved to ${formatShortDayHint(date)}.`, { undoSnapshot: res.snapshot });
        return;
      }

      // Multi-select move
      let movedCount = 0;
      let firstError: string | null = null;
      let lastSnapshot = undefined;
      for (const task of moveTargets) {
        const res = await rescheduleTask(task.id, date, reason);
        if (res.ok) {
          movedCount++;
          lastSnapshot = res.snapshot;
        } else if (!firstError) {
          firstError = res.error;
        }
      }

      if (movedCount === 0 && firstError) {
        setMoveError(firstError);
        return;
      }

      setSelectedIds(new Set());
      handleCloseMove();
      showToast(
        movedCount === 1
          ? `Moved to ${formatShortDayHint(date)}.`
          : `Moved ${movedCount} tasks to ${formatShortDayHint(date)}.`,
        movedCount === 1 && lastSnapshot ? { undoSnapshot: lastSnapshot } : undefined
      );
    },
    [moveTargets, rescheduleTask, handleCloseMove, showToast]
  );

  const handleDelete = useCallback(async () => {
    if (deleteTaskId) {
      await deleteTask(deleteTaskId);
      setDeleteTaskId(null);
    }
  }, [deleteTaskId, deleteTask]);

  const summarySentence = useMemo(() => {
    if (counts.total === 0) return 'No tasks yet.';
    const parts: string[] = [];
    parts.push(`${counts.open} open`);
    if (counts.catchUp > 0) parts.push(`${counts.catchUp} to catch up`);
    if (counts.completed > 0) parts.push(`${counts.completed} finished`);
    return `${parts.join(', ')}.`;
  }, [counts]);

  return (
    <div className="space-y-6 pb-12 max-w-[920px]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-[28px] sm:text-[34px] font-semibold tracking-tight text-ink leading-tight">
            Tasks
          </h1>
          <p className="text-[15px] text-ink-soft tnum">{summarySentence}</p>
        </div>

        <button
          type="button"
          onClick={() => {
            setQuickAddType('task');
            setQuickAddOpen(true);
          }}
          className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium transition-colors self-start"
        >
          <Plus className="w-4 h-4" />
          <span>Add task</span>
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="overflow-x-auto pb-1">
        <SegmentedTabs
          items={tabItems}
          value={activeTab}
          onChange={(id) => startTransition(() => setActiveTab(id as typeof activeTab))}
          label="Task filters"
          idPrefix="tasks-filter"
        />
      </div>

      {/* Search & Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-ink-soft absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search tasks…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search tasks"
            className="w-full pl-9 pr-3 py-2 rounded-control bg-panel border border-line text-sm text-ink placeholder-ink-soft focus:outline-none focus:border-brand-400"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={selectedCategory}
            onChange={(e) => startTransition(() => setSelectedCategory(e.target.value))}
            aria-label="Filter by category"
            className="px-3 py-2 rounded-control bg-panel border border-line text-xs text-ink focus:outline-none focus:border-brand-400"
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={selectedPriority}
            onChange={(e) => startTransition(() => setSelectedPriority(e.target.value))}
            aria-label="Filter by priority"
            className="px-3 py-2 rounded-control bg-panel border border-line text-xs text-ink focus:outline-none focus:border-brand-400"
          >
            <option value="all">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => startTransition(() => setSortBy(e.target.value as typeof sortBy))}
            aria-label="Sort tasks"
            className="px-3 py-2 rounded-control bg-panel border border-line text-xs text-ink focus:outline-none focus:border-brand-400"
          >
            <option value="dueDate">Sort by date</option>
            <option value="priority">Sort by priority</option>
            <option value="created">Sort by newest</option>
          </select>
        </div>
      </div>

      {/* Multi-select action bar */}
      <AnimatePresence>
        {selectedIds.size > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-control bg-rail border border-line text-sm"
          >
            <span className="text-ink font-medium tnum">
              {selectedIds.size} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleOpenMoveSelected}
                className="min-h-[36px] px-3.5 py-1.5 rounded-control bg-brand-600 hover:bg-brand-700 text-white text-xs font-medium transition-colors"
              >
                Move selected
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="min-h-[36px] px-3 py-1.5 rounded-control text-xs font-medium text-ink-soft hover:text-ink"
              >
                Clear
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Hairline Task List */}
      {sortedTasks.length === 0 ? (
        <div className="py-10 border-t border-line text-sm text-ink-soft space-y-2">
          <p className="text-ink font-medium">
            {activeTab === 'catch_up'
              ? "You're caught up."
              : activeTab === 'today'
              ? 'Nothing due today.'
              : search || selectedCategory !== 'all' || selectedPriority !== 'all'
              ? 'No tasks match those filters.'
              : 'No tasks yet.'}
          </p>
          {activeTab !== 'catch_up' && !search && selectedCategory === 'all' && selectedPriority === 'all' && (
            <button
              type="button"
              onClick={() => {
                setQuickAddType('task');
                setQuickAddOpen(true);
              }}
              className="text-sm font-medium text-brand-400 hover:underline"
            >
              Add task
            </button>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-line border-t border-b border-line">
          <AnimatePresence initial={false}>
            {sortedTasks.map((task) => (
              <TaskListRow
                key={task.id}
                task={task}
                todayStr={todayStr}
                goalTitle={task.linkedGoalId ? goalTitleMap.get(task.linkedGoalId) : undefined}
                selected={selectedIds.has(task.id)}
                onToggleSelect={handleToggleSelect}
                onToggleStatus={toggleTaskStatus}
                onMove={handleOpenMove}
                onEdit={setEditingTask}
                onReset={resetTask}
                onDelete={setDeleteTaskId}
              />
            ))}
          </AnimatePresence>
        </ul>
      )}

      {/* Reschedule Sheet */}
      <RescheduleSheet
        open={Boolean(moveTargets && moveTargets.length > 0)}
        title={
          moveTargets && moveTargets.length > 1
            ? `Move ${moveTargets.length} tasks`
            : `Move "${moveTargets?.[0]?.title ?? ''}"`
        }
        subtitle={
          moveTargets && moveTargets.length === 1 && moveTargets[0].scheduleBlockId
            ? 'Its linked planner block will move to the first free slot on that day.'
            : undefined
        }
        today={todayStr}
        targets={rescheduleChoices}
        error={moveError}
        confirmLabel="Move"
        onConfirm={(choice) => void handleConfirmMove(choice)}
        onClose={handleCloseMove}
      />

      {/* Edit Task Modal */}
      {editingTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-50/40"
          onClick={() => setEditingTask(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-task-title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === 'Escape' && setEditingTask(null)}
            className="sheet-in surface w-full max-w-lg p-6 space-y-4"
          >
            <h3 id="edit-task-title" className="font-display text-lg font-semibold text-ink">
              Edit task
            </h3>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">Title</label>
                <input
                  type="text"
                  value={editingTask.title}
                  onChange={(e) => setEditingTask({ ...editingTask, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">Description</label>
                <textarea
                  rows={2}
                  value={editingTask.description || ''}
                  onChange={(e) => setEditingTask({ ...editingTask, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Due date</label>
                  <input
                    type="date"
                    value={editingTask.dueDate || ''}
                    onChange={(e) => setEditingTask({ ...editingTask, dueDate: e.target.value || undefined })}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Status</label>
                  <select
                    value={editingTask.status}
                    onChange={(e) => setEditingTask({ ...editingTask, status: e.target.value as TaskStatus })}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  >
                    <option value="not_started">Not started</option>
                    <option value="in_progress">In progress</option>
                    <option value="completed">Done</option>
                    <option value="skipped">Skipped</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Priority</label>
                  <select
                    value={editingTask.priority}
                    onChange={(e) => setEditingTask({ ...editingTask, priority: e.target.value as Priority })}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  >
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">Category</label>
                  <select
                    value={editingTask.category}
                    onChange={(e) => setEditingTask({ ...editingTask, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">
                    Estimated minutes
                  </label>
                  <input
                    type="number"
                    min="5"
                    step="5"
                    value={editingTask.estimatedDuration}
                    onChange={(e) =>
                      setEditingTask({ ...editingTask, estimatedDuration: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm tnum"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink-soft mb-1">
                    Tracked minutes
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editingTask.actualDuration}
                    onChange={(e) =>
                      setEditingTask({ ...editingTask, actualDuration: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm tnum"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-soft mb-1">Linked goal</label>
                <select
                  value={editingTask.linkedGoalId || ''}
                  onChange={(e) =>
                    setEditingTask({ ...editingTask, linkedGoalId: e.target.value || undefined })
                  }
                  className="w-full px-3 py-2 rounded-control bg-canvas border border-line text-ink text-sm"
                >
                  <option value="">None</option>
                  {goals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-line">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const id = editingTask.id;
                    setEditingTask(null);
                    setDeleteTaskId(id);
                  }}
                  className="px-3 py-2 text-xs font-medium rounded-control text-rose-400 hover:bg-rail transition-colors"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await resetTask(editingTask.id);
                    setEditingTask(null);
                  }}
                  className="px-3 py-2 text-xs font-medium rounded-control text-ink-soft hover:text-ink hover:bg-rail transition-colors"
                >
                  Reset status
                </button>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="px-4 py-2 text-sm font-medium rounded-control text-ink-soft hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (editingTask) {
                      await updateTask(editingTask.id, editingTask);
                      setEditingTask(null);
                    }
                  }}
                  className="px-4 py-2 text-sm font-medium rounded-control bg-brand-600 hover:bg-brand-700 text-white"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={!!deleteTaskId}
        title="Delete task"
        message="This permanently removes the task. Linked time logs stay in your history."
        confirmLabel="Delete"
        isDestructive
        onConfirm={handleDelete}
        onCancel={() => setDeleteTaskId(null)}
      />
    </div>
  );
});
