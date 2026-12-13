import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { recordComponentRender, setDiagTimerRunning } from '../diagnostics/phase0Instrumentation';
import {
  ActiveTimerState,
  Category,
  DailyReview,
  Goal,
  GoalMilestone,
  Habit,
  HabitOccurrence,
  HabitOccurrenceStatus,
  MonthlyReview,
  ScheduleBlock,
  Task,
  TimeSession,
  UserSettings,
  WeeklyReview,
  YearlyReview,
} from '../types';
import { db, DEFAULT_SETTINGS, initializeDatabase } from '../db';
import {
  carryOverBlocksOp,
  rescheduleBlockOp,
  rescheduleTaskOp,
  undoRescheduleOp,
  type CarryOverResult,
  type RescheduleBlockResult,
  type RescheduleTaskResult,
  type UndoRescheduleResult,
} from '../db/rescheduleOps';
import type { RescheduleReason } from '../design/reschedule';
import type { RescheduleUndoSnapshot } from '../design/uiHelpers';
import { formatDateIso, getTodayDateString } from '../utils/dateUtils';
import {
  buildGoalActivityLinks,
  calculateGoalProgress,
  doesBlockMatchGoalByName,
  getGoalEffectiveProgressMethod,
  getTimeSessionLocalDate,
  isGoalPlannerNameSyncEnabled,
  isProductiveCategoryDefault,
  prepareGoalCompletionPatch,
  prepareGoalReopenPatch,
  reconcileGoalActivityLinks,
} from '../utils/rules';
import { reconcileObject, reconcileRecordArray } from '../utils/stateEquality';

export type QuickAddType = 'task' | 'habit' | 'schedule' | 'goal' | 'time';

type RefreshTableKey =
  | 'tasks'
  | 'habits'
  | 'habitOccurrences'
  | 'scheduleBlocks'
  | 'timeSessions'
  | 'goals'
  | 'goalMilestones'
  | 'dailyReviews'
  | 'weeklyReviews'
  | 'monthlyReviews'
  | 'yearlyReviews'
  | 'categories'
  | 'settings';

const GOAL_LINKED_TABLES: readonly RefreshTableKey[] = [
  'tasks',
  'habitOccurrences',
  'scheduleBlocks',
  'timeSessions',
  'goals',
  'goalMilestones',
];

interface QuickAddActionsContextType {
  setQuickAddOpen: (open: boolean) => void;
  setQuickAddType: (type: QuickAddType) => void;
}

interface QuickAddStateContextType extends QuickAddActionsContextType {
  quickAddOpen: boolean;
  quickAddType: QuickAddType;
}

interface LifeOSActionsContextType {
  setSelectedDate: (date: string) => void;
  startTimer: (opts: { title: string; category: string; linkedTaskId?: string; linkedHabitId?: string; linkedGoalId?: string; linkedScheduleBlockId?: string }) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
  stopAndSaveTimer: (notes?: string) => Promise<void>;
  discardTimer: () => void;
  recordManualTime: (session: Omit<TimeSession, 'id' | 'createdAt'>) => Promise<void>;
  updateTimeSession: (id: string, updates: Partial<TimeSession>) => Promise<void>;
  deleteTimeSession: (id: string) => Promise<void>;
  addTask: (task: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateTask: (id: string, updates: Partial<Task>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  toggleTaskStatus: (id: string) => Promise<void>;
  resetTask: (id: string) => Promise<void>;
  addHabit: (habit: Omit<Habit, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateHabit: (id: string, updates: Partial<Habit>) => Promise<void>;
  deleteHabit: (id: string) => Promise<void>;
  recordHabitOccurrence: (habitId: string, date: string, status: HabitOccurrenceStatus, qty?: number, duration?: number, notes?: string) => Promise<void>;
  addScheduleBlock: (block: Omit<ScheduleBlock, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateScheduleBlock: (id: string, updates: Partial<ScheduleBlock>) => Promise<void>;
  deleteScheduleBlock: (id: string) => Promise<void>;
  resetScheduleBlock: (id: string) => Promise<void>;
  clearScheduleBlocksForDate: (date: string) => Promise<void>;
  resetScheduleBlocksForDate: (date: string) => Promise<void>;
  rescheduleTask: (id: string, toDate: string, reason?: RescheduleReason) => Promise<RescheduleTaskResult>;
  rescheduleBlock: (id: string, toDate: string, opts?: { toStartTime?: string; reason?: RescheduleReason }) => Promise<RescheduleBlockResult>;
  carryOverBlocks: (ids: string[], toDate: string, reason?: RescheduleReason) => Promise<CarryOverResult>;
  undoReschedule: (snapshot: RescheduleUndoSnapshot) => Promise<UndoRescheduleResult>;
  addGoal: (goal: Omit<Goal, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateGoal: (id: string, updates: Partial<Goal>) => Promise<void>;
  deleteGoal: (id: string) => Promise<void>;
  completeGoal: (id: string, notes?: string) => Promise<void>;
  reopenGoal: (id: string) => Promise<void>;
  syncGoalsWithActivities: () => Promise<{ updatedGoalsCount: number }>;
  retryGoal: (originalGoalId: string, options: { newDeadline: string; newTargetValue?: number; newStartDate?: string; newTitle?: string; carryForwardTaskIds?: string[]; carryForwardBlockIds?: string[] }) => Promise<string>;
  archiveGoal: (id: string) => Promise<void>;
  addMilestone: (milestone: Omit<GoalMilestone, 'id' | 'createdAt'>) => Promise<string>;
  toggleMilestone: (id: string) => Promise<void>;
  deleteMilestone: (id: string) => Promise<void>;
  saveDailyReview: (review: Omit<DailyReview, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  saveWeeklyReview: (review: Omit<WeeklyReview, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  saveMonthlyReview: (review: Omit<MonthlyReview, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  saveYearlyReview: (review: Omit<YearlyReview, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateSettings: (updates: Partial<UserSettings>) => Promise<void>;
  addCategory: (name: string, color: string, icon?: string) => Promise<void>;
  refreshAll: () => Promise<void>;
  toggleTheme: () => Promise<void>;
  setTheme: (theme: 'light' | 'dark' | 'system') => Promise<void>;
  setQuickAddOpen: (open: boolean) => void;
  setQuickAddType: (type: QuickAddType) => void;
  setSearchQuery: (query: string) => void;
  dismissGoalCompletionAlert: () => void;
}

interface LifeOSContextType extends LifeOSActionsContextType {
  tasks: Task[];
  habits: Habit[];
  occurrences: HabitOccurrence[];
  scheduleBlocks: ScheduleBlock[];
  timeSessions: TimeSession[];
  goals: Goal[];
  milestones: GoalMilestone[];
  dailyReviews: DailyReview[];
  weeklyReviews: WeeklyReview[];
  monthlyReviews: MonthlyReview[];
  yearlyReviews: YearlyReview[];
  categories: Category[];
  settings: UserSettings;
  loading: boolean;
  selectedDate: string;
  setSelectedDate: (date: string) => void;

  // Active Timer
  activeTimer: ActiveTimerState | null;
  startTimer: (opts: { title: string; category: string; linkedTaskId?: string; linkedHabitId?: string; linkedGoalId?: string; linkedScheduleBlockId?: string }) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
  stopAndSaveTimer: (notes?: string) => Promise<void>;
  discardTimer: () => void;
  recordManualTime: (session: Omit<TimeSession, 'id' | 'createdAt'>) => Promise<void>;
  updateTimeSession: (id: string, updates: Partial<TimeSession>) => Promise<void>;
  deleteTimeSession: (id: string) => Promise<void>;

  // Task Mutations
  addTask: (task: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateTask: (id: string, updates: Partial<Task>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  toggleTaskStatus: (id: string) => Promise<void>;
  resetTask: (id: string) => Promise<void>;

  // Habit Mutations
  addHabit: (habit: Omit<Habit, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateHabit: (id: string, updates: Partial<Habit>) => Promise<void>;
  deleteHabit: (id: string) => Promise<void>;
  recordHabitOccurrence: (habitId: string, date: string, status: HabitOccurrenceStatus, qty?: number, duration?: number, notes?: string) => Promise<void>;

  // Schedule Mutations
  addScheduleBlock: (block: Omit<ScheduleBlock, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateScheduleBlock: (id: string, updates: Partial<ScheduleBlock>) => Promise<void>;
  deleteScheduleBlock: (id: string) => Promise<void>;
  resetScheduleBlock: (id: string) => Promise<void>;
  clearScheduleBlocksForDate: (date: string) => Promise<void>;
  resetScheduleBlocksForDate: (date: string) => Promise<void>;
  rescheduleTask: (id: string, toDate: string, reason?: RescheduleReason) => Promise<RescheduleTaskResult>;
  rescheduleBlock: (id: string, toDate: string, opts?: { toStartTime?: string; reason?: RescheduleReason }) => Promise<RescheduleBlockResult>;
  carryOverBlocks: (ids: string[], toDate: string, reason?: RescheduleReason) => Promise<CarryOverResult>;
  undoReschedule: (snapshot: RescheduleUndoSnapshot) => Promise<UndoRescheduleResult>;

  // Goal Mutations
  addGoal: (goal: Omit<Goal, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateGoal: (id: string, updates: Partial<Goal>) => Promise<void>;
  deleteGoal: (id: string) => Promise<void>;
  completeGoal: (id: string, notes?: string) => Promise<void>;
  reopenGoal: (id: string) => Promise<void>;
  syncGoalsWithActivities: () => Promise<{ updatedGoalsCount: number }>;
  retryGoal: (originalGoalId: string, options: { newDeadline: string; newTargetValue?: number; newStartDate?: string; newTitle?: string; carryForwardTaskIds?: string[]; carryForwardBlockIds?: string[] }) => Promise<string>;
  archiveGoal: (id: string) => Promise<void>;
  addMilestone: (milestone: Omit<GoalMilestone, 'id' | 'createdAt'>) => Promise<string>;
  toggleMilestone: (id: string) => Promise<void>;
  deleteMilestone: (id: string) => Promise<void>;

  // Reviews
  saveDailyReview: (review: Omit<DailyReview, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  saveWeeklyReview: (review: Omit<WeeklyReview, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  saveMonthlyReview: (review: Omit<MonthlyReview, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  saveYearlyReview: (review: Omit<YearlyReview, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;

  // Settings & Categories
  updateSettings: (updates: Partial<UserSettings>) => Promise<void>;
  addCategory: (name: string, color: string, icon?: string) => Promise<void>;
  refreshAll: () => Promise<void>;

  // Theme control
  toggleTheme: () => Promise<void>;
  setTheme: (theme: 'light' | 'dark' | 'system') => Promise<void>;

  // Quick Add Modal Global Control (open/type live in QuickAddStateContext to avoid app-wide re-renders)
  setQuickAddOpen: (open: boolean) => void;
  setQuickAddType: (type: QuickAddType) => void;

  // Global search query
  searchQuery: string;
  setSearchQuery: (query: string) => void;

  // Global goal completion notification
  recentGoalCompletionAlert: {
    goalId: string;
    goalTitle: string;
    completionType: 'automatic' | 'manual';
    currentValue: number;
    targetValue: number;
    unit: string;
    completedAt: string;
  } | null;
  dismissGoalCompletionAlert: () => void;
}

const LifeOSContext = createContext<LifeOSContextType | null>(null);
const LifeOSActionsContext = createContext<LifeOSActionsContextType | null>(null);
const QuickAddActionsContext = createContext<QuickAddActionsContextType | null>(null);
const QuickAddStateContext = createContext<QuickAddStateContextType | null>(null);
const TimerTickContext = createContext<number>(0);

const QuickAddProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddType, setQuickAddType] = useState<QuickAddType>('task');

  const actionsValue = useMemo<QuickAddActionsContextType>(
    () => ({ setQuickAddOpen, setQuickAddType }),
    []
  );
  const stateValue = useMemo<QuickAddStateContextType>(
    () => ({ quickAddOpen, quickAddType, setQuickAddOpen, setQuickAddType }),
    [quickAddOpen, quickAddType]
  );

  return (
    <QuickAddActionsContext.Provider value={actionsValue}>
      <QuickAddStateContext.Provider value={stateValue}>
        {children}
      </QuickAddStateContext.Provider>
    </QuickAddActionsContext.Provider>
  );
};

const TimerTickProvider: React.FC<{ activeTimer: ActiveTimerState | null; children: React.ReactNode }> = ({
  activeTimer,
  children,
}) => {
  const [timerElapsedSeconds, setTimerElapsedSeconds] = useState(0);

  useEffect(() => {
    if (!activeTimer || !activeTimer.isRunning || activeTimer.isPaused) {
      if (activeTimer && activeTimer.isPaused) {
        setTimerElapsedSeconds(Math.floor(activeTimer.elapsedBeforePause / 1000));
      } else if (!activeTimer) {
        setTimerElapsedSeconds(0);
      }
      return;
    }

    const updateTime = () => {
      const now = Date.now();
      const totalMs = activeTimer.elapsedBeforePause + (now - activeTimer.startTime);
      setTimerElapsedSeconds(Math.floor(totalMs / 1000));
    };

    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, [activeTimer]);

  useEffect(() => {
    setDiagTimerRunning(Boolean(activeTimer && activeTimer.isRunning && !activeTimer.isPaused));
    return () => setDiagTimerRunning(false);
  }, [activeTimer]);

  return <TimerTickContext.Provider value={timerElapsedSeconds}>{children}</TimerTickContext.Provider>;
};

const LifeOSProviderInner: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  recordComponentRender('LifeOSProvider:fn', 'update', 0);
  const quickAddActions = useContext(QuickAddActionsContext);
  const setQuickAddOpen = quickAddActions!.setQuickAddOpen;
  const setQuickAddType = quickAddActions!.setQuickAddType;

  const [tasks, setTasks] = useState<Task[]>([]);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [occurrences, setOccurrences] = useState<HabitOccurrence[]>([]);
  const [scheduleBlocks, setScheduleBlocks] = useState<ScheduleBlock[]>([]);
  const [timeSessions, setTimeSessions] = useState<TimeSession[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [milestones, setMilestones] = useState<GoalMilestone[]>([]);
  const [dailyReviews, setDailyReviews] = useState<DailyReview[]>([]);
  const [weeklyReviews, setWeeklyReviews] = useState<WeeklyReview[]>([]);
  const [monthlyReviews, setMonthlyReviews] = useState<MonthlyReview[]>([]);
  const [yearlyReviews, setYearlyReviews] = useState<YearlyReview[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);

  const [selectedDate, setSelectedDate] = useState<string>(getTodayDateString());
  const [searchQuery, setSearchQuery] = useState('');

  // Active Timer state
  const [activeTimer, setActiveTimer] = useState<ActiveTimerState | null>(null);

  // Global Goal Completion Notification state
  const [recentGoalCompletionAlert, setRecentGoalCompletionAlert] =
    useState<LifeOSContextType['recentGoalCompletionAlert']>(null);
  const dismissGoalCompletionAlert = useCallback(() => {
    setRecentGoalCompletionAlert(null);
  }, []);

  // Sync guards for Dexie reactive hooks, coalesced selective refreshes & auto-completion persistence
  const internalMutationDepthRef = useRef(0);
  const isReconcilingRef = useRef(false);
  const externalRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingExternalTablesRef = useRef<Set<RefreshTableKey>>(new Set());
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshQueuedRef = useRef(false);
  const pendingAllTablesRef = useRef(false);
  const pendingTablesRef = useRef<Set<RefreshTableKey>>(new Set());

  const runInternalMutation = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    internalMutationDepthRef.current += 1;
    try {
      return await fn();
    } finally {
      internalMutationDepthRef.current = Math.max(0, internalMutationDepthRef.current - 1);
    }
  }, []);

  // Load database state: coalesces overlapping calls into 1 in-flight + at most 1 trailing run,
  // reads only affected tables when scoped, and preserves array/object identity when unchanged.
  const refreshTables = useCallback(async (tables?: readonly RefreshTableKey[]) => {
    if (!tables || tables.length === 0) {
      pendingAllTablesRef.current = true;
      pendingTablesRef.current.clear();
    } else if (!pendingAllTablesRef.current) {
      for (const tbl of tables) {
        pendingTablesRef.current.add(tbl);
      }
    }

    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      await refreshInFlightRef.current;
      return;
    }

    const executeRefresh = async (scope: Set<RefreshTableKey> | 'all') => {
      try {
        const readAll = scope === 'all';
        const needsGoalReconcile =
          readAll || GOAL_LINKED_TABLES.some((tbl) => scope.has(tbl));
        const shouldRead = (tbl: RefreshTableKey) =>
          readAll || scope.has(tbl) || (needsGoalReconcile && GOAL_LINKED_TABLES.includes(tbl));

        const [
          t,
          h,
          occ,
          sched,
          sessions,
          g,
          m,
          dRev,
          wRev,
          mRev,
          yRev,
          cats,
          sets,
        ] = await Promise.all([
          shouldRead('tasks') ? db.tasks.toArray() : Promise.resolve(null),
          shouldRead('habits') ? db.habits.toArray() : Promise.resolve(null),
          shouldRead('habitOccurrences') ? db.habitOccurrences.toArray() : Promise.resolve(null),
          shouldRead('scheduleBlocks') ? db.scheduleBlocks.toArray() : Promise.resolve(null),
          shouldRead('timeSessions') ? db.timeSessions.toArray() : Promise.resolve(null),
          shouldRead('goals') ? db.goals.toArray() : Promise.resolve(null),
          shouldRead('goalMilestones') ? db.goalMilestones.toArray() : Promise.resolve(null),
          shouldRead('dailyReviews') ? db.dailyReviews.toArray() : Promise.resolve(null),
          shouldRead('weeklyReviews') ? db.weeklyReviews.toArray() : Promise.resolve(null),
          shouldRead('monthlyReviews') ? db.monthlyReviews.toArray() : Promise.resolve(null),
          shouldRead('yearlyReviews') ? db.yearlyReviews.toArray() : Promise.resolve(null),
          shouldRead('categories') ? db.categories.toArray() : Promise.resolve(null),
          shouldRead('settings') ? db.settings.toArray() : Promise.resolve(null),
        ]);

        // Persist automatic goal completions & automatic reversions idempotently
        // (never turns failed/paused/archived goals into completed, never reverts manual completions)
        let goalsSnapshot = g;
        let newlyAutoCompletedAlert: LifeOSContextType['recentGoalCompletionAlert'] = null;
        const autoRevertedIds = new Set<string>();

        if (
          needsGoalReconcile &&
          !isReconcilingRef.current &&
          g &&
          g.length > 0 &&
          t &&
          occ &&
          sched &&
          sessions &&
          m
        ) {
          isReconcilingRef.current = true;
          try {
            const todayStr = getTodayDateString();
            const nowIso = new Date().toISOString();
            const updatedGoals = [...g];
            let changed = false;

            for (let i = 0; i < updatedGoals.length; i++) {
              const goal = updatedGoals[i];
              if (goal.isArchived || goal.status === 'archived') {
                continue;
              }

              // If automatically completed earlier, verify it still meets target; revert cleanly if reopened/edited downward
              if (goal.status === 'completed') {
                const isManual = goal.completedByAction === true || goal.completionType === 'manual';
                if (isManual) continue;

                const prog = calculateGoalProgress(goal, sessions, t, occ, m, sched, todayStr);
                if (!prog.targetAchieved) {
                  const revertPatch: Partial<Goal> = {
                    ...prepareGoalReopenPatch(goal, todayStr, nowIso),
                    lastSyncedAt: nowIso,
                  };
                  await runInternalMutation(() => db.goals.update(goal.id, revertPatch));
                  updatedGoals[i] = { ...goal, ...revertPatch };
                  autoRevertedIds.add(goal.id);
                  changed = true;
                }
                continue;
              }

              if (goal.status === 'failed' || goal.status === 'paused') {
                continue;
              }

              const prog = calculateGoalProgress(goal, sessions, t, occ, m, sched, todayStr);
              if (prog.targetAchieved && prog.status === 'completed') {
                const patch: Partial<Goal> = {
                  ...prepareGoalCompletionPatch(goal, prog, 'automatic', nowIso),
                  currentValue: prog.currentValue,
                  lastSyncedAt: nowIso,
                };
                await runInternalMutation(() => db.goals.update(goal.id, patch));
                updatedGoals[i] = { ...goal, ...patch };
                newlyAutoCompletedAlert = {
                  goalId: goal.id,
                  goalTitle: goal.title,
                  completionType: 'automatic',
                  currentValue: prog.currentValue,
                  targetValue: prog.targetValue,
                  unit: goal.unit,
                  completedAt: nowIso,
                };
                changed = true;
              } else if (
                goal.progressMethod !== 'manual' &&
                Math.abs((goal.currentValue ?? 0) - prog.currentValue) > 0.001
              ) {
                const syncPatch: Partial<Goal> = {
                  currentValue: prog.currentValue,
                  lastSyncedAt: nowIso,
                };
                await runInternalMutation(() => db.goals.update(goal.id, syncPatch));
                updatedGoals[i] = { ...goal, ...syncPatch };
                changed = true;
              }
            }

            if (changed) {
              goalsSnapshot = updatedGoals;
            }
          } finally {
            isReconcilingRef.current = false;
          }
        }

        if (newlyAutoCompletedAlert) {
          setRecentGoalCompletionAlert(newlyAutoCompletedAlert);
        } else if (autoRevertedIds.size > 0) {
          setRecentGoalCompletionAlert((prev) =>
            prev && autoRevertedIds.has(prev.goalId) ? null : prev
          );
        }

        // Preserve array/object identity for every table whose rows are unchanged
        if (t !== null) setTasks((prev) => reconcileRecordArray(prev, t));
        if (h !== null) setHabits((prev) => reconcileRecordArray(prev, h));
        if (occ !== null) setOccurrences((prev) => reconcileRecordArray(prev, occ));
        if (sched !== null) setScheduleBlocks((prev) => reconcileRecordArray(prev, sched));
        if (sessions !== null) setTimeSessions((prev) => reconcileRecordArray(prev, sessions));
        if (goalsSnapshot !== null) setGoals((prev) => reconcileRecordArray(prev, goalsSnapshot!));
        if (m !== null) setMilestones((prev) => reconcileRecordArray(prev, m));
        if (dRev !== null) setDailyReviews((prev) => reconcileRecordArray(prev, dRev));
        if (wRev !== null) setWeeklyReviews((prev) => reconcileRecordArray(prev, wRev));
        if (mRev !== null) setMonthlyReviews((prev) => reconcileRecordArray(prev, mRev));
        if (yRev !== null) setYearlyReviews((prev) => reconcileRecordArray(prev, yRev));
        if (cats !== null) setCategories((prev) => reconcileRecordArray(prev, cats));

        if (sets !== null) {
          const userSet = sets[0] || DEFAULT_SETTINGS;
          setSettings((prev) => reconcileObject(prev, userSet));
          if (userSet.activeTimerState) {
            const nextTimer = userSet.activeTimerState;
            setActiveTimer((prev) => reconcileObject(prev, nextTimer));
          }
        }
      } catch (err) {
        console.error('Failed to load database records:', err);
      } finally {
        setLoading(false);
      }
    };

    const runLoop = async () => {
      do {
        refreshQueuedRef.current = false;
        const scope: Set<RefreshTableKey> | 'all' = pendingAllTablesRef.current
          ? 'all'
          : new Set(pendingTablesRef.current);
        pendingAllTablesRef.current = false;
        pendingTablesRef.current.clear();
        await executeRefresh(scope);
      } while (refreshQueuedRef.current || pendingAllTablesRef.current || pendingTablesRef.current.size > 0);
    };

    const promise = runLoop().finally(() => {
      refreshInFlightRef.current = null;
    });
    refreshInFlightRef.current = promise;
    await promise;
  }, [runInternalMutation]);

  const refreshAll = useCallback(() => refreshTables(), [refreshTables]);

  // Initialize DB on boot & subscribe to external IndexedDB mutations without polling
  useEffect(() => {
    let mounted = true;
    initializeDatabase().then(() => {
      if (mounted) refreshTables();
    });

    const scheduleExternalRefresh = (tableKey: RefreshTableKey) => {
      if (internalMutationDepthRef.current > 0 || isReconcilingRef.current) return;
      pendingExternalTablesRef.current.add(tableKey);
      if (externalRefreshTimerRef.current) {
        clearTimeout(externalRefreshTimerRef.current);
      }
      externalRefreshTimerRef.current = setTimeout(() => {
        const touched = Array.from(pendingExternalTablesRef.current);
        pendingExternalTablesRef.current.clear();
        if (mounted && touched.length > 0) {
          refreshTables(touched);
        }
      }, 80);
    };

    const watchedTables: Array<{
      key: RefreshTableKey;
      table:
        | typeof db.scheduleBlocks
        | typeof db.tasks
        | typeof db.timeSessions
        | typeof db.goals
        | typeof db.habitOccurrences
        | typeof db.goalMilestones;
    }> = [
      { key: 'scheduleBlocks', table: db.scheduleBlocks },
      { key: 'tasks', table: db.tasks },
      { key: 'timeSessions', table: db.timeSessions },
      { key: 'goals', table: db.goals },
      { key: 'habitOccurrences', table: db.habitOccurrences },
      { key: 'goalMilestones', table: db.goalMilestones },
    ];

    const subscriptions = watchedTables.map(({ key, table }) => {
      const handler = () => scheduleExternalRefresh(key);
      table.hook('creating', handler);
      table.hook('updating', handler);
      table.hook('deleting', handler);
      return { table, handler };
    });

    return () => {
      mounted = false;
      if (externalRefreshTimerRef.current) {
        clearTimeout(externalRefreshTimerRef.current);
      }
      subscriptions.forEach(({ table, handler }) => {
        table.hook('creating').unsubscribe(handler);
        table.hook('updating').unsubscribe(handler);
        table.hook('deleting').unsubscribe(handler);
      });
    };
  }, [refreshTables]);

  // Timer ticking is isolated inside TimerTickProvider so LifeOSProvider never re-renders every second.

  // Persist timer state to DB so refreshing keeps active session
  const saveTimerToSettings = useCallback(async (timer: ActiveTimerState | null) => {
    setActiveTimer(timer);
    try {
      const current = (await db.settings.get('current_user_settings')) || DEFAULT_SETTINGS;
      await db.settings.put({
        ...current,
        activeTimerState: timer || undefined,
      });
    } catch (e) {
      console.error('Failed to persist timer state', e);
    }
  }, []);

  const startTimer = useCallback((opts: { title: string; category: string; linkedTaskId?: string; linkedHabitId?: string; linkedGoalId?: string; linkedScheduleBlockId?: string }) => {
    const newTimer: ActiveTimerState = {
      isRunning: true,
      isPaused: false,
      startTime: Date.now(),
      elapsedBeforePause: 0,
      title: opts.title || 'Focus Session',
      category: opts.category || 'Work',
      linkedTaskId: opts.linkedTaskId,
      linkedHabitId: opts.linkedHabitId,
      linkedGoalId: opts.linkedGoalId,
      linkedScheduleBlockId: opts.linkedScheduleBlockId,
    };
    saveTimerToSettings(newTimer);
  }, [saveTimerToSettings]);

  const pauseTimer = useCallback(() => {
    if (!activeTimer || !activeTimer.isRunning || activeTimer.isPaused) return;
    const now = Date.now();
    const totalElapsed = activeTimer.elapsedBeforePause + (now - activeTimer.startTime);
    const updated: ActiveTimerState = {
      ...activeTimer,
      isPaused: true,
      elapsedBeforePause: totalElapsed,
      pausedAt: now,
    };
    saveTimerToSettings(updated);
  }, [activeTimer, saveTimerToSettings]);

  const resumeTimer = useCallback(() => {
    if (!activeTimer || !activeTimer.isPaused) return;
    const updated: ActiveTimerState = {
      ...activeTimer,
      isPaused: false,
      startTime: Date.now(),
    };
    saveTimerToSettings(updated);
  }, [activeTimer, saveTimerToSettings]);

  const stopAndSaveTimer = useCallback(async (notes?: string) => {
    if (!activeTimer) return;
    const now = Date.now();
    const totalMs = activeTimer.isPaused
      ? activeTimer.elapsedBeforePause
      : activeTimer.elapsedBeforePause + (now - activeTimer.startTime);
    const durationMinutes = Math.max(1, Math.round(totalMs / 60000));

    const newSession: TimeSession = {
      id: `session-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      title: activeTimer.title,
      startTime: new Date(now - totalMs).toISOString(),
      endTime: new Date(now).toISOString(),
      durationMinutes,
      category: activeTimer.category,
      linkedTaskId: activeTimer.linkedTaskId,
      linkedHabitId: activeTimer.linkedHabitId,
      linkedGoalId: activeTimer.linkedGoalId,
      linkedScheduleBlockId: activeTimer.linkedScheduleBlockId,
      isManual: false,
      notes: notes || '',
      createdAt: new Date().toISOString(),
    };

    await runInternalMutation(async () => {
      await db.timeSessions.put(newSession);

      // If linked to a Daily Planner schedule block, sync actualDuration from linked sessions
      if (activeTimer.linkedScheduleBlockId) {
        const linkedBlock = await db.scheduleBlocks.get(activeTimer.linkedScheduleBlockId);
        if (linkedBlock) {
          const allBlockSessions = await db.timeSessions
            .filter((s) => s.linkedScheduleBlockId === linkedBlock.id)
            .toArray();
          const totalSessionMins = allBlockSessions.reduce((sum, s) => sum + s.durationMinutes, 0);
          await db.scheduleBlocks.update(linkedBlock.id, {
            actualDuration: Math.max(linkedBlock.actualDuration || 0, totalSessionMins),
            updatedAt: new Date().toISOString(),
          });
        }
      }

      // If linked to a task, recalculate task's authoritative actualDuration
      if (activeTimer.linkedTaskId) {
        await recalculateTaskActualDuration(activeTimer.linkedTaskId);
      }

      // If linked to a habit, update or create the session day's habit occurrence duration and promote to completed when target is reached
      if (activeTimer.linkedHabitId) {
        const sessionDate = getTimeSessionLocalDate(newSession.startTime) || getTodayDateString();
        await syncHabitOccurrenceFromDuration(activeTimer.linkedHabitId, sessionDate, durationMinutes);
      }
    });

    await saveTimerToSettings(null);
    await refreshAll();
  }, [activeTimer, refreshAll, runInternalMutation, saveTimerToSettings]);

  const discardTimer = useCallback(() => {
    saveTimerToSettings(null);
  }, [saveTimerToSettings]);

  const recalculateTaskActualDuration = async (taskId: string) => {
    const sessions = await db.timeSessions.where('linkedTaskId').equals(taskId).toArray();
    const totalSessionMins = sessions.reduce((sum, s) => sum + s.durationMinutes, 0);
    const blocks = await db.scheduleBlocks.where('linkedTaskId').equals(taskId).toArray();
    const blockMins = blocks
      .filter((b) => b.status === 'completed' && (b.actualDuration || 0) > 0)
      .reduce((sum, b) => sum + (b.actualDuration || 0), 0);
    const total = Math.max(totalSessionMins, blockMins);
    await db.tasks.update(taskId, {
      actualDuration: total,
      updatedAt: new Date().toISOString(),
    });
  };

  const recalculateScheduleBlockActualDuration = async (blockId: string) => {
    const block = await db.scheduleBlocks.get(blockId);
    if (!block) return;
    const allSessions = await db.timeSessions.toArray();
    const linkedSessions = allSessions.filter((s) => s.linkedScheduleBlockId === blockId);
    const totalSessionMins = linkedSessions.reduce((sum, s) => sum + s.durationMinutes, 0);
    const nextActual =
      totalSessionMins > 0
        ? totalSessionMins
        : block.status === 'completed'
        ? block.plannedDuration
        : 0;
    await db.scheduleBlocks.update(blockId, {
      actualDuration: nextActual,
      updatedAt: new Date().toISOString(),
    });
  };

  const syncHabitOccurrenceFromDuration = async (
    habitId: string,
    dateStr: string,
    deltaMinutes: number
  ) => {
    if (deltaMinutes <= 0) return;
    const nowIso = new Date().toISOString();
    const habit = await db.habits.get(habitId);
    const existingOcc = await db.habitOccurrences
      .where({ habitId, date: dateStr })
      .first();
    const nextDuration = (existingOcc?.completedDuration || 0) + deltaMinutes;
    const target = habit?.targetQuantity || 1;
    const reachesTarget =
      habit?.targetType === 'binary' ||
      (habit?.targetType === 'duration' && nextDuration >= target) ||
      existingOcc?.status === 'completed';
    const nextStatus: HabitOccurrenceStatus = reachesTarget ? 'completed' : 'partial';

    if (existingOcc) {
      await db.habitOccurrences.update(existingOcc.id, {
        status: nextStatus,
        completedDuration: nextDuration,
        completedAt: reachesTarget ? existingOcc.completedAt || nowIso : undefined,
        updatedAt: nowIso,
      });
    } else {
      await db.habitOccurrences.put({
        id: `occ-${habitId}-${dateStr}`,
        habitId,
        date: dateStr,
        status: nextStatus,
        completedQuantity: habit?.targetType === 'binary' ? 1 : 0,
        completedDuration: nextDuration,
        completedAt: reachesTarget ? nowIso : undefined,
        updatedAt: nowIso,
      });
    }
  };

  const recordManualTime = useCallback(async (session: Omit<TimeSession, 'id' | 'createdAt'>) => {
    const newSession: TimeSession = {
      ...session,
      id: `session-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    await runInternalMutation(async () => {
      await db.timeSessions.put(newSession);

      // Update task duration if linked
      if (newSession.linkedTaskId) {
        await recalculateTaskActualDuration(newSession.linkedTaskId);
      }
      // Update schedule block duration if linked
      if (newSession.linkedScheduleBlockId) {
        await recalculateScheduleBlockActualDuration(newSession.linkedScheduleBlockId);
      }
      // Update habit occurrence if linked
      if (newSession.linkedHabitId) {
        const sessionDate = getTimeSessionLocalDate(newSession.startTime) || getTodayDateString();
        await syncHabitOccurrenceFromDuration(
          newSession.linkedHabitId,
          sessionDate,
          newSession.durationMinutes
        );
      }
    });

    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const updateTimeSession = useCallback(async (id: string, updates: Partial<TimeSession>) => {
    const current = await db.timeSessions.get(id);
    if (!current) return;
    await runInternalMutation(async () => {
      await db.timeSessions.update(id, updates);

      const affectedTaskIds = new Set<string>();
      if (current.linkedTaskId) affectedTaskIds.add(current.linkedTaskId);
      if (updates.linkedTaskId) affectedTaskIds.add(updates.linkedTaskId);

      for (const taskId of affectedTaskIds) {
        await recalculateTaskActualDuration(taskId);
      }

      const affectedBlockIds = new Set<string>();
      if (current.linkedScheduleBlockId) affectedBlockIds.add(current.linkedScheduleBlockId);
      if (updates.linkedScheduleBlockId) affectedBlockIds.add(updates.linkedScheduleBlockId);

      for (const blockId of affectedBlockIds) {
        await recalculateScheduleBlockActualDuration(blockId);
      }
    });

    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const deleteTimeSession = useCallback(async (id: string) => {
    const current = await db.timeSessions.get(id);
    if (!current) return;
    await runInternalMutation(async () => {
      await db.timeSessions.delete(id);

      if (current.linkedTaskId) {
        await recalculateTaskActualDuration(current.linkedTaskId);
      }
      if (current.linkedScheduleBlockId) {
        await recalculateScheduleBlockActualDuration(current.linkedScheduleBlockId);
      }
    });

    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  // Task Mutations
  const addTask = useCallback(async (taskData: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const id = `task-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    const newTask: Task = {
      ...taskData,
      id,
      createdAt: now,
      updatedAt: now,
    };
    await runInternalMutation(async () => {
      await db.tasks.put(newTask);
      if (newTask.linkedGoalId) {
        const goal = await db.goals.get(newTask.linkedGoalId);
        if (goal) {
          const currentTaskIds = Array.isArray(goal.linkedTaskIds) ? goal.linkedTaskIds : [];
          if (!currentTaskIds.includes(id)) {
            const nextTaskIds = [...currentTaskIds, id];
            await db.goals.update(goal.id, {
              linkedTaskIds: nextTaskIds,
              linkedActivityLinks: buildGoalActivityLinks(
                goal.id,
                goal.linkedScheduleBlockIds || [],
                nextTaskIds,
                goal.linkedActivityLinks,
                now
              ),
              updatedAt: now,
            });
          }
        }
      }
    });
    await refreshAll();
    return id;
  }, [refreshAll, runInternalMutation]);

  const updateTask = useCallback(async (id: string, updates: Partial<Task>) => {
    const current = await db.tasks.get(id);
    if (!current) return;
    const now = new Date().toISOString();
    const finalUpdates = { ...updates, updatedAt: now };

    if (updates.status === 'completed' && current.status !== 'completed') {
      finalUpdates.completedAt = now;
    } else if (updates.status && updates.status !== 'completed') {
      finalUpdates.completedAt = undefined;
    }

    // Optimistic UI update so task checkboxes respond instantaneously
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...finalUpdates } : t)));

    await runInternalMutation(async () => {
      await db.tasks.update(id, finalUpdates);

      // Bidirectional sync with Goal.linkedTaskIds if linkedGoalId changed
      if (updates.linkedGoalId !== undefined && updates.linkedGoalId !== current.linkedGoalId) {
        if (current.linkedGoalId) {
          const oldGoal = await db.goals.get(current.linkedGoalId);
          if (oldGoal && Array.isArray(oldGoal.linkedTaskIds)) {
            const nextTaskIds = oldGoal.linkedTaskIds.filter((tid) => tid !== id);
            await db.goals.update(oldGoal.id, {
              linkedTaskIds: nextTaskIds,
              linkedActivityLinks: buildGoalActivityLinks(
                oldGoal.id,
                oldGoal.linkedScheduleBlockIds || [],
                nextTaskIds,
                oldGoal.linkedActivityLinks,
                now
              ),
              updatedAt: now,
            });
          }
        }
        if (updates.linkedGoalId) {
          const newGoal = await db.goals.get(updates.linkedGoalId);
          if (newGoal) {
            const currentTaskIds = Array.isArray(newGoal.linkedTaskIds) ? newGoal.linkedTaskIds : [];
            if (!currentTaskIds.includes(id)) {
              const nextTaskIds = [...currentTaskIds, id];
              await db.goals.update(newGoal.id, {
                linkedTaskIds: nextTaskIds,
                linkedActivityLinks: buildGoalActivityLinks(
                  newGoal.id,
                  newGoal.linkedScheduleBlockIds || [],
                  nextTaskIds,
                  newGoal.linkedActivityLinks,
                  now
                ),
                updatedAt: now,
              });
            }
          }
        }
      }

      // If linked to schedule blocks, update all linked blocks' statuses
      if (updates.status) {
        const linkedBlocks = await db.scheduleBlocks.where('linkedTaskId').equals(id).toArray();
        const blockStatus =
          updates.status === 'completed'
            ? 'completed'
            : updates.status === 'in_progress'
            ? 'in_progress'
            : updates.status === 'cancelled'
            ? 'cancelled'
            : updates.status === 'skipped'
            ? 'skipped'
            : 'scheduled';
        for (const linkedBlock of linkedBlocks) {
          await db.scheduleBlocks.update(linkedBlock.id, { status: blockStatus, updatedAt: now });
        }
      }
    });

    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const deleteTask = useCallback(async (id: string) => {
    const now = new Date().toISOString();
    await runInternalMutation(async () => {
      const linkedBlocks = await db.scheduleBlocks.where('linkedTaskId').equals(id).toArray();
      for (const linkedBlock of linkedBlocks) {
        await db.scheduleBlocks.update(linkedBlock.id, {
          linkedTaskId: undefined,
          updatedAt: now,
        });
      }

      // Clean dangling references from goals cleanly
      const allGoals = await db.goals.toArray();
      for (const g of allGoals) {
        const hasTaskLink = Array.isArray(g.linkedTaskIds) && g.linkedTaskIds.includes(id);
        const hasActivityLink = Array.isArray(g.linkedActivityLinks) && g.linkedActivityLinks.some((l) => l.sourceType === 'task' && l.activityId === id);
        if (hasTaskLink || hasActivityLink) {
          const nextTaskIds = (g.linkedTaskIds || []).filter((tid) => tid !== id);
          await db.goals.update(g.id, {
            linkedTaskIds: nextTaskIds,
            linkedActivityLinks: buildGoalActivityLinks(
              g.id,
              g.linkedScheduleBlockIds || [],
              nextTaskIds,
              g.linkedActivityLinks,
              now
            ),
            updatedAt: now,
          });
        }
      }

      await db.tasks.delete(id);
    });
    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const toggleTaskStatus = useCallback(async (id: string) => {
    const task = await db.tasks.get(id);
    if (!task) return;
    const nextStatus = task.status === 'completed' ? 'not_started' : 'completed';
    await updateTask(id, { status: nextStatus });
  }, [updateTask]);

  const resetTask = useCallback(async (id: string) => {
    const now = new Date().toISOString();
    await runInternalMutation(async () => {
      await db.tasks.update(id, {
        status: 'not_started',
        actualDuration: 0,
        completedAt: undefined,
        updatedAt: now,
      });
      const linkedBlocks = await db.scheduleBlocks.where('linkedTaskId').equals(id).toArray();
      for (const linkedBlock of linkedBlocks) {
        await db.scheduleBlocks.update(linkedBlock.id, {
          status: 'scheduled',
          actualDuration: 0,
          notes: '',
          updatedAt: now,
        });
      }
    });
    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  // Habit Mutations
  const addHabit = useCallback(async (habitData: Omit<Habit, 'id' | 'createdAt' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const id = `habit-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    const newHabit: Habit = {
      ...habitData,
      id,
      createdAt: now,
      updatedAt: now,
    };
    await runInternalMutation(async () => {
      await db.habits.put(newHabit);
      if (newHabit.linkedGoalId) {
        const goal = await db.goals.get(newHabit.linkedGoalId);
        if (goal) {
          const currentHabitIds = Array.isArray(goal.linkedHabitIds) ? goal.linkedHabitIds : [];
          if (!currentHabitIds.includes(id)) {
            await db.goals.update(goal.id, {
              linkedHabitIds: [...currentHabitIds, id],
              updatedAt: now,
            });
          }
        }
      }
    });
    await refreshAll();
    return id;
  }, [refreshAll, runInternalMutation]);

  const updateHabit = useCallback(async (id: string, updates: Partial<Habit>) => {
    const existing = await db.habits.get(id);
    const now = new Date().toISOString();
    await runInternalMutation(async () => {
      await db.habits.update(id, { ...updates, updatedAt: now });
      if (updates.linkedGoalId !== undefined && updates.linkedGoalId !== existing?.linkedGoalId) {
        if (existing?.linkedGoalId) {
          const oldGoal = await db.goals.get(existing.linkedGoalId);
          if (oldGoal && Array.isArray(oldGoal.linkedHabitIds)) {
            await db.goals.update(oldGoal.id, {
              linkedHabitIds: oldGoal.linkedHabitIds.filter((hid) => hid !== id),
              updatedAt: now,
            });
          }
        }
        if (updates.linkedGoalId) {
          const newGoal = await db.goals.get(updates.linkedGoalId);
          if (newGoal) {
            const currentHabitIds = Array.isArray(newGoal.linkedHabitIds) ? newGoal.linkedHabitIds : [];
            if (!currentHabitIds.includes(id)) {
              await db.goals.update(newGoal.id, {
                linkedHabitIds: [...currentHabitIds, id],
                updatedAt: now,
              });
            }
          }
        }
      }
    });
    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const deleteHabit = useCallback(async (id: string) => {
    const now = new Date().toISOString();
    await runInternalMutation(async () => {
      const allGoals = await db.goals.toArray();
      for (const g of allGoals) {
        if (Array.isArray(g.linkedHabitIds) && g.linkedHabitIds.includes(id)) {
          await db.goals.update(g.id, {
            linkedHabitIds: g.linkedHabitIds.filter((hid) => hid !== id),
            updatedAt: now,
          });
        }
      }
      // Preserve occurrences for historical accuracy, or archive
      await db.habits.delete(id);
    });
    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const recordHabitOccurrence = useCallback(async (
    habitId: string,
    date: string,
    status: HabitOccurrenceStatus,
    qty?: number,
    duration?: number,
    notes?: string
  ) => {
    const now = new Date().toISOString();
    const shouldClear = status === 'missed' && (!notes || !notes.trim());

    // Optimistic UI update so habit taps feel instantaneous
    setOccurrences((prev) => {
      const idx = prev.findIndex((o) => o.habitId === habitId && o.date === date);
      if (idx >= 0) {
        if (shouldClear) {
          return prev.filter((_, i) => i !== idx);
        }
        return prev.map((o, i) =>
          i === idx
            ? {
                ...o,
                status,
                completedQuantity: qty !== undefined ? qty : o.completedQuantity,
                completedDuration: duration !== undefined ? duration : o.completedDuration,
                notes: notes !== undefined ? notes : o.notes,
                completedAt: status === 'completed' ? now : undefined,
                updatedAt: now,
              }
            : o
        );
      }
      if (shouldClear) {
        return prev;
      }
      return [
        ...prev,
        {
          id: `occ-${habitId}-${date}`,
          habitId,
          date,
          status,
          completedQuantity: qty || 0,
          completedDuration: duration || 0,
          notes: notes || '',
          completedAt: status === 'completed' ? now : undefined,
          updatedAt: now,
        },
      ];
    });

    await runInternalMutation(async () => {
      const existing = await db.habitOccurrences.where({ habitId, date }).first();

      if (existing) {
        if (shouldClear) {
          // Clear completed, partial, or skipped occurrence cleanly
          await db.habitOccurrences.delete(existing.id);
        } else {
          await db.habitOccurrences.update(existing.id, {
            status,
            completedQuantity: qty !== undefined ? qty : existing.completedQuantity,
            completedDuration: duration !== undefined ? duration : existing.completedDuration,
            notes: notes !== undefined ? notes : existing.notes,
            completedAt: status === 'completed' ? now : undefined,
            updatedAt: now,
          });
        }
      } else if (!shouldClear) {
        const id = `occ-${habitId}-${date}`;
        await db.habitOccurrences.put({
          id,
          habitId,
          date,
          status,
          completedQuantity: qty || 0,
          completedDuration: duration || 0,
          notes: notes || '',
          completedAt: status === 'completed' ? now : undefined,
          updatedAt: now,
        });
      }
    });

    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  // Schedule Mutations
  const addScheduleBlock = useCallback(async (blockData: Omit<ScheduleBlock, 'id' | 'createdAt' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const id = `block-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    let resolvedIncludeInWorkingTime = blockData.includeInWorkingTime;
    if (resolvedIncludeInWorkingTime === undefined) {
      resolvedIncludeInWorkingTime =
        Boolean(blockData.linkedGoalId || blockData.linkedTaskId) ||
        isProductiveCategoryDefault(blockData.category);
    }
    const newBlock: ScheduleBlock = {
      ...blockData,
      includeInWorkingTime: resolvedIncludeInWorkingTime,
      id,
      createdAt: now,
      updatedAt: now,
    };
    await runInternalMutation(async () => {
      await db.scheduleBlocks.put(newBlock);
      if (newBlock.linkedTaskId) {
        await db.tasks.update(newBlock.linkedTaskId, {
          scheduleBlockId: id,
          updatedAt: now,
        });
      }
      if (newBlock.linkedGoalId) {
        const goal = await db.goals.get(newBlock.linkedGoalId);
        if (goal) {
          const currentBlockIds = Array.isArray(goal.linkedScheduleBlockIds) ? goal.linkedScheduleBlockIds : [];
          if (!currentBlockIds.includes(id)) {
            const nextBlockIds = [...currentBlockIds, id];
            await db.goals.update(goal.id, {
              linkedScheduleBlockIds: nextBlockIds,
              linkedActivityLinks: buildGoalActivityLinks(
                goal.id,
                nextBlockIds,
                goal.linkedTaskIds || [],
                goal.linkedActivityLinks,
                now
              ),
              updatedAt: now,
            });
          }
        }
      }
    });
    await refreshAll();
    return id;
  }, [refreshAll, runInternalMutation]);

  const updateScheduleBlock = useCallback(async (id: string, updates: Partial<ScheduleBlock>) => {
    const block = await db.scheduleBlocks.get(id);
    const now = new Date().toISOString();
    const effectiveUpdates: Partial<ScheduleBlock> = { ...updates };

    // If a block is newly linked to a goal and caller did not explicitly exclude it, count toward working time
    if (
      updates.linkedGoalId &&
      updates.linkedGoalId !== block?.linkedGoalId &&
      updates.includeInWorkingTime === undefined
    ) {
      effectiveUpdates.includeInWorkingTime = true;
    }

    // Optimistic UI update so schedule block completion & toggle feel instantaneous
    setScheduleBlocks((prev) =>
      prev.map((b) => (b.id === id ? { ...b, ...effectiveUpdates, updatedAt: now } : b))
    );

    await runInternalMutation(async () => {
      await db.scheduleBlocks.update(id, { ...effectiveUpdates, updatedAt: now });

      // Bidirectional sync with Task.scheduleBlockId if linkedTaskId changed
      if (updates.linkedTaskId !== undefined && updates.linkedTaskId !== block?.linkedTaskId) {
        if (block?.linkedTaskId) {
          const oldTask = await db.tasks.get(block.linkedTaskId);
          if (oldTask && oldTask.scheduleBlockId === id) {
            await db.tasks.update(oldTask.id, {
              scheduleBlockId: undefined,
              updatedAt: now,
            });
          }
        }
        if (updates.linkedTaskId) {
          await db.tasks.update(updates.linkedTaskId, {
            scheduleBlockId: id,
            updatedAt: now,
          });
        }
      }

      // Bidirectional sync with Goal.linkedScheduleBlockIds if linkedGoalId changed
      if (updates.linkedGoalId !== undefined && updates.linkedGoalId !== block?.linkedGoalId) {
        if (block?.linkedGoalId) {
          const oldGoal = await db.goals.get(block.linkedGoalId);
          if (oldGoal && Array.isArray(oldGoal.linkedScheduleBlockIds)) {
            const nextBlockIds = oldGoal.linkedScheduleBlockIds.filter((bid) => bid !== id);
            await db.goals.update(oldGoal.id, {
              linkedScheduleBlockIds: nextBlockIds,
              linkedActivityLinks: buildGoalActivityLinks(
                oldGoal.id,
                nextBlockIds,
                oldGoal.linkedTaskIds || [],
                oldGoal.linkedActivityLinks,
                now
              ),
              updatedAt: now,
            });
          }
        }
        if (updates.linkedGoalId) {
          const newGoal = await db.goals.get(updates.linkedGoalId);
          if (newGoal) {
            const currentBlockIds = Array.isArray(newGoal.linkedScheduleBlockIds) ? newGoal.linkedScheduleBlockIds : [];
            if (!currentBlockIds.includes(id)) {
              const nextBlockIds = [...currentBlockIds, id];
              await db.goals.update(newGoal.id, {
                linkedScheduleBlockIds: nextBlockIds,
                linkedActivityLinks: buildGoalActivityLinks(
                  newGoal.id,
                  nextBlockIds,
                  newGoal.linkedTaskIds || [],
                  newGoal.linkedActivityLinks,
                  now
                ),
                updatedAt: now,
              });
            }
          }
        }
      }

      const linkedTaskId = updates.linkedTaskId !== undefined ? updates.linkedTaskId : block?.linkedTaskId;
      if (linkedTaskId) {
        const task = await db.tasks.get(linkedTaskId);
        if (task) {
          const taskUpdates: Partial<Task> = { updatedAt: now };
          if (updates.status === 'completed') {
            taskUpdates.status = 'completed';
            taskUpdates.completedAt = now;
          } else if (updates.status === 'scheduled' && task.status === 'completed') {
            const siblingBlocks = await db.scheduleBlocks
              .where('linkedTaskId')
              .equals(linkedTaskId)
              .toArray();
            const hasAnotherCompleted = siblingBlocks.some(
              (b) => b.id !== id && b.status === 'completed'
            );
            if (!hasAnotherCompleted) {
              taskUpdates.status = 'not_started';
              taskUpdates.completedAt = undefined;
            }
          }
          await db.tasks.update(linkedTaskId, taskUpdates);

          // Recalculate authoritative actualDuration from all timeSessions + completed blocks
          if (updates.actualDuration !== undefined || updates.status !== undefined) {
            await recalculateTaskActualDuration(linkedTaskId);
          }
        }
      }

      const linkedHabitId = updates.linkedHabitId !== undefined ? updates.linkedHabitId : block?.linkedHabitId;
      if (linkedHabitId && updates.status === 'completed' && block?.status !== 'completed') {
        const blockDate = updates.date || block?.date || getTodayDateString();
        const habit = await db.habits.get(linkedHabitId);
        if (habit) {
          const existingOcc = await db.habitOccurrences
            .where({ habitId: linkedHabitId, date: blockDate })
            .first();
          if (existingOcc?.status !== 'completed') {
            const isDuration = habit.targetType === 'duration';
            const fullTarget = habit.targetQuantity || 1;
            const blockMins = updates.actualDuration || block?.actualDuration || block?.plannedDuration || fullTarget;
            if (existingOcc) {
              await db.habitOccurrences.update(existingOcc.id, {
                status: 'completed',
                completedQuantity: isDuration ? existingOcc.completedQuantity : fullTarget,
                completedDuration: isDuration ? Math.max(existingOcc.completedDuration || 0, blockMins, fullTarget) : existingOcc.completedDuration,
                completedAt: now,
                updatedAt: now,
              });
            } else {
              await db.habitOccurrences.put({
                id: `occ-${linkedHabitId}-${blockDate}`,
                habitId: linkedHabitId,
                date: blockDate,
                status: 'completed',
                completedQuantity: isDuration ? 0 : fullTarget,
                completedDuration: isDuration ? Math.max(blockMins, fullTarget) : 0,
                completedAt: now,
                updatedAt: now,
              });
            }
          }
        }
      }
    });

    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const deleteScheduleBlock = useCallback(async (id: string) => {
    const block = await db.scheduleBlocks.get(id);
    const now = new Date().toISOString();

    await runInternalMutation(async () => {
      if (block?.linkedTaskId) {
        await db.tasks.update(block.linkedTaskId, {
          scheduleBlockId: undefined,
          updatedAt: now,
        });
      }
      const allTasks = await db.tasks.toArray();
      for (const t of allTasks) {
        if (t.scheduleBlockId === id) {
          await db.tasks.update(t.id, {
            scheduleBlockId: undefined,
            updatedAt: now,
          });
        }
      }

      // Safely prune deleted block ID from referencing goals (preserves completionHistory)
      const allGoals = await db.goals.toArray();
      for (const g of allGoals) {
        const hasBlockLink = Array.isArray(g.linkedScheduleBlockIds) && g.linkedScheduleBlockIds.includes(id);
        const hasActivityLink = Array.isArray(g.linkedActivityLinks) && g.linkedActivityLinks.some((l) => l.sourceType === 'planner' && l.activityId === id);
        if (hasBlockLink || hasActivityLink) {
          const nextBlockIds = (g.linkedScheduleBlockIds || []).filter((bid) => bid !== id);
          await db.goals.update(g.id, {
            linkedScheduleBlockIds: nextBlockIds,
            linkedActivityLinks: buildGoalActivityLinks(
              g.id,
              nextBlockIds,
              g.linkedTaskIds || [],
              g.linkedActivityLinks,
              now
            ),
            updatedAt: now,
          });
        }
      }

      await db.scheduleBlocks.delete(id);

      if (block?.linkedTaskId) {
        await recalculateTaskActualDuration(block.linkedTaskId);
      }
    });

    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const resetScheduleBlock = useCallback(async (id: string) => {
    const block = await db.scheduleBlocks.get(id);
    if (!block) return;
    const now = new Date().toISOString();
    await runInternalMutation(async () => {
      await db.scheduleBlocks.update(id, {
        status: 'scheduled',
        actualDuration: 0,
        notes: '',
        updatedAt: now,
      });
      if (block.linkedTaskId) {
        await db.tasks.update(block.linkedTaskId, {
          status: 'not_started',
          completedAt: undefined,
          actualDuration: 0,
          updatedAt: now,
        });
      }
    });
    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const clearScheduleBlocksForDate = useCallback(async (date: string) => {
    const blocks = await db.scheduleBlocks.where('date').equals(date).toArray();
    const deletedIds = new Set(blocks.map((b) => b.id));
    const now = new Date().toISOString();
    await runInternalMutation(async () => {
      for (const b of blocks) {
        if (b.linkedTaskId) {
          await db.tasks.update(b.linkedTaskId, {
            scheduleBlockId: undefined,
            updatedAt: now,
          });
        }
        await db.scheduleBlocks.delete(b.id);
      }
      const allTasks = await db.tasks.toArray();
      for (const t of allTasks) {
        if (t.scheduleBlockId && deletedIds.has(t.scheduleBlockId)) {
          await db.tasks.update(t.id, {
            scheduleBlockId: undefined,
            updatedAt: now,
          });
        }
      }
      const allGoals = await db.goals.toArray();
      for (const g of allGoals) {
        const hadLink = (g.linkedScheduleBlockIds || []).some((bid) => deletedIds.has(bid));
        if (hadLink) {
          const nextBlockIds = (g.linkedScheduleBlockIds || []).filter((bid) => !deletedIds.has(bid));
          await db.goals.update(g.id, {
            linkedScheduleBlockIds: nextBlockIds,
            linkedActivityLinks: buildGoalActivityLinks(
              g.id,
              nextBlockIds,
              g.linkedTaskIds || [],
              g.linkedActivityLinks,
              now
            ),
            updatedAt: now,
          });
        }
      }
    });
    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const resetScheduleBlocksForDate = useCallback(async (date: string) => {
    const blocks = await db.scheduleBlocks.where('date').equals(date).toArray();
    const now = new Date().toISOString();
    await runInternalMutation(async () => {
      for (const b of blocks) {
        await db.scheduleBlocks.update(b.id, {
          status: 'scheduled',
          actualDuration: 0,
          notes: '',
          updatedAt: now,
        });
        if (b.linkedTaskId) {
          await db.tasks.update(b.linkedTaskId, {
            status: 'not_started',
            completedAt: undefined,
            actualDuration: 0,
            updatedAt: now,
          });
        }
      }
    });
    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  // Goal Mutations
  const addGoal = useCallback(async (goalData: Omit<Goal, 'id' | 'createdAt' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const id = `goal-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    const blockIds = Array.isArray(goalData.linkedScheduleBlockIds) ? goalData.linkedScheduleBlockIds : [];
    const taskIds = Array.isArray(goalData.linkedTaskIds) ? goalData.linkedTaskIds : [];

    const newGoal: Goal = {
      ...goalData,
      id,
      lastSyncedAt: now,
      linkedActivityLinks: buildGoalActivityLinks(id, blockIds, taskIds, [], now),
      createdAt: now,
      updatedAt: now,
    };

    await runInternalMutation(async () => {
      await db.goals.put(newGoal);

      // Bidirectional sync: set linkedGoalId on all linked tasks
      for (const taskId of taskIds) {
        const t = await db.tasks.get(taskId);
        if (t && t.linkedGoalId && t.linkedGoalId !== id) {
          const oldGoal = await db.goals.get(t.linkedGoalId);
          if (oldGoal && Array.isArray(oldGoal.linkedTaskIds)) {
            const nextTaskIds = oldGoal.linkedTaskIds.filter((tid) => tid !== taskId);
            await db.goals.update(oldGoal.id, {
              linkedTaskIds: nextTaskIds,
              linkedActivityLinks: buildGoalActivityLinks(
                oldGoal.id,
                oldGoal.linkedScheduleBlockIds || [],
                nextTaskIds,
                oldGoal.linkedActivityLinks,
                now
              ),
              updatedAt: now,
            });
          }
        }
        await db.tasks.update(taskId, { linkedGoalId: id, updatedAt: now });
      }

      const isTimeGoal = getGoalEffectiveProgressMethod(newGoal) === 'automatic_time';

      // Bidirectional sync: set linkedGoalId on all linked schedule blocks
      for (const blockId of blockIds) {
        const b = await db.scheduleBlocks.get(blockId);
        if (b && b.linkedGoalId && b.linkedGoalId !== id) {
          const oldGoal = await db.goals.get(b.linkedGoalId);
          if (oldGoal && Array.isArray(oldGoal.linkedScheduleBlockIds)) {
            const nextBlockIds = oldGoal.linkedScheduleBlockIds.filter((bid) => bid !== blockId);
            await db.goals.update(oldGoal.id, {
              linkedScheduleBlockIds: nextBlockIds,
              linkedActivityLinks: buildGoalActivityLinks(
                oldGoal.id,
                nextBlockIds,
                oldGoal.linkedTaskIds || [],
                oldGoal.linkedActivityLinks,
                now
              ),
              updatedAt: now,
            });
          }
        }
        const blockPatch: Partial<ScheduleBlock> = { linkedGoalId: id, updatedAt: now };
        if (isTimeGoal && b && b.includeInWorkingTime === false) {
          blockPatch.includeInWorkingTime = true;
        }
        await db.scheduleBlocks.update(blockId, blockPatch);
      }

      // If Daily Planner name sync is enabled for a duration goal, enable working time on matching blocks in window
      if (isTimeGoal && isGoalPlannerNameSyncEnabled(newGoal)) {
        const allBlocks = await db.scheduleBlocks.toArray();
        for (const blk of allBlocks) {
          if (blk.status === 'cancelled' || blk.includeInWorkingTime !== false) continue;
          if (newGoal.startDate && blk.date && blk.date < newGoal.startDate) continue;
          if (newGoal.targetDate && blk.date && blk.date > newGoal.targetDate) continue;
          if (doesBlockMatchGoalByName(blk.title, newGoal)) {
            await db.scheduleBlocks.update(blk.id, { includeInWorkingTime: true, updatedAt: now });
          }
        }
      }
    });

    await refreshAll();
    return id;
  }, [refreshAll, runInternalMutation]);

  const updateGoal = useCallback(async (id: string, updates: Partial<Goal>) => {
    const prevGoal = await db.goals.get(id);
    if (!prevGoal) return;
    const now = new Date().toISOString();

    const finalBlockIds = updates.linkedScheduleBlockIds ?? prevGoal.linkedScheduleBlockIds ?? [];
    const finalTaskIds = updates.linkedTaskIds ?? prevGoal.linkedTaskIds ?? [];

    const finalUpdates: Partial<Goal> = {
      ...updates,
      lastSyncedAt: now,
      linkedActivityLinks: buildGoalActivityLinks(
        id,
        finalBlockIds,
        finalTaskIds,
        updates.linkedActivityLinks ?? prevGoal.linkedActivityLinks,
        now
      ),
      updatedAt: now,
    };

    // If a failed goal's deadline is extended to today or future, allow reviving it
    const todayStr = getTodayDateString();
    if (
      prevGoal.status === 'failed' &&
      updates.targetDate &&
      updates.targetDate >= todayStr &&
      (!updates.status || updates.status === 'failed')
    ) {
      const nextStart = updates.startDate ?? prevGoal.startDate;
      finalUpdates.status = nextStart && todayStr < nextStart ? 'upcoming' : 'active';
    }

    await runInternalMutation(async () => {
      await db.goals.update(id, finalUpdates);

      // Bidirectional sync for task links if linkedTaskIds changed
      if (updates.linkedTaskIds !== undefined) {
        const prevTaskIds = new Set(prevGoal.linkedTaskIds || []);
        const nextTaskIds = new Set(updates.linkedTaskIds);

        for (const prevId of prevTaskIds) {
          if (!nextTaskIds.has(prevId)) {
            const t = await db.tasks.get(prevId);
            if (t && t.linkedGoalId === id) {
              await db.tasks.update(prevId, { linkedGoalId: undefined, updatedAt: now });
            }
          }
        }

        for (const nextId of nextTaskIds) {
          const t = await db.tasks.get(nextId);
          if (t && t.linkedGoalId && t.linkedGoalId !== id) {
            const oldGoal = await db.goals.get(t.linkedGoalId);
            if (oldGoal && Array.isArray(oldGoal.linkedTaskIds)) {
              const filtered = oldGoal.linkedTaskIds.filter((tid) => tid !== nextId);
              await db.goals.update(oldGoal.id, {
                linkedTaskIds: filtered,
                linkedActivityLinks: buildGoalActivityLinks(
                  oldGoal.id,
                  oldGoal.linkedScheduleBlockIds || [],
                  filtered,
                  oldGoal.linkedActivityLinks,
                  now
                ),
                updatedAt: now,
              });
            }
          }
          await db.tasks.update(nextId, { linkedGoalId: id, updatedAt: now });
        }
      }

      const mergedGoal: Goal = { ...prevGoal, ...finalUpdates };
      const isTimeGoal = getGoalEffectiveProgressMethod(mergedGoal) === 'automatic_time';

      // Bidirectional sync for schedule block links if linkedScheduleBlockIds changed
      if (updates.linkedScheduleBlockIds !== undefined) {
        const prevBlockIds = new Set(prevGoal.linkedScheduleBlockIds || []);
        const nextBlockIds = new Set(updates.linkedScheduleBlockIds);

        for (const prevId of prevBlockIds) {
          if (!nextBlockIds.has(prevId)) {
            const b = await db.scheduleBlocks.get(prevId);
            if (b && b.linkedGoalId === id) {
              await db.scheduleBlocks.update(prevId, { linkedGoalId: undefined, updatedAt: now });
            }
          }
        }

        for (const nextId of nextBlockIds) {
          const b = await db.scheduleBlocks.get(nextId);
          if (b && b.linkedGoalId && b.linkedGoalId !== id) {
            const oldGoal = await db.goals.get(b.linkedGoalId);
            if (oldGoal && Array.isArray(oldGoal.linkedScheduleBlockIds)) {
              const filtered = oldGoal.linkedScheduleBlockIds.filter((bid) => bid !== nextId);
              await db.goals.update(oldGoal.id, {
                linkedScheduleBlockIds: filtered,
                linkedActivityLinks: buildGoalActivityLinks(
                  oldGoal.id,
                  filtered,
                  oldGoal.linkedTaskIds || [],
                  oldGoal.linkedActivityLinks,
                  now
                ),
                updatedAt: now,
              });
            }
          }
          const blockPatch: Partial<ScheduleBlock> = { linkedGoalId: id, updatedAt: now };
          if (isTimeGoal && b && b.includeInWorkingTime === false) {
            blockPatch.includeInWorkingTime = true;
          }
          await db.scheduleBlocks.update(nextId, blockPatch);
        }
      }

      // If Daily Planner name sync is enabled on a duration goal, ensure matching blocks in window count toward working time
      if (isTimeGoal && isGoalPlannerNameSyncEnabled(mergedGoal)) {
        const allBlocks = await db.scheduleBlocks.toArray();
        for (const blk of allBlocks) {
          if (blk.status === 'cancelled' || blk.includeInWorkingTime !== false) continue;
          if (mergedGoal.startDate && blk.date && blk.date < mergedGoal.startDate) continue;
          if (mergedGoal.targetDate && blk.date && blk.date > mergedGoal.targetDate) continue;
          if (doesBlockMatchGoalByName(blk.title, mergedGoal)) {
            await db.scheduleBlocks.update(blk.id, { includeInWorkingTime: true, updatedAt: now });
          }
        }
      }
    });

    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const deleteGoal = useCallback(async (id: string) => {
    const now = new Date().toISOString();
    await runInternalMutation(async () => {
      const linkedTasks = await db.tasks.where('linkedGoalId').equals(id).toArray();
      for (const t of linkedTasks) {
        await db.tasks.update(t.id, { linkedGoalId: undefined, updatedAt: now });
      }
      const linkedBlocks = await db.scheduleBlocks.where('linkedGoalId').equals(id).toArray();
      for (const b of linkedBlocks) {
        await db.scheduleBlocks.update(b.id, { linkedGoalId: undefined, updatedAt: now });
      }
      await db.goals.delete(id);
      await db.goalMilestones.where('goalId').equals(id).delete();
    });
    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const completeGoal = useCallback(async (id: string, notes?: string) => {
    const goal = await db.goals.get(id);
    if (!goal) return;

    const [sessions, allTasks, occs, allMiles, allBlocks] = await Promise.all([
      db.timeSessions.toArray(),
      db.tasks.toArray(),
      db.habitOccurrences.toArray(),
      db.goalMilestones.toArray(),
      db.scheduleBlocks.toArray(),
    ]);

    const todayStr = getTodayDateString();
    const nowIso = new Date().toISOString();
    const prog = calculateGoalProgress(goal, sessions, allTasks, occs, allMiles, allBlocks, todayStr);
    const patch = prepareGoalCompletionPatch(goal, prog, 'manual', nowIso, notes);

    await runInternalMutation(async () => {
      await db.goals.update(id, patch);
    });

    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const reopenGoal = useCallback(async (id: string) => {
    const goal = await db.goals.get(id);
    if (!goal) return;
    const todayStr = getTodayDateString();
    const nowIso = new Date().toISOString();
    const patch = prepareGoalReopenPatch(goal, todayStr, nowIso);

    await runInternalMutation(async () => {
      await db.goals.update(id, patch);
    });

    await refreshAll();
  }, [refreshAll, runInternalMutation]);

  const syncGoalsWithActivities = useCallback(async (): Promise<{ updatedGoalsCount: number }> => {
    const [allGoals, allBlocks, allTasks, allSessions, allOccs, allMiles] = await Promise.all([
      db.goals.toArray(),
      db.scheduleBlocks.toArray(),
      db.tasks.toArray(),
      db.timeSessions.toArray(),
      db.habitOccurrences.toArray(),
      db.goalMilestones.toArray(),
    ]);

    const todayStr = getTodayDateString();
    const nowIso = new Date().toISOString();
    let updatedGoalsCount = 0;

    await runInternalMutation(async () => {
      for (const goal of allGoals) {
        const isTimeGoal = getGoalEffectiveProgressMethod(goal) === 'automatic_time';
        let res = reconcileGoalActivityLinks({
          goal,
          scheduleBlocks: allBlocks,
          tasks: allTasks,
          timeSessions: allSessions,
          occurrences: allOccs,
          milestones: allMiles,
          referenceDateStr: todayStr,
        });

        // For active duration goals, ensure explicitly linked or name-matched blocks count toward working time
        let enabledAnyBlock = false;
        if (isTimeGoal && !goal.isArchived && goal.status !== 'archived') {
          const blockIdsToEnable = new Set<string>([
            ...res.reconciledBlockIds,
            ...(res.progress.matchedScheduleBlockIds || []),
          ]);
          for (const bid of blockIdsToEnable) {
            const idx = allBlocks.findIndex((b) => b.id === bid);
            if (idx >= 0 && allBlocks[idx].includeInWorkingTime === false) {
              await db.scheduleBlocks.update(bid, { includeInWorkingTime: true, updatedAt: nowIso });
              allBlocks[idx] = { ...allBlocks[idx], includeInWorkingTime: true, updatedAt: nowIso };
              enabledAnyBlock = true;
            }
          }
          if (enabledAnyBlock) {
            res = reconcileGoalActivityLinks({
              goal,
              scheduleBlocks: allBlocks,
              tasks: allTasks,
              timeSessions: allSessions,
              occurrences: allOccs,
              milestones: allMiles,
              referenceDateStr: todayStr,
            });
          }
        }

        const prevBlocks = goal.linkedScheduleBlockIds || [];
        const prevTasks = goal.linkedTaskIds || [];
        const blocksChanged =
          prevBlocks.length !== res.reconciledBlockIds.length ||
          res.reconciledBlockIds.some((bid) => !prevBlocks.includes(bid));
        const tasksChanged =
          prevTasks.length !== res.reconciledTaskIds.length ||
          res.reconciledTaskIds.some((tid) => !prevTasks.includes(tid));
        const valueChanged =
          goal.progressMethod !== 'manual' &&
          Math.abs((goal.currentValue ?? 0) - res.progress.currentValue) > 0.001;

        const isManualCompleted =
          goal.status === 'completed' &&
          (goal.completedByAction === true || goal.completionType === 'manual');

        const shouldAutoComplete =
          !goal.isArchived &&
          goal.status !== 'archived' &&
          goal.status !== 'completed' &&
          goal.status !== 'failed' &&
          goal.status !== 'paused' &&
          res.progress.targetAchieved &&
          res.progress.status === 'completed';

        const shouldAutoRevert =
          goal.status === 'completed' &&
          !isManualCompleted &&
          !res.progress.targetAchieved;

        if (
          blocksChanged ||
          tasksChanged ||
          valueChanged ||
          enabledAnyBlock ||
          shouldAutoComplete ||
          shouldAutoRevert ||
          !goal.lastSyncedAt
        ) {
          const linkPatch: Partial<Goal> = {
            linkedScheduleBlockIds: res.reconciledBlockIds,
            linkedTaskIds: res.reconciledTaskIds,
            linkedActivityLinks: buildGoalActivityLinks(
              goal.id,
              res.reconciledBlockIds,
              res.reconciledTaskIds,
              goal.linkedActivityLinks,
              nowIso
            ),
            ...(goal.progressMethod !== 'manual' ? { currentValue: res.progress.currentValue } : {}),
            lastSyncedAt: nowIso,
            updatedAt: nowIso,
          };

          const finalPatch = shouldAutoComplete
            ? {
                ...linkPatch,
                ...prepareGoalCompletionPatch(goal, res.progress, 'automatic', nowIso),
              }
            : shouldAutoRevert
            ? {
                ...linkPatch,
                ...prepareGoalReopenPatch(goal, todayStr, nowIso),
              }
            : linkPatch;

          await db.goals.update(goal.id, finalPatch);
          updatedGoalsCount++;
        }

        // Ensure linked activities carry matching linkedGoalId
        for (const bid of res.reconciledBlockIds) {
          const blk = allBlocks.find((b) => b.id === bid);
          if (blk && !blk.linkedGoalId) {
            await db.scheduleBlocks.update(bid, { linkedGoalId: goal.id, updatedAt: nowIso });
          }
        }
        for (const tid of res.reconciledTaskIds) {
          const tsk = allTasks.find((t) => t.id === tid);
          if (tsk && !tsk.linkedGoalId) {
            await db.tasks.update(tid, { linkedGoalId: goal.id, updatedAt: nowIso });
          }
        }
      }
    });

    await refreshAll();
    return { updatedGoalsCount };
  }, [refreshAll, runInternalMutation]);

  const retryGoal = useCallback(async (
    originalGoalId: string,
    options: {
      newDeadline: string;
      newTargetValue?: number;
      newStartDate?: string;
      newTitle?: string;
      carryForwardTaskIds?: string[];
      carryForwardBlockIds?: string[];
    }
  ) => {
    const original = await db.goals.get(originalGoalId);
    if (!original) throw new Error('Goal not found');

    const now = new Date().toISOString();
    const today = getTodayDateString();
    const newId = `goal-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;

    const carryTaskIds = options.carryForwardTaskIds ? [...options.carryForwardTaskIds] : [...(original.linkedTaskIds || [])];
    const carryBlockIds = options.carryForwardBlockIds ? [...options.carryForwardBlockIds] : [];

    // 2. Create the new goal attempt
    const newGoal: Goal = {
      id: newId,
      title: options.newTitle || `${original.title} (Retry)`,
      description: original.description,
      category: original.category,
      horizon: original.horizon,
      startDate: options.newStartDate || today,
      targetDate: options.newDeadline,
      priority: original.priority,
      goalType: original.goalType,
      targetValue: options.newTargetValue !== undefined ? options.newTargetValue : original.targetValue,
      currentValue: 0,
      unit: original.unit,
      progressMethod: original.progressMethod,
      syncMethod: original.syncMethod,
      enablePlannerNameSync: original.enablePlannerNameSync,
      matchingTaskNames: original.matchingTaskNames ? [...original.matchingTaskNames] : undefined,
      lastSyncedAt: now,
      parentGoalId: original.parentGoalId,
      linkedCategories: [...(original.linkedCategories || [])],
      linkedHabitIds: [...(original.linkedHabitIds || [])],
      linkedTaskIds: carryTaskIds,
      linkedScheduleBlockIds: carryBlockIds,
      linkedActivityLinks: buildGoalActivityLinks(newId, carryBlockIds, carryTaskIds, [], now),
      status: 'active',
      retryOfGoalId: originalGoalId,
      createdAt: now,
      updatedAt: now,
    };

    await runInternalMutation(async () => {
      // 1. Mark original goal as failed and record retry reference
      await db.goals.update(originalGoalId, {
        status: 'failed',
        failedAt: original.failedAt || today,
        retryGoalId: newId,
        updatedAt: now,
      });

      await db.goals.put(newGoal);

      // Bidirectional task & block linking for new goal
      for (const tId of carryTaskIds) {
        await db.tasks.update(tId, { linkedGoalId: newId, updatedAt: now });
      }
      const isRetryTimeGoal = getGoalEffectiveProgressMethod(newGoal) === 'automatic_time';
      for (const bId of carryBlockIds) {
        const blk = await db.scheduleBlocks.get(bId);
        const patch: Partial<ScheduleBlock> = { linkedGoalId: newId, updatedAt: now };
        if (isRetryTimeGoal && blk && blk.includeInWorkingTime === false) {
          patch.includeInWorkingTime = true;
        }
        await db.scheduleBlocks.update(bId, patch);
      }
    });

    await refreshAll();
    return newId;
  }, [refreshAll, runInternalMutation]);

  const archiveGoal = useCallback(async (id: string) => {
    const now = new Date().toISOString();
    await runInternalMutation(() =>
      db.goals.update(id, {
        status: 'archived',
        isArchived: true,
        updatedAt: now,
      })
    );
    await refreshTables(['goals']);
  }, [refreshTables, runInternalMutation]);

  const addMilestone = useCallback(async (milestoneData: Omit<GoalMilestone, 'id' | 'createdAt'>) => {
    const id = `milestone-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    await runInternalMutation(() =>
      db.goalMilestones.put({
        ...milestoneData,
        id,
        createdAt: new Date().toISOString(),
      })
    );
    await refreshTables(['goalMilestones', 'goals']);
    return id;
  }, [refreshTables, runInternalMutation]);

  const toggleMilestone = useCallback(async (id: string) => {
    const m = await db.goalMilestones.get(id);
    if (!m) return;
    const now = new Date().toISOString();
    await runInternalMutation(() =>
      db.goalMilestones.update(id, {
        isCompleted: !m.isCompleted,
        completedAt: !m.isCompleted ? now : undefined,
      })
    );
    await refreshTables(['goalMilestones', 'goals']);
  }, [refreshTables, runInternalMutation]);

  const deleteMilestone = useCallback(async (id: string) => {
    await runInternalMutation(() => db.goalMilestones.delete(id));
    await refreshTables(['goalMilestones', 'goals']);
  }, [refreshTables, runInternalMutation]);

  // Review Mutations (scoped to single review table — skips reading unrelated tables & goal reconciliation)
  const saveDailyReview = useCallback(async (reviewData: Omit<DailyReview, 'id' | 'createdAt' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const existing = await db.dailyReviews.where('date').equals(reviewData.date).first();
    if (existing) {
      await db.dailyReviews.update(existing.id, { ...reviewData, updatedAt: now });
    } else {
      await db.dailyReviews.put({
        ...reviewData,
        id: `drev-${reviewData.date}`,
        createdAt: now,
        updatedAt: now,
      });
    }
    await refreshTables(['dailyReviews']);
  }, [refreshTables]);

  const saveWeeklyReview = useCallback(async (reviewData: Omit<WeeklyReview, 'id' | 'createdAt' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const existing = await db.weeklyReviews.where('weekStart').equals(reviewData.weekStart).first();
    if (existing) {
      await db.weeklyReviews.update(existing.id, { ...reviewData, updatedAt: now });
    } else {
      await db.weeklyReviews.put({
        ...reviewData,
        id: `wrev-${reviewData.weekStart}`,
        createdAt: now,
        updatedAt: now,
      });
    }
    await refreshTables(['weeklyReviews']);
  }, [refreshTables]);

  const saveMonthlyReview = useCallback(async (reviewData: Omit<MonthlyReview, 'id' | 'createdAt' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const existing = await db.monthlyReviews.where('month').equals(reviewData.month).first();
    if (existing) {
      await db.monthlyReviews.update(existing.id, { ...reviewData, updatedAt: now });
    } else {
      await db.monthlyReviews.put({
        ...reviewData,
        id: `mrev-${reviewData.month}`,
        createdAt: now,
        updatedAt: now,
      });
    }
    await refreshTables(['monthlyReviews']);
  }, [refreshTables]);

  const saveYearlyReview = useCallback(async (reviewData: Omit<YearlyReview, 'id' | 'createdAt' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const existing = await db.yearlyReviews.where('year').equals(reviewData.year).first();
    if (existing) {
      await db.yearlyReviews.update(existing.id, { ...reviewData, updatedAt: now });
    } else {
      await db.yearlyReviews.put({
        ...reviewData,
        id: `yrev-${reviewData.year}`,
        createdAt: now,
        updatedAt: now,
      });
    }
    await refreshTables(['yearlyReviews']);
  }, [refreshTables]);

  // Settings & Category
  const updateSettings = useCallback(async (updates: Partial<UserSettings>) => {
    setSettings((prev) => ({ ...prev, ...updates }));
    const current = (await db.settings.get('current_user_settings')) || DEFAULT_SETTINGS;
    const merged = { ...current, ...updates };
    await db.settings.put(merged);
    setSettings((prev) => reconcileObject(prev, merged));
  }, []);

  const addCategory = useCallback(async (name: string, color: string, icon = 'tag') => {
    const id = `cat-${Date.now()}`;
    await db.categories.put({ id, name, color, icon, isDefault: false });
    await refreshTables(['categories']);
  }, [refreshTables]);

  // Theme Effect: sync HTML root class and data-theme with user settings
  useEffect(() => {
    const root = document.documentElement;
    const currentTheme = settings.theme || 'light';

    const applyTheme = (themeValue: 'light' | 'dark' | 'system') => {
      let resolved: 'light' | 'dark' = 'light';
      if (themeValue === 'system') {
        const isDark = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        resolved = isDark ? 'dark' : 'light';
      } else {
        resolved = themeValue;
      }

      if (resolved === 'dark') {
        root.classList.add('dark');
        root.classList.remove('light');
        root.setAttribute('data-theme', 'dark');
      } else {
        root.classList.add('light');
        root.classList.remove('dark');
        root.setAttribute('data-theme', 'light');
      }

      const metaThemeColor = document.querySelector('meta[name="theme-color"]');
      if (metaThemeColor) {
        metaThemeColor.setAttribute('content', resolved === 'dark' ? '#09090b' : '#f8fafc');
      }
    };

    applyTheme(currentTheme);

    if (currentTheme === 'system' && typeof window !== 'undefined' && window.matchMedia) {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      const listener = () => applyTheme('system');
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    }
  }, [settings.theme]);

  const setTheme = useCallback(async (newTheme: 'light' | 'dark' | 'system') => {
    await updateSettings({ theme: newTheme });
  }, [updateSettings]);

  const toggleTheme = useCallback(async () => {
    const isDark = document.documentElement.classList.contains('dark');
    const nextTheme = isDark ? 'light' : 'dark';
    await updateSettings({ theme: nextTheme });
  }, [updateSettings]);

  const rescheduleTask = useCallback(
    async (id: string, toDate: string, reason?: RescheduleReason): Promise<RescheduleTaskResult> => {
      const today = getTodayDateString();
      const result = await runInternalMutation(() =>
        rescheduleTaskOp({
          id,
          toDate,
          reason,
          today,
          dayStartHour: settings.dayStartHour ?? 6,
          dayEndHour: settings.dayEndHour ?? 23,
        })
      );
      if (result.ok) {
        await refreshTables(['tasks', 'scheduleBlocks']);
      }
      return result;
    },
    [runInternalMutation, refreshTables, settings.dayStartHour, settings.dayEndHour]
  );

  const rescheduleBlock = useCallback(
    async (
      id: string,
      toDate: string,
      opts?: { toStartTime?: string; reason?: RescheduleReason }
    ): Promise<RescheduleBlockResult> => {
      const today = getTodayDateString();
      const result = await runInternalMutation(() =>
        rescheduleBlockOp({
          id,
          toDate,
          toStartTime: opts?.toStartTime,
          reason: opts?.reason,
          today,
          dayStartHour: settings.dayStartHour ?? 6,
          dayEndHour: settings.dayEndHour ?? 23,
        })
      );
      if (result.ok) {
        await refreshTables(['tasks', 'scheduleBlocks']);
      }
      return result;
    },
    [runInternalMutation, refreshTables, settings.dayStartHour, settings.dayEndHour]
  );

  const carryOverBlocks = useCallback(
    async (ids: string[], toDate: string, reason?: RescheduleReason): Promise<CarryOverResult> => {
      const today = getTodayDateString();
      const result = await runInternalMutation(() =>
        carryOverBlocksOp({
          ids,
          toDate,
          reason,
          today,
          dayStartHour: settings.dayStartHour ?? 6,
          dayEndHour: settings.dayEndHour ?? 23,
        })
      );
      if (result.ok) {
        await refreshTables(['tasks', 'scheduleBlocks']);
      }
      return result;
    },
    [runInternalMutation, refreshTables, settings.dayStartHour, settings.dayEndHour]
  );

  const undoReschedule = useCallback(
    async (snapshot: RescheduleUndoSnapshot): Promise<UndoRescheduleResult> => {
      const result = await runInternalMutation(() => undoRescheduleOp(snapshot));
      if (result.ok) {
        await refreshTables(['tasks', 'scheduleBlocks']);
      }
      return result;
    },
    [runInternalMutation, refreshTables]
  );

  const actionsValue = useMemo<LifeOSActionsContextType>(
    () => ({
      setSelectedDate,
      startTimer,
      pauseTimer,
      resumeTimer,
      stopAndSaveTimer,
      discardTimer,
      recordManualTime,
      updateTimeSession,
      deleteTimeSession,
      addTask,
      updateTask,
      deleteTask,
      toggleTaskStatus,
      resetTask,
      addHabit,
      updateHabit,
      deleteHabit,
      recordHabitOccurrence,
      addScheduleBlock,
      updateScheduleBlock,
      deleteScheduleBlock,
      resetScheduleBlock,
      clearScheduleBlocksForDate,
      resetScheduleBlocksForDate,
      rescheduleTask,
      rescheduleBlock,
      carryOverBlocks,
      undoReschedule,
      addGoal,
      updateGoal,
      deleteGoal,
      completeGoal,
      reopenGoal,
      syncGoalsWithActivities,
      retryGoal,
      archiveGoal,
      addMilestone,
      toggleMilestone,
      deleteMilestone,
      saveDailyReview,
      saveWeeklyReview,
      saveMonthlyReview,
      saveYearlyReview,
      updateSettings,
      addCategory,
      refreshAll,
      setQuickAddOpen,
      setQuickAddType,
      setSearchQuery,
      toggleTheme,
      setTheme,
      dismissGoalCompletionAlert,
    }),
    [
      startTimer,
      pauseTimer,
      resumeTimer,
      stopAndSaveTimer,
      discardTimer,
      recordManualTime,
      updateTimeSession,
      deleteTimeSession,
      addTask,
      updateTask,
      deleteTask,
      toggleTaskStatus,
      resetTask,
      addHabit,
      updateHabit,
      deleteHabit,
      recordHabitOccurrence,
      addScheduleBlock,
      updateScheduleBlock,
      deleteScheduleBlock,
      resetScheduleBlock,
      clearScheduleBlocksForDate,
      resetScheduleBlocksForDate,
      rescheduleTask,
      rescheduleBlock,
      carryOverBlocks,
      undoReschedule,
      addGoal,
      updateGoal,
      deleteGoal,
      completeGoal,
      reopenGoal,
      syncGoalsWithActivities,
      retryGoal,
      archiveGoal,
      addMilestone,
      toggleMilestone,
      deleteMilestone,
      saveDailyReview,
      saveWeeklyReview,
      saveMonthlyReview,
      saveYearlyReview,
      updateSettings,
      addCategory,
      refreshAll,
      setQuickAddOpen,
      setQuickAddType,
      toggleTheme,
      setTheme,
      dismissGoalCompletionAlert,
    ]
  );

  const value = useMemo<LifeOSContextType>(
    () => ({
      ...actionsValue,
      tasks,
      habits,
      occurrences,
      scheduleBlocks,
      timeSessions,
      goals,
      milestones,
      dailyReviews,
      weeklyReviews,
      monthlyReviews,
      yearlyReviews,
      categories,
      settings,
      loading,
      selectedDate,
      activeTimer,
      searchQuery,
      recentGoalCompletionAlert,
    }),
    [
      actionsValue,
      tasks,
      habits,
      occurrences,
      scheduleBlocks,
      timeSessions,
      goals,
      milestones,
      dailyReviews,
      weeklyReviews,
      monthlyReviews,
      yearlyReviews,
      categories,
      settings,
      loading,
      selectedDate,
      activeTimer,
      searchQuery,
      recentGoalCompletionAlert,
    ]
  );

  return (
    <LifeOSActionsContext.Provider value={actionsValue}>
      <LifeOSContext.Provider value={value}>
        <TimerTickProvider activeTimer={activeTimer}>{children}</TimerTickProvider>
      </LifeOSContext.Provider>
    </LifeOSActionsContext.Provider>
  );
};

export const LifeOSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <QuickAddProvider>
    <LifeOSProviderInner>{children}</LifeOSProviderInner>
  </QuickAddProvider>
);

export function useLifeOS() {
  const context = useContext(LifeOSContext);
  if (!context) {
    throw new Error('useLifeOS must be used within a LifeOSProvider');
  }
  return context;
}

export function useLifeOSActions() {
  const context = useContext(LifeOSActionsContext);
  if (!context) {
    throw new Error('useLifeOSActions must be used within a LifeOSProvider');
  }
  return context;
}

export function useQuickAddState() {
  const context = useContext(QuickAddStateContext);
  if (!context) {
    throw new Error('useQuickAddState must be used within a LifeOSProvider');
  }
  return context;
}

export function useQuickAddActions() {
  const context = useContext(QuickAddActionsContext);
  if (!context) {
    throw new Error('useQuickAddActions must be used within a LifeOSProvider');
  }
  return context;
}

export function useTimerElapsed(): number {
  return useContext(TimerTickContext);
}
