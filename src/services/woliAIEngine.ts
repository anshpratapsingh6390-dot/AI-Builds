import {
  ScheduleBlock,
  Task,
  Goal,
  Habit,
  TimeSession,
  HabitOccurrence,
  Priority,
  AIAssistantMessage,
  AIAssistantAction,
  AIAgentStep,
  ActiveTimerState,
  DailyReview,
  Category,
  GoalHorizon,
  GoalProgressMethod,
  GoalSyncMethod,
  HabitFrequency,
  HabitTargetType,
  HabitOccurrenceStatus,
} from '../types';
import {
  addDays,
  calculateScheduleDuration,
  checkTimeOverlap,
  formatDateIso,
  formatDuration,
  formatTimeRange,
  minutesToTime,
  parseDate,
  parseTimeTo24h,
  timeToMinutes,
} from '../utils/dateUtils';
import {
  calculateCreditedWorkingTime,
  calculateGoalProgress,
  calculateHabitStreak,
  calculatePeriodWorkingTime,
} from '../utils/rules';
import {
  clearStoredAiAccessCode,
  ENTER_ACCESS_CODE_MESSAGE,
  getAiAuthHeaders,
} from '../utils/woliAiAccess';

export interface WoliAIContext {
  todayDate: string;
  selectedDate: string;
  currentView?: string;
  scheduleBlocks: ScheduleBlock[];
  tasks: Task[];
  goals: Goal[];
  habits: Habit[];
  occurrences: HabitOccurrence[];
  timeSessions: TimeSession[];
  activeTimer?: ActiveTimerState | null;
  dailyReviews?: DailyReview[];
  categories?: Category[];
}

export interface WoliLifeOSActions {
  addScheduleBlock: (b: any) => Promise<string>;
  updateScheduleBlock: (id: string, b: any) => Promise<any>;
  deleteScheduleBlock: (id: string) => Promise<any>;
  addTask: (t: any) => Promise<string>;
  updateTask: (id: string, t: any) => Promise<any>;
  deleteTask?: (id: string) => Promise<any>;
  toggleTaskStatus: (id: string) => Promise<any>;
  addGoal: (g: any) => Promise<string>;
  updateGoal?: (id: string, g: any) => Promise<any>;
  deleteGoal?: (id: string) => Promise<any>;
  completeGoal?: (id: string, notes?: string) => Promise<any>;
  reopenGoal?: (id: string) => Promise<any>;
  addHabit?: (h: any) => Promise<string>;
  deleteHabit?: (id: string) => Promise<any>;
  recordHabitOccurrence: (
    habitId: string,
    date: string,
    status: HabitOccurrenceStatus,
    qty?: number,
    duration?: number,
    notes?: string
  ) => Promise<any>;
  startTimer?: (opts: {
    title: string;
    category: string;
    linkedTaskId?: string;
    linkedHabitId?: string;
    linkedGoalId?: string;
  }) => void;
  pauseTimer?: () => void;
  resumeTimer?: () => void;
  stopAndSaveTimer?: (notes?: string) => Promise<void>;
  discardTimer?: () => void;
  recordManualTime?: (session: Omit<TimeSession, 'id' | 'createdAt'>) => Promise<void>;
  saveDailyReview?: (review: Omit<DailyReview, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  setSelectedDate?: (date: string) => void;
  navigateToView?: (view: string) => void;
}

export interface WoliAIExecutionResult {
  reply: string;
  actionsExecuted: AIAssistantAction[];
  suggestedActions?: string[];
  conflictDetected?: boolean;
  toolResult?: Record<string, any>;
  agentSteps?: AIAgentStep[];
  modelUsed?: string;
  isError?: boolean;
  authError?: boolean;
  retryPrompt?: string;
  contextUpdates?: {
    lastReferencedBlockId?: string;
    lastReferencedTaskId?: string;
    lastReferencedGoalId?: string;
    pendingQuestion?: string;
  };
}

export type ThinkingMode = 'fast' | 'balanced' | 'deep';

const TOOL_LABELS: Record<string, string> = {
  create_schedule_blocks: 'Scheduling Daily Planner blocks',
  update_schedule_block: 'Updating schedule block',
  delete_schedule_block: 'Removing schedule block',
  create_task: 'Creating task',
  update_task: 'Updating task',
  complete_task: 'Updating task completion',
  delete_task: 'Deleting task',
  create_goal: 'Creating goal',
  update_goal: 'Updating goal',
  complete_goal: 'Updating goal completion',
  delete_goal: 'Deleting goal',
  create_habit: 'Creating habit',
  complete_habit: 'Logging habit occurrence',
  control_timer: 'Controlling Focus Timer',
  log_time_session: 'Logging time session',
  save_daily_review: 'Saving Daily Review',
  query_workspace: 'Analyzing workspace data',
  navigate_to_view: 'Navigating workspace view',
};

export function getToolDisplayLabel(toolName: string): string {
  return TOOL_LABELS[toolName] || `Running ${toolName.replace(/_/g, ' ')}`;
}

/**
 * Categorizes an activity title into standard WOLI OS categories
 */
export function suggestCategory(title: string): string {
  const t = title.toLowerCase();
  if (
    t.includes('dsa') ||
    t.includes('code') ||
    t.includes('coding') ||
    t.includes('javascript') ||
    t.includes('js') ||
    t.includes('react') ||
    t.includes('python') ||
    t.includes('programming') ||
    t.includes('leetcode') ||
    t.includes('bug') ||
    t.includes('dbms') ||
    t.includes('sql') ||
    t.includes('frontend') ||
    t.includes('backend') ||
    t.includes('dev')
  ) {
    return 'Coding';
  }
  if (
    t.includes('read') ||
    t.includes('book') ||
    t.includes('study') ||
    t.includes('lecture') ||
    t.includes('course') ||
    t.includes('assignment') ||
    t.includes('college') ||
    t.includes('exam') ||
    t.includes('prep')
  ) {
    return 'Study';
  }
  if (
    t.includes('gym') ||
    t.includes('workout') ||
    t.includes('exercise') ||
    t.includes('run') ||
    t.includes('yoga') ||
    t.includes('walk') ||
    t.includes('fitness') ||
    t.includes('kasrat')
  ) {
    return 'Fitness';
  }
  if (
    t.includes('work') ||
    t.includes('tch') ||
    t.includes('website') ||
    t.includes('project') ||
    t.includes('client') ||
    t.includes('meeting') ||
    t.includes('office') ||
    t.includes('architecture')
  ) {
    return 'Work';
  }
  if (
    t.includes('lunch') ||
    t.includes('dinner') ||
    t.includes('breakfast') ||
    t.includes('meal') ||
    t.includes('snack') ||
    t.includes('fresh') ||
    t.includes('relax') ||
    t.includes('break') ||
    t.includes('nap') ||
    t.includes('khana') ||
    t.includes('aaram')
  ) {
    return 'Personal';
  }
  return 'Personal Development';
}

/**
 * Infers default Count Toward Working Time based on category or explicit instructions
 */
export function inferWorkingTimeEligibility(title: string, category: string, rawText?: string): boolean {
  if (rawText) {
    const r = rawText.toLowerCase();
    if (
      r.includes("don't include in working time") ||
      r.includes('exclude from working time') ||
      r.includes('not working time') ||
      r.includes('exclude it from working time') ||
      r.includes('mat karna') ||
      r.includes('mat jodna') ||
      r.includes('working time me mat') ||
      r.includes('working time mein mat')
    ) {
      return false;
    }
    if (
      r.includes('count toward working time') ||
      r.includes('include in working time') ||
      r.includes('count it toward working time') ||
      r.includes('count as work') ||
      r.includes('working time me count') ||
      r.includes('working time mein count') ||
      r.includes('jod dena')
    ) {
      return true;
    }
  }

  const catLower = category.toLowerCase();
  const titleLower = title.toLowerCase();

  if (
    catLower.includes('fitness') ||
    catLower.includes('personal') ||
    catLower.includes('break') ||
    catLower.includes('health') ||
    titleLower.includes('workout') ||
    titleLower.includes('gym') ||
    titleLower.includes('lunch') ||
    titleLower.includes('dinner') ||
    titleLower.includes('meal') ||
    titleLower.includes('breakfast') ||
    titleLower.includes('fresh') ||
    titleLower.includes('relax')
  ) {
    return false;
  }

  return true;
}

/**
 * Extracts target date from text (supports English, Hindi, Hinglish: kal, aaj, parso, friday, etc.)
 */
export function extractTargetDate(text: string, baseDateStr: string): string {
  const t = text.toLowerCase();
  const base = parseDate(baseDateStr);

  const daysOfWeek = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const hindiDays: Record<string, number> = {
    somwar: 1,
    mangalwar: 2,
    budhwar: 3,
    guruwar: 4,
    brihaspatiwar: 4,
    shukrawar: 5,
    shaniwar: 6,
    raviwar: 0,
  };

  for (let i = 0; i < 7; i++) {
    const dayName = daysOfWeek[i];
    if (t.includes(dayName)) {
      const currentDay = base.getDay();
      let diff = i - currentDay;
      if (diff <= 0) diff += 7;
      return formatDateIso(addDays(base, diff));
    }
  }

  for (const [hindiDay, targetDayIdx] of Object.entries(hindiDays)) {
    if (t.includes(hindiDay)) {
      const currentDay = base.getDay();
      let diff = targetDayIdx - currentDay;
      if (diff <= 0) diff += 7;
      return formatDateIso(addDays(base, diff));
    }
  }

  if (
    t.includes('tomorrow') ||
    t.includes('kal subah') ||
    t.includes('kal shaam') ||
    t.includes('kal raat') ||
    t.includes('kal ke liye') ||
    /\bkal\b/.test(t)
  ) {
    return formatDateIso(addDays(base, 1));
  }
  if (t.includes('day after tomorrow') || t.includes('parson') || t.includes('parso')) {
    return formatDateIso(addDays(base, 2));
  }
  if (t.includes('yesterday') || t.includes('beeta kal')) {
    return formatDateIso(addDays(base, -1));
  }
  if (t.includes('today') || t.includes('aaj')) {
    return formatDateIso(base);
  }

  const isoMatch = t.match(/\b(20\d\d-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  return baseDateStr;
}

/**
 * Builds a compact, high-signal workspace snapshot for the Gemini 4 server agent.
 * Computes credited working time ONCE (never redundantly).
 */
export function buildWorkspaceSnapshot(context: WoliAIContext) {
  const todayStr = context.todayDate;
  const selectedStr = context.selectedDate || todayStr;
  const tomorrowStr = formatDateIso(addDays(parseDate(todayStr), 1));
  const workingMetrics = calculateCreditedWorkingTime(
    todayStr,
    context.scheduleBlocks,
    context.timeSessions,
    context.tasks
  );

  // Include blocks for today, selectedDate, and tomorrow first, then most recent others
  const relevantDates = new Set([todayStr, selectedStr, tomorrowStr]);
  const relevantBlocks = context.scheduleBlocks
    .filter((b) => relevantDates.has(b.date) && b.status !== 'cancelled')
    .sort((a, b) => a.date.localeCompare(b.date) || timeToMinutes(a.startTime) - timeToMinutes(b.startTime))
    .slice(0, 30)
    .map((b) => ({
      id: b.id,
      title: b.title,
      date: b.date,
      startTime: b.startTime,
      endTime: b.endTime,
      plannedDuration: b.plannedDuration,
      actualDuration: b.actualDuration,
      category: b.category,
      priority: b.priority,
      status: b.status,
      includeInWorkingTime: b.includeInWorkingTime !== false,
      endsNextDay: Boolean(b.endsNextDay),
      linkedGoalId: b.linkedGoalId,
      linkedTaskId: b.linkedTaskId,
      notes: b.notes,
    }));

  const relevantTasks = [
    ...context.tasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled'),
    ...context.tasks.filter((t) => t.status === 'completed').slice(-5),
  ]
    .slice(0, 25)
    .map((t) => ({
      id: t.id,
      title: t.title,
      category: t.category,
      priority: t.priority,
      status: t.status,
      dueDate: t.dueDate,
      estimatedDuration: t.estimatedDuration,
      actualDuration: t.actualDuration,
      linkedGoalId: t.linkedGoalId,
    }));

  const goalSummaries = context.goals
    .filter((g) => !g.isArchived && g.status !== 'archived')
    .slice(0, 20)
    .map((g) => {
      const prog = calculateGoalProgress(
        g,
        context.timeSessions,
        context.tasks,
        context.occurrences,
        [],
        context.scheduleBlocks,
        todayStr
      );
      return {
        id: g.id,
        title: g.title,
        category: g.category,
        horizon: g.horizon,
        status: prog.status,
        startDate: g.startDate,
        targetDate: g.targetDate,
        currentValue: Number(prog.currentValue.toFixed(2)),
        targetValue: prog.targetValue,
        percentage: Number(prog.percentage.toFixed(1)),
        unit: g.unit,
        progressMethod: g.progressMethod,
        syncMethod: g.syncMethod,
        matchingTaskNames: g.matchingTaskNames,
      };
    });

  const habitSummaries = context.habits
    .filter((h) => !h.isArchived)
    .slice(0, 20)
    .map((h) => {
      const streak = calculateHabitStreak(h, context.occurrences, todayStr);
      const completedToday = context.occurrences.some(
        (o) => o.habitId === h.id && o.date === todayStr && o.status === 'completed'
      );
      return {
        id: h.id,
        name: h.name,
        category: h.category,
        frequency: h.frequency,
        targetQuantity: h.targetQuantity,
        unitOfMeasurement: h.unitOfMeasurement,
        currentStreak: streak.currentStreak,
        bestStreak: streak.bestStreak,
        completedToday,
      };
    });

  const recentDailyReviews = (context.dailyReviews || [])
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3)
    .map((r) => ({
      date: r.date,
      whatWentWell: r.whatWentWell,
      whatDidNotGoWell: r.whatDidNotGoWell,
      topPriorityTomorrow: r.topPriorityTomorrow,
    }));

  return {
    todayDate: todayStr,
    selectedDate: selectedStr,
    currentView: context.currentView || 'dashboard',
    activeTimer: context.activeTimer
      ? {
          title: context.activeTimer.title,
          category: context.activeTimer.category,
          isPaused: context.activeTimer.isPaused,
          startedAt: context.activeTimer.startTime,
        }
      : null,
    categories: (context.categories || []).map((c) => c.name),
    workingTimeSummary: {
      trackedMinutes: workingMetrics.totalTrackedMinutes,
      plannedMinutes: workingMetrics.totalPlannedMinutes,
      totalScheduledMinutes: workingMetrics.totalScheduledMinutes,
      varianceMinutes: workingMetrics.varianceMinutes,
      trackedFormatted: formatDuration(workingMetrics.totalTrackedMinutes),
      plannedFormatted: formatDuration(workingMetrics.totalPlannedMinutes),
      totalScheduledFormatted: formatDuration(workingMetrics.totalScheduledMinutes),
    },
    scheduleBlocks: relevantBlocks,
    tasks: relevantTasks,
    goals: goalSummaries,
    habits: habitSummaries,
    recentDailyReviews,
  };
}

/**
 * Generates contextual prompt suggestions like Gemini in Google Sheets based on the active view & live data.
 */
export function buildContextualSuggestions(currentView: string, context: WoliAIContext): string[] {
  const pendingTasksCount = context.tasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled').length;
  const activeGoals = context.goals.filter((g) => !g.isArchived && g.status !== 'completed' && g.status !== 'archived');
  const todayBlocks = context.scheduleBlocks.filter(
    (b) => b.date === (context.selectedDate || context.todayDate) && b.status !== 'cancelled'
  );

  switch (currentView) {
    case 'planner':
      return [
        todayBlocks.length === 0
          ? 'Build an optimal deep-work schedule for today around my top tasks and goals'
          : 'Find my free slots today and fit in a 1-hour deep work block',
        'Schedule DSA tomorrow 6 to 7 AM and coding 10 PM to 12 AM',
        'Audit my schedule for today and suggest improvements',
      ];
    case 'goals':
      return [
        activeGoals.length > 0
          ? `Analyze progress on "${activeGoals[0].title}" and plan my next sessions`
          : 'Create a weekly goal "JavaScript Project 1" for 6 hours synced with Daily Planner',
        'Which goals are at risk of missing their deadline?',
        'Schedule focused blocks tomorrow for my highest-priority goal',
      ];
    case 'tasks':
      return [
        pendingTasksCount > 0
          ? 'Prioritize my pending tasks and schedule the top 2 into free slots today'
          : 'Break down a full-stack study plan into 4 prioritized tasks',
        'Create a high-priority task to finish my project by Friday',
        'What tasks are overdue or due soon?',
      ];
    case 'habits':
      return [
        'Analyze my habit streaks and tell me what needs attention today',
        'Create a daily 30-minute Technical Reading habit at 9 PM',
        'Mark my pending habits for today and summarize consistency',
      ];
    case 'timer':
      return [
        'Start a 45-minute deep focus timer for Coding',
        'Log a 1 hour Study session for today',
        'How much productive working time did I track today?',
      ];
    case 'analytics':
    case 'history':
      return [
        'Give me a complete productivity review of today with key insights',
        'Summarize my last 7 days of working time and goal momentum',
        'Draft and save my Daily Review for today',
      ];
    default:
      return [
        'Analyze my day and build an action plan for the remaining hours',
        'Schedule DSA tomorrow from 6 to 7 AM',
        'Create a weekly goal synced with my Daily Planner',
        'Review my working time, goals, and habit streaks',
      ];
  }
}

/**
 * Intelligent Multilingual Local NLU Parser (retained for offline utility & deterministic test coverage).
 */
export function parseLocalInstruction(
  userText: string,
  context: WoliAIContext,
  history: AIAssistantMessage[] = []
): { intent: string; data: any } {
  const text = userText.trim();
  const lower = text.toLowerCase();
  const targetDate = extractTargetDate(text, context.selectedDate || context.todayDate);

  const lastAssistantMsg = [...history].reverse().find((m) => m.role === 'assistant');
  const lastAssistantContent = lastAssistantMsg?.content?.toLowerCase() || '';

  if (
    (lower === 'yes' || lower === 'haan' || lower === 'sure' || lower === 'yep' || lower === 'ha' || lower === 'kar do' || lower === 'include kar do') &&
    lastAssistantContent.includes('working time')
  ) {
    const recentBlock = [...context.scheduleBlocks].reverse()[0];
    if (recentBlock) {
      return {
        intent: 'update_schedule_block',
        data: {
          blockId: recentBlock.id,
          includeInWorkingTime: true,
          date: recentBlock.date,
        },
      };
    }
  }

  if (
    lower.includes('how productive') ||
    lower.includes('productive time') ||
    lower.includes('kitna kaam kiya') ||
    lower.includes('kitna time') ||
    lower.includes('how much time did i') ||
    lower.includes('how many hours') ||
    (lower.includes('working time') && (lower.includes('how') || lower.includes('what') || lower.includes('kitna') || lower.includes('check')))
  ) {
    return {
      intent: 'query_productivity',
      data: { date: targetDate, metric: 'working_time' },
    };
  }

  if (
    lower.includes('review my day') ||
    lower.includes('daily review') ||
    lower.includes('end of day review') ||
    lower.includes('aaj ka review') ||
    lower.includes('din ka review') ||
    lower.includes('summary of today')
  ) {
    return {
      intent: 'daily_review',
      data: { date: targetDate },
    };
  }

  if (
    (lower.includes('schedule') || lower.includes('routine') || lower.includes('plan')) &&
    (lower.includes('show') || lower.includes('view') || lower.includes('what is') || lower.includes("what's") || lower.includes('kya hai') || lower.includes('dikhao') || lower.includes('list'))
  ) {
    return {
      intent: 'get_daily_schedule',
      data: { date: targetDate },
    };
  }

  if (
    lower.includes('free time') ||
    lower.includes('free slot') ||
    lower.includes('available time') ||
    lower.includes('empty slot') ||
    lower.includes('free kab hu') ||
    lower.includes('khali time')
  ) {
    return {
      intent: 'get_available_time_slots',
      data: { date: targetDate },
    };
  }

  if (
    lower.includes('habit streak') ||
    (lower.includes('habits') && (lower.includes('streak') || lower.includes('progress') || lower.includes('status')))
  ) {
    return {
      intent: 'get_habit_streaks',
      data: {},
    };
  }

  if (
    (lower.includes('goal') || lower.includes('target')) &&
    (lower.includes('progress') || lower.includes('how much') || lower.includes('status') || lower.includes('remaining') || lower.includes('kitna hua'))
  ) {
    return {
      intent: 'get_goal_progress',
      data: { query: text },
    };
  }

  if (
    (lower.includes('pending') || lower.includes('incomplete') || lower.includes('remaining') || lower.includes('bache hue')) &&
    (lower.includes('task') || lower.includes('tasks') || lower.includes('kaam'))
  ) {
    return {
      intent: 'get_pending_tasks',
      data: { date: targetDate },
    };
  }

  if (
    (lower.includes('delete') || lower.includes('remove') || lower.includes('cancel') || lower.includes('hata do')) &&
    (lower.includes('schedule') || lower.includes('block') || lower.includes('activity') || lower.includes('session'))
  ) {
    let targetTitle = '';
    for (const b of context.scheduleBlocks) {
      if (lower.includes(b.title.toLowerCase())) {
        targetTitle = b.title;
        break;
      }
    }
    return {
      intent: 'delete_schedule_block',
      data: { title: targetTitle || text, date: targetDate },
    };
  }

  if (
    (lower.includes('habit') && (lower.includes('complete') || lower.includes('done') || lower.includes('mark') || lower.includes('khatam'))) ||
    lower.includes('habit complete')
  ) {
    let habitName = '';
    for (const h of context.habits) {
      if (lower.includes(h.name.toLowerCase())) {
        habitName = h.name;
        break;
      }
    }
    if (!habitName) {
      const habitMatch = text.match(/mark (?:today'?s )?([a-zA-Z\s]+?)(?: habit)? (?:as )?(?:complete|done)/i);
      if (habitMatch) habitName = habitMatch[1].trim();
    }
    return {
      intent: 'complete_habit',
      data: { habitName: habitName || 'reading', date: targetDate },
    };
  }

  if (
    (lower.includes('task') || lower.includes('assignment')) &&
    (lower.includes('complete') || lower.includes('done') || lower.includes('mark') || lower.includes('finish') || lower.includes('khatam')) &&
    !lower.includes('bana do') &&
    !lower.includes('banado') &&
    !lower.includes('create') &&
    !lower.includes('add') &&
    !lower.includes('new')
  ) {
    return {
      intent: 'complete_task',
      data: { query: text, isCompleted: true },
    };
  }

  if (
    (lower.includes('move') || lower.includes('shift') || lower.includes('reschedule') || lower.includes('change')) &&
    (lower.includes('am') || lower.includes('pm') || lower.includes('baje') || lower.includes(':'))
  ) {
    const toMatch = text.match(/(?:to|at|pe|par)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i);
    const newStartStr = toMatch ? parseTimeTo24h(toMatch[1]) : null;

    let targetTitle = '';
    if (lower.includes(' it') || lower.includes(' this') || lower.includes('isse')) {
      const recentBlock = [...context.scheduleBlocks].reverse()[0];
      if (recentBlock) targetTitle = recentBlock.title;
    }

    if (!targetTitle) {
      for (const b of context.scheduleBlocks) {
        if (lower.includes(b.title.toLowerCase())) {
          targetTitle = b.title;
          break;
        }
      }
    }
    if (!targetTitle) {
      const titleMatch = text.match(/(?:move|shift|reschedule)\s+([a-zA-Z\s]+?)\s+(?:from|to|at)/i);
      if (titleMatch) targetTitle = titleMatch[1].trim();
    }

    return {
      intent: 'update_schedule_block',
      data: {
        targetTitle: targetTitle || 'DSA',
        newStartTime: newStartStr || '08:00',
        date: targetDate,
      },
    };
  }

  if (
    lower.includes('goal') ||
    (lower.includes('target') && (lower.includes('create') || lower.includes('want to complete') || lower.includes('set') || lower.includes('bana do')))
  ) {
    const daysMatch = text.match(/(\d+)\s*(?:days|din)/i);
    const targetDays = daysMatch ? parseInt(daysMatch[1], 10) : 30;

    const hoursMatch = text.match(/(\d+)\s*(?:hours|ghante|hrs|h)\b/i);
    const targetHours = hoursMatch ? parseInt(hoursMatch[1], 10) : 15;

    let goalTitle = 'Complete JavaScript Course';
    if (lower.includes('javascript') || lower.includes('js')) {
      goalTitle = 'Complete JavaScript Series';
    } else if (lower.includes('dsa')) {
      goalTitle = 'Master Data Structures & Algorithms';
    } else {
      const gMatch = text.match(/(?:goal|target)\s+(?:to\s+|for\s+)?([a-zA-Z0-9\s]+?)(?:\s+in|\s+for|\s+with|$)/i);
      if (gMatch && gMatch[1].trim().length > 2) {
        goalTitle = gMatch[1].trim();
      }
    }

    const startDate = context.todayDate;
    const targetDeadline = formatDateIso(addDays(parseDate(startDate), targetDays));

    return {
      intent: 'create_goal',
      data: {
        title: goalTitle,
        targetValue: targetHours,
        unit: 'hours',
        horizon: targetDays <= 7 ? 'weekly' : targetDays <= 31 ? 'monthly' : 'six_month',
        progressMethod: 'automatic_time',
        startDate,
        targetDate: targetDeadline,
        category: suggestCategory(goalTitle),
      },
    };
  }

  if (
    (lower.includes('task') || lower.includes('todo') || lower.includes('assignment')) &&
    (lower.includes('add') || lower.includes('create') || lower.includes('new') || lower.includes('bana do') || lower.includes('banado') || lower.includes('karna hai'))
  ) {
    let priority: Priority = 'medium';
    if (lower.includes('high') || lower.includes('urgent') || lower.includes('zaroori')) priority = 'high';
    if (lower.includes('low')) priority = 'low';

    let taskTitle = text
      .replace(/^(?:add|create|new)\s+(?:a\s+)?(?:high-priority\s+|urgent\s+|low-priority\s+)?(?:task|todo|assignment)\s+(?:to\s+|for\s+)?/i, '')
      .replace(/\s+(?:tak|by|deadline)\s+[a-zA-Z0-9\s]+$/i, '')
      .replace(/\s*(?:ek\s+)?(?:task\s+bana\s+do|task\s+banado|bana do|banado)\s*$/i, '')
      .trim();

    if (!taskTitle || taskTitle.length < 3) {
      if (lower.includes('dbms')) taskTitle = 'Complete DBMS Assignment';
      else if (lower.includes('javascript') || lower.includes('js')) taskTitle = 'JavaScript Project Work';
      else if (lower.includes('dsa')) taskTitle = 'Solve DSA Problems';
      else taskTitle = 'Complete Scheduled Assignment';
    }

    return {
      intent: 'create_task',
      data: {
        title: taskTitle.charAt(0).toUpperCase() + taskTitle.slice(1),
        priority,
        category: suggestCategory(taskTitle),
        dueDate: targetDate,
      },
    };
  }

  const multiBlocks: any[] = [];
  const clauses = text.split(/(?:,|\band\b|\bfir\b|\baur\b)/i);

  for (const clause of clauses) {
    const c = clause.trim();
    if (!c) continue;

    const timeMatchA = c.match(/(?:from\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:to|-|till|se)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i);
    const timeMatchB = c.match(/(\d{1,2}(?::\d{2})?)\s*(?:se)\s*(\d{1,2}(?::\d{2})?)\s*(?:baje)?(?:\s*tak)?/i);
    const timeMatchSingle = c.match(/(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:baje|o'clock)/i);

    const match = timeMatchA || timeMatchB;
    if (match) {
      let rawStart = match[1].trim();
      let rawEnd = match[2].trim();

      const endHasPm = /pm/i.test(rawEnd);
      const endHasAm = /am/i.test(rawEnd);
      const startHasPeriod = /am|pm/i.test(rawStart);

      if (!startHasPeriod) {
        const startH = parseInt(rawStart, 10);
        const endH = parseInt(rawEnd, 10);
        if (endHasPm) {
          if (startH <= 12 && startH > 6 && !c.toLowerCase().includes('subah') && !c.toLowerCase().includes('morning')) {
            rawStart += ' PM';
          } else if (startH <= 6) {
            rawStart += ' PM';
          }
        } else if (endHasAm) {
          rawStart += ' AM';
        } else {
          if (startH >= 1 && startH <= 5) {
            if (c.toLowerCase().includes('subah') || c.toLowerCase().includes('morning')) {
              rawStart += ' AM';
              rawEnd += ' AM';
            } else {
              rawStart += ' PM';
              rawEnd += ' PM';
            }
          } else if (startH >= 6 && startH <= 11) {
            if (c.toLowerCase().includes('raat') || c.toLowerCase().includes('night') || c.toLowerCase().includes('evening') || c.toLowerCase().includes('shaam')) {
              rawStart += ' PM';
              if (endH === 12 || (endH >= 1 && endH <= 5)) {
                rawEnd += ' AM';
              } else {
                rawEnd += ' PM';
              }
            } else {
              rawStart += ' AM';
              rawEnd += ' AM';
            }
          }
        }
      }

      const sTime = parseTimeTo24h(rawStart) || '09:00';
      const eTime = parseTimeTo24h(rawEnd) || '10:00';
      const isOvernight = timeToMinutes(eTime) < timeToMinutes(sTime) || c.toLowerCase().includes('overnight') || c.toLowerCase().includes('next day');

      let title = c
        .replace(/(?:from\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*(?:to|-|till|se)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?(?:\s*tak)?/gi, '')
        .replace(/\b(?:schedule|add|want to|study|karna hai|kardo|kar do|baje|subah|shaam|raat|tomorrow|kal|today|aaj|rakhna)\b/gi, '')
        .replace(/\b(?:isko|is|it|please)?\s*working time\s*(?:me\s*)?(?:mat\s*jodna|not\s*include|exclude|add|include)?.*$/gi, '')
        .trim();

      if (title.includes('.')) {
        title = title.split('.')[0];
      }
      title = title.replace(/^[\s,.:;'-]+|[\s,.:;'-]+$/g, '').trim();

      if (!title || title.length < 2) {
        if (c.toLowerCase().includes('dsa')) title = 'DSA';
        else if (c.toLowerCase().includes('javascript') || c.toLowerCase().includes('js')) title = 'JavaScript Practice';
        else if (c.toLowerCase().includes('reading') || c.toLowerCase().includes('book')) title = 'Reading';
        else if (c.toLowerCase().includes('workout') || c.toLowerCase().includes('gym')) title = 'Workout';
        else if (c.toLowerCase().includes('tch') || c.toLowerCase().includes('website')) title = 'TCH Website';
        else title = 'Productive Activity';
      }

      title = title.charAt(0).toUpperCase() + title.slice(1);
      const category = suggestCategory(title);
      const includeInWorkingTime = inferWorkingTimeEligibility(title, category, c);

      multiBlocks.push({
        title,
        date: targetDate,
        startTime: sTime,
        endTime: eTime,
        category,
        priority: 'medium',
        includeInWorkingTime,
        endsNextDay: isOvernight,
      });
    } else if (timeMatchSingle && (c.toLowerCase().includes('schedule') || c.toLowerCase().includes('karna'))) {
      const rawStart = timeMatchSingle[1];
      const sTime = parseTimeTo24h(rawStart) || '07:00';
      const endMins = timeToMinutes(sTime) + 60;
      const eTime = minutesToTime(endMins >= 1440 ? endMins - 1440 : endMins);
      const isOvernight = endMins >= 1440;

      let title = c
        .replace(/\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*(?:baje|o'clock)/gi, '')
        .replace(/\b(?:schedule|add|karna hai|kar do|subah|shaam|raat|tomorrow|kal|today|aaj)\b/gi, '')
        .replace(/\b(?:isko|is|it|please)?\s*working time\s*(?:me\s*)?(?:mat\s*jodna|not\s*include|exclude|add|include)?.*$/gi, '')
        .trim();

      if (title.includes('.')) {
        title = title.split('.')[0];
      }
      title = title.replace(/^[\s,.:;'-]+|[\s,.:;'-]+$/g, '').trim();

      if (!title || title.length < 2) {
        if (c.toLowerCase().includes('workout')) title = 'Workout';
        else if (c.toLowerCase().includes('dsa')) title = 'DSA';
        else title = 'Productive Activity';
      }

      title = title.charAt(0).toUpperCase() + title.slice(1);
      const category = suggestCategory(title);
      const includeInWorkingTime = inferWorkingTimeEligibility(title, category, c);

      multiBlocks.push({
        title,
        date: targetDate,
        startTime: sTime,
        endTime: eTime,
        category,
        priority: 'medium',
        includeInWorkingTime,
        endsNextDay: isOvernight,
      });
    }
  }

  if (multiBlocks.length > 0) {
    return {
      intent: 'create_schedule_blocks',
      data: { blocks: multiBlocks },
    };
  }

  return {
    intent: 'general_conversation',
    data: { text },
  };
}

function normalizeGoalHorizon(h?: string): GoalHorizon {
  if (h === 'weekly' || h === 'monthly' || h === 'six_month' || h === 'yearly' || h === 'custom') {
    return h;
  }
  if (h === 'quarterly') return 'six_month';
  return 'monthly';
}

function normalizeProgressMethod(m?: string): GoalProgressMethod {
  if (
    m === 'automatic_time' ||
    m === 'automatic_tasks' ||
    m === 'automatic_habits' ||
    m === 'milestones' ||
    m === 'manual'
  ) {
    return m;
  }
  if (m === 'manual_numeric') return 'manual';
  return 'automatic_time';
}

/**
 * Computes open gaps on a given date for both tool queries and smart scheduling.
 */
function computeFreeSlots(date: string, scheduleBlocks: ScheduleBlock[]) {
  const dayBlocks = scheduleBlocks
    .filter((b) => b.date === date && b.status !== 'cancelled')
    .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

  const freeSlots: Array<{ startTime: string; endTime: string; durationMinutes: number; label: string }> = [];
  let cursorMins = 360; // 06:00
  for (const b of dayBlocks) {
    const sMins = timeToMinutes(b.startTime);
    const eMins = b.endsNextDay ? 1440 : timeToMinutes(b.endTime);
    if (sMins > cursorMins + 15) {
      const dur = sMins - cursorMins;
      freeSlots.push({
        startTime: minutesToTime(cursorMins),
        endTime: minutesToTime(sMins),
        durationMinutes: dur,
        label: `${minutesToTime(cursorMins)} – ${minutesToTime(sMins)} (${formatDuration(dur)})`,
      });
    }
    cursorMins = Math.max(cursorMins, eMins);
  }
  if (cursorMins < 1380) {
    const dur = 1380 - cursorMins;
    freeSlots.push({
      startTime: minutesToTime(cursorMins),
      endTime: '23:00',
      durationMinutes: dur,
      label: `${minutesToTime(cursorMins)} – 23:00 (${formatDuration(dur)})`,
    });
  }
  return freeSlots;
}

/**
 * Action Dispatcher: Connects Gemini function calls and structured intents to real IndexedDB LifeOS services.
 * Returns BOTH user-facing summary AND structured `toolResult` JSON for Gemini multi-step reasoning.
 */
export async function executeWoliAIActions(
  intent: string,
  data: any = {},
  context: WoliAIContext,
  lifeOSActions: WoliLifeOSActions
): Promise<WoliAIExecutionResult> {
  const actionsExecuted: AIAssistantAction[] = [];

  switch (intent) {
    case 'create_schedule_blocks': {
      const blocks: any[] = Array.isArray(data.blocks) ? data.blocks : [];
      if (blocks.length === 0) {
        return {
          reply: 'No schedule blocks were provided to create.',
          actionsExecuted: [],
          toolResult: { success: false, error: 'blocks array is empty' },
        };
      }

      const createdItems: string[] = [];
      const createdRecords: any[] = [];
      const conflictMessages: string[] = [];
      let lastBlockId = '';

      for (const rawBlock of blocks) {
        const title = String(rawBlock.title || 'Scheduled Activity').trim();
        const date = rawBlock.date || context.selectedDate || context.todayDate;
        const startTime = parseTimeTo24h(String(rawBlock.startTime || '09:00')) || '09:00';
        const endTime = parseTimeTo24h(String(rawBlock.endTime || '10:00')) || '10:00';
        const endsNextDay =
          rawBlock.endsNextDay !== undefined
            ? Boolean(rawBlock.endsNextDay)
            : timeToMinutes(endTime) < timeToMinutes(startTime);
        const plannedDuration = calculateScheduleDuration(startTime, endTime, endsNextDay);
        const category = rawBlock.category || suggestCategory(title);
        const includeInWorkingTime =
          rawBlock.includeInWorkingTime !== undefined
            ? Boolean(rawBlock.includeInWorkingTime)
            : inferWorkingTimeEligibility(title, category);

        const conflicts = context.scheduleBlocks.filter(
          (existing) =>
            existing.date === date &&
            existing.status !== 'cancelled' &&
            checkTimeOverlap(
              startTime,
              endTime,
              existing.startTime,
              existing.endTime,
              endsNextDay,
              existing.endsNextDay
            )
        );

        if (conflicts.length > 0) {
          const conflicting = conflicts[0];
          conflictMessages.push(
            `Notice: "${conflicting.title}" is already scheduled from ${formatTimeRange(
              conflicting.startTime,
              conflicting.endTime,
              true,
              conflicting.endsNextDay
            )} on ${date}.`
          );
        }

        const blockPayload = {
          title,
          date,
          startTime,
          endTime,
          plannedDuration,
          actualDuration: 0,
          category,
          priority: (rawBlock.priority as Priority) || 'medium',
          status: 'scheduled' as const,
          includeInWorkingTime,
          endsNextDay,
          linkedGoalId: rawBlock.linkedGoalId,
          linkedTaskId: rawBlock.linkedTaskId,
          notes: rawBlock.notes || '',
        };

        const blockId = await lifeOSActions.addScheduleBlock(blockPayload);
        lastBlockId = blockId;

        const createdObj = { id: blockId, ...blockPayload };
        createdRecords.push(createdObj);

        actionsExecuted.push({
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'create_schedule_block',
          description: `Scheduled "${title}" on ${date} (${formatTimeRange(startTime, endTime, true, endsNextDay)}) • ${includeInWorkingTime ? 'Working Time' : 'Personal'}`,
          success: true,
          data: createdObj,
          undoable: true,
          undoData: { blockId },
          targetView: 'planner',
        });

        createdItems.push(
          `${formatTimeRange(startTime, endTime, true, endsNextDay)}: ${title} (${category}) • ${includeInWorkingTime ? '☑ Working Time' : 'Personal'}`
        );
      }

      let reply = `Done! Successfully created in your Daily Planner:\n\n` + createdItems.map((item) => `• ${item}`).join('\n');
      if (conflictMessages.length > 0) {
        reply += `\n\n⚠️ Schedule Alert: ${conflictMessages.join(' ')}`;
      }

      return {
        reply,
        actionsExecuted,
        conflictDetected: conflictMessages.length > 0,
        toolResult: {
          success: true,
          createdCount: createdRecords.length,
          createdBlocks: createdRecords,
          conflicts: conflictMessages,
        },
        contextUpdates: { lastReferencedBlockId: lastBlockId },
      };
    }

    case 'update_schedule_block': {
      const {
        targetTitle,
        blockId,
        date,
        newTitle,
        newDate,
        newStartTime,
        newEndTime,
        endsNextDay,
        status,
        actualDuration,
        includeInWorkingTime,
        category,
        priority,
        linkedGoalId,
        notes,
      } = data;
      const targetDate = date || context.selectedDate || context.todayDate;

      const block = context.scheduleBlocks.find(
        (b) =>
          (blockId && b.id === blockId) ||
          (b.date === targetDate && targetTitle && b.title.toLowerCase().includes(String(targetTitle).toLowerCase())) ||
          (targetTitle && b.title.toLowerCase().includes(String(targetTitle).toLowerCase()))
      );

      if (!block) {
        return {
          reply: `I couldn't locate an existing schedule block matching "${targetTitle || blockId || 'it'}" on ${targetDate}.`,
          actionsExecuted: [],
          toolResult: { success: false, error: `Schedule block not found for "${targetTitle || blockId}" on ${targetDate}` },
        };
      }

      const updates: Partial<ScheduleBlock> = {};
      if (newTitle) updates.title = String(newTitle).trim();
      if (newDate) updates.date = String(newDate);
      if (newStartTime) {
        const parsedStart = parseTimeTo24h(String(newStartTime)) || String(newStartTime);
        updates.startTime = parsedStart;
        const duration = block.plannedDuration || 60;
        const resolvedEnd = newEndTime
          ? parseTimeTo24h(String(newEndTime)) || String(newEndTime)
          : minutesToTime((timeToMinutes(parsedStart) + duration) % 1440);
        updates.endTime = resolvedEnd;
        updates.endsNextDay =
          endsNextDay !== undefined
            ? Boolean(endsNextDay)
            : timeToMinutes(resolvedEnd) < timeToMinutes(parsedStart);
        updates.plannedDuration = calculateScheduleDuration(parsedStart, resolvedEnd, updates.endsNextDay);
      } else if (newEndTime) {
        const parsedEnd = parseTimeTo24h(String(newEndTime)) || String(newEndTime);
        updates.endTime = parsedEnd;
        updates.endsNextDay =
          endsNextDay !== undefined
            ? Boolean(endsNextDay)
            : timeToMinutes(parsedEnd) < timeToMinutes(block.startTime);
        updates.plannedDuration = calculateScheduleDuration(block.startTime, parsedEnd, updates.endsNextDay);
      }
      if (includeInWorkingTime !== undefined) updates.includeInWorkingTime = Boolean(includeInWorkingTime);
      if (status) {
        updates.status = status;
        if (status === 'completed' && actualDuration === undefined && !block.actualDuration) {
          updates.actualDuration = updates.plannedDuration || block.plannedDuration || 60;
        }
      }
      if (actualDuration !== undefined) updates.actualDuration = Number(actualDuration);
      if (category) updates.category = String(category);
      if (priority) updates.priority = priority as Priority;
      if (linkedGoalId !== undefined) updates.linkedGoalId = linkedGoalId || undefined;
      if (notes !== undefined) updates.notes = String(notes);

      await lifeOSActions.updateScheduleBlock(block.id, updates);

      const finalStart = updates.startTime || block.startTime;
      const finalEnd = updates.endTime || block.endTime;
      const finalNextDay = updates.endsNextDay !== undefined ? updates.endsNextDay : block.endsNextDay;
      const finalDate = updates.date || block.date;
      const finalTitle = updates.title || block.title;

      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'update_schedule_block',
        description: `Updated "${finalTitle}" (${finalDate} ${formatTimeRange(finalStart, finalEnd, true, finalNextDay)}${updates.status ? ` • ${updates.status}` : ''})`,
        success: true,
        undoable: true,
        undoData: {
          blockId: block.id,
          previousValues: {
            title: block.title,
            date: block.date,
            startTime: block.startTime,
            endTime: block.endTime,
            plannedDuration: block.plannedDuration,
            actualDuration: block.actualDuration,
            status: block.status,
            includeInWorkingTime: block.includeInWorkingTime,
            endsNextDay: block.endsNextDay,
            category: block.category,
            priority: block.priority,
            notes: block.notes,
          },
        },
        targetView: 'planner',
      });

      return {
        reply: `Done! "${finalTitle}" has been updated (${formatTimeRange(finalStart, finalEnd, true, finalNextDay)}) on ${finalDate}.`,
        actionsExecuted,
        toolResult: { success: true, blockId: block.id, updated: { ...block, ...updates } },
      };
    }

    case 'delete_schedule_block': {
      const { blockId, title, date } = data;
      const targetDate = date || context.selectedDate || context.todayDate;
      const block = context.scheduleBlocks.find(
        (b) =>
          (blockId && b.id === blockId) ||
          (b.date === targetDate && title && b.title.toLowerCase().includes(String(title).toLowerCase())) ||
          (title && b.title.toLowerCase().includes(String(title).toLowerCase()))
      );

      if (!block) {
        return {
          reply: `Could not find a scheduled activity matching "${title || blockId}" on ${targetDate} to delete.`,
          actionsExecuted: [],
          toolResult: { success: false, error: `Block not found: ${title || blockId}` },
        };
      }

      await lifeOSActions.deleteScheduleBlock(block.id);
      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'delete_schedule_block',
        description: `Removed "${block.title}" from ${block.date}`,
        success: true,
        undoable: true,
        undoData: { deletedBlock: block },
        targetView: 'planner',
      });

      return {
        reply: `Done. Removed "${block.title}" from your Daily Planner for ${block.date}.`,
        actionsExecuted,
        toolResult: { success: true, deletedBlockId: block.id, title: block.title, date: block.date },
      };
    }

    case 'create_task': {
      const title = String(data.title || '').trim();
      if (!title) {
        return {
          reply: 'A task title is required to create a task.',
          actionsExecuted: [],
          toolResult: { success: false, error: 'title is required' },
        };
      }
      const category = data.category || suggestCategory(title);
      const priority = (data.priority as Priority) || 'medium';
      const dueDate = data.dueDate || context.selectedDate || context.todayDate;
      const estimatedDuration = Number(data.estimatedDuration) || 60;

      const taskPayload = {
        title,
        description: data.description || '',
        category,
        priority,
        status: 'not_started' as const,
        dueDate,
        estimatedDuration,
        actualDuration: 0,
        linkedGoalId: data.linkedGoalId,
        tags: Array.isArray(data.tags) ? data.tags : [],
      };

      const taskId = await lifeOSActions.addTask(taskPayload);

      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'create_task',
        description: `Created task "${title}" (${priority} priority, due: ${dueDate})`,
        success: true,
        data: { id: taskId, ...taskPayload },
        undoable: Boolean(lifeOSActions.deleteTask),
        undoData: { taskId },
        targetView: 'tasks',
      });

      return {
        reply: `Done! Task "${title}" has been created with ${priority} priority (Due: ${dueDate}).`,
        actionsExecuted,
        toolResult: { success: true, taskId, task: { id: taskId, ...taskPayload } },
        contextUpdates: { lastReferencedTaskId: taskId },
      };
    }

    case 'update_task': {
      const { taskId, targetTitle, ...rest } = data;
      const matched = context.tasks.find(
        (t) =>
          (taskId && t.id === taskId) ||
          (targetTitle && t.title.toLowerCase().includes(String(targetTitle).toLowerCase()))
      );

      if (!matched) {
        return {
          reply: `Could not locate task "${targetTitle || taskId}".`,
          actionsExecuted: [],
          toolResult: { success: false, error: `Task not found: ${targetTitle || taskId}` },
        };
      }

      const updates: Partial<Task> = {};
      if (rest.title) updates.title = String(rest.title).trim();
      if (rest.priority) updates.priority = rest.priority as Priority;
      if (rest.status) updates.status = rest.status;
      if (rest.dueDate !== undefined) updates.dueDate = rest.dueDate;
      if (rest.category) updates.category = rest.category;
      if (rest.estimatedDuration !== undefined) updates.estimatedDuration = Number(rest.estimatedDuration);
      if (rest.linkedGoalId !== undefined) updates.linkedGoalId = rest.linkedGoalId || undefined;
      if (rest.description !== undefined) updates.description = String(rest.description);

      await lifeOSActions.updateTask(matched.id, updates);

      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'update_task',
        description: `Updated task "${updates.title || matched.title}"`,
        success: true,
        undoable: true,
        undoData: {
          taskId: matched.id,
          previousValues: {
            title: matched.title,
            priority: matched.priority,
            status: matched.status,
            dueDate: matched.dueDate,
            category: matched.category,
            estimatedDuration: matched.estimatedDuration,
            description: matched.description,
          },
        },
        targetView: 'tasks',
      });

      return {
        reply: `Updated task "${updates.title || matched.title}".`,
        actionsExecuted,
        toolResult: { success: true, taskId: matched.id, updated: { ...matched, ...updates } },
      };
    }

    case 'complete_task': {
      const { taskId, taskTitle, query, isCompleted = true } = data;
      const needle = String(taskTitle || query || '').toLowerCase();
      const matched = context.tasks.find((t) => {
        if (taskId && t.id === taskId) return true;
        if (!needle) return false;
        const titleLower = t.title.toLowerCase();
        return titleLower.includes(needle) || needle.includes(titleLower);
      });

      if (!matched) {
        const pendingSample = context.tasks
          .filter((t) => t.status !== 'completed')
          .slice(0, 4)
          .map((t) => `"${t.title}"`)
          .join(', ');
        return {
          reply: `I could not locate a task matching "${taskTitle || query || taskId}". Pending tasks: ${pendingSample || 'none'}.`,
          actionsExecuted: [],
          toolResult: { success: false, error: `Task not found: ${taskTitle || query || taskId}` },
        };
      }

      const previousStatus = matched.status;
      const targetStatus = isCompleted ? 'completed' : 'not_started';
      if (matched.status !== targetStatus) {
        if (lifeOSActions.updateTask) {
          await lifeOSActions.updateTask(matched.id, { status: targetStatus });
        } else {
          await lifeOSActions.toggleTaskStatus(matched.id);
        }
      }

      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'complete_task',
        description: `${isCompleted ? 'Completed' : 'Reopened'} task "${matched.title}"`,
        success: true,
        undoable: true,
        undoData: { taskId: matched.id, previousStatus },
        targetView: 'tasks',
      });

      return {
        reply: `Great job! Task "${matched.title}" has been marked as ${isCompleted ? 'completed' : 'not started'} in WOLI OS.`,
        actionsExecuted,
        toolResult: { success: true, taskId: matched.id, title: matched.title, status: targetStatus },
      };
    }

    case 'delete_task': {
      if (!lifeOSActions.deleteTask) {
        return {
          reply: 'Task deletion is unavailable in this context.',
          actionsExecuted: [],
          toolResult: { success: false, error: 'deleteTask action unavailable' },
        };
      }
      const { taskId, taskTitle } = data;
      const matched = context.tasks.find(
        (t) =>
          (taskId && t.id === taskId) ||
          (taskTitle && t.title.toLowerCase().includes(String(taskTitle).toLowerCase()))
      );
      if (!matched) {
        return {
          reply: `Could not locate task "${taskTitle || taskId}" to delete.`,
          actionsExecuted: [],
          toolResult: { success: false, error: `Task not found: ${taskTitle || taskId}` },
        };
      }
      await lifeOSActions.deleteTask(matched.id);
      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'delete_task',
        description: `Deleted task "${matched.title}"`,
        success: true,
        undoable: true,
        undoData: { deletedTask: matched },
        targetView: 'tasks',
      });
      return {
        reply: `Deleted task "${matched.title}".`,
        actionsExecuted,
        toolResult: { success: true, deletedTaskId: matched.id, title: matched.title },
      };
    }

    case 'create_goal': {
      const title = String(data.title || '').trim();
      const targetValue = Number(data.targetValue) || 15;
      const unit = String(data.unit || 'hours').trim();
      const horizon = normalizeGoalHorizon(data.horizon);
      const progressMethod = normalizeProgressMethod(data.progressMethod);
      const startDate = data.startDate || context.todayDate;
      const defaultDays = horizon === 'weekly' ? 7 : horizon === 'monthly' ? 30 : horizon === 'six_month' ? 180 : 365;
      const targetDate = data.targetDate || formatDateIso(addDays(parseDate(startDate), defaultDays));
      const category = data.category || suggestCategory(title);

      const matchingTaskNames: string[] = Array.isArray(data.matchingTaskNames)
        ? data.matchingTaskNames.map((n: any) => String(n).trim()).filter(Boolean)
        : [];
      const syncMethod: GoalSyncMethod | undefined =
        data.syncMethod === 'daily_planner_name' ||
        data.syncMethod === 'manual_links' ||
        data.syncMethod === 'category'
          ? data.syncMethod
          : matchingTaskNames.length > 0
            ? 'daily_planner_name'
            : undefined;
      const enablePlannerNameSync = syncMethod === 'daily_planner_name' && matchingTaskNames.length > 0;

      const goalPayload = {
        title,
        category,
        horizon,
        startDate,
        targetDate,
        priority: (data.priority as Priority) || 'high',
        goalType: unit.toLowerCase().includes('hour') || unit.toLowerCase().includes('min') ? ('duration' as const) : ('numeric' as const),
        targetValue,
        currentValue: 0,
        unit,
        progressMethod,
        syncMethod,
        enablePlannerNameSync,
        matchingTaskNames,
        status: startDate > context.todayDate ? ('upcoming' as const) : ('active' as const),
        linkedCategories: [category],
        linkedHabitIds: [],
        linkedTaskIds: [],
        notes: data.notes || '',
      };

      const goalId = await lifeOSActions.addGoal(goalPayload);

      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'create_goal',
        description: `Created goal "${title}" (${targetValue} ${unit}, due ${targetDate}${enablePlannerNameSync ? `, auto-synced with "${matchingTaskNames.join(', ')}"` : ''})`,
        success: true,
        data: { id: goalId, ...goalPayload },
        undoable: Boolean(lifeOSActions.deleteGoal),
        undoData: { goalId },
        targetView: 'goals',
      });

      return {
        reply: `Goal "${title}" has been created in your Goals module!\n\n• Target: ${targetValue} ${unit}\n• Horizon: ${horizon}\n• Deadline: ${targetDate}${enablePlannerNameSync ? `\n• Auto-Sync: Daily Planner blocks matching "${matchingTaskNames.join(', ')}"` : ''}`,
        actionsExecuted,
        toolResult: { success: true, goalId, goal: { id: goalId, ...goalPayload } },
        contextUpdates: { lastReferencedGoalId: goalId },
      };
    }

    case 'update_goal': {
      if (!lifeOSActions.updateGoal) {
        return {
          reply: 'Goal update is unavailable in this context.',
          actionsExecuted: [],
          toolResult: { success: false, error: 'updateGoal unavailable' },
        };
      }
      const { goalId, goalTitle, ...rest } = data;
      const matched = context.goals.find(
        (g) =>
          (goalId && g.id === goalId) ||
          (goalTitle && g.title.toLowerCase().includes(String(goalTitle).toLowerCase()))
      );
      if (!matched) {
        return {
          reply: `Could not locate goal "${goalTitle || goalId}".`,
          actionsExecuted: [],
          toolResult: { success: false, error: `Goal not found: ${goalTitle || goalId}` },
        };
      }

      const updates: Partial<Goal> = {};
      if (rest.title) updates.title = String(rest.title).trim();
      if (rest.targetDate) updates.targetDate = String(rest.targetDate);
      if (rest.targetValue !== undefined) updates.targetValue = Number(rest.targetValue);
      if (rest.currentValue !== undefined) updates.currentValue = Number(rest.currentValue);
      if (Array.isArray(rest.matchingTaskNames)) {
        const cleanedNames = rest.matchingTaskNames.map((n: any) => String(n).trim()).filter(Boolean);
        updates.matchingTaskNames = cleanedNames;
        updates.enablePlannerNameSync = cleanedNames.length > 0;
        updates.syncMethod = cleanedNames.length > 0 ? 'daily_planner_name' : matched.syncMethod;
      }
      if (rest.syncMethod) {
        updates.syncMethod = rest.syncMethod;
        updates.enablePlannerNameSync = rest.syncMethod === 'daily_planner_name';
      }
      if (rest.status) updates.status = rest.status;
      if (rest.notes !== undefined) updates.notes = String(rest.notes);

      await lifeOSActions.updateGoal(matched.id, updates);

      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'update_goal',
        description: `Updated goal "${updates.title || matched.title}"`,
        success: true,
        undoable: true,
        undoData: {
          goalId: matched.id,
          previousValues: {
            title: matched.title,
            targetDate: matched.targetDate,
            targetValue: matched.targetValue,
            currentValue: matched.currentValue,
            matchingTaskNames: matched.matchingTaskNames,
            syncMethod: matched.syncMethod,
            enablePlannerNameSync: matched.enablePlannerNameSync,
            status: matched.status,
            notes: matched.notes,
          },
        },
        targetView: 'goals',
      });

      return {
        reply: `Updated goal "${updates.title || matched.title}".`,
        actionsExecuted,
        toolResult: { success: true, goalId: matched.id, updated: { ...matched, ...updates } },
      };
    }

    case 'complete_goal': {
      const { goalId, goalTitle, reopen = false, notes } = data;
      const matched = context.goals.find(
        (g) =>
          (goalId && g.id === goalId) ||
          (goalTitle && g.title.toLowerCase().includes(String(goalTitle).toLowerCase()))
      );
      if (!matched) {
        return {
          reply: `Could not locate goal "${goalTitle || goalId}".`,
          actionsExecuted: [],
          toolResult: { success: false, error: `Goal not found: ${goalTitle || goalId}` },
        };
      }

      if (reopen) {
        if (!lifeOSActions.reopenGoal) {
          return { reply: 'Goal reopen is unavailable.', actionsExecuted: [], toolResult: { success: false, error: 'reopenGoal unavailable' } };
        }
        await lifeOSActions.reopenGoal(matched.id);
      } else {
        if (!lifeOSActions.completeGoal) {
          return { reply: 'Goal completion is unavailable.', actionsExecuted: [], toolResult: { success: false, error: 'completeGoal unavailable' } };
        }
        await lifeOSActions.completeGoal(matched.id, notes);
      }

      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'complete_goal',
        description: `${reopen ? 'Reopened' : 'Marked completed'} goal "${matched.title}"`,
        success: true,
        undoable: Boolean(lifeOSActions.reopenGoal && lifeOSActions.completeGoal),
        undoData: { goalId: matched.id, wasReopen: reopen },
        targetView: 'goals',
      });

      return {
        reply: reopen
          ? `Reopened goal "${matched.title}".`
          : `Congratulations! Goal "${matched.title}" has been marked as completed.`,
        actionsExecuted,
        toolResult: { success: true, goalId: matched.id, title: matched.title, status: reopen ? 'active' : 'completed' },
      };
    }

    case 'delete_goal': {
      if (!lifeOSActions.deleteGoal) {
        return { reply: 'Goal deletion is unavailable.', actionsExecuted: [], toolResult: { success: false, error: 'deleteGoal unavailable' } };
      }
      const { goalId, goalTitle } = data;
      const matched = context.goals.find(
        (g) =>
          (goalId && g.id === goalId) ||
          (goalTitle && g.title.toLowerCase().includes(String(goalTitle).toLowerCase()))
      );
      if (!matched) {
        return {
          reply: `Could not find goal "${goalTitle || goalId}".`,
          actionsExecuted: [],
          toolResult: { success: false, error: `Goal not found: ${goalTitle || goalId}` },
        };
      }
      await lifeOSActions.deleteGoal(matched.id);
      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'delete_goal',
        description: `Deleted goal "${matched.title}"`,
        success: true,
        targetView: 'goals',
      });
      return {
        reply: `Deleted goal "${matched.title}".`,
        actionsExecuted,
        toolResult: { success: true, deletedGoalId: matched.id, title: matched.title },
      };
    }

    case 'create_habit': {
      if (!lifeOSActions.addHabit) {
        return { reply: 'Habit creation is unavailable.', actionsExecuted: [], toolResult: { success: false, error: 'addHabit unavailable' } };
      }
      const name = String(data.name || '').trim();
      if (!name) {
        return { reply: 'Habit name is required.', actionsExecuted: [], toolResult: { success: false, error: 'name required' } };
      }
      const frequency = (['daily', 'weekdays', 'weekends', 'custom_days'].includes(data.frequency)
        ? data.frequency
        : 'daily') as HabitFrequency;
      const selectedWeekdays =
        frequency === 'weekdays' ? [1, 2, 3, 4, 5] : frequency === 'weekends' ? [0, 6] : [0, 1, 2, 3, 4, 5, 6];
      const targetType = (['binary', 'duration', 'quantity', 'count'].includes(data.targetType)
        ? data.targetType
        : 'binary') as HabitTargetType;
      const category = data.category || suggestCategory(name);

      const habitPayload = {
        name,
        category,
        icon: 'Sparkles',
        color: '#6366f1',
        startDate: context.todayDate,
        frequency,
        selectedWeekdays,
        targetType,
        targetQuantity: Number(data.targetQuantity) || (targetType === 'duration' ? 30 : 1),
        unitOfMeasurement: data.unitOfMeasurement || (targetType === 'duration' ? 'minutes' : 'session'),
        preferredTime: data.preferredTime,
        isArchived: false,
      };

      const habitId = await lifeOSActions.addHabit(habitPayload);
      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'create_habit',
        description: `Created habit "${name}" (${frequency}, ${habitPayload.targetQuantity} ${habitPayload.unitOfMeasurement})`,
        success: true,
        undoable: Boolean(lifeOSActions.deleteHabit),
        undoData: { habitId },
        targetView: 'habits',
      });

      return {
        reply: `Created habit "${name}" (${frequency}).`,
        actionsExecuted,
        toolResult: { success: true, habitId, habit: { id: habitId, ...habitPayload } },
      };
    }

    case 'complete_habit': {
      const { habitId, habitName, date, status = 'completed', duration, quantity, notes } = data;
      const targetDate = date || context.todayDate;
      const needle = String(habitName || '').toLowerCase();
      const habit = context.habits.find(
        (h) =>
          (habitId && h.id === habitId) ||
          (needle && (h.name.toLowerCase().includes(needle) || needle.includes(h.name.toLowerCase())))
      );

      if (!habit) {
        return {
          reply: `Could not find a habit named "${habitName}". Active habits: ${context.habits.map((h) => `"${h.name}"`).join(', ') || 'none'}.`,
          actionsExecuted: [],
          toolResult: { success: false, error: `Habit not found: ${habitName}`, availableHabits: context.habits.map((h) => h.name) },
        };
      }

      const safeStatus: HabitOccurrenceStatus = ['completed', 'partial', 'skipped', 'missed'].includes(status)
        ? status
        : 'completed';
      await lifeOSActions.recordHabitOccurrence(habit.id, targetDate, safeStatus, quantity, duration, notes);

      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'complete_habit',
        description: `Logged habit "${habit.name}" as ${safeStatus} for ${targetDate}`,
        success: true,
        undoable: safeStatus === 'completed',
        undoData: { habitId: habit.id, date: targetDate },
        targetView: 'habits',
      });

      return {
        reply: `Done! "${habit.name}" has been marked ${safeStatus} for ${targetDate}. Keep up the streak!`,
        actionsExecuted,
        toolResult: { success: true, habitId: habit.id, habitName: habit.name, date: targetDate, status: safeStatus },
      };
    }

    case 'control_timer': {
      const action = String(data.action || '').toLowerCase();
      if (action === 'start') {
        if (!lifeOSActions.startTimer) {
          return { reply: 'Focus Timer control is unavailable.', actionsExecuted: [], toolResult: { success: false, error: 'startTimer unavailable' } };
        }
        const title = String(data.title || 'Deep Focus Session').trim();
        const category = data.category || suggestCategory(title);
        lifeOSActions.startTimer({
          title,
          category,
          linkedTaskId: data.linkedTaskId,
          linkedGoalId: data.linkedGoalId,
        });
        actionsExecuted.push({
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'control_timer',
          description: `Started Focus Timer: "${title}" (${category})`,
          success: true,
          targetView: 'timer',
        });
        return {
          reply: `Started Focus Timer for "${title}" (${category}).`,
          actionsExecuted,
          toolResult: { success: true, action: 'started', title, category },
        };
      }
      if (action === 'pause' && lifeOSActions.pauseTimer) {
        lifeOSActions.pauseTimer();
        actionsExecuted.push({ id: `act-${Date.now()}`, type: 'control_timer', description: 'Paused active Focus Timer', success: true, targetView: 'timer' });
        return { reply: 'Paused your active Focus Timer.', actionsExecuted, toolResult: { success: true, action: 'paused' } };
      }
      if (action === 'resume' && lifeOSActions.resumeTimer) {
        lifeOSActions.resumeTimer();
        actionsExecuted.push({ id: `act-${Date.now()}`, type: 'control_timer', description: 'Resumed active Focus Timer', success: true, targetView: 'timer' });
        return { reply: 'Resumed your Focus Timer.', actionsExecuted, toolResult: { success: true, action: 'resumed' } };
      }
      if (action === 'stop_and_save' && lifeOSActions.stopAndSaveTimer) {
        await lifeOSActions.stopAndSaveTimer(data.notes);
        actionsExecuted.push({ id: `act-${Date.now()}`, type: 'control_timer', description: 'Stopped & saved Focus Timer session', success: true, targetView: 'timer' });
        return { reply: 'Stopped and saved your Focus Timer session.', actionsExecuted, toolResult: { success: true, action: 'stopped_and_saved' } };
      }
      if (action === 'discard' && lifeOSActions.discardTimer) {
        lifeOSActions.discardTimer();
        actionsExecuted.push({ id: `act-${Date.now()}`, type: 'control_timer', description: 'Discarded active Focus Timer', success: true, targetView: 'timer' });
        return { reply: 'Discarded the active Focus Timer.', actionsExecuted, toolResult: { success: true, action: 'discarded' } };
      }
      return {
        reply: `Unsupported timer action "${action}".`,
        actionsExecuted: [],
        toolResult: { success: false, error: `Unsupported timer action: ${action}` },
      };
    }

    case 'log_time_session': {
      if (!lifeOSActions.recordManualTime) {
        return { reply: 'Manual time logging is unavailable.', actionsExecuted: [], toolResult: { success: false, error: 'recordManualTime unavailable' } };
      }
      const title = String(data.title || 'Focus Session').trim();
      const durationMinutes = Math.max(1, Number(data.durationMinutes) || 30);
      const category = data.category || suggestCategory(title);
      const targetDate = data.date || context.todayDate;
      const endDateObj = new Date(`${targetDate}T12:00:00`);
      const startDateObj = new Date(endDateObj.getTime() - durationMinutes * 60000);

      await lifeOSActions.recordManualTime({
        title,
        category,
        startTime: startDateObj.toISOString(),
        endTime: endDateObj.toISOString(),
        durationMinutes,
        linkedTaskId: data.linkedTaskId,
        linkedGoalId: data.linkedGoalId,
        isManual: true,
        notes: data.notes || '',
      });

      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'log_time_session',
        description: `Logged ${formatDuration(durationMinutes)} for "${title}" (${category}, ${targetDate})`,
        success: true,
        targetView: 'timer',
      });

      return {
        reply: `Logged ${formatDuration(durationMinutes)} for "${title}" (${category}) on ${targetDate}.`,
        actionsExecuted,
        toolResult: { success: true, title, durationMinutes, category, date: targetDate },
      };
    }

    case 'save_daily_review': {
      if (!lifeOSActions.saveDailyReview) {
        return { reply: 'Daily review saving is unavailable.', actionsExecuted: [], toolResult: { success: false, error: 'saveDailyReview unavailable' } };
      }
      const date = data.date || context.todayDate;
      await lifeOSActions.saveDailyReview({
        date,
        whatWentWell: data.whatWentWell || '',
        whatDidNotGoWell: data.whatDidNotGoWell || '',
        delaysReason: data.delaysReason || '',
        whatLearned: data.whatLearned || '',
        tomorrowImprovement: data.tomorrowImprovement || '',
        topPriorityTomorrow: data.topPriorityTomorrow || '',
      });
      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'save_daily_review',
        description: `Saved Daily Review for ${date}`,
        success: true,
        targetView: 'history',
      });
      return {
        reply: `Saved your Daily Review for ${date}.`,
        actionsExecuted,
        toolResult: { success: true, date },
      };
    }

    case 'navigate_to_view': {
      const view = String(data.view || '').trim();
      const validViews = new Set([
        'dashboard',
        'planner',
        'tasks',
        'habits',
        'timer',
        'goals',
        'calendar',
        'analytics',
        'history',
        'settings',
        'assistant',
      ]);
      if (!validViews.has(view)) {
        return {
          reply: `Unknown view "${view}".`,
          actionsExecuted: [],
          toolResult: { success: false, error: `Invalid view: ${view}` },
        };
      }
      if (data.date && lifeOSActions.setSelectedDate) {
        lifeOSActions.setSelectedDate(String(data.date));
      }
      if (lifeOSActions.navigateToView) {
        lifeOSActions.navigateToView(view);
      }
      actionsExecuted.push({
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'navigate_to_view',
        description: `Opened ${view.charAt(0).toUpperCase() + view.slice(1)}${data.date ? ` (${data.date})` : ''}`,
        success: true,
        targetView: view,
      });
      return {
        reply: `Navigated to ${view}${data.date ? ` for ${data.date}` : ''}.`,
        actionsExecuted,
        toolResult: { success: true, view, date: data.date },
      };
    }

    case 'query_workspace': {
      const queryType = String(data.queryType || 'productivity_metrics');
      const targetDate = data.date || context.selectedDate || context.todayDate;

      if (queryType === 'daily_schedule') {
        const dayBlocks = context.scheduleBlocks
          .filter((b) => b.date === targetDate && b.status !== 'cancelled')
          .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));
        return {
          reply: `Found ${dayBlocks.length} schedule blocks for ${targetDate}.`,
          actionsExecuted: [],
          toolResult: { date: targetDate, count: dayBlocks.length, blocks: dayBlocks },
        };
      }

      if (queryType === 'free_slots') {
        const freeSlots = computeFreeSlots(targetDate, context.scheduleBlocks);
        return {
          reply: `Found ${freeSlots.length} free slots on ${targetDate}.`,
          actionsExecuted: [],
          toolResult: { date: targetDate, freeSlots },
        };
      }

      if (queryType === 'productivity_metrics') {
        const metrics = calculateCreditedWorkingTime(
          targetDate,
          context.scheduleBlocks,
          context.timeSessions,
          context.tasks
        );
        return {
          reply: `Tracked ${formatDuration(metrics.totalTrackedMinutes)} vs planned ${formatDuration(metrics.totalPlannedMinutes)} on ${targetDate}.`,
          actionsExecuted: [],
          toolResult: {
            date: targetDate,
            trackedMinutes: metrics.totalTrackedMinutes,
            plannedMinutes: metrics.totalPlannedMinutes,
            totalScheduledMinutes: metrics.totalScheduledMinutes,
            varianceMinutes: metrics.varianceMinutes,
            trackedFormatted: formatDuration(metrics.totalTrackedMinutes),
            plannedFormatted: formatDuration(metrics.totalPlannedMinutes),
            completedBlocks: metrics.blockBreakdown.filter((b) => b.status === 'completed').length,
            totalWorkBlocks: metrics.blockBreakdown.length,
            breakdown: metrics.blockBreakdown,
          },
        };
      }

      if (queryType === 'weekly_summary') {
        const dates: string[] = [];
        for (let i = 6; i >= 0; i--) {
          dates.push(formatDateIso(addDays(parseDate(context.todayDate), -i)));
        }
        const period = calculatePeriodWorkingTime(
          dates[0],
          dates[dates.length - 1],
          context.scheduleBlocks,
          context.timeSessions,
          context.tasks
        );
        const daily = dates.map((d) => {
          const m = calculateCreditedWorkingTime(d, context.scheduleBlocks, context.timeSessions, context.tasks);
          return {
            date: d,
            trackedMinutes: m.totalTrackedMinutes,
            plannedMinutes: m.totalPlannedMinutes,
          };
        });
        return {
          reply: `7-day tracked working time: ${formatDuration(period.totalTrackedMinutes)}.`,
          actionsExecuted: [],
          toolResult: {
            startDate: dates[0],
            endDate: dates[dates.length - 1],
            totalTrackedMinutes: period.totalTrackedMinutes,
            totalPlannedMinutes: period.totalPlannedMinutes,
            dailyBreakdown: daily,
          },
        };
      }

      if (queryType === 'goal_breakdown') {
        const goalsData = context.goals.map((g) => {
          const prog = calculateGoalProgress(
            g,
            context.timeSessions,
            context.tasks,
            context.occurrences,
            [],
            context.scheduleBlocks,
            context.todayDate
          );
          return {
            id: g.id,
            title: g.title,
            category: g.category,
            horizon: g.horizon,
            status: prog.status,
            startDate: g.startDate,
            targetDate: g.targetDate,
            currentValue: Number(prog.currentValue.toFixed(2)),
            targetValue: prog.targetValue,
            remaining: Number(prog.remaining.toFixed(2)),
            percentage: Number(prog.percentage.toFixed(1)),
            unit: g.unit,
            syncMethod: g.syncMethod,
            matchingTaskNames: g.matchingTaskNames,
          };
        });
        return {
          reply: `Analyzed ${goalsData.length} goals.`,
          actionsExecuted: [],
          toolResult: { goals: goalsData },
        };
      }

      if (queryType === 'habit_streaks') {
        const habitsData = context.habits
          .filter((h) => !h.isArchived)
          .map((h) => {
            const s = calculateHabitStreak(h, context.occurrences, context.todayDate);
            const doneToday = context.occurrences.some(
              (o) => o.habitId === h.id && o.date === context.todayDate && o.status === 'completed'
            );
            return {
              id: h.id,
              name: h.name,
              category: h.category,
              frequency: h.frequency,
              currentStreak: s.currentStreak,
              bestStreak: s.bestStreak,
              completedToday: doneToday,
            };
          });
        return {
          reply: `Analyzed ${habitsData.length} habits.`,
          actionsExecuted: [],
          toolResult: { habits: habitsData },
        };
      }

      if (queryType === 'pending_tasks') {
        const pending = context.tasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled');
        return {
          reply: `Found ${pending.length} pending tasks.`,
          actionsExecuted: [],
          toolResult: { count: pending.length, tasks: pending },
        };
      }

      if (queryType === 'search') {
        const term = String(data.searchTerm || '').toLowerCase();
        return {
          reply: `Searched workspace for "${term}".`,
          actionsExecuted: [],
          toolResult: {
            searchTerm: term,
            blocks: context.scheduleBlocks.filter((b) => b.title.toLowerCase().includes(term)).slice(0, 15),
            tasks: context.tasks.filter((t) => t.title.toLowerCase().includes(term)).slice(0, 15),
            goals: context.goals.filter((g) => g.title.toLowerCase().includes(term)).slice(0, 10),
            habits: context.habits.filter((h) => h.name.toLowerCase().includes(term)).slice(0, 10),
          },
        };
      }

      return {
        reply: `Completed workspace query "${queryType}".`,
        actionsExecuted: [],
        toolResult: { success: true, queryType },
      };
    }

    // Legacy local intents preserved for unit tests & direct invocation
    case 'get_daily_schedule': {
      const targetDate = data.date || context.selectedDate || context.todayDate;
      const dayBlocks = context.scheduleBlocks.filter((b) => b.date === targetDate && b.status !== 'cancelled');
      if (dayBlocks.length === 0) {
        return {
          reply: `You have no scheduled activities planned for ${targetDate === context.todayDate ? 'today' : targetDate}. Would you like to schedule your priorities?`,
          actionsExecuted: [],
          suggestedActions: ['Schedule DSA tomorrow from 6 to 7 AM', 'Build an optimal schedule for today'],
        };
      }
      const list = dayBlocks
        .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime))
        .map(
          (b) =>
            `• ${formatTimeRange(b.startTime, b.endTime, true, b.endsNextDay)}: ${b.title} [${b.category}] (${
              b.includeInWorkingTime !== false ? 'Working Time' : 'Personal'
            })`
        )
        .join('\n');
      return {
        reply: `Schedule for ${targetDate === context.todayDate ? 'today' : targetDate} (${dayBlocks.length} blocks):\n\n${list}`,
        actionsExecuted: [],
      };
    }

    case 'get_available_time_slots': {
      const targetDate = data.date || context.todayDate;
      const freeSlots = computeFreeSlots(targetDate, context.scheduleBlocks);
      return {
        reply:
          `Available free time slots on ${targetDate}:\n\n` +
          (freeSlots.length > 0
            ? freeSlots.map((s) => `• ${s.label}`).join('\n')
            : 'No open gaps remaining—your day is fully scheduled!'),
        actionsExecuted: [],
      };
    }

    case 'get_pending_tasks': {
      const pending = context.tasks.filter((t) => t.status !== 'completed');
      if (pending.length === 0) {
        return { reply: `You have no pending tasks! All planned tasks are completed.`, actionsExecuted: [] };
      }
      const list = pending
        .map((t) => `• [${t.priority.toUpperCase()}] ${t.title} (Due: ${t.dueDate || 'No date'}, Category: ${t.category})`)
        .join('\n');
      return { reply: `Pending Tasks (${pending.length} remaining):\n\n${list}`, actionsExecuted: [] };
    }

    case 'get_goal_progress': {
      if (context.goals.length === 0) {
        return {
          reply: `You have no active goals yet. Would you like to create one?`,
          actionsExecuted: [],
        };
      }
      const summaries = context.goals.map((g) => {
        const prog = calculateGoalProgress(
          g,
          context.timeSessions,
          context.tasks,
          context.occurrences,
          [],
          context.scheduleBlocks,
          context.todayDate
        );
        return `• "${g.title}": ${prog.currentValue} / ${g.targetValue} ${g.unit} (${prog.percentage.toFixed(1)}%) — ${prog.remaining} ${g.unit} remaining (Due: ${g.targetDate})`;
      });
      return { reply: `Goal Progress:\n\n${summaries.join('\n')}`, actionsExecuted: [] };
    }

    case 'get_habit_streaks': {
      if (context.habits.length === 0) {
        return { reply: `No habits registered yet.`, actionsExecuted: [] };
      }
      const list = context.habits.map((h) => {
        const streakInfo = calculateHabitStreak(h, context.occurrences, context.todayDate);
        const isDoneToday = context.occurrences.some(
          (o) => o.habitId === h.id && o.date === context.todayDate && o.status === 'completed'
        );
        return `• "${h.name}": Streak ${streakInfo.currentStreak}d (Best: ${streakInfo.bestStreak}d, Today: ${isDoneToday ? 'Done' : 'Pending'})`;
      });
      return { reply: `Habit Streaks:\n\n${list.join('\n')}`, actionsExecuted: [] };
    }

    case 'query_productivity': {
      const targetDate = data.date || context.todayDate;
      const metrics = calculateCreditedWorkingTime(
        targetDate,
        context.scheduleBlocks,
        context.timeSessions,
        context.tasks
      );
      const reply =
        `Productivity Analysis for ${targetDate === context.todayDate ? 'today' : targetDate}:\n\n` +
        `• Tracked Working Time: ${formatDuration(metrics.totalTrackedMinutes)}\n` +
        `• Planned Productive Time: ${formatDuration(metrics.totalPlannedMinutes)}\n` +
        `• Total Scheduled Activities: ${formatDuration(metrics.totalScheduledMinutes)}\n` +
        `• Variance: ${metrics.varianceMinutes >= 0 ? '+' : ''}${formatDuration(metrics.varianceMinutes)} (${metrics.varianceMinutes >= 0 ? 'Ahead of plan' : 'Behind schedule'})\n` +
        `• Completed Activities: ${metrics.blockBreakdown.filter((b) => b.status === 'completed').length} / ${metrics.blockBreakdown.length}`;
      return { reply, actionsExecuted: [] };
    }

    case 'daily_review': {
      const targetDate = data.date || context.todayDate;
      const metrics = calculateCreditedWorkingTime(
        targetDate,
        context.scheduleBlocks,
        context.timeSessions,
        context.tasks
      );
      const dayTasks = context.tasks.filter((t) => t.dueDate === targetDate || t.startDate === targetDate);
      const completedTasks = dayTasks.filter((t) => t.status === 'completed');
      const unfinishedTasks = dayTasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled');
      const completedHabits = context.occurrences.filter((o) => o.date === targetDate && o.status === 'completed');

      const reply =
        `PRODUCTIVITY REVIEW (${targetDate})\n\n` +
        `• Planned Productive Time: ${formatDuration(metrics.totalPlannedMinutes)}\n` +
        `• Completed Productive Time: ${formatDuration(metrics.totalTrackedMinutes)}\n` +
        `• Tasks Completed: ${completedTasks.length} / ${dayTasks.length || 0}\n` +
        `• Habits Completed: ${completedHabits.length}\n\n` +
        (unfinishedTasks.length > 0
          ? `Unfinished Priorities:\n` + unfinishedTasks.map((t) => `  - ${t.title} (${t.priority} priority)`).join('\n')
          : `Excellent work! All planned priorities completed.`);

      return { reply, actionsExecuted: [] };
    }

    default: {
      return {
        reply: `I understand. How else can I assist your productivity in WOLI OS?`,
        actionsExecuted: [],
        toolResult: { success: false, error: `Unknown tool: ${intent}` },
      };
    }
  }
}

/**
 * Updates a local working copy of WoliAIContext after a tool executes so multi-step
 * Gemini agent turns immediately see newly created/modified/deleted entities!
 */
function applyToolResultToWorkingContext(
  ctx: WoliAIContext,
  toolName: string,
  toolResult?: Record<string, any>
): WoliAIContext {
  if (!toolResult || toolResult.success === false) return ctx;

  const next: WoliAIContext = {
    ...ctx,
    scheduleBlocks: [...ctx.scheduleBlocks],
    tasks: [...ctx.tasks],
    goals: [...ctx.goals],
    habits: [...ctx.habits],
    occurrences: [...ctx.occurrences],
    timeSessions: [...ctx.timeSessions],
  };

  if (toolName === 'create_schedule_blocks' && Array.isArray(toolResult.createdBlocks)) {
    const now = new Date().toISOString();
    for (const b of toolResult.createdBlocks) {
      next.scheduleBlocks.push({ ...b, createdAt: now, updatedAt: now });
    }
  } else if (toolName === 'update_schedule_block' && toolResult.updated) {
    const idx = next.scheduleBlocks.findIndex((b) => b.id === toolResult.blockId);
    if (idx !== -1) next.scheduleBlocks[idx] = { ...next.scheduleBlocks[idx], ...toolResult.updated };
  } else if (toolName === 'delete_schedule_block' && toolResult.deletedBlockId) {
    next.scheduleBlocks = next.scheduleBlocks.filter((b) => b.id !== toolResult.deletedBlockId);
  } else if (toolName === 'create_task' && toolResult.task) {
    const now = new Date().toISOString();
    next.tasks.push({ ...toolResult.task, createdAt: now, updatedAt: now });
  } else if (toolName === 'update_task' && toolResult.updated) {
    const idx = next.tasks.findIndex((t) => t.id === toolResult.taskId);
    if (idx !== -1) next.tasks[idx] = { ...next.tasks[idx], ...toolResult.updated };
  } else if (toolName === 'complete_task' && toolResult.taskId) {
    const idx = next.tasks.findIndex((t) => t.id === toolResult.taskId);
    if (idx !== -1) next.tasks[idx] = { ...next.tasks[idx], status: toolResult.status };
  } else if (toolName === 'delete_task' && toolResult.deletedTaskId) {
    next.tasks = next.tasks.filter((t) => t.id !== toolResult.deletedTaskId);
  } else if (toolName === 'create_goal' && toolResult.goal) {
    const now = new Date().toISOString();
    next.goals.push({ ...toolResult.goal, createdAt: now, updatedAt: now });
  } else if (toolName === 'update_goal' && toolResult.updated) {
    const idx = next.goals.findIndex((g) => g.id === toolResult.goalId);
    if (idx !== -1) next.goals[idx] = { ...next.goals[idx], ...toolResult.updated };
  } else if (toolName === 'complete_goal' && toolResult.goalId) {
    const idx = next.goals.findIndex((g) => g.id === toolResult.goalId);
    if (idx !== -1) next.goals[idx] = { ...next.goals[idx], status: toolResult.status };
  } else if (toolName === 'delete_goal' && toolResult.deletedGoalId) {
    next.goals = next.goals.filter((g) => g.id !== toolResult.deletedGoalId);
  } else if (toolName === 'create_habit' && toolResult.habit) {
    const now = new Date().toISOString();
    next.habits.push({ ...toolResult.habit, createdAt: now, updatedAt: now });
  } else if (toolName === 'complete_habit' && toolResult.habitId) {
    const now = new Date().toISOString();
    next.occurrences.push({
      id: `occ-${toolResult.habitId}-${toolResult.date}`,
      habitId: toolResult.habitId,
      date: toolResult.date,
      status: toolResult.status,
      completedQuantity: 0,
      completedDuration: 0,
      updatedAt: now,
    });
  }

  return next;
}

export interface AgentTurnOptions {
  thinkingMode?: ThinkingMode;
  signal?: AbortSignal;
  maxSteps?: number;
  fetchImpl?: typeof fetch;
  accessCode?: string;
  onStepUpdate?: (steps: AIAgentStep[]) => void;
}

/**
 * Gemini 4 Multi-Step Agent Engine (like Gemini in Google Sheets).
 * Loops cleanly between server-side Gemini 4 (`gemini-4-hydrogen`) and local IndexedDB tool execution,
 * preserving full conversation contents & `thoughtSignature` across tool rounds.
 */
export async function runWoliAgentTurn(
  userText: string,
  history: AIAssistantMessage[],
  context: WoliAIContext,
  lifeOSActions: WoliLifeOSActions,
  options: AgentTurnOptions = {}
): Promise<WoliAIExecutionResult> {
  const cleanInput = userText.trim();
  if (!cleanInput) {
    return {
      reply: 'Please type or speak a productivity command or question.',
      actionsExecuted: [],
    };
  }

  const {
    thinkingMode = 'balanced',
    signal,
    maxSteps = 5,
    fetchImpl = fetch,
    accessCode,
    onStepUpdate,
  } = options;

  // Build alternating Gemini contents from recent non-error history
  const contents: any[] = [];
  const recentHistory = history
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.isError && m.id !== 'msg-welcome' && m.id !== 'msg-fresh')
    .slice(-10);

  for (const msg of recentHistory) {
    const role = msg.role === 'user' ? 'user' : 'model';
    if (contents.length === 0 && role !== 'user') continue;
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push({ text: msg.content });
    } else {
      contents.push({ role, parts: [{ text: msg.content }] });
    }
  }

  const last = contents[contents.length - 1];
  if (last && last.role === 'user') {
    last.parts.push({ text: cleanInput });
  } else {
    contents.push({ role: 'user', parts: [{ text: cleanInput }] });
  }

  let workingContext = context;
  const allActions: AIAssistantAction[] = [];
  const steps: AIAgentStep[] = [];
  let modelUsed = 'gemini-4-hydrogen';
  let finalReply = '';
  let conflictDetected = false;

  const notifySteps = () => {
    if (onStepUpdate) {
      onStepUpdate([...steps]);
    }
  };

  for (let stepIdx = 0; stepIdx < maxSteps; stepIdx++) {
    const snapshot = buildWorkspaceSnapshot(workingContext);

    let res: Response;
    try {
      res = await fetchImpl('/api/woli-ai/agent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAiAuthHeaders(accessCode),
        },
        signal,
        body: JSON.stringify({
          contents,
          workspaceSnapshot: snapshot,
          thinkingMode,
        }),
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return {
          reply: 'Generation stopped.',
          actionsExecuted: allActions,
          agentSteps: steps,
          modelUsed,
        };
      }
      return {
        reply: `Could not reach the WOLI AI server: ${err?.message || 'Network error'}. Make sure the app server is running and try again.`,
        actionsExecuted: allActions,
        agentSteps: steps,
        isError: true,
        retryPrompt: cleanInput,
      };
    }

    const payload = await res.json().catch(() => ({}));
    if (res.status === 401) {
      clearStoredAiAccessCode('unauthorized');
      return {
        reply: ENTER_ACCESS_CODE_MESSAGE,
        actionsExecuted: allActions,
        agentSteps: steps,
        isError: true,
        authError: true,
      };
    }

    if (!res.ok || payload.error) {
      const retryAfter = res.headers?.get?.('Retry-After');
      const errMsg =
        payload.error ||
        (res.status === 503
          ? 'AI is turned off on this deployment'
          : res.status === 429
            ? `Too many AI requests. Please wait${retryAfter ? ` ${retryAfter} seconds` : ''} and try again.`
            : res.status === 413
              ? 'Message or workspace data is too large for a single AI request.'
              : `AI request returned HTTP ${res.status}. Please try again.`);
      return {
        reply: errMsg,
        actionsExecuted: allActions,
        agentSteps: steps,
        isError: true,
        retryPrompt: cleanInput,
      };
    }

    if (payload.model) modelUsed = payload.model;

    const toolCalls: Array<{ id?: string; name: string; args: Record<string, any> }> = Array.isArray(payload.toolCalls)
      ? payload.toolCalls
      : [];

    if (toolCalls.length === 0) {
      finalReply = String(payload.text || '').trim();
      break;
    }

    // Preserve exact model turn content (including thoughtSignature & functionCall ids)
    if (payload.modelContent) {
      contents.push(payload.modelContent);
    } else {
      contents.push({
        role: 'model',
        parts: toolCalls.map((fc) => ({
          functionCall: { id: fc.id, name: fc.name, args: fc.args },
        })),
      });
    }

    const functionResponseParts: any[] = [];

    for (const fc of toolCalls) {
      const stepId = `step-${stepIdx}-${fc.name}-${Math.random().toString(36).slice(2, 6)}`;
      const stepRecord: AIAgentStep = {
        id: stepId,
        toolName: fc.name,
        label: getToolDisplayLabel(fc.name),
        status: 'running',
      };
      steps.push(stepRecord);
      notifySteps();

      try {
        const execRes = await executeWoliAIActions(fc.name, fc.args || {}, workingContext, lifeOSActions);
        if (execRes.conflictDetected) conflictDetected = true;
        if (execRes.actionsExecuted.length > 0) {
          allActions.push(...execRes.actionsExecuted);
        }

        const resultObj = execRes.toolResult || { success: true, summary: execRes.reply };
        workingContext = applyToolResultToWorkingContext(workingContext, fc.name, resultObj);

        stepRecord.status = resultObj.success === false ? 'error' : 'completed';
        stepRecord.detail =
          execRes.actionsExecuted[0]?.description ||
          (typeof execRes.reply === 'string' ? execRes.reply.split('\n')[0].slice(0, 90) : undefined);
        notifySteps();

        functionResponseParts.push({
          functionResponse: {
            ...(fc.id ? { id: fc.id } : {}),
            name: fc.name,
            response: resultObj,
          },
        });
      } catch (toolErr: any) {
        stepRecord.status = 'error';
        stepRecord.detail = toolErr?.message || 'Tool execution error';
        notifySteps();

        functionResponseParts.push({
          functionResponse: {
            ...(fc.id ? { id: fc.id } : {}),
            name: fc.name,
            response: { success: false, error: toolErr?.message || 'Tool execution failed' },
          },
        });
      }
    }

    contents.push({
      role: 'user',
      parts: functionResponseParts,
    });
  }

  if (!finalReply) {
    if (allActions.length > 0) {
      finalReply =
        `Completed ${allActions.length} workspace ${allActions.length === 1 ? 'action' : 'actions'}:\n\n` +
        allActions.map((a) => `• ${a.description}`).join('\n');
    } else {
      finalReply = 'Done! Let me know what else you would like to plan or analyze.';
    }
  }

  return {
    reply: finalReply,
    actionsExecuted: allActions,
    conflictDetected,
    agentSteps: steps,
    modelUsed,
    suggestedActions: buildContextualSuggestions(workingContext.currentView || 'dashboard', workingContext).slice(0, 3),
  };
}

/**
 * Backward-compatible entrypoint used by existing integrations & tests.
 */
export async function processWoliAIInput(
  userText: string,
  history: AIAssistantMessage[],
  context: WoliAIContext,
  lifeOSActions: WoliLifeOSActions,
  options?: AgentTurnOptions
): Promise<WoliAIExecutionResult> {
  return runWoliAgentTurn(userText, history, context, lifeOSActions, options);
}
