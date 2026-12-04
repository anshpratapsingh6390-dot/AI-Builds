import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  X,
  Target,
  Calendar,
  Clock,
  Repeat,
  AlertCircle,
  Check,
  CheckCircle2,
  FileText,
  Search,
  Plus,
  Sparkles,
  Layers,
  RefreshCw,
} from 'lucide-react';
import { useLifeOS } from '../context/LifeOSContext';
import { db } from '../db';
import {
  Goal,
  GoalHorizon,
  GoalMilestone,
  GoalProgressMethod,
  GoalStatus,
  GoalSyncMethod,
  GoalType,
  HabitOccurrence,
  Priority,
  ScheduleBlock,
  Task,
  TimeSession,
} from '../types';
import { calculateScheduleDuration, formatDuration, getTodayDateString, parseDate, addDays, formatDateIso } from '../utils/dateUtils';
import {
  buildUnifiedActivityItems,
  calculateGoalProgress,
  doesBlockMatchGoalByName,
  getDefaultProductiveCategory,
  getGoalMatchingTaskNames,
  getOutOfWindowLinkedBlocksForGoal,
  normalizeActivityName,
  reconcileGoalActivityLinks,
} from '../utils/rules';

interface GoalModalProps {
  isOpen: boolean;
  goalToEdit?: Goal | null;
  onClose: () => void;
}

export const GoalModal: React.FC<GoalModalProps> = ({ isOpen, goalToEdit, onClose }) => {
  const {
    categories,
    tasks,
    habits,
    scheduleBlocks,
    timeSessions,
    occurrences,
    milestones,
    addGoal,
    updateGoal,
    addTask,
    addScheduleBlock,
    syncGoalsWithActivities,
  } = useLifeOS();

  const isEdit = Boolean(goalToEdit);

  // Direct IndexedDB live snapshot for activity discovery & sync
  const [liveBlocks, setLiveBlocks] = useState<ScheduleBlock[]>(scheduleBlocks);
  const [liveTasks, setLiveTasks] = useState<Task[]>(tasks);
  const [liveSessions, setLiveSessions] = useState<TimeSession[]>(timeSessions);
  const [liveOccurrences, setLiveOccurrences] = useState<HabitOccurrence[]>(occurrences);
  const [liveMilestones, setLiveMilestones] = useState<GoalMilestone[]>(milestones);

  // Sync UI state
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncStats, setSyncStats] = useState<{
    fetchedPlannerCount: number;
    fetchedTasksCount: number;
    alreadyLinkedCount: number;
    newlyAvailableCount: number;
  } | null>(null);

  // Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(() => getDefaultProductiveCategory(categories));
  const [horizon, setHorizon] = useState<GoalHorizon>('weekly');
  const [startDate, setStartDate] = useState(getTodayDateString());
  const [targetDate, setTargetDate] = useState(getTodayDateString());
  const [targetValue, setTargetValue] = useState<number | string>(10);
  const [unit, setUnit] = useState('hours');
  const [goalType, setGoalType] = useState<GoalType>('duration');
  const [progressMethod, setProgressMethod] = useState<GoalProgressMethod>('automatic_time');
  const [linkedTaskIds, setLinkedTaskIds] = useState<string[]>([]);
  const [linkedScheduleBlockIds, setLinkedScheduleBlockIds] = useState<string[]>([]);
  const [linkedHabitIds, setLinkedHabitIds] = useState<string[]>([]);
  const [priority, setPriority] = useState<Priority>('high');
  const [notes, setNotes] = useState('');

  // Daily Planner Synchronization Configuration state
  const [syncMethod, setSyncMethod] = useState<GoalSyncMethod>('daily_planner_name');
  const [primaryMatchName, setPrimaryMatchName] = useState('');
  const [primaryMatchTouched, setPrimaryMatchTouched] = useState(false);
  const [matchAliases, setMatchAliases] = useState<string[]>([]);
  const [aliasInput, setAliasInput] = useState('');

  // Unified Activities Linking Filters
  const [activitySearchQuery, setActivitySearchQuery] = useState('');
  const [activityCategoryFilter, setActivityCategoryFilter] = useState('all');
  const [activitySourceFilter, setActivitySourceFilter] = useState<'all' | 'planner' | 'tasks'>('all');
  const [activityDateFilter, setActivityDateFilter] = useState<'all' | 'goal_period' | 'today' | 'this_week' | 'past_30' | 'future'>('all');
  const [activityStatusFilter, setActivityStatusFilter] = useState<'all' | 'completed' | 'incomplete'>('all');
  const [activityLinkedFilter, setActivityLinkedFilter] = useState<'all' | 'linked' | 'unlinked'>('all');
  const [showSelectedOnly, setShowSelectedOnly] = useState(false);

  // Inline Creation State
  const [inlineCreateType, setInlineCreateType] = useState<'task' | 'planner' | null>(null);
  const [newActivityTitle, setNewActivityTitle] = useState('');
  const [newActivityCategory, setNewActivityCategory] = useState(() => getDefaultProductiveCategory(categories));
  const [newActivityPriority, setNewActivityPriority] = useState<Priority>('high');
  const [newActivityDuration, setNewActivityDuration] = useState(60);
  const [newActivityDate, setNewActivityDate] = useState(getTodayDateString());
  const [newActivityStartTime, setNewActivityStartTime] = useState('09:00');
  const [newActivityEndTime, setNewActivityEndTime] = useState('10:00');
  const [newActivityCountAsWork, setNewActivityCountAsWork] = useState(true);
  const [inlineError, setInlineError] = useState<string | null>(null);

  // Form Validation
  const [error, setError] = useState<string | null>(null);

  // Sync from context whenever context updates while modal is open
  useEffect(() => {
    setLiveBlocks(scheduleBlocks);
    setLiveTasks(tasks);
    setLiveSessions(timeSessions);
    setLiveOccurrences(occurrences);
    setLiveMilestones(milestones);
  }, [scheduleBlocks, tasks, timeSessions, occurrences, milestones]);

  // Direct IndexedDB synchronization helper (never relies on stale state)
  const handleSyncActivities = useCallback(
    async (isManualClick = true) => {
      setIsSyncing(true);
      setSyncError(null);
      if (isManualClick) setSyncMessage(null);

      try {
        const [freshBlocks, freshTasks, freshSessions, freshOccs, freshMiles] = await Promise.all([
          db.scheduleBlocks.toArray(),
          db.tasks.toArray(),
          db.timeSessions.toArray(),
          db.habitOccurrences.toArray(),
          db.goalMilestones.toArray(),
        ]);

        setLiveBlocks(freshBlocks);
        setLiveTasks(freshTasks);
        setLiveSessions(freshSessions);
        setLiveOccurrences(freshOccs);
        setLiveMilestones(freshMiles);

        const configuredNames =
          syncMethod === 'daily_planner_name'
            ? Array.from(
                new Set(
                  [primaryMatchName, ...matchAliases]
                    .map((n) => n.trim().replace(/\s+/g, ' '))
                    .filter(Boolean)
                )
              )
            : [];

        const syntheticGoal: Goal = goalToEdit
          ? {
              ...goalToEdit,
              syncMethod,
              enablePlannerNameSync: syncMethod === 'daily_planner_name',
              matchingTaskNames: configuredNames,
              linkedCategories: syncMethod === 'category' ? [category] : [],
            }
          : {
              id: '__draft__',
              title: title || 'Draft Goal',
              category,
              horizon,
              startDate,
              targetDate,
              priority,
              goalType,
              targetValue: Number(targetValue) || 10,
              currentValue: 0,
              unit: unit || 'hours',
              progressMethod,
              syncMethod,
              enablePlannerNameSync: syncMethod === 'daily_planner_name',
              matchingTaskNames: configuredNames,
              linkedCategories: syncMethod === 'category' ? [category] : [],
              linkedHabitIds,
              linkedTaskIds,
              linkedScheduleBlockIds,
              status: 'active',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };

        const rec = reconcileGoalActivityLinks({
          goal: syntheticGoal,
          selectedBlockIds: linkedScheduleBlockIds,
          selectedTaskIds: linkedTaskIds,
          scheduleBlocks: freshBlocks,
          tasks: freshTasks,
          timeSessions: freshSessions,
          occurrences: freshOccs,
          milestones: freshMiles,
          referenceDateStr: getTodayDateString(),
        });

        // Update selections safely without overwriting user edits (prunes deleted orphans + picks up bidirectional DB links)
        setLinkedScheduleBlockIds(rec.reconciledBlockIds);
        setLinkedTaskIds(rec.reconciledTaskIds);

        setSyncStats({
          fetchedPlannerCount: rec.fetchedPlannerCount,
          fetchedTasksCount: rec.fetchedTasksCount,
          alreadyLinkedCount: rec.alreadyLinkedCount,
          newlyAvailableCount: rec.newlyAvailableCount,
        });
        setLastSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));

        if (isManualClick) {
          await syncGoalsWithActivities();
          const [syncedBlocks, syncedTasks, syncedSessions, syncedOccs, syncedMiles] = await Promise.all([
            db.scheduleBlocks.toArray(),
            db.tasks.toArray(),
            db.timeSessions.toArray(),
            db.habitOccurrences.toArray(),
            db.goalMilestones.toArray(),
          ]);
          setLiveBlocks(syncedBlocks);
          setLiveTasks(syncedTasks);
          setLiveSessions(syncedSessions);
          setLiveOccurrences(syncedOccs);
          setLiveMilestones(syncedMiles);
          setSyncMessage('Synchronization completed successfully.');
        }
      } catch (err: any) {
        setSyncError(err?.message || 'Failed to synchronize activities from database.');
      } finally {
        setIsSyncing(false);
      }
    },
    [
      goalToEdit,
      title,
      category,
      horizon,
      startDate,
      targetDate,
      priority,
      goalType,
      targetValue,
      unit,
      progressMethod,
      syncMethod,
      primaryMatchName,
      matchAliases,
      linkedHabitIds,
      linkedTaskIds,
      linkedScheduleBlockIds,
      syncGoalsWithActivities,
    ]
  );

  // Populate form & query fresh IndexedDB state when modal opens
  useEffect(() => {
    if (!isOpen) return;

    if (goalToEdit) {
      setTitle(goalToEdit.title);
      setDescription(goalToEdit.description || '');
      setCategory(goalToEdit.category || categories[0]?.name || 'Work');
      setHorizon(goalToEdit.horizon || 'weekly');
      setStartDate(goalToEdit.startDate || getTodayDateString());
      setTargetDate(goalToEdit.targetDate || getTodayDateString());
      setTargetValue(goalToEdit.targetValue || 10);
      setUnit(goalToEdit.unit || 'hours');
      setGoalType(goalToEdit.goalType || 'duration');
      setProgressMethod(goalToEdit.progressMethod || 'automatic_time');
      setLinkedTaskIds(Array.isArray(goalToEdit.linkedTaskIds) ? [...goalToEdit.linkedTaskIds] : []);
      setLinkedScheduleBlockIds(Array.isArray(goalToEdit.linkedScheduleBlockIds) ? [...goalToEdit.linkedScheduleBlockIds] : []);
      setLinkedHabitIds(Array.isArray(goalToEdit.linkedHabitIds) ? [...goalToEdit.linkedHabitIds] : []);
      setPriority(goalToEdit.priority || 'high');
      setNotes(goalToEdit.notes || '');
      const existingNames = getGoalMatchingTaskNames(goalToEdit);
      const inferredSyncMethod: GoalSyncMethod =
        goalToEdit.syncMethod ||
        (goalToEdit.enablePlannerNameSync === false
          ? 'manual_links'
          : existingNames.length > 0 || (goalToEdit.progressMethod || 'automatic_time') === 'automatic_time'
          ? 'daily_planner_name'
          : 'manual_links');
      setSyncMethod(inferredSyncMethod);
      setPrimaryMatchName(existingNames[0] || '');
      setMatchAliases(existingNames.slice(1));
      setPrimaryMatchTouched(true);
      setAliasInput('');
      setError(null);
    } else {
      setTitle('');
      setDescription('');
      setCategory(getDefaultProductiveCategory(categories));
      setHorizon('weekly');
      const todayStr = getTodayDateString();
      setStartDate(todayStr);
      setTargetDate(formatDateIso(addDays(parseDate(todayStr), 7)));
      setTargetValue(10);
      setUnit('hours');
      setGoalType('duration');
      setProgressMethod('automatic_time');
      setLinkedTaskIds([]);
      setLinkedScheduleBlockIds([]);
      setLinkedHabitIds([]);
      setPriority('high');
      setNotes('');
      setSyncMethod('daily_planner_name');
      setPrimaryMatchName('');
      setMatchAliases([]);
      setPrimaryMatchTouched(false);
      setAliasInput('');
      setError(null);
    }

    setActivitySearchQuery('');
    setActivityCategoryFilter('all');
    setActivitySourceFilter('all');
    setActivityDateFilter('all');
    setActivityStatusFilter('all');
    setActivityLinkedFilter('all');
    setShowSelectedOnly(false);
    setInlineCreateType(null);
    setInlineError(null);
    setSyncMessage(null);
    setSyncError(null);

    // Directly fetch latest IndexedDB records on modal open so newly created planner items always appear
    Promise.all([
      db.scheduleBlocks.toArray(),
      db.tasks.toArray(),
      db.timeSessions.toArray(),
      db.habitOccurrences.toArray(),
      db.goalMilestones.toArray(),
    ])
      .then(([freshBlocks, freshTasks, freshSessions, freshOccs, freshMiles]) => {
        setLiveBlocks(freshBlocks);
        setLiveTasks(freshTasks);
        setLiveSessions(freshSessions);
        setLiveOccurrences(freshOccs);
        setLiveMilestones(freshMiles);

        const eligibleBlocks = freshBlocks.filter((b) => b.status !== 'cancelled');
        const eligibleTasks = freshTasks.filter((t) => t.status !== 'cancelled');
        const initialBlockIds = goalToEdit
          ? Array.from(
              new Set([
                ...(goalToEdit.linkedScheduleBlockIds || []),
                ...eligibleBlocks.filter((b) => b.linkedGoalId === goalToEdit.id).map((b) => b.id),
              ])
            ).filter((bid) => eligibleBlocks.some((b) => b.id === bid))
          : [];
        const initialTaskIds = goalToEdit
          ? Array.from(
              new Set([
                ...(goalToEdit.linkedTaskIds || []),
                ...eligibleTasks.filter((t) => t.linkedGoalId === goalToEdit.id).map((t) => t.id),
              ])
            ).filter((tid) => eligibleTasks.some((t) => t.id === tid))
          : [];

        if (goalToEdit) {
          setLinkedScheduleBlockIds(initialBlockIds);
          setLinkedTaskIds(initialTaskIds);
        }

        const linkedTotal = initialBlockIds.length + initialTaskIds.length;
        setSyncStats({
          fetchedPlannerCount: eligibleBlocks.length,
          fetchedTasksCount: eligibleTasks.length,
          alreadyLinkedCount: linkedTotal,
          newlyAvailableCount: Math.max(0, eligibleBlocks.length + eligibleTasks.length - linkedTotal),
        });
        setLastSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      })
      .catch(() => {
        // Fallback silently to reactive context snapshot
      });
  }, [goalToEdit, isOpen, categories]);

  const handleProgressMethodChange = (newMethod: GoalProgressMethod) => {
    setProgressMethod(newMethod);
    if (newMethod === 'automatic_time') {
      setGoalType('duration');
      if (unit === 'tasks' || unit === 'occurrences' || unit === '%') {
        setUnit('hours');
      }
    } else if (newMethod === 'automatic_tasks') {
      setGoalType('completion');
      setUnit('tasks');
    } else if (newMethod === 'automatic_habits') {
      setGoalType('consistency');
      setUnit('sessions');
    } else if (newMethod === 'milestones') {
      setGoalType('milestone');
      setUnit('%');
      setTargetValue(100);
    }
  };

  const toggleLinkedTask = (taskId: string) => {
    setLinkedTaskIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId]
    );
  };

  const toggleLinkedScheduleBlock = (blockId: string) => {
    setLinkedScheduleBlockIds((prev) =>
      prev.includes(blockId) ? prev.filter((id) => id !== blockId) : [...prev, blockId]
    );
  };

  const toggleLinkedHabit = (habitId: string) => {
    setLinkedHabitIds((prev) =>
      prev.includes(habitId) ? prev.filter((id) => id !== habitId) : [...prev, habitId]
    );
  };

  // Inline Creation of Task or Daily Planner Activity
  const handleInlineCreate = async () => {
    const cleanTitle = newActivityTitle.trim();
    if (!cleanTitle) {
      setInlineError('Title is required.');
      return;
    }
    setInlineError(null);

    try {
      if (inlineCreateType === 'task') {
        const newId = await addTask({
          title: cleanTitle,
          category: newActivityCategory || category,
          priority: newActivityPriority,
          estimatedDuration: Number(newActivityDuration) || 30,
          actualDuration: 0,
          status: 'not_started',
          dueDate: newActivityDate || targetDate,
          tags: [],
        });
        setLinkedTaskIds((prev) => (prev.includes(newId) ? prev : [...prev, newId]));
      } else if (inlineCreateType === 'planner') {
        const plannedDuration = calculateScheduleDuration(newActivityStartTime, newActivityEndTime);
        const newId = await addScheduleBlock({
          title: cleanTitle,
          category: newActivityCategory || category,
          priority: newActivityPriority,
          date: newActivityDate || startDate || getTodayDateString(),
          startTime: newActivityStartTime,
          endTime: newActivityEndTime,
          plannedDuration: plannedDuration || Number(newActivityDuration) || 60,
          actualDuration: 0,
          status: 'scheduled',
          includeInWorkingTime: newActivityCountAsWork,
        });
        setLinkedScheduleBlockIds((prev) => (prev.includes(newId) ? prev : [...prev, newId]));
      }

      setNewActivityTitle('');
      setInlineCreateType(null);
    } catch {
      setInlineError('Failed to create and link activity.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Please enter a goal title.');
      return;
    }

    const numTarget = Number(targetValue);
    if (isNaN(numTarget) || numTarget <= 0) {
      setError('Target value must be a positive number greater than 0.');
      return;
    }

    if (startDate && targetDate && startDate > targetDate) {
      setError('Start date cannot be after target deadline.');
      return;
    }

    if (!unit.trim()) {
      setError('Please provide a unit of measurement (e.g. hours, tasks, %).');
      return;
    }

    setError(null);

    const todayStr = getTodayDateString();
    let nextStatus: GoalStatus = goalToEdit ? goalToEdit.status : 'active';
    if (goalToEdit && goalToEdit.status === 'failed' && targetDate >= todayStr) {
      nextStatus = startDate && todayStr < startDate ? 'upcoming' : 'active';
    }

    const configuredMatchingNames =
      syncMethod === 'daily_planner_name'
        ? Array.from(
            new Set(
              [primaryMatchName, ...matchAliases]
                .map((n) => n.trim().replace(/\s+/g, ' '))
                .filter(Boolean)
            )
          )
        : [];

    const goalData: Omit<Goal, 'id' | 'createdAt' | 'updatedAt'> = {
      title: cleanTitle,
      description: description.trim() || undefined,
      category,
      horizon,
      startDate,
      targetDate,
      priority,
      goalType,
      targetValue: numTarget,
      currentValue: goalToEdit ? goalToEdit.currentValue : 0,
      unit: unit.trim(),
      progressMethod,
      syncMethod,
      enablePlannerNameSync: syncMethod === 'daily_planner_name',
      matchingTaskNames: configuredMatchingNames,
      parentGoalId: goalToEdit?.parentGoalId,
      linkedCategories: syncMethod === 'category' ? [category] : [],
      linkedHabitIds,
      linkedTaskIds,
      linkedScheduleBlockIds,
      status: nextStatus,
      completionType: goalToEdit?.completionType,
      completedAt: goalToEdit?.completedAt,
      completedByAction: goalToEdit?.completedByAction,
      progressAtCompletion: goalToEdit?.progressAtCompletion,
      targetAtCompletion: goalToEdit?.targetAtCompletion,
      completionHistory: goalToEdit?.completionHistory,
      notes: notes.trim() || undefined,
    };

    if (isEdit && goalToEdit) {
      await updateGoal(goalToEdit.id, goalData);
    } else {
      await addGoal(goalData);
    }

    onClose();
  };

  // Single-source-of-truth unified activities builder
  const unifiedActivities = useMemo(() => {
    return buildUnifiedActivityItems({
      scheduleBlocks: liveBlocks,
      tasks: liveTasks,
      timeSessions: liveSessions,
      linkedScheduleBlockIds,
      linkedTaskIds,
    });
  }, [liveBlocks, liveTasks, liveSessions, linkedScheduleBlockIds, linkedTaskIds]);

  // Filter unified activities
  const filteredActivities = useMemo(() => {
    const todayStr = getTodayDateString();
    const todayD = parseDate(todayStr);

    return unifiedActivities.filter((item) => {
      if (showSelectedOnly && !item.isLinked) return false;
      if (activityLinkedFilter === 'linked' && !item.isLinked) return false;
      if (activityLinkedFilter === 'unlinked' && item.isLinked) return false;

      // Source Filter
      if (activitySourceFilter !== 'all') {
        const targetType = activitySourceFilter === 'tasks' ? 'task' : 'planner';
        if (item.sourceType !== targetType) return false;
      }

      // Category Filter
      if (activityCategoryFilter !== 'all' && item.category !== activityCategoryFilter) {
        return false;
      }

      // Status Filter
      if (activityStatusFilter === 'completed' && !item.isCompleted) return false;
      if (activityStatusFilter === 'incomplete' && item.isCompleted) return false;

      // Date Filter
      if (activityDateFilter !== 'all') {
        if (!item.date) return false;
        if (activityDateFilter === 'goal_period') {
          if (startDate && item.date < startDate) return false;
          if (targetDate && item.date > targetDate) return false;
        }
        if (activityDateFilter === 'today' && item.date !== todayStr) return false;
        if (activityDateFilter === 'this_week') {
          const past7 = formatDateIso(addDays(todayD, -7));
          const next7 = formatDateIso(addDays(todayD, 7));
          if (item.date < past7 || item.date > next7) return false;
        }
        if (activityDateFilter === 'past_30') {
          const past30 = formatDateIso(addDays(todayD, -30));
          if (item.date < past30 || item.date > todayStr) return false;
        }
        if (activityDateFilter === 'future' && item.date <= todayStr) return false;
      }

      // Title & Category Search Query
      if (activitySearchQuery.trim()) {
        const q = activitySearchQuery.toLowerCase().trim();
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchCategory = item.category.toLowerCase().includes(q);
        if (!matchTitle && !matchCategory) return false;
      }

      return true;
    });
  }, [
    unifiedActivities,
    showSelectedOnly,
    activityLinkedFilter,
    activitySourceFilter,
    activityCategoryFilter,
    activityStatusFilter,
    activityDateFilter,
    activitySearchQuery,
    startDate,
    targetDate,
  ]);

  // Configured matching task names array (deduplicated, trimmed)
  const configuredMatchingNames = useMemo(() => {
    if (syncMethod !== 'daily_planner_name') return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of [primaryMatchName, ...matchAliases]) {
      const cleaned = (raw || '').trim().replace(/\s+/g, ' ');
      const norm = normalizeActivityName(cleaned);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      list.push(cleaned);
    }
    return list;
  }, [syncMethod, primaryMatchName, matchAliases]);

  const handleAddAlias = () => {
    const cleaned = aliasInput.trim().replace(/\s+/g, ' ');
    if (!cleaned) return;
    const norm = normalizeActivityName(cleaned);
    const existingNorms = new Set([primaryMatchName, ...matchAliases].map((n) => normalizeActivityName(n)));
    if (!existingNorms.has(norm)) {
      setMatchAliases((prev) => [...prev, cleaned]);
    }
    setAliasInput('');
  };

  const handleRemoveAlias = (aliasToRemove: string) => {
    const normRemove = normalizeActivityName(aliasToRemove);
    setMatchAliases((prev) => prev.filter((a) => normalizeActivityName(a) !== normRemove));
  };

  // Single-source-of-truth live progress preview via centralized rules engine
  const {
    totalEligibleActualMinutes,
    liveProgressDisplay,
    previewProgress,
    previewGoalObject,
    outOfWindowLinkedBlocks,
  } = useMemo(() => {
    const numTargetVal = Number(targetValue) || 1;
    const previewGoal: Goal = {
      id: goalToEdit?.id || '__preview__',
      title: title || 'Goal',
      category,
      horizon,
      startDate,
      targetDate,
      priority,
      goalType,
      targetValue: numTargetVal,
      currentValue: goalToEdit?.currentValue || 0,
      unit: unit || 'hours',
      progressMethod,
      syncMethod,
      enablePlannerNameSync: syncMethod === 'daily_planner_name',
      matchingTaskNames: configuredMatchingNames,
      linkedCategories: syncMethod === 'category' ? [category] : [],
      linkedHabitIds,
      linkedTaskIds,
      linkedScheduleBlockIds,
      status: goalToEdit?.status || 'active',
      createdAt: goalToEdit?.createdAt || '',
      updatedAt: goalToEdit?.updatedAt || '',
    };

    const outOfWindow = getOutOfWindowLinkedBlocksForGoal(previewGoal, liveBlocks);

    const hasAnyExplicitSelection =
      linkedScheduleBlockIds.length > 0 ||
      linkedTaskIds.length > 0 ||
      linkedHabitIds.length > 0 ||
      (syncMethod === 'daily_planner_name' && configuredMatchingNames.length > 0) ||
      syncMethod === 'category';

    if (progressMethod === 'automatic_time' && !hasAnyExplicitSelection) {
      return {
        totalEligibleActualMinutes: 0,
        liveProgressDisplay: `0 / ${numTargetVal} ${unit} (0%)`,
        previewProgress: {
          currentValue: 0,
          targetValue: numTargetVal,
          percentage: 0,
          remaining: numTargetVal,
          matchedRecordsCount: 0,
          completedMatchedRecordsCount: 0,
          matchedScheduleBlockIds: [] as string[],
        },
        previewGoalObject: previewGoal,
        outOfWindowLinkedBlocks: outOfWindow,
      };
    }

    // Saving a duration goal automatically enables includeInWorkingTime on linked and name-matched blocks;
    // mirror that in the live preview so users immediately see accurate credited hours.
    const linkedBlockSet = new Set(linkedScheduleBlockIds);
    const effectivePreviewBlocks =
      progressMethod === 'automatic_time'
        ? liveBlocks.map((b) => {
            if (b.includeInWorkingTime !== false) return b;
            const inWindow =
              (!startDate || !b.date || b.date >= startDate) &&
              (!targetDate || !b.date || b.date <= targetDate);
            const isLinked = linkedBlockSet.has(b.id) || (goalToEdit && b.linkedGoalId === goalToEdit.id);
            const isNameMatched =
              inWindow &&
              syncMethod === 'daily_planner_name' &&
              doesBlockMatchGoalByName(b.title, previewGoal);
            return isLinked || isNameMatched ? { ...b, includeInWorkingTime: true } : b;
          })
        : liveBlocks;

    const prog = calculateGoalProgress(
      previewGoal,
      liveSessions,
      liveTasks,
      liveOccurrences,
      liveMilestones,
      effectivePreviewBlocks,
      getTodayDateString()
    );

    const display =
      progressMethod === 'automatic_time' || progressMethod === 'automatic_tasks' || progressMethod === 'automatic_habits'
        ? `${prog.currentValue} / ${numTargetVal} ${unit} (${prog.percentage}%)`
        : `${linkedTaskIds.length + linkedScheduleBlockIds.length} linked`;

    return {
      totalEligibleActualMinutes: prog.totalEligibleActualMinutes,
      liveProgressDisplay: display,
      previewProgress: prog,
      previewGoalObject: previewGoal,
      outOfWindowLinkedBlocks: outOfWindow,
    };
  }, [
    goalToEdit,
    title,
    category,
    horizon,
    startDate,
    targetDate,
    priority,
    goalType,
    targetValue,
    unit,
    progressMethod,
    syncMethod,
    configuredMatchingNames,
    linkedHabitIds,
    linkedTaskIds,
    linkedScheduleBlockIds,
    liveSessions,
    liveTasks,
    liveOccurrences,
    liveMilestones,
    liveBlocks,
  ]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75">
      <div className="bg-neutral-900 border border-neutral-800 rounded-3xl w-full max-w-3xl max-h-[92vh] overflow-y-auto shadow-2xl flex flex-col">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-6 border-b border-neutral-800 sticky top-0 bg-neutral-900 z-10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600/20 text-indigo-400 flex items-center justify-center border border-indigo-500/30">
              <Target className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-neutral-100">
                {isEdit ? 'Edit Goal Configuration' : 'Create New Goal'}
              </h2>
              <p className="text-xs text-neutral-400">
                Configure horizon, Daily Planner name synchronization, and activity linkages.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close goal modal"
            className="p-2 rounded-xl text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5 flex-1">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-2.5 text-xs text-rose-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* 1. Title */}
          <div>
            <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
              Goal Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => {
                const nextTitle = e.target.value;
                setTitle(nextTitle);
                if (!isEdit && !primaryMatchTouched) {
                  setPrimaryMatchName(nextTitle);
                }
              }}
              placeholder="e.g. JavaScript Project 1, Complete JavaScript Series"
              className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs outline-none focus:border-indigo-500"
            />
          </div>

          {/* 2. Category & Horizon */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs outline-none focus:border-indigo-500"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                Horizon
              </label>
              <select
                value={horizon}
                onChange={(e) => setHorizon(e.target.value as GoalHorizon)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs outline-none focus:border-indigo-500"
              >
                <option value="weekly">Weekly (Short-term)</option>
                <option value="monthly">Monthly (Sprint)</option>
                <option value="six_month">6-Month (Mid-term)</option>
                <option value="yearly">Yearly (Long-term)</option>
                <option value="custom">Custom Horizon</option>
              </select>
            </div>
          </div>

          {/* 3. Dates & Priority */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-neutral-300 mb-1.5 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                <span>Start Date</span>
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-300 mb-1.5 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-rose-400" />
                <span>Target Deadline</span>
              </label>
              <input
                type="date"
                required
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                Priority Level
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="w-full px-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs outline-none focus:border-indigo-500"
              >
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
          </div>

          {/* 4. Measurement & Target */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                Progress Method
              </label>
              <select
                value={progressMethod}
                onChange={(e) => handleProgressMethodChange(e.target.value as GoalProgressMethod)}
                className="w-full px-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs outline-none focus:border-indigo-500"
              >
                <option value="automatic_time">Automatic (from Linked Time & Activities)</option>
                <option value="automatic_tasks">Automatic (from Linked Tasks)</option>
                <option value="automatic_habits">Automatic (from Habit Occurrences)</option>
                <option value="milestones">Milestones (Checklist percentage)</option>
                <option value="manual">Manual Metric Input</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                Target Value
              </label>
              <input
                type="number"
                min="0.1"
                step="any"
                required
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                placeholder="10"
                className="w-full px-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs outline-none focus:border-indigo-500 font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-300 mb-1.5">
                Unit of Measurement
              </label>
              <input
                type="text"
                required
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="hours, tasks, %"
                className="w-full px-3 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* 4b. DAILY PLANNER SYNCHRONIZATION CONFIGURATION & SUMMARY */}
          <div className="p-4 rounded-2xl bg-neutral-950/90 border border-indigo-500/30 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Daily Planner Synchronization Rules</span>
                </div>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  Connect Daily Planner activities once so matching completed blocks auto-count toward this goal every day.
                </p>
              </div>
              <div className="w-full sm:w-64">
                <label htmlFor="goal-sync-method" className="sr-only">
                  Synchronization Method
                </label>
                <select
                  id="goal-sync-method"
                  aria-label="Synchronization Method"
                  value={syncMethod}
                  onChange={(e) => setSyncMethod(e.target.value as GoalSyncMethod)}
                  className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-neutral-100 text-xs outline-none focus:border-indigo-500"
                >
                  <option value="daily_planner_name">Daily Planner Task Name (Automatic)</option>
                  <option value="manual_links">Manual Activity Linking Only</option>
                  <option value="category">Category Fallback ({category})</option>
                </select>
              </div>
            </div>

            {syncMethod === 'daily_planner_name' && (
              <div className="space-y-3 pt-2 border-t border-neutral-800/80">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="primary-match-name" className="text-[11px] font-semibold text-neutral-300">
                        Matching Daily Planner Task Name
                      </label>
                      {title.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            setPrimaryMatchName(title.trim());
                            setPrimaryMatchTouched(true);
                          }}
                          className="text-[10px] text-indigo-400 hover:text-indigo-300 font-semibold"
                        >
                          Use Goal Title
                        </button>
                      )}
                    </div>
                    <input
                      id="primary-match-name"
                      type="text"
                      value={primaryMatchName}
                      onChange={(e) => {
                        setPrimaryMatchName(e.target.value);
                        setPrimaryMatchTouched(true);
                      }}
                      placeholder="e.g. JavaScript Project 1"
                      className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-neutral-100 text-xs outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="alias-match-input" className="block text-[11px] font-semibold text-neutral-300 mb-1">
                      Additional Aliases (Optional)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="alias-match-input"
                        type="text"
                        value={aliasInput}
                        onChange={(e) => setAliasInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddAlias();
                          }
                        }}
                        placeholder="e.g. JavaScript Project 1 Debugging"
                        className="flex-1 px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-neutral-100 text-xs outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={handleAddAlias}
                        className="px-3 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-semibold shrink-0"
                      >
                        Add Alias
                      </button>
                    </div>
                  </div>
                </div>

                {configuredMatchingNames.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] uppercase tracking-wider font-bold text-neutral-500 mr-1">
                      Active Match Names:
                    </span>
                    {configuredMatchingNames.map((name, idx) => (
                      <span
                        key={name}
                        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-indigo-950 text-indigo-300 border border-indigo-500/40 text-[11px] font-semibold"
                      >
                        <span>{name}</span>
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveAlias(name)}
                            aria-label={`Remove alias ${name}`}
                            className="text-indigo-300 hover:text-indigo-100"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                <p className="text-[10px] text-neutral-500">
                  Strict exact match (case-insensitive &amp; trimmed). Example: &ldquo;JavaScript Project 1&rdquo; matches
                  &ldquo;javascript project 1&rdquo;, and will NOT match &ldquo;JavaScript Project 2&rdquo; or unrelated {category} blocks.
                </p>
              </div>
            )}

            {/* Live Goal Synchronization Summary Card */}
            <div className="p-3 rounded-xl bg-neutral-900/90 border border-neutral-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
              <div>
                <div className="text-[10px] uppercase font-bold text-neutral-500">Matched Planner Records</div>
                <div className="font-mono font-semibold text-indigo-400 mt-0.5">
                  {previewProgress.completedMatchedRecordsCount} completed / {previewProgress.matchedRecordsCount} in window
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase font-bold text-neutral-500">Accumulated / Target</div>
                <div className="font-mono font-semibold text-emerald-400 mt-0.5">
                  {previewProgress.currentValue} / {targetValue || 0} {unit}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase font-bold text-neutral-500">Remaining</div>
                <div className="font-mono font-semibold text-amber-400 mt-0.5">
                  {previewProgress.remaining} {unit} ({previewProgress.percentage}%)
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase font-bold text-neutral-500">Last Synced</div>
                <div className="font-mono text-neutral-300 mt-0.5">
                  {lastSyncedAt || (goalToEdit?.lastSyncedAt ? new Date(goalToEdit.lastSyncedAt).toLocaleTimeString() : 'Live')}
                </div>
              </div>
            </div>
          </div>

          {/* 5. UNIFIED LINKING INTERFACE: Daily Planner Activities & Tasks */}
          <div className="space-y-3 pt-3 border-t border-neutral-800">
            {/* Header with Title & Inline Add Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <label className="text-xs font-bold text-neutral-200 flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-indigo-400" />
                  <span>
                    Linked Daily Planner Activities & Tasks ({linkedScheduleBlockIds.length + linkedTaskIds.length} linked)
                  </span>
                </label>
                <span className="text-[11px] text-neutral-400">
                  Select real activities from your Daily Planner and Tasks. Eligible actual productive time fuels this goal.
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => handleSyncActivities(true)}
                  disabled={isSyncing}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 transition-colors cursor-pointer"
                  title="Fetch latest Daily Planner activities and Tasks from IndexedDB and synchronize progress"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{isSyncing ? 'Syncing...' : 'Sync Activities'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setInlineCreateType(inlineCreateType === 'planner' ? null : 'planner');
                    setInlineError(null);
                  }}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    inlineCreateType === 'planner'
                      ? 'bg-sky-600 text-white border-sky-500'
                      : 'bg-sky-600/15 text-sky-300 border-sky-500/30 hover:bg-sky-600/25'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Planner Block</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setInlineCreateType(inlineCreateType === 'task' ? null : 'task');
                    setInlineError(null);
                  }}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    inlineCreateType === 'task'
                      ? 'bg-indigo-600 text-white border-indigo-500'
                      : 'bg-indigo-600/15 text-indigo-300 border-indigo-500/30 hover:bg-indigo-600/25'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Task</span>
                </button>
              </div>
            </div>

            {/* Synchronization Status Feedback Bar */}
            {(syncMessage || syncError || syncStats) && (
              <div
                className={`p-2.5 rounded-xl border text-[11px] flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  syncError
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                    : syncMessage
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-neutral-950/70 border-neutral-800 text-neutral-400'
                }`}
              >
                <div className="flex items-center gap-2">
                  {syncError ? (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  ) : syncMessage ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                  )}
                  <span className="font-medium">
                    {syncError ||
                      syncMessage ||
                      (syncStats
                        ? `Fetched ${syncStats.fetchedPlannerCount} planner activities, ${syncStats.fetchedTasksCount} tasks (${syncStats.alreadyLinkedCount} linked, ${syncStats.newlyAvailableCount} available)`
                        : '')}
                  </span>
                </div>
                {lastSyncedAt && (
                  <span className="text-[10px] font-mono opacity-80 shrink-0">
                    Last synced: {lastSyncedAt}
                  </span>
                )}
              </div>
            )}

            {/* Inline Quick-Create Drawer (Option B) */}
            {inlineCreateType && (
              <div className="p-4 rounded-2xl bg-neutral-950 border border-indigo-500/30 shadow-lg space-y-3 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-neutral-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                    <span>
                      {inlineCreateType === 'planner' ? 'Create & Link Daily Planner Block' : 'Create & Link Task'}
                    </span>
                  </span>
                  <span className="text-[10px] text-neutral-400">
                    Saves to database & links to this goal immediately
                  </span>
                </div>

                {inlineError && (
                  <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-400 flex items-center gap-1.5">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{inlineError}</span>
                  </div>
                )}

                <div className="space-y-2.5">
                  <input
                    type="text"
                    value={newActivityTitle}
                    onChange={(e) => setNewActivityTitle(e.target.value)}
                    placeholder={
                      inlineCreateType === 'planner'
                        ? 'Activity title (e.g. JAVASCRIPT PROJECT 1)...'
                        : 'Task title (e.g. Review Dijkstra Algorithm)...'
                    }
                    className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-neutral-100 text-xs placeholder:text-neutral-500 outline-none focus:border-indigo-500"
                  />

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div>
                      <label className="block text-[10px] text-neutral-400 mb-1">Category</label>
                      <select
                        value={newActivityCategory}
                        onChange={(e) => setNewActivityCategory(e.target.value)}
                        className="w-full px-2 py-1.5 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-200 text-xs outline-none"
                      >
                        {categories.map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] text-neutral-400 mb-1">Date</label>
                      <input
                        type="date"
                        value={newActivityDate}
                        onChange={(e) => setNewActivityDate(e.target.value)}
                        className="w-full px-2 py-1.5 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-200 text-xs outline-none"
                      />
                    </div>

                    {inlineCreateType === 'planner' ? (
                      <>
                        <div>
                          <label className="block text-[10px] text-neutral-400 mb-1">Start Time</label>
                          <input
                            type="time"
                            value={newActivityStartTime}
                            onChange={(e) => setNewActivityStartTime(e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-200 text-xs outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-neutral-400 mb-1">End Time</label>
                          <input
                            type="time"
                            value={newActivityEndTime}
                            onChange={(e) => setNewActivityEndTime(e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-200 text-xs outline-none"
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <label className="block text-[10px] text-neutral-400 mb-1">Priority</label>
                          <select
                            value={newActivityPriority}
                            onChange={(e) => setNewActivityPriority(e.target.value as Priority)}
                            className="w-full px-2 py-1.5 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-200 text-xs outline-none"
                          >
                            <option value="urgent">Urgent</option>
                            <option value="high">High</option>
                            <option value="medium">Medium</option>
                            <option value="low">Low</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] text-neutral-400 mb-1">Est. Duration (min)</label>
                          <input
                            type="number"
                            min="5"
                            value={newActivityDuration}
                            onChange={(e) => setNewActivityDuration(Number(e.target.value))}
                            className="w-full px-2 py-1.5 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-200 text-xs outline-none font-mono"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  {inlineCreateType === 'planner' && (
                    <label className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={newActivityCountAsWork}
                        onChange={(e) => setNewActivityCountAsWork(e.target.checked)}
                        className="rounded border-neutral-700 text-indigo-600 focus:ring-0 cursor-pointer"
                      />
                      <span>Count toward Working Time (eligible to fuel duration goals)</span>
                    </label>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1 border-t border-neutral-900">
                  <button
                    type="button"
                    onClick={() => {
                      setInlineCreateType(null);
                      setInlineError(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-neutral-400 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleInlineCreate}
                    className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Create & Link Activity</span>
                  </button>
                </div>
              </div>
            )}

            {/* Guardrails when progressMethod or date window would prevent linked Daily Planner hours from counting */}
            {progressMethod !== 'automatic_time' &&
              (linkedScheduleBlockIds.length > 0 ||
                (syncMethod === 'daily_planner_name' && configuredMatchingNames.length > 0)) && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-300">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      Progress Method is set to <strong>{progressMethod}</strong>, so completed Daily Planner hours will not update this goal&apos;s hours meter.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleProgressMethodChange('automatic_time')}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold text-[11px] shrink-0 cursor-pointer"
                  >
                    Switch to Automatic Hours
                  </button>
                </div>
              )}

            {outOfWindowLinkedBlocks.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-300">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    {outOfWindowLinkedBlocks.length} linked Daily Planner{' '}
                    {outOfWindowLinkedBlocks.length === 1 ? 'block falls' : 'blocks fall'} outside this goal&apos;s date range ({startDate} to {targetDate}) and won&apos;t credit hours until the dates include them.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const dates = outOfWindowLinkedBlocks.map((b) => b.date).filter(Boolean);
                    const minDate = dates.reduce((acc, d) => (d < acc ? d : acc), startDate || dates[0]);
                    const maxDate = dates.reduce((acc, d) => (d > acc ? d : acc), targetDate || dates[0]);
                    if (minDate && (!startDate || minDate < startDate)) setStartDate(minDate);
                    if (maxDate && (!targetDate || maxDate > targetDate)) setTargetDate(maxDate);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold text-[11px] shrink-0 cursor-pointer"
                >
                  Expand Goal Dates
                </button>
              </div>
            )}

            {/* Real-time Summary Status Bar */}
            <div className="p-3.5 rounded-2xl bg-neutral-950/90 border border-neutral-800/80 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-indigo-600/15 text-indigo-400 flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-[10px] uppercase font-bold tracking-wider text-neutral-500">
                    Linked Items
                  </div>
                  <div className="font-semibold text-neutral-200">
                    {linkedScheduleBlockIds.length + linkedTaskIds.length} items (
                    {linkedScheduleBlockIds.length} Planner, {linkedTaskIds.length} Tasks)
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-sky-600/15 text-sky-400 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-[10px] uppercase font-bold tracking-wider text-neutral-500">
                    Eligible Actual Work
                  </div>
                  <div className="font-semibold text-sky-400 font-mono">
                    {formatDuration(totalEligibleActualMinutes)}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-600/15 text-emerald-400 flex items-center justify-center shrink-0">
                  <Target className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-[10px] uppercase font-bold tracking-wider text-neutral-500">
                    Live Progress
                  </div>
                  <div className="font-semibold text-emerald-400 font-mono">
                    {liveProgressDisplay}
                  </div>
                </div>
              </div>
            </div>

            {/* Filter Toolbar: Source Tabs, Search, Category, Date, Status, Linked Status */}
            <div className="space-y-2">
              {/* Source Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setActivitySourceFilter('all')}
                    className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                      activitySourceFilter === 'all'
                        ? 'bg-neutral-800 text-white'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    All Activities ({unifiedActivities.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivitySourceFilter('planner')}
                    className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                      activitySourceFilter === 'planner'
                        ? 'bg-sky-600/30 text-sky-300 border border-sky-500/30'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    Daily Planner ({liveBlocks.filter((b) => b.status !== 'cancelled').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivitySourceFilter('tasks')}
                    className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                      activitySourceFilter === 'tasks'
                        ? 'bg-indigo-600/30 text-indigo-300 border border-indigo-500/30'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    Tasks ({liveTasks.filter((t) => t.status !== 'cancelled').length})
                  </button>
                </div>

                <label className="flex items-center gap-1.5 text-xs text-neutral-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showSelectedOnly}
                    onChange={(e) => setShowSelectedOnly(e.target.checked)}
                    className="rounded border-neutral-700 text-indigo-600 focus:ring-0 cursor-pointer"
                  />
                  <span>Selected Only ({linkedScheduleBlockIds.length + linkedTaskIds.length})</span>
                </label>
              </div>

              {/* Search and Dropdown Filter Row */}
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                <div className="relative sm:col-span-2">
                  <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={activitySearchQuery}
                    onChange={(e) => setActivitySearchQuery(e.target.value)}
                    placeholder="Search activities by title..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-200 placeholder:text-neutral-500 text-xs outline-none focus:border-indigo-500"
                  />
                  {activitySearchQuery && (
                    <button
                      type="button"
                      onClick={() => setActivitySearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-300 text-xs"
                    >
                      ×
                    </button>
                  )}
                </div>

                <div>
                  <select
                    aria-label="Filter activities by date range"
                    value={activityDateFilter}
                    onChange={(e) => setActivityDateFilter(e.target.value as any)}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-300 text-xs outline-none focus:border-indigo-500"
                  >
                    <option value="all">All Dates</option>
                    <option value="goal_period">Goal Period ({startDate}–{targetDate})</option>
                    <option value="today">Today</option>
                    <option value="this_week">This Week (±7d)</option>
                    <option value="past_30">Past 30 Days</option>
                    <option value="future">Future</option>
                  </select>
                </div>

                <div>
                  <select
                    aria-label="Filter activities by category"
                    value={activityCategoryFilter}
                    onChange={(e) => setActivityCategoryFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-300 text-xs outline-none focus:border-indigo-500"
                  >
                    <option value="all">All Categories</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <select
                    aria-label="Filter activities by completion status"
                    value={activityStatusFilter}
                    onChange={(e) => setActivityStatusFilter(e.target.value as any)}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-300 text-xs outline-none focus:border-indigo-500"
                  >
                    <option value="all">All Statuses</option>
                    <option value="completed">Completed</option>
                    <option value="incomplete">Incomplete / Scheduled</option>
                  </select>
                </div>

                <div>
                  <select
                    aria-label="Filter activities by linked status"
                    value={activityLinkedFilter}
                    onChange={(e) => setActivityLinkedFilter(e.target.value as any)}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-300 text-xs outline-none focus:border-indigo-500"
                  >
                    <option value="all">All Link Status</option>
                    <option value="linked">Linked Only</option>
                    <option value="unlinked">Unlinked Only</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Scrollable Unified Activity List */}
            {filteredActivities.length === 0 ? (
              <div className="p-6 rounded-xl bg-neutral-950 border border-neutral-850 text-center space-y-1">
                <p className="text-xs text-neutral-400">
                  {unifiedActivities.length === 0
                    ? 'No Daily Planner activities or Tasks exist in WOLI OS.'
                    : 'No activities match the active filters or search.'}
                </p>
                <p className="text-[11px] text-neutral-500">
                  Use the "+ Add Planner Block" or "+ Add Task" buttons above to create and link an activity immediately.
                </p>
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto space-y-1.5 p-2 rounded-xl bg-neutral-950 border border-neutral-800">
                {filteredActivities.map((item) => {
                  const isChecked = item.isLinked;
                  const isPlanner = item.sourceType === 'planner';

                  return (
                    <label
                      key={`${item.sourceType}-${item.id}`}
                      className={`flex items-center justify-between p-2.5 rounded-xl cursor-pointer transition-colors text-xs ${
                        isChecked
                          ? 'bg-indigo-600/15 border border-indigo-500/35 text-indigo-100 shadow-xs'
                          : 'hover:bg-neutral-900 border border-transparent text-neutral-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {
                            if (isPlanner) {
                              toggleLinkedScheduleBlock(item.id);
                            } else {
                              toggleLinkedTask(item.id);
                            }
                          }}
                          className="rounded border-neutral-700 text-indigo-600 focus:ring-0 cursor-pointer shrink-0"
                        />

                        {/* Source type badge */}
                        <span
                          className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider shrink-0 ${
                            isPlanner
                              ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                              : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                          }`}
                        >
                          {isPlanner ? 'Planner' : 'Task'}
                        </span>

                        {isPlanner && doesBlockMatchGoalByName(item.title, previewGoalObject) && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold shrink-0">
                            Name Match
                          </span>
                        )}

                        <span className="font-medium truncate">{item.title}</span>

                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-800 text-neutral-400 shrink-0">
                          {item.category}
                        </span>

                        {item.isRecurring && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 font-semibold shrink-0">
                            Recurring
                          </span>
                        )}

                        {/* Working Time & Date Window Badges */}
                        {isPlanner && (
                          <>
                            <span
                              className={`text-[9px] px-1.5 py-0.5 rounded font-semibold shrink-0 ${
                                item.includeInWorkingTime
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                  : isChecked && progressMethod === 'automatic_time'
                                  ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                                  : 'bg-neutral-800 text-neutral-500 border border-neutral-700'
                              }`}
                              title={
                                item.includeInWorkingTime
                                  ? 'Counts toward Working Time (fuels goal)'
                                  : isChecked && progressMethod === 'automatic_time'
                                  ? 'Will automatically enable Working Time when you save this goal'
                                  : 'Currently excluded from Working Time (checking this block will enable Working Time on save)'
                              }
                            >
                              {item.includeInWorkingTime
                                ? '☑ Work Time'
                                : isChecked && progressMethod === 'automatic_time'
                                ? '☑ Enables Work Time'
                                : '☐ Excluded'}
                            </span>
                            {item.date &&
                              ((startDate && item.date < startDate) || (targetDate && item.date > targetDate)) && (
                                <span
                                  className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-semibold shrink-0"
                                  title={`Block date (${item.date}) is outside this goal's window (${startDate} to ${targetDate})`}
                                >
                                  Outside Dates
                                </span>
                              )}
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0 text-[11px] text-neutral-400 font-mono">
                        {item.date && <span>{item.date}</span>}
                        {item.timeRange && <span className="hidden sm:inline text-neutral-500">({item.timeRange})</span>}
                        <span className="text-neutral-500">{formatDuration(item.plannedDurationMinutes)} plan</span>
                        <span className={item.actualDurationMinutes > 0 ? 'text-emerald-400 font-semibold' : 'text-neutral-500'}>
                          {formatDuration(item.actualDurationMinutes)} actual
                        </span>

                        {item.isCompleted ? (
                          <span className="flex items-center gap-1 text-[10px] text-emerald-400 font-medium font-sans">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Done</span>
                          </span>
                        ) : (
                          <span className="text-[10px] text-neutral-500 font-sans">Pending</span>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* 6. Explicit Linked Habits */}
          <div className="space-y-2 pt-2 border-t border-neutral-800">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
                <Repeat className="w-3.5 h-3.5 text-indigo-400" />
                <span>Explicitly Linked Habits ({linkedHabitIds.length} selected)</span>
              </label>
            </div>

            {habits.length === 0 ? (
              <p className="text-xs text-neutral-500 italic p-3 rounded-xl bg-neutral-950 border border-neutral-850">
                No habits configured yet.
              </p>
            ) : (
              <div className="max-h-28 overflow-y-auto space-y-1.5 p-2 rounded-xl bg-neutral-950 border border-neutral-800">
                {habits.map((h) => {
                  const isChecked = linkedHabitIds.includes(h.id);
                  return (
                    <label
                      key={h.id}
                      className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition-colors text-xs ${
                        isChecked
                          ? 'bg-indigo-600/15 border border-indigo-500/30 text-indigo-200'
                          : 'hover:bg-neutral-900 border border-transparent text-neutral-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleLinkedHabit(h.id)}
                          className="rounded border-neutral-700 text-indigo-600 focus:ring-0"
                        />
                        <span className="font-medium">{h.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-800 text-neutral-400">
                          {h.category}
                        </span>
                      </div>
                      <span className="text-[10px] text-neutral-400">
                        {h.frequency} • {h.targetQuantity} {h.unitOfMeasurement}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* 7. Optional Notes */}
          <div className="pt-2 border-t border-neutral-800">
            <label className="block text-xs font-semibold text-neutral-300 mb-1.5 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-indigo-400" />
              <span>Notes & Strategy (Optional)</span>
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Milestone checkpoints, study materials, or implementation notes..."
              className="w-full px-3.5 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-100 text-xs outline-none"
            />
          </div>

          {/* Modal Footer */}
          <div className="flex items-center justify-between gap-3 pt-4 border-t border-neutral-800">
            <span className="text-[11px] text-neutral-500 font-mono">
              {linkedScheduleBlockIds.length + linkedTaskIds.length} activities explicitly linked
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-750 text-neutral-300 text-xs font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-sm transition-colors flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{isEdit ? 'Save Goal Configuration' : 'Create Goal'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
