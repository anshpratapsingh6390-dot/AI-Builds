import React, { startTransition, useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarDays,
  Plus,
  Play,
  Check,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Layers,
  Edit2,
  Trash2,
  RotateCcw,
  Sun,
  Moon,
  Compass,
  Target,
  MoreHorizontal,
  ArrowRight,
  X,
} from 'lucide-react';
import { useLifeOS } from '../context/LifeOSContext';
import { useUndoToast } from '../context/UndoToastContext';
import { ScheduleBlock, Priority } from '../types';
import { DayRibbon } from '../design/DayRibbon';
import type { RibbonBlock } from '../design/DayRibbon';
import { RescheduleSheet } from '../design/RescheduleSheet';
import {
  planCarryOver,
  type RescheduleReason,
} from '../design/reschedule';
import {
  formatShortDayHint,
  toRescheduleTargets,
  type CarryOverPreview,
} from '../design/uiHelpers';
import { CarryOverSheet } from '../components/planner/CarryOverSheet';
import {
  addDays,
  calculateScheduleDuration,
  checkTimeOverlap,
  formatDateIso,
  formatDuration,
  formatTimeDisplay,
  formatTimeRange,
  getTodayDateString,
  minutesToTime,
  parseDate,
  partsTo24h,
  timeTo12hParts,
  timeToMinutes,
} from '../utils/dateUtils';
import {
  calculateCreditedWorkingTime,
  CreditedBlockTime,
  doesBlockMatchGoalByName,
  getDefaultProductiveCategory,
  isProductiveCategoryDefault,
} from '../utils/rules';
import { ConfirmModal } from '../components/ConfirmModal';

export const DailyPlannerView: React.FC = React.memo(() => {
  const {
    scheduleBlocks,
    tasks,
    timeSessions,
    goals,
    categories,
    selectedDate,
    setSelectedDate,
    addScheduleBlock,
    updateScheduleBlock,
    deleteScheduleBlock,
    resetScheduleBlock,
    clearScheduleBlocksForDate,
    resetScheduleBlocksForDate,
    rescheduleBlock,
    carryOverBlocks,
    startTimer,
    settings,
    updateSettings,
  } = useLifeOS();
  const { showToast } = useUndoToast();

  const [viewMode, setViewMode] = useState<'timeline' | 'agenda'>('timeline');
  const [is12h, setIs12h] = useState(settings.timeFormat === '12h');
  useEffect(() => {
    setIs12h(settings.timeFormat === '12h');
  }, [settings.timeFormat]);
  const [isAddingBlock, setIsAddingBlock] = useState(false);
  const [editingBlock, setEditingBlock] = useState<ScheduleBlock | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isClearDayModalOpen, setIsClearDayModalOpen] = useState(false);
  const [isResetDayModalOpen, setIsResetDayModalOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  // Move to another day sheet state
  const [movingBlock, setMovingBlock] = useState<ScheduleBlock | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const moveTriggerRef = useRef<HTMLElement | null>(null);

  // Yesterday carry-over sheet state
  const [carryOverOpen, setCarryOverOpen] = useState(false);
  const [carryOverSubmitting, setCarryOverSubmitting] = useState(false);

  // Form states
  const [title, setTitle] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [category, setCategory] = useState(() => getDefaultProductiveCategory(categories));
  const [priority, setPriority] = useState<Priority>('medium');
  const [includeInWorkingTime, setIncludeInWorkingTime] = useState(true);
  const [includeInWorkingTimeTouched, setIncludeInWorkingTimeTouched] = useState(false);
  const [endsNextDay, setEndsNextDay] = useState(false);
  const [linkedTaskId, setLinkedTaskId] = useState('');
  const [linkedGoalId, setLinkedGoalId] = useState('');
  const [actualDurationManual, setActualDurationManual] = useState(0);
  const [actualLinkedToPlanned, setActualLinkedToPlanned] = useState(false);
  const [delayReason, setDelayReason] = useState('');
  const [overlapWarning, setOverlapWarning] = useState<string | null>(null);

  // Filter blocks for selected date (memoized)
  const dayBlocks = useMemo(
    () =>
      scheduleBlocks
        .filter((b) => b.date === selectedDate)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [scheduleBlocks, selectedDate]
  );

  // Unscheduled tasks for selected date or open tasks (O(N) via Set)
  const unscheduledTasks = useMemo(() => {
    const blockIds = new Set(scheduleBlocks.map((b) => b.id));
    return tasks.filter(
      (t) =>
        t.status !== 'completed' &&
        t.status !== 'cancelled' &&
        (!t.scheduleBlockId || !blockIds.has(t.scheduleBlockId))
    );
  }, [tasks, scheduleBlocks]);

  // Full 24-hour timeline slots (00:00 - 23:00 / 12:00 AM - 11:00 PM)
  const hours = useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);

  const checkOverlap = (sTime: string, eTime: string, isNextDay = false, excludeId?: string) => {
    if (!isNextDay && timeToMinutes(eTime) <= timeToMinutes(sTime)) {
      return 'End time is earlier than start time. Enable "Ends next day" for overnight activities.';
    }
    const conflicts = dayBlocks.filter(
      (b) =>
        b.id !== excludeId &&
        b.status !== 'cancelled' &&
        checkTimeOverlap(sTime, eTime, b.startTime, b.endTime, isNextDay, b.endsNextDay)
    );
    if (conflicts.length > 0) {
      return `Warning: Conflicts with "${conflicts[0].title}" (${formatTimeRange(conflicts[0].startTime, conflicts[0].endTime, is12h, conflicts[0].endsNextDay)})`;
    }
    return null;
  };

  const scrollToHour = (h: number) => {
    const el = document.getElementById(`timeline-hour-${h}`);
    if (!el) return;
    const scrollParent = el.closest('main');
    if (scrollParent) {
      const parentRect = scrollParent.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const targetTop = scrollParent.scrollTop + (elRect.top - parentRect.top) - Math.max(0, (scrollParent.clientHeight - elRect.height) / 3);
      scrollParent.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }
  };

  // Keep page at top on open so the header and DayRibbon stay visible; user can use Jump to Current Time.

  const applyPlannerTimeChange = (newStart: string, newEnd: string) => {
    setStartTime(newStart);
    setEndTime(newEnd);
    const isAutoNext = Boolean(newStart && newEnd && timeToMinutes(newEnd) < timeToMinutes(newStart));
    setEndsNextDay(isAutoNext);
    setOverlapWarning(checkOverlap(newStart, newEnd, isAutoNext, editingBlock?.id));
  };

  const getConnectedGoalsForBlock = (block: ScheduleBlock) => {
    return goals.filter((g) => {
      if (g.isArchived || g.status === 'archived') return false;
      if (block.linkedGoalId === g.id || g.linkedScheduleBlockIds?.includes(block.id)) return true;
      if (g.startDate && block.date && block.date < g.startDate) return false;
      if (g.targetDate && block.date && block.date > g.targetDate) return false;
      return doesBlockMatchGoalByName(block.title, g);
    });
  };

  const findMatchingGoalsForTitle = (candidateTitle: string, dateStr: string) => {
    if (!candidateTitle.trim()) return [];
    return goals.filter((g) => {
      if (g.isArchived || g.status === 'archived') return false;
      if (g.startDate && dateStr && dateStr < g.startDate) return false;
      if (g.targetDate && dateStr && dateStr > g.targetDate) return false;
      return doesBlockMatchGoalByName(candidateTitle, g);
    });
  };

  const handleOpenAdd = (defaultStart?: string) => {
    setEditingBlock(null);
    const start = defaultStart || '09:00';
    const end = minutesToTime((timeToMinutes(start) + (settings.defaultTaskDuration || 60)) % (24 * 60));
    const isAutoNext = timeToMinutes(end) < timeToMinutes(start);
    setTitle('');
    setStartTime(start);
    setEndTime(end);
    const defaultCat = getDefaultProductiveCategory(categories);
    setCategory(defaultCat);
    setPriority('medium');
    setIncludeInWorkingTime(isProductiveCategoryDefault(defaultCat));
    setIncludeInWorkingTimeTouched(false);
    setEndsNextDay(isAutoNext);
    setLinkedTaskId('');
    setLinkedGoalId('');
    setActualDurationManual(0);
    setActualLinkedToPlanned(false);
    setDelayReason('');
    setOverlapWarning(checkOverlap(start, end, isAutoNext));
    setIsAddingBlock(true);
  };

  const handleOpenEdit = (block: ScheduleBlock) => {
    setEditingBlock(block);
    setTitle(block.title);
    setStartTime(block.startTime);
    setEndTime(block.endTime);
    setCategory(block.category);
    setPriority(block.priority);
    setIncludeInWorkingTime(block.includeInWorkingTime !== false); // Preserves legacy records as true
    setIncludeInWorkingTimeTouched(false);
    const isOvernight = Boolean(block.endsNextDay || timeToMinutes(block.endTime) < timeToMinutes(block.startTime));
    setEndsNextDay(isOvernight);
    setLinkedTaskId(block.linkedTaskId || '');
    setLinkedGoalId(block.linkedGoalId || '');
    setActualDurationManual(block.actualDuration || 0);
    setActualLinkedToPlanned(
      block.status === 'completed' &&
        (block.actualDuration === 0 || block.actualDuration === block.plannedDuration)
    );
    setDelayReason(block.notes || '');
    setOverlapWarning(checkOverlap(block.startTime, block.endTime, isOvernight, block.id));
    setIsAddingBlock(true);
  };

  const handleSaveBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const isOvernight = Boolean(endsNextDay || timeToMinutes(endTime) < timeToMinutes(startTime));
    const plannedDuration = calculateScheduleDuration(startTime, endTime, isOvernight);
    const nextActualDuration =
      editingBlock && editingBlock.status === 'completed' && actualLinkedToPlanned
        ? plannedDuration
        : Number(actualDurationManual) || 0;

    const blockData = {
      title: title.trim(),
      startTime,
      endTime,
      plannedDuration,
      actualDuration: nextActualDuration,
      category,
      priority,
      includeInWorkingTime,
      endsNextDay: isOvernight,
      endDate: isOvernight ? formatDateIso(addDays(parseDate(selectedDate), 1)) : undefined,
      linkedTaskId: linkedTaskId || undefined,
      linkedGoalId: linkedGoalId || undefined,
      notes: delayReason.trim(),
    };

    if (editingBlock) {
      await updateScheduleBlock(editingBlock.id, blockData);
    } else {
      await addScheduleBlock({
        ...blockData,
        date: selectedDate,
        status: 'scheduled',
      });
    }

    setIsAddingBlock(false);
  };

  const handleDeleteBlock = async () => {
    if (deleteTargetId) {
      await deleteScheduleBlock(deleteTargetId);
      setDeleteTargetId(null);
    }
  };

  // Planned vs actual hours summary for selected date using unified calculation
  const workingTimeMetrics = useMemo(() => {
    return calculateCreditedWorkingTime(selectedDate, scheduleBlocks, timeSessions, tasks);
  }, [selectedDate, scheduleBlocks, timeSessions, tasks]);

  const blockTimeMap = useMemo(
    () => new Map(workingTimeMetrics.blockBreakdown.map((b: CreditedBlockTime) => [b.blockId, b])),
    [workingTimeMetrics]
  );

  const totalPlannedMinutes = workingTimeMetrics.totalPlannedMinutes;
  const totalActualMinutes = workingTimeMetrics.totalTrackedMinutes;
  const varianceMinutes = workingTimeMetrics.varianceMinutes;

  const todayStr = getTodayDateString();
  const yesterdayStr = useMemo(() => formatDateIso(addDays(parseDate(todayStr), -1)), [todayStr]);

  const categoryColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) map.set(c.name, c.color);
    return map;
  }, [categories]);

  const getBlockSurfaceStyle = useCallback(
    (block: ScheduleBlock): React.CSSProperties => {
      const catColor = categoryColorMap.get(block.category);
      if (!catColor) return {};
      if (block.status === 'completed') {
        return { backgroundColor: `color-mix(in srgb, ${catColor} 16%, var(--color-panel))` };
      }
      if (block.status === 'skipped') {
        return { backgroundColor: `color-mix(in srgb, ${catColor} 5%, var(--color-canvas))` };
      }
      return { backgroundColor: `color-mix(in srgb, ${catColor} 10%, var(--color-panel))` };
    },
    [categoryColorMap]
  );

  const getBlockStatusClass = (status: ScheduleBlock['status']) => {
    if (status === 'completed') return 'border-emerald-500/45 border-solid';
    if (status === 'skipped') return 'border-line border-dashed opacity-75';
    if (status === 'in_progress') return 'border-brand-400 border-solid';
    return 'border-line border-solid hover:border-brand-400/60';
  };

  const ribbonBlocks: RibbonBlock[] = useMemo(
    () =>
      dayBlocks.map((b) => ({
        id: b.id,
        title: b.title,
        startTime: b.startTime,
        endTime: b.endTime,
        status: b.status,
      })),
    [dayBlocks]
  );

  const nowMinutes = useMemo(() => {
    if (selectedDate !== todayStr) return null;
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  }, [selectedDate, todayStr]);

  // Yesterday's slipped blocks (only shown when viewing today)
  const yesterdaySlippedBlocks = useMemo(() => {
    if (selectedDate !== todayStr) return [];
    return scheduleBlocks.filter(
      (b) =>
        b.date === yesterdayStr &&
        b.status !== 'completed' &&
        b.status !== 'cancelled' &&
        b.status !== 'skipped'
    );
  }, [selectedDate, todayStr, yesterdayStr, scheduleBlocks]);

  const carryOverPreview: CarryOverPreview | null = useMemo(() => {
    if (!carryOverOpen || yesterdaySlippedBlocks.length === 0) return null;
    const raw = planCarryOver({
      blocksToMove: yesterdaySlippedBlocks,
      allBlocks: scheduleBlocks,
      toDate: todayStr,
      dayStartHour: settings.dayStartHour ?? 6,
      dayEndHour: settings.dayEndHour ?? 23,
      reason: 'no_time',
      nowIso: new Date().toISOString(),
    });
    const byId = new Map(yesterdaySlippedBlocks.map((b) => [b.id, b]));
    return {
      moved: raw.moved
        .map((m) => {
          const block = byId.get(m.blockId);
          return block ? { block, startTime: m.startTime, endTime: m.endTime, patch: m.patch } : null;
        })
        .filter((x): x is CarryOverPreview['moved'][number] => x !== null),
      unplaced: raw.unplaced
        .map((u) => {
          const block = byId.get(u.blockId);
          return block ? { block, error: u.error } : null;
        })
        .filter((x): x is CarryOverPreview['unplaced'][number] => x !== null),
    };
  }, [carryOverOpen, yesterdaySlippedBlocks, todayStr, scheduleBlocks, settings.dayStartHour, settings.dayEndHour]);

  const moveTargets = useMemo(() => {
    const includeToday = Boolean(movingBlock && movingBlock.date < todayStr);
    return toRescheduleTargets(todayStr, settings.weekStartDay, includeToday);
  }, [todayStr, settings.weekStartDay, movingBlock]);

  const handleOpenMoveBlock = useCallback((block: ScheduleBlock, triggerEl: HTMLElement | null) => {
    moveTriggerRef.current = triggerEl;
    setMoveError(null);
    setMovingBlock(block);
  }, []);

  const handleCloseMoveBlock = useCallback(() => {
    setMovingBlock(null);
    setMoveError(null);
    const el = moveTriggerRef.current;
    if (el && el.isConnected) {
      window.setTimeout(() => el.focus(), 0);
    }
  }, []);

  const handleConfirmMoveBlock = useCallback(
    async ({ date, reason }: { date: string; reason?: RescheduleReason }) => {
      if (!movingBlock) return;
      setMoveError(null);
      const res = await rescheduleBlock(movingBlock.id, date, { reason });
      if (!res.ok) {
        setMoveError(res.error);
        return;
      }
      handleCloseMoveBlock();
      showToast(`Moved to ${formatShortDayHint(date)}.`, { undoSnapshot: res.snapshot });
    },
    [movingBlock, rescheduleBlock, handleCloseMoveBlock, showToast]
  );

  const handleConfirmCarryOver = useCallback(async () => {
    if (yesterdaySlippedBlocks.length === 0) return;
    setCarryOverSubmitting(true);
    const res = await carryOverBlocks(
      yesterdaySlippedBlocks.map((b) => b.id),
      todayStr,
      'no_time'
    );
    setCarryOverSubmitting(false);
    setCarryOverOpen(false);
    if (res.ok) {
      showToast(
        res.movedCount === 1
          ? `Moved 1 block to ${formatShortDayHint(todayStr)}.`
          : `Moved ${res.movedCount} blocks to ${formatShortDayHint(todayStr)}.`,
        { undoSnapshot: res.snapshot }
      );
    } else {
      showToast(res.error);
    }
  }, [yesterdaySlippedBlocks, carryOverBlocks, todayStr, showToast]);

  const handleStepDay = useCallback(
    (delta: number) => {
      setSelectedDate(formatDateIso(addDays(parseDate(selectedDate), delta)));
    },
    [selectedDate, setSelectedDate]
  );

  const dayHeading = useMemo(() => {
    const d = parseDate(selectedDate);
    return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  }, [selectedDate]);

  return (
    <div className="space-y-6 pb-12">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-[28px] sm:text-[34px] font-semibold tracking-tight text-ink leading-tight">
            {dayHeading}
          </h1>
          <p className="text-[15px] text-ink-soft tnum">
            {totalPlannedMinutes > 0
              ? `${formatDuration(totalPlannedMinutes)} planned · ${formatDuration(totalActualMinutes)} tracked (${varianceMinutes >= 0 ? '+' : ''}${formatDuration(varianceMinutes)})`
              : 'Nothing scheduled yet for this day.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date navigator */}
          <div className="inline-flex items-center gap-1 rounded-control border border-line bg-panel p-1">
            <button
              type="button"
              onClick={() => handleStepDay(-1)}
              aria-label="Previous day"
              className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-chip text-ink-soft hover:text-ink hover:bg-rail transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(todayStr)}
              className="min-h-[34px] px-2.5 text-xs font-medium text-ink hover:bg-rail rounded-chip transition-colors"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => handleStepDay(1)}
              aria-label="Next day"
              className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-chip text-ink-soft hover:text-ink hover:bg-rail transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* View toggle */}
          <div className="inline-flex items-center bg-panel border border-line rounded-control p-1 text-xs">
            <button
              type="button"
              onClick={() => startTransition(() => setViewMode('timeline'))}
              className={`px-3 py-1.5 rounded-chip font-medium transition-colors ${
                viewMode === 'timeline'
                  ? 'bg-brand-600 text-white'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              Timeline
            </button>
            <button
              type="button"
              onClick={() => startTransition(() => setViewMode('agenda'))}
              className={`px-3 py-1.5 rounded-chip font-medium transition-colors ${
                viewMode === 'agenda'
                  ? 'bg-brand-600 text-white'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              Agenda
            </button>
          </div>

          {/* 12h / 24h toggle */}
          <div className="inline-flex items-center bg-panel border border-line rounded-control p-1 text-xs" title="Time format">
            <button
              type="button"
              onClick={() => {
                setIs12h(true);
                updateSettings({ timeFormat: '12h' });
              }}
              className={`px-2.5 py-1.5 rounded-chip font-medium transition-colors ${
                is12h ? 'bg-rail text-ink' : 'text-ink-soft hover:text-ink'
              }`}
            >
              12h
            </button>
            <button
              type="button"
              onClick={() => {
                setIs12h(false);
                updateSettings({ timeFormat: '24h' });
              }}
              className={`px-2.5 py-1.5 rounded-chip font-medium transition-colors ${
                !is12h ? 'bg-rail text-ink' : 'text-ink-soft hover:text-ink'
              }`}
            >
              24h
            </button>
          </div>

          {/* More menu holding Reset day & Clear day */}
          {dayBlocks.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMoreMenuOpen((v) => !v)}
                aria-expanded={moreMenuOpen}
                aria-haspopup="menu"
                aria-label="More day actions"
                className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-control border border-line bg-panel hover:bg-rail text-ink-soft hover:text-ink transition-colors"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {moreMenuOpen && (
                <div
                  role="menu"
                  className="surface pop-in absolute right-0 mt-1.5 w-44 p-1.5 z-30 border border-line"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setIsResetDayModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-chip text-xs font-medium text-ink hover:bg-rail text-left"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-ink-soft" />
                    <span>Reset day</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setIsClearDayModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-chip text-xs font-medium text-rose-400 hover:bg-rail text-left"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear day</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => handleOpenAdd()}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-control bg-brand-600 hover:bg-brand-700 text-white font-medium text-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add block</span>
          </button>
        </div>
      </div>

      {/* Compact Day Ribbon */}
      <DayRibbon
        blocks={ribbonBlocks}
        dayStartHour={settings.dayStartHour}
        dayEndHour={settings.dayEndHour}
        nowMinutes={nowMinutes}
        onSelect={(id) => {
          const found = dayBlocks.find((b) => b.id === id);
          if (found) handleOpenEdit(found);
        }}
      />

      {/* Quiet banner for yesterday's slipped blocks */}
      {yesterdaySlippedBlocks.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-control bg-panel border border-line text-sm">
          <div className="flex items-center gap-2.5 text-ink">
            <span className="w-2 h-2 rounded-full bg-rose-400 shrink-0" aria-hidden="true" />
            <span>
              {yesterdaySlippedBlocks.length === 1
                ? '1 block from yesterday did not happen.'
                : `${yesterdaySlippedBlocks.length} blocks from yesterday did not happen.`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCarryOverOpen(true)}
            className="min-h-[36px] px-3.5 py-1.5 rounded-control border border-line bg-canvas hover:bg-rail text-ink font-medium text-xs transition-colors self-start sm:self-auto shrink-0"
          >
            Move them to today
          </button>
        </div>
      )}

      {/* Main Grid: Schedule View & Unscheduled Tasks Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Left 3 spans: Schedule View */}
        <div className="lg:col-span-3">
          {viewMode === 'agenda' ? (
            /* Agenda View */
            <div className="space-y-3">
              {dayBlocks.length === 0 ? (
                <div className="p-12 text-center rounded-2xl bg-neutral-900/40 border border-neutral-850">
                  <CalendarDays className="w-10 h-10 text-neutral-600 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-neutral-300">No scheduled blocks for this date</p>
                  <p className="text-xs text-neutral-500 mt-1">
                    Click "Add Block" or drag an unscheduled task into the timeline.
                  </p>
                </div>
              ) : (
                dayBlocks.map((block) => {
                  const isDone = block.status === 'completed';
                  const variance = (block.actualDuration || 0) - block.plannedDuration;

                  return (
                    <div
                      key={block.id}
                      style={getBlockSurfaceStyle(block)}
                      className={`[content-visibility:auto] [contain-intrinsic-size:auto_56px] p-4 rounded-control border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${getBlockStatusClass(block.status)}`}
                    >
                      <div className="flex items-start gap-3.5">
                        <button
                          type="button"
                          aria-label={`Mark ${block.title} as ${isDone ? 'scheduled' : 'completed'}`}
                          onClick={() =>
                            updateScheduleBlock(block.id, {
                              status: isDone ? 'scheduled' : 'completed',
                              actualDuration: isDone
                                ? 0
                                : block.actualDuration > 0
                                ? block.actualDuration
                                : block.plannedDuration,
                            })
                          }
                          className={`w-6 h-6 rounded-lg flex items-center justify-center mt-0.5 border transition-colors ${
                            isDone
                              ? 'bg-emerald-500 border-emerald-500 text-white'
                              : 'border-neutral-700 hover:border-neutral-500 text-transparent'
                          }`}
                        >
                          <Check className="w-4 h-4" />
                        </button>

                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-sm font-bold transition-colors duration-200 ${
                                isDone ? 'line-through text-neutral-500' : 'text-neutral-100'
                              }`}
                            >
                              {block.title}
                            </span>
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-neutral-800 text-neutral-300">
                              {block.category}
                            </span>

                            {/* Connected Goal Badge(s) */}
                            {(() => {
                              const connected = getConnectedGoalsForBlock(block);
                              if (connected.length === 0) return null;
                              const isExcludedFromWork = block.includeInWorkingTime === false;
                              if (isExcludedFromWork) {
                                return (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      updateScheduleBlock(block.id, { includeInWorkingTime: true });
                                    }}
                                    className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/40 hover:bg-amber-500/25 transition-colors cursor-pointer"
                                    title="Working time is disabled on this block so it won't add hours to your goal. Click to enable working time sync."
                                  >
                                    <AlertTriangle className="w-3 h-3" />
                                    <span>
                                      Goal Paused: {connected[0].title} (Enable Sync)
                                    </span>
                                  </button>
                                );
                              }
                              return (
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                  title={`Syncs with Goal: ${connected.map((g) => g.title).join(', ')}`}
                                >
                                  <Target className="w-3 h-3" />
                                  <span>
                                    Goal: {connected[0].title}
                                    {connected.length > 1 ? ` +${connected.length - 1}` : ''}
                                  </span>
                                </span>
                              );
                            })()}

                            {/* Quick Count Toward Working Time Toggle */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const currentIsWork = block.includeInWorkingTime !== false;
                                updateScheduleBlock(block.id, { includeInWorkingTime: !currentIsWork });
                              }}
                              className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                                block.includeInWorkingTime !== false
                                  ? 'bg-brand-950/60 border-brand-500/40 text-brand-300 hover:bg-brand-900/60'
                                  : 'bg-neutral-900 border-neutral-800 text-neutral-500 hover:text-neutral-300 hover:border-neutral-700'
                              }`}
                              title={
                                block.includeInWorkingTime !== false
                                  ? 'Counts toward Working Time (click to exclude)'
                                  : 'Excluded from Working Time (click to include)'
                              }
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  block.includeInWorkingTime !== false ? 'bg-brand-400' : 'bg-neutral-600'
                                }`}
                              />
                              <span>
                                {block.includeInWorkingTime !== false ? 'Working Time' : 'Personal / Off'}
                              </span>
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-400 mt-1.5">
                            <span className="font-mono text-neutral-200">
                              {formatTimeRange(block.startTime, block.endTime, is12h, block.endsNextDay)}
                            </span>
                            {block.endsNextDay && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-brand-500/15 text-brand-300 border border-brand-500/30">
                                🌙 +1d Overnight
                              </span>
                            )}
                            <span>•</span>
                            <span>Planned: {formatDuration(block.plannedDuration)}</span>
                            {(() => {
                              const credited = blockTimeMap.get(block.id)?.creditedMinutes || block.actualDuration || 0;
                              const blockVariance = credited - block.plannedDuration;
                              return (
                                <>
                                  <span>•</span>
                                  <span className={credited > 0 ? 'text-sky-400 font-medium' : 'text-neutral-500'}>
                                    Actual: {formatDuration(credited)}
                                  </span>
                                  {credited > 0 && (
                                    <>
                                      <span>•</span>
                                      <span
                                        className={
                                          blockVariance > 0
                                            ? 'text-amber-400 font-medium'
                                            : blockVariance < 0
                                            ? 'text-brand-400 font-medium'
                                            : 'text-emerald-400 font-medium'
                                        }
                                      >
                                        Variance: {blockVariance >= 0 ? '+' : ''}
                                        {formatDuration(blockVariance)}
                                      </span>
                                    </>
                                  )}
                                </>
                              );
                            })()}
                          </div>

                          {block.notes && (
                            <div className="mt-2 text-xs text-neutral-400 italic bg-neutral-950/60 p-2 rounded-lg border border-neutral-850">
                              Note: {block.notes}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Action buttons */}
                      <div className="flex items-center gap-1.5 self-end sm:self-center">
                        {!isDone && block.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={(e) => handleOpenMoveBlock(block, e.currentTarget)}
                            className="min-h-[34px] px-2.5 rounded-control border border-line bg-canvas hover:bg-rail text-xs font-medium text-ink-soft hover:text-ink transition-colors"
                            title="Move to another day"
                          >
                            Move
                          </button>
                        )}
                        {!isDone && (
                          <button
                            type="button"
                            onClick={() =>
                              startTimer({
                                title: block.title,
                                category: block.category,
                                linkedTaskId: block.linkedTaskId,
                                linkedHabitId: block.linkedHabitId,
                                linkedGoalId: block.linkedGoalId,
                                linkedScheduleBlockId: block.id,
                              })
                            }
                            className="p-2 rounded-control bg-canvas hover:bg-rail text-brand-400 border border-line"
                            title="Start timer"
                            aria-label={`Start timer for ${block.title}`}
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => resetScheduleBlock(block.id)}
                          className="p-2 rounded-control bg-canvas hover:bg-rail text-ink-soft hover:text-ink border border-line transition-colors"
                          title="Reset progress"
                          aria-label={`Reset ${block.title}`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleOpenEdit(block)}
                          className="p-2 rounded-xl bg-neutral-800 hover:bg-neutral-750 text-neutral-300 border border-neutral-700"
                          title="Edit activity"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setDeleteTargetId(block.id)}
                          className="p-2 rounded-xl bg-neutral-800 hover:bg-rose-500/20 text-neutral-400 hover:text-rose-400 border border-neutral-700"
                          title="Delete activity"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            /* Timeline View */
            <div className="relative rounded-2xl bg-neutral-900/80 border border-neutral-800 p-4 overflow-x-auto">
              {/* Quick Navigation Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-neutral-800 text-xs">
                <div className="flex items-center gap-2 text-neutral-400">
                  <span className="font-semibold text-neutral-200">24-Hour Timeline</span>
                  <span>•</span>
                  <span>00:00 – 23:59 (Full Day)</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => scrollToHour(0)}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-750 text-neutral-300 hover:text-white border border-neutral-700 transition-colors cursor-pointer"
                    title="Scroll to start of day (12:00 AM)"
                  >
                    <Moon className="w-3.5 h-3.5 text-brand-400" />
                    <span>Start of Day (12 AM)</span>
                  </button>
                  <button
                    onClick={() => scrollToHour(new Date().getHours())}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-brand-600/20 hover:bg-brand-600/30 text-brand-300 hover:text-white border border-brand-500/30 transition-colors cursor-pointer"
                    title="Jump to current hour slot"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>Jump to Current Time ({formatTimeDisplay(minutesToTime(new Date().getHours() * 60 + new Date().getMinutes()), is12h)})</span>
                  </button>
                </div>
              </div>

              <div className="space-y-4 min-w-[500px]">
                {hours.map((hour) => {
                  const hourStr = String(hour).padStart(2, '0') + ':00';
                  const hourFormatted = formatTimeDisplay(hourStr, is12h);

                  // Blocks that start in this hour
                  const blocksInHour = dayBlocks.filter((b) => {
                    const startH = parseInt(b.startTime.split(':')[0], 10);
                    return startH === hour;
                  });

                  // Time of day quiet gutter label (single word so it never wraps awkwardly in the 64px column)
                  let timeOfDayBanner = null;
                  if (hour === 0) {
                    timeOfDayBanner = (
                      <div className="text-[11px] font-medium text-ink-soft mb-1">Night</div>
                    );
                  } else if (hour === 6) {
                    timeOfDayBanner = (
                      <div className="text-[11px] font-medium text-amber-500 mb-1">Morning</div>
                    );
                  } else if (hour === 12) {
                    timeOfDayBanner = (
                      <div className="text-[11px] font-medium text-brand-400 mb-1">Afternoon</div>
                    );
                  } else if (hour === 18) {
                    timeOfDayBanner = (
                      <div className="text-[11px] font-medium text-ink-soft mb-1">Evening</div>
                    );
                  }

                  return (
                    <div key={hour} id={`timeline-hour-${hour}`} className="flex items-start gap-4 group scroll-mt-6">
                      {/* Hour label */}
                      <div className="w-16 shrink-0 text-xs font-mono font-semibold text-neutral-400 pt-1 text-right">
                        {timeOfDayBanner}
                        <div>{hourFormatted}</div>
                      </div>

                      {/* Hour Slot content */}
                      <div className="flex-1 min-h-[48px] border-t border-neutral-800/80 pt-1 relative">
                        {blocksInHour.length === 0 ? (
                          <div
                            onClick={() => handleOpenAdd(hourStr)}
                            className="h-10 rounded-xl hover:bg-neutral-850/40 border border-transparent hover:border-neutral-800 cursor-pointer flex items-center px-3 text-xs text-neutral-600 hover:text-neutral-400 transition-opacity opacity-0 group-hover:opacity-100"
                          >
                            <Plus className="w-3.5 h-3.5 mr-1" /> Add block at {hourFormatted}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {blocksInHour.map((block) => {
                              const isDone = block.status === 'completed';
                              return (
                                <div
                                  key={block.id}
                                  style={getBlockSurfaceStyle(block)}
                                  onClick={() => handleOpenEdit(block)}
                                  className={`p-3 rounded-control border cursor-pointer transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 group/item ${getBlockStatusClass(block.status)}`}
                                >
                                  <div className="flex items-center gap-2.5">
                                    <button
                                      type="button"
                                      aria-label={`Mark ${block.title} as ${isDone ? 'scheduled' : 'completed'}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        updateScheduleBlock(block.id, {
                                          status: isDone ? 'scheduled' : 'completed',
                                          actualDuration: isDone
                                            ? 0
                                            : block.actualDuration > 0
                                            ? block.actualDuration
                                            : block.plannedDuration,
                                        });
                                      }}
                                      className={`w-5 h-5 rounded-md flex items-center justify-center border transition-colors shrink-0 ${
                                        isDone
                                          ? 'bg-emerald-500 border-emerald-500 text-white'
                                          : 'border-neutral-700 hover:border-neutral-500 text-transparent'
                                      }`}
                                      title={isDone ? 'Mark as scheduled' : 'Mark as completed'}
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>

                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span
                                        className={`text-xs font-bold transition-colors duration-200 ${
                                          isDone ? 'line-through text-neutral-500' : 'text-neutral-100'
                                        }`}
                                      >
                                        {block.title}
                                      </span>
                                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-neutral-900 text-neutral-400">
                                        {block.category}
                                      </span>

                                      {/* Connected Goal Badge(s) */}
                                      {(() => {
                                        const connected = getConnectedGoalsForBlock(block);
                                        if (connected.length === 0) return null;
                                        const isExcludedFromWork = block.includeInWorkingTime === false;
                                        if (isExcludedFromWork) {
                                          return (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                updateScheduleBlock(block.id, { includeInWorkingTime: true });
                                              }}
                                              className="inline-flex items-center gap-1 text-[9px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/40 hover:bg-amber-500/25 transition-colors cursor-pointer"
                                              title="Working time is disabled so this block won't add hours to your goal. Click to enable working time sync."
                                            >
                                              <AlertTriangle className="w-2.5 h-2.5" />
                                              <span>{connected[0].title} (Enable Sync)</span>
                                            </button>
                                          );
                                        }
                                        return (
                                          <span
                                            className="inline-flex items-center gap-1 text-[9px] font-semibold px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                            title={`Syncs with Goal: ${connected.map((g) => g.title).join(', ')}`}
                                          >
                                            <Target className="w-2.5 h-2.5" />
                                            <span>
                                              {connected[0].title}
                                              {connected.length > 1 ? ` +${connected.length - 1}` : ''}
                                            </span>
                                          </span>
                                        );
                                      })()}

                                      {/* Quick Working Time Toggle */}
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const currentIsWork = block.includeInWorkingTime !== false;
                                          updateScheduleBlock(block.id, { includeInWorkingTime: !currentIsWork });
                                        }}
                                        className={`inline-flex items-center gap-1 text-[9px] font-semibold px-1.5 py-0.5 rounded-md border transition-colors cursor-pointer ${
                                          block.includeInWorkingTime !== false
                                            ? 'bg-brand-950/60 border-brand-500/40 text-brand-300 hover:bg-brand-900/60'
                                            : 'bg-neutral-900 border-neutral-800 text-neutral-500 hover:text-neutral-300 hover:border-neutral-700'
                                        }`}
                                        title={
                                          block.includeInWorkingTime !== false
                                            ? 'Counts toward Working Time (click to exclude)'
                                            : 'Excluded from Working Time (click to include)'
                                        }
                                      >
                                        <span
                                          className={`w-1.5 h-1.5 rounded-full ${
                                            block.includeInWorkingTime !== false ? 'bg-brand-400' : 'bg-neutral-600'
                                          }`}
                                        />
                                        <span>
                                          {block.includeInWorkingTime !== false ? 'Work' : 'Personal'}
                                        </span>
                                      </button>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-3">
                                    <div className="flex items-center gap-3 text-xs font-mono text-neutral-400">
                                      <span>
                                        {formatTimeRange(block.startTime, block.endTime, is12h, block.endsNextDay)}
                                      </span>
                                      {block.endsNextDay && (
                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-brand-500/20 text-brand-300 border border-brand-500/30">
                                          🌙 +1d
                                        </span>
                                      )}
                                      <span className="text-neutral-200 font-sans font-medium flex items-center gap-1.5">
                                        <span>{formatDuration(block.plannedDuration)}</span>
                                        {(() => {
                                          const credited = blockTimeMap.get(block.id)?.creditedMinutes || block.actualDuration || 0;
                                          return credited > 0 ? (
                                            <span className="text-emerald-400 font-medium font-mono text-[11px]">
                                              • {formatDuration(credited)} actual
                                            </span>
                                          ) : null;
                                        })()}
                                      </span>
                                    </div>

                                    {/* Action buttons on timeline block */}
                                    <div className="flex items-center gap-1.5 opacity-100 sm:opacity-0 sm:group-hover/item:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                                      {!isDone && block.status !== 'cancelled' && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleOpenMoveBlock(block, e.currentTarget);
                                          }}
                                          className="px-2 py-1 rounded-chip bg-canvas hover:bg-rail text-xs font-medium text-ink-soft hover:text-ink border border-line transition-colors"
                                          title="Move to another day"
                                        >
                                          Move
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          resetScheduleBlock(block.id);
                                        }}
                                        className="p-1.5 rounded-chip bg-canvas hover:bg-rail text-ink-soft hover:text-ink border border-line transition-colors"
                                        title="Reset progress"
                                        aria-label={`Reset ${block.title}`}
                                      >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleOpenEdit(block);
                                        }}
                                        className="p-1.5 rounded-chip bg-canvas hover:bg-rail text-ink-soft hover:text-ink border border-line transition-colors"
                                        title="Edit block"
                                        aria-label={`Edit ${block.title}`}
                                      >
                                        <Edit2 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setDeleteTargetId(block.id);
                                        }}
                                        className="p-1.5 rounded-chip bg-canvas hover:bg-rail text-ink-soft hover:text-rose-400 border border-line transition-colors"
                                        title="Delete block"
                                        aria-label={`Delete ${block.title}`}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right 1 span: Unscheduled Tasks drawer to schedule quickly */}
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-neutral-900/90 border border-neutral-800 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-brand-400" />
                <h3 className="font-display text-sm font-semibold text-ink">
                  Unscheduled tasks
                </h3>
              </div>
              <span className="text-xs font-medium text-ink-soft tnum">
                {unscheduledTasks.length}
              </span>
            </div>

            <p className="text-[11px] text-neutral-400">
              Click any task to schedule it into an available time slot today.
            </p>

            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {unscheduledTasks.length === 0 ? (
                <p className="text-xs text-neutral-500 italic p-4 text-center">
                  All active tasks are scheduled or completed!
                </p>
              ) : (
                unscheduledTasks.map((t) => (
                  <div
                    key={t.id}
                    onClick={() => {
                      const est = t.estimatedDuration || settings.defaultTaskDuration || 60;
                      let start = '09:00';
                      for (let h = 9; h <= 22; h++) {
                        const candStart = `${String(h).padStart(2, '0')}:00`;
                        const candEnd = minutesToTime((timeToMinutes(candStart) + est) % (24 * 60));
                        const candOvernight = timeToMinutes(candEnd) < timeToMinutes(candStart);
                        if (!checkOverlap(candStart, candEnd, candOvernight)) {
                          start = candStart;
                          break;
                        }
                      }
                      const end = minutesToTime((timeToMinutes(start) + est) % (24 * 60));
                      const isOvernight = timeToMinutes(end) < timeToMinutes(start);
                      setEditingBlock(null);
                      setTitle(t.title);
                      setStartTime(start);
                      setEndTime(end);
                      setEndsNextDay(isOvernight);
                      setCategory(t.category);
                      setPriority(t.priority);
                      setLinkedTaskId(t.id);
                      setLinkedGoalId(t.linkedGoalId || '');
                      setIncludeInWorkingTime(true);
                      setIncludeInWorkingTimeTouched(false);
                      setActualDurationManual(0);
                      setActualLinkedToPlanned(false);
                      setDelayReason('');
                      setOverlapWarning(checkOverlap(start, end, isOvernight));
                      setIsAddingBlock(true);
                    }}
                    className="p-3 rounded-xl bg-neutral-950/70 border border-neutral-800 hover:border-brand-500/50 hover:bg-neutral-850 cursor-pointer transition-colors space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-neutral-200 line-clamp-1">{t.title}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-neutral-500 shrink-0 ml-1" />
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-neutral-400">
                      <span>{t.category}</span>
                      <span>•</span>
                      <span>{t.estimatedDuration}m est.</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Add / Edit Block Modal (portaled to document.body so it always centers in the viewport at any scroll depth) */}
      {isAddingBlock &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
            onClick={(e) => {
              if (e.target === e.currentTarget) setIsAddingBlock(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setIsAddingBlock(false);
            }}
          >
            <div
              className="sheet-in w-full max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto bg-neutral-900 border border-neutral-800 rounded-2xl p-6 shadow-2xl space-y-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="planner-modal-title"
            >
              <div className="flex items-center justify-between">
                <h3 id="planner-modal-title" className="text-lg font-bold text-neutral-100">
                  {editingBlock ? 'Edit Schedule Activity' : 'Schedule Activity'}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsAddingBlock(false)}
                  aria-label="Close schedule activity modal"
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveBlock} className="space-y-4">
                <div>
                  <label htmlFor="planner-activity-title" className="block text-xs font-semibold text-neutral-300 mb-1">
                    Activity Title *
                  </label>
                  <input
                    id="planner-activity-title"
                    type="text"
                    required
                    autoFocus
                    value={title}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setTitle(nextTitle);
                    if (!includeInWorkingTimeTouched && findMatchingGoalsForTitle(nextTitle, selectedDate).length > 0) {
                      setIncludeInWorkingTime(true);
                    }
                  }}
                  placeholder="e.g. Deep Work: Graph Algorithms"
                  className="w-full px-3.5 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs focus:outline-none focus:border-brand-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Start Time with AM/PM toggle */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="planner-start-time" className="text-xs font-semibold text-neutral-300">
                      Start Time
                    </label>
                    <div className="flex items-center rounded-lg bg-neutral-900 border border-neutral-800 p-0.5 text-[10px] font-mono">
                      {(() => {
                        const { ampm } = timeTo12hParts(startTime);
                        return (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const { h12, minute } = timeTo12hParts(startTime);
                                const newTime = partsTo24h(h12, minute, 'AM');
                                applyPlannerTimeChange(newTime, endTime);
                              }}
                              className={`px-1.5 py-0.5 rounded transition-colors ${
                                ampm === 'AM' ? 'bg-brand-600 text-white font-bold' : 'text-neutral-400 hover:text-neutral-200'
                              }`}
                            >
                              AM
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const { h12, minute } = timeTo12hParts(startTime);
                                const newTime = partsTo24h(h12, minute, 'PM');
                                applyPlannerTimeChange(newTime, endTime);
                              }}
                              className={`px-1.5 py-0.5 rounded transition-colors ${
                                ampm === 'PM' ? 'bg-brand-600 text-white font-bold' : 'text-neutral-400 hover:text-neutral-200'
                              }`}
                            >
                              PM
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                  <input
                    id="planner-start-time"
                    type="time"
                    value={startTime}
                    onChange={(e) => applyPlannerTimeChange(e.target.value, endTime)}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs focus:outline-none focus:border-brand-500 font-mono"
                  />
                  <div className="text-[11px] text-neutral-400 mt-1 font-mono">
                    12h: {formatTimeDisplay(startTime, true)}
                  </div>
                </div>

                {/* End Time with AM/PM toggle */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="planner-end-time" className="text-xs font-semibold text-neutral-300">
                      End Time
                    </label>
                    <div className="flex items-center rounded-lg bg-neutral-900 border border-neutral-800 p-0.5 text-[10px] font-mono">
                      {(() => {
                        const { ampm } = timeTo12hParts(endTime);
                        return (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                const { h12, minute } = timeTo12hParts(endTime);
                                const newTime = partsTo24h(h12, minute, 'AM');
                                applyPlannerTimeChange(startTime, newTime);
                              }}
                              className={`px-1.5 py-0.5 rounded transition-colors ${
                                ampm === 'AM' ? 'bg-brand-600 text-white font-bold' : 'text-neutral-400 hover:text-neutral-200'
                              }`}
                            >
                              AM
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const { h12, minute } = timeTo12hParts(endTime);
                                const newTime = partsTo24h(h12, minute, 'PM');
                                applyPlannerTimeChange(startTime, newTime);
                              }}
                              className={`px-1.5 py-0.5 rounded transition-colors ${
                                ampm === 'PM' ? 'bg-brand-600 text-white font-bold' : 'text-neutral-400 hover:text-neutral-200'
                              }`}
                            >
                              PM
                            </button>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                  <input
                    id="planner-end-time"
                    type="time"
                    value={endTime}
                    onChange={(e) => applyPlannerTimeChange(startTime, e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs focus:outline-none focus:border-brand-500 font-mono"
                  />
                  <div className="text-[11px] text-neutral-400 mt-1 font-mono">
                    12h: {formatTimeDisplay(endTime, true)}
                  </div>
                </div>
              </div>

              {/* Overnight check and duration summary */}
              <div className="p-3 rounded-xl bg-neutral-900/80 border border-neutral-800 space-y-2">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={endsNextDay}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setEndsNextDay(checked);
                      setOverlapWarning(checkOverlap(startTime, endTime, checked, editingBlock?.id));
                    }}
                    className="w-4 h-4 rounded border-neutral-700 bg-neutral-950 text-brand-600 focus:ring-brand-500 focus:ring-offset-neutral-900"
                  />
                  <div className="text-xs">
                    <span className="font-semibold text-neutral-200 flex items-center gap-1.5">
                      🌙 Crosses midnight (Ends on next day)
                    </span>
                    <p className="text-[11px] text-neutral-400">
                      Supports overnight work like 11:00 PM to 01:00 AM without artificial time constraints.
                    </p>
                  </div>
                </label>

                <div className="pt-2 border-t border-neutral-800 flex items-center justify-between text-xs font-mono">
                  <span className="text-neutral-400">Calculated Planned Duration:</span>
                  <span className="text-brand-300 font-semibold">
                    {formatDuration(
                      calculateScheduleDuration(
                        startTime,
                        endTime,
                        endsNextDay || timeToMinutes(endTime) < timeToMinutes(startTime)
                      )
                    )}
                    {(endsNextDay || timeToMinutes(endTime) < timeToMinutes(startTime)) && (
                      <span className="text-amber-400 ml-1.5 font-sans text-[11px] font-normal">
                        (Overnight)
                      </span>
                    )}
                  </span>
                </div>
              </div>

              {/* Overlap alert warning */}
              {overlapWarning && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-xs text-amber-300">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{overlapWarning}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-neutral-300 mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => {
                      const nextCat = e.target.value;
                      setCategory(nextCat);
                      if (
                        !editingBlock &&
                        !includeInWorkingTimeTouched &&
                        !linkedGoalId &&
                        !linkedTaskId &&
                        findMatchingGoalsForTitle(title, selectedDate).length === 0
                      ) {
                        setIncludeInWorkingTime(isProductiveCategoryDefault(nextCat));
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-300 mb-1">
                    Priority
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as Priority)}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs"
                  >
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>

              {/* Link to Goal */}
              <div>
                <label className="block text-xs font-semibold text-neutral-300 mb-1">
                  Link to Goal (Optional)
                </label>
                <select
                  value={linkedGoalId}
                  onChange={(e) => {
                    const nextGoalId = e.target.value;
                    setLinkedGoalId(nextGoalId);
                    if (nextGoalId) {
                      setIncludeInWorkingTime(true);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs focus:outline-none focus:border-brand-500"
                >
                  <option value="">None (Stand-alone Activity)</option>
                  {goals
                    .filter((g) => !g.isArchived && g.status !== 'archived')
                    .map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title} ({g.horizon})
                      </option>
                    ))}
                </select>

                {/* Live Goal Synchronization Status Hints */}
                {(() => {
                  const explicitGoal = linkedGoalId ? goals.find((g) => g.id === linkedGoalId) : undefined;
                  const nameMatchedGoals = findMatchingGoalsForTitle(title, selectedDate).filter(
                    (g) => g.id !== linkedGoalId
                  );
                  const allConnected = [
                    ...(explicitGoal ? [explicitGoal] : []),
                    ...nameMatchedGoals,
                  ];
                  if (allConnected.length === 0) return null;

                  const outOfWindowGoal = explicitGoal && (
                    (explicitGoal.startDate && selectedDate < explicitGoal.startDate) ||
                    (explicitGoal.targetDate && selectedDate > explicitGoal.targetDate)
                  )
                    ? explicitGoal
                    : null;

                  return (
                    <div className="mt-2 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-2.5 py-1.5">
                        <Target className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Auto-syncs hours with:{' '}
                          <strong>{allConnected.map((g) => g.title).join(', ')}</strong>
                        </span>
                      </div>
                      {outOfWindowGoal && (
                        <div className="flex items-center gap-1.5 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Date {selectedDate} is outside "{outOfWindowGoal.title}" window ({outOfWindowGoal.startDate} to {outOfWindowGoal.targetDate}) — hours outside the goal period won't credit.
                          </span>
                        </div>
                      )}
                      {!includeInWorkingTime && (
                        <div className="flex items-center gap-1.5 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            "Count toward Working Time" is unchecked — enable it below so completed hours sync to the Goal Progress Meter.
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Count toward Working Time Checkbox */}
              <div className="pt-1">
                <label className="flex items-start gap-3 p-3 rounded-xl bg-neutral-950/80 border border-neutral-800 hover:border-neutral-700 cursor-pointer select-none transition-colors">
                  <input
                    type="checkbox"
                    checked={includeInWorkingTime}
                    onChange={(e) => {
                      setIncludeInWorkingTime(e.target.checked);
                      setIncludeInWorkingTimeTouched(true);
                    }}
                    className="w-4 h-4 mt-0.5 rounded text-brand-600 focus:ring-brand-500 border-neutral-700 bg-neutral-900 cursor-pointer"
                  />
                  <div className="flex flex-col">
                    <span className="text-xs font-semibold text-neutral-100 flex items-center gap-1.5">
                      <span>Count toward Working Time</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                          includeInWorkingTime
                            ? 'bg-brand-600/30 text-brand-300 border border-brand-500/30'
                            : 'bg-neutral-800 text-neutral-400'
                        }`}
                      >
                        {includeInWorkingTime ? 'Productive Work' : 'Personal / Off'}
                      </span>
                    </span>
                    <span className="text-[11px] text-neutral-400 mt-0.5">
                      When enabled, completed hours contribute to Tracked Working Time and synchronized Goal Progress Meters.
                    </span>
                  </div>
                </label>
              </div>

              {editingBlock && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label htmlFor="planner-actual-duration" className="block text-xs font-semibold text-neutral-300 mb-1">
                      Actual Duration (Minutes)
                    </label>
                    <input
                      id="planner-actual-duration"
                      type="number"
                      min="0"
                      value={actualDurationManual}
                      onChange={(e) => {
                        setActualDurationManual(Number(e.target.value));
                        setActualLinkedToPlanned(false);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-neutral-300 mb-1">
                      Reason / Notes (if delayed or skipped)
                    </label>
                    <input
                      type="text"
                      value={delayReason}
                      onChange={(e) => setDelayReason(e.target.value)}
                      placeholder="e.g. debugging took longer"
                      className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-neutral-800">
                {editingBlock ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = editingBlock.id;
                        setIsAddingBlock(false);
                        setDeleteTargetId(targetId);
                      }}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 transition-colors"
                      title="Delete this scheduled block"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        await resetScheduleBlock(editingBlock.id);
                        setIsAddingBlock(false);
                      }}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl bg-neutral-800 hover:bg-neutral-750 text-neutral-300 border border-neutral-700 transition-colors"
                      title="Reset progress to scheduled (0m tracked)"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset</span>
                    </button>

                    {editingBlock.linkedTaskId && (
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteScheduleBlock(editingBlock.id);
                          setIsAddingBlock(false);
                        }}
                        className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl bg-brand-500/10 hover:bg-brand-500/20 text-brand-300 border border-brand-500/20 transition-colors"
                        title="Remove from today's schedule and return task to unscheduled backlog"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>Unschedule</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div />
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingBlock(false)}
                    className="px-4 py-2 text-xs font-medium rounded-xl border border-neutral-700 bg-neutral-800 text-neutral-300 hover:bg-neutral-750"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 text-xs font-semibold rounded-xl bg-brand-600 hover:bg-brand-500 text-white shadow-xs"
                  >
                    {editingBlock ? 'Save Changes' : 'Schedule Activity'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Delete Confirmation */}
      <ConfirmModal
        isOpen={!!deleteTargetId}
        title="Delete Schedule Activity"
        message="Are you sure you want to remove this scheduled activity? If it is linked to a task, the task will return to your unscheduled list."
        confirmLabel="Delete"
        isDestructive
        onConfirm={handleDeleteBlock}
        onCancel={() => setDeleteTargetId(null)}
      />

      {/* Clear Day Confirmation */}
      <ConfirmModal
        isOpen={isClearDayModalOpen}
        title="Clear All Scheduled Activities"
        message={`Are you sure you want to remove all ${dayBlocks.length} scheduled activities for ${selectedDate}? Any linked tasks will be safely preserved in your task list.`}
        confirmLabel="Clear All"
        isDestructive
        onConfirm={async () => {
          await clearScheduleBlocksForDate(selectedDate);
          setIsClearDayModalOpen(false);
        }}
        onCancel={() => setIsClearDayModalOpen(false)}
      />

      {/* Reset Day Confirmation */}
      <ConfirmModal
        isOpen={isResetDayModalOpen}
        title="Reset day"
        message="Reset all planned blocks on this date back to scheduled with 0 actual minutes tracked?"
        confirmLabel="Reset day"
        onConfirm={async () => {
          await resetScheduleBlocksForDate(selectedDate);
          setIsResetDayModalOpen(false);
        }}
        onCancel={() => setIsResetDayModalOpen(false)}
      />

      {/* Move to another day sheet */}
      <RescheduleSheet
        open={Boolean(movingBlock)}
        title={movingBlock ? `Move "${movingBlock.title}"` : 'Move block'}
        subtitle="Placed in the first free slot on the new day. Linked open tasks move with it."
        today={todayStr}
        targets={moveTargets}
        error={moveError}
        confirmLabel="Move"
        onConfirm={(choice) => void handleConfirmMoveBlock(choice)}
        onClose={handleCloseMoveBlock}
      />

      {/* Carry over yesterday's slipped blocks preview sheet */}
      <CarryOverSheet
        open={carryOverOpen}
        plan={carryOverPreview}
        is12h={is12h}
        targetLabel="today"
        submitting={carryOverSubmitting}
        onConfirm={() => void handleConfirmCarryOver()}
        onClose={() => setCarryOverOpen(false)}
      />
    </div>
  );
});
