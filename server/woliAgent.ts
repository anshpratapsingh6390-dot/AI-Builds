import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { FunctionDeclaration } from '@google/genai';

export const GEMINI_AGENT_MODEL = 'gemini-4-hydrogen';

export interface WorkspaceSnapshot {
  todayDate: string;
  selectedDate: string;
  currentView?: string;
  activeTimer?: {
    title: string;
    category: string;
    isPaused: boolean;
    startedAt: number;
  } | null;
  categories?: string[];
  workingTimeSummary?: {
    trackedMinutes: number;
    plannedMinutes: number;
    totalScheduledMinutes: number;
    varianceMinutes: number;
    trackedFormatted: string;
    plannedFormatted: string;
    totalScheduledFormatted: string;
  };
  scheduleBlocks?: Array<{
    id: string;
    title: string;
    date: string;
    startTime: string;
    endTime: string;
    plannedDuration: number;
    actualDuration: number;
    category: string;
    priority: string;
    status: string;
    includeInWorkingTime?: boolean;
    endsNextDay?: boolean;
    linkedGoalId?: string;
    linkedTaskId?: string;
    notes?: string;
  }>;
  tasks?: Array<{
    id: string;
    title: string;
    category: string;
    priority: string;
    status: string;
    dueDate?: string;
    estimatedDuration: number;
    actualDuration: number;
    linkedGoalId?: string;
  }>;
  goals?: Array<{
    id: string;
    title: string;
    category: string;
    horizon: string;
    status: string;
    startDate: string;
    targetDate: string;
    currentValue: number;
    targetValue: number;
    percentage: number;
    unit: string;
    progressMethod: string;
    syncMethod?: string;
    matchingTaskNames?: string[];
    daysRemaining?: number;
  }>;
  habits?: Array<{
    id: string;
    name: string;
    category: string;
    frequency: string;
    targetQuantity: number;
    unitOfMeasurement: string;
    currentStreak: number;
    bestStreak: number;
    completedToday: boolean;
  }>;
  recentDailyReviews?: Array<{
    date: string;
    whatWentWell: string;
    whatDidNotGoWell: string;
    topPriorityTomorrow: string;
  }>;
}

export const WOLI_AGENT_SYSTEM_PROMPT = `You are WOLI AI — a brilliant, proactive, workspace-aware personal productivity agent embedded inside WOLI OS (similar to Gemini in Google Sheets, acting directly on the user's live productivity workspace).

You understand natural language seamlessly in English, Hindi (हिन्दी), and Hinglish, and you can reason deeply about schedules, deep work, goals, habits, time management, exam/coding preparation, and personal energy.

CORE CAPABILITIES & OPERATING RULES:
1. LIVE WORKSPACE AWARENESS:
   - You receive a live [Workspace Context] snapshot containing the user's current active view, today's date, selected date, schedule blocks (with IDs), tasks (with IDs), goals (with live progress, deadlines, and sync keywords), habits (with streaks), active timer, and today's credited working time.
   - Always ground your answers in the REAL data from [Workspace Context] and tool results. Never fabricate metrics, tasks, or schedule blocks.
   - If you need deeper data (e.g., another date's schedule, free time slots, weekly productivity trends, or searching across all records), call \`query_workspace\` FIRST before acting.

2. AUTONOMOUS MULTI-STEP AGENT EXECUTION:
   - You can invoke multiple tools in a single turn OR chain tool calls across steps (e.g. inspect free slots -> schedule multiple blocks -> create & sync a goal -> start focus timer).
   - When the user asks to plan their day, build a study routine, reorganize missed blocks, create goals with automatic Daily Planner sync, log habits, or run a focus timer — EXECUTE the real tools immediately instead of merely describing what they could do.
   - Only ask a clarifying question when the instruction is genuinely ambiguous and would cause destructive or unwanted changes.

3. WOLI OS DOMAIN RULES:
   - Schedule blocks support the full 24-hour clock (00:00 to 23:59).
   - Overnight blocks crossing midnight (e.g., 23:00 to 01:00 or 22:00 to 00:00) MUST set \`endsNextDay: true\`.
   - \`includeInWorkingTime\`:
     * TRUE by default for productive work: Coding, DSA, Study, Work, Project, Reading, Writing, Research, Design, Deep Work.
     * FALSE by default for personal/non-work activities: Workout, Gym, Meals, Lunch, Dinner, Breakfast, Fresh-up, Break, Nap, Relaxation, Commute.
     * Always obey explicit user instructions if they say to include or exclude from working time.
   - Conflict awareness: Before scheduling, check existing blocks on the target date in [Workspace Context]. If a requested time overlaps, either pick the nearest clean free slot (if user asked to "fit it in") OR schedule as requested and clearly highlight the overlap with an easy reschedule suggestion.
   - Goal-to-Daily-Planner Synchronization: When creating a duration/hours goal that the user will work on repeatedly in the Daily Planner (e.g., "JavaScript Project 1 — 6 hours"), set \`syncMethod: "daily_planner_name"\` and populate \`matchingTaskNames\` (e.g., \`["JavaScript Project 1"]\`) so completed Daily Planner blocks automatically credit progress and auto-complete the goal at 100%!
   - Goal horizons must be one of: \`weekly\`, \`monthly\`, \`six_month\`, \`yearly\`, \`custom\`.

4. RESPONSE STYLE:
   - Respond in the same language/style the user used (English, Hindi, or Hinglish).
   - Be concise, crisp, executive, and genuinely helpful — like an elite productivity strategist + Sheets-style workspace copilot.
   - Use clean Markdown formatting (bold, bullet lists, compact tables when comparing schedules or analytics).
   - After executing actions, clearly confirm what was created/updated/completed with exact times/dates/numbers, and optionally offer 1-2 smart next steps.`;

export const WOLI_AGENT_TOOLS: FunctionDeclaration[] = [
  {
    name: 'create_schedule_blocks',
    description:
      'Create one or more schedule blocks in the Daily Planner. Supports 24-hour scheduling, overnight blocks, working-time tagging, and linking to goals or tasks.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        blocks: {
          type: Type.ARRAY,
          description: 'Array of schedule blocks to create.',
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: 'Clear title of the activity (e.g. DSA Practice, JavaScript Project 1).' },
              date: { type: Type.STRING, description: 'Date in YYYY-MM-DD format.' },
              startTime: { type: Type.STRING, description: 'Start time in 24h HH:MM format (e.g. 06:00, 22:30).' },
              endTime: { type: Type.STRING, description: 'End time in 24h HH:MM format (e.g. 07:30, 00:30).' },
              category: { type: Type.STRING, description: 'Category such as Coding, Study, Work, Fitness, Personal, Health.' },
              priority: { type: Type.STRING, description: 'Priority: low, medium, high, or urgent.' },
              includeInWorkingTime: { type: Type.BOOLEAN, description: 'True if this counts toward productive working time.' },
              endsNextDay: { type: Type.BOOLEAN, description: 'True if the block crosses midnight into the next day.' },
              linkedGoalId: { type: Type.STRING, description: 'Optional existing goal ID to link.' },
              linkedTaskId: { type: Type.STRING, description: 'Optional existing task ID to link.' },
              notes: { type: Type.STRING, description: 'Optional notes or focus checklist.' },
            },
            required: ['title', 'date', 'startTime', 'endTime'],
          },
        },
      },
      required: ['blocks'],
    },
  },
  {
    name: 'update_schedule_block',
    description:
      'Update an existing schedule block (move time or date, mark completed/in_progress/cancelled, set actualDuration, change working time flag, link a goal, or edit title/notes).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        blockId: { type: Type.STRING, description: 'Exact ID of the schedule block from context if available.' },
        targetTitle: { type: Type.STRING, description: 'Title match if blockId is not known.' },
        date: { type: Type.STRING, description: 'Current date of the block (YYYY-MM-DD).' },
        newTitle: { type: Type.STRING, description: 'New title if renaming.' },
        newDate: { type: Type.STRING, description: 'New date (YYYY-MM-DD) if moving to another day.' },
        newStartTime: { type: Type.STRING, description: 'New start time in 24h HH:MM.' },
        newEndTime: { type: Type.STRING, description: 'New end time in 24h HH:MM.' },
        endsNextDay: { type: Type.BOOLEAN, description: 'True if crossing midnight.' },
        status: { type: Type.STRING, description: 'scheduled, in_progress, completed, skipped, or cancelled.' },
        actualDuration: { type: Type.NUMBER, description: 'Actual completed minutes (used when marking completed).' },
        includeInWorkingTime: { type: Type.BOOLEAN, description: 'Whether it counts toward working time.' },
        category: { type: Type.STRING, description: 'Updated category.' },
        priority: { type: Type.STRING, description: 'Updated priority: low, medium, high, urgent.' },
        linkedGoalId: { type: Type.STRING, description: 'Goal ID to link.' },
        notes: { type: Type.STRING, description: 'Updated notes.' },
      },
    },
  },
  {
    name: 'delete_schedule_block',
    description: 'Delete a scheduled block from the Daily Planner.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        blockId: { type: Type.STRING, description: 'Exact ID of the block to delete.' },
        title: { type: Type.STRING, description: 'Title of the block if blockId is unknown.' },
        date: { type: Type.STRING, description: 'Date of the block in YYYY-MM-DD.' },
      },
    },
  },
  {
    name: 'create_task',
    description: 'Create one or multiple tasks in the Tasks module.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Task title.' },
        category: { type: Type.STRING, description: 'Category e.g. Coding, Study, Work, Personal.' },
        priority: { type: Type.STRING, description: 'low, medium, high, or urgent.' },
        dueDate: { type: Type.STRING, description: 'Due date in YYYY-MM-DD.' },
        estimatedDuration: { type: Type.INTEGER, description: 'Estimated duration in minutes (default 60).' },
        linkedGoalId: { type: Type.STRING, description: 'Optional goal ID to link.' },
        description: { type: Type.STRING, description: 'Detailed notes or subtasks.' },
        tags: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Optional tags.' },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description: 'Update an existing task (title, priority, dueDate, status, category, estimatedDuration, linkedGoalId, description).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: { type: Type.STRING, description: 'Exact task ID from context.' },
        targetTitle: { type: Type.STRING, description: 'Title match if taskId is not provided.' },
        title: { type: Type.STRING, description: 'Updated task title.' },
        priority: { type: Type.STRING, description: 'low, medium, high, or urgent.' },
        status: { type: Type.STRING, description: 'not_started, in_progress, completed, skipped, cancelled.' },
        dueDate: { type: Type.STRING, description: 'New due date YYYY-MM-DD.' },
        category: { type: Type.STRING, description: 'Updated category.' },
        estimatedDuration: { type: Type.INTEGER, description: 'Estimated duration in minutes.' },
        linkedGoalId: { type: Type.STRING, description: 'Linked goal ID.' },
        description: { type: Type.STRING, description: 'Updated description.' },
      },
    },
  },
  {
    name: 'complete_task',
    description: 'Mark a task as completed or reopen it as not_started.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: { type: Type.STRING, description: 'Exact task ID if known.' },
        taskTitle: { type: Type.STRING, description: 'Task title to match if taskId is unknown.' },
        isCompleted: { type: Type.BOOLEAN, description: 'True to mark completed, false to reopen.' },
      },
      required: ['isCompleted'],
    },
  },
  {
    name: 'delete_task',
    description: 'Delete a task permanently from the Tasks module.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: { type: Type.STRING, description: 'Exact task ID.' },
        taskTitle: { type: Type.STRING, description: 'Title match if ID is unknown.' },
      },
    },
  },
  {
    name: 'create_goal',
    description:
      'Create a new Goal in the Goals module. Supports automatic Daily Planner task-name synchronization via syncMethod="daily_planner_name" and matchingTaskNames.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Goal title.' },
        category: { type: Type.STRING, description: 'Category e.g. Coding, Study, Work, Health, Personal.' },
        targetValue: { type: Type.NUMBER, description: 'Numeric target (e.g. 10 for 10 hours).' },
        unit: { type: Type.STRING, description: 'Measurement unit e.g. hours, tasks, sessions, days.' },
        horizon: { type: Type.STRING, description: 'weekly, monthly, six_month, yearly, or custom.' },
        progressMethod: {
          type: Type.STRING,
          description: 'automatic_time, automatic_tasks, automatic_habits, milestones, or manual.',
        },
        syncMethod: {
          type: Type.STRING,
          description: 'daily_planner_name (auto-matches Daily Planner blocks by name), manual_links, or category.',
        },
        matchingTaskNames: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Keywords / task titles in Daily Planner that automatically count toward this goal.',
        },
        startDate: { type: Type.STRING, description: 'Start date YYYY-MM-DD (defaults to today).' },
        targetDate: { type: Type.STRING, description: 'Deadline date YYYY-MM-DD.' },
        priority: { type: Type.STRING, description: 'low, medium, high, or urgent.' },
        notes: { type: Type.STRING, description: 'Optional goal plan or notes.' },
      },
      required: ['title', 'targetValue', 'unit'],
    },
  },
  {
    name: 'update_goal',
    description: 'Update an existing goal (deadline, targetValue, currentValue for manual goals, sync keywords, status, notes).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        goalId: { type: Type.STRING, description: 'Exact goal ID.' },
        goalTitle: { type: Type.STRING, description: 'Goal title match if goalId is unknown.' },
        title: { type: Type.STRING, description: 'Updated title.' },
        targetDate: { type: Type.STRING, description: 'New deadline YYYY-MM-DD.' },
        targetValue: { type: Type.NUMBER, description: 'New target value.' },
        currentValue: { type: Type.NUMBER, description: 'Updated manual progress value.' },
        matchingTaskNames: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Updated Daily Planner task-name matching keywords.',
        },
        syncMethod: { type: Type.STRING, description: 'daily_planner_name, manual_links, or category.' },
        status: { type: Type.STRING, description: 'active, paused, archived.' },
        notes: { type: Type.STRING, description: 'Updated notes.' },
      },
    },
  },
  {
    name: 'complete_goal',
    description: 'Manually mark a goal as completed (or reopen a completed goal).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        goalId: { type: Type.STRING, description: 'Exact goal ID.' },
        goalTitle: { type: Type.STRING, description: 'Goal title match if ID is unknown.' },
        reopen: { type: Type.BOOLEAN, description: 'If true, reopens a completed goal instead of completing it.' },
        notes: { type: Type.STRING, description: 'Optional completion reflection note.' },
      },
    },
  },
  {
    name: 'delete_goal',
    description: 'Delete a goal from the Goals module.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        goalId: { type: Type.STRING, description: 'Exact goal ID.' },
        goalTitle: { type: Type.STRING, description: 'Goal title match if ID is unknown.' },
      },
    },
  },
  {
    name: 'create_habit',
    description: 'Create a new recurring habit in the Habits module.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: 'Habit name (e.g. Morning Meditation, Technical Reading).' },
        category: { type: Type.STRING, description: 'Category e.g. Health, Study, Coding, Personal.' },
        frequency: { type: Type.STRING, description: 'daily, weekdays, weekends, or custom_days.' },
        targetType: { type: Type.STRING, description: 'binary, duration, quantity, or count.' },
        targetQuantity: { type: Type.NUMBER, description: 'Target amount (e.g. 30 for 30 minutes, 1 for binary).' },
        unitOfMeasurement: { type: Type.STRING, description: 'Unit e.g. minutes, pages, reps, session.' },
        preferredTime: { type: Type.STRING, description: 'Optional preferred time HH:MM.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'complete_habit',
    description: 'Log a habit occurrence as completed, partial, skipped, or missed for a given date.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        habitId: { type: Type.STRING, description: 'Exact habit ID if known.' },
        habitName: { type: Type.STRING, description: 'Habit name to match.' },
        date: { type: Type.STRING, description: 'Date YYYY-MM-DD (defaults to today).' },
        status: { type: Type.STRING, description: 'completed (default), partial, skipped, or missed.' },
        duration: { type: Type.NUMBER, description: 'Optional completed minutes.' },
        quantity: { type: Type.NUMBER, description: 'Optional completed quantity.' },
        notes: { type: Type.STRING, description: 'Optional note.' },
      },
      required: ['habitName'],
    },
  },
  {
    name: 'control_timer',
    description: 'Start, pause, resume, stop & save, or discard the live WOLI OS Focus Timer.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'start, pause, resume, stop_and_save, or discard.' },
        title: { type: Type.STRING, description: 'Focus session title (required when action is start).' },
        category: { type: Type.STRING, description: 'Category for the timer session (e.g. Coding, Study, Work).' },
        linkedTaskId: { type: Type.STRING, description: 'Optional task ID to link.' },
        linkedGoalId: { type: Type.STRING, description: 'Optional goal ID to link.' },
        notes: { type: Type.STRING, description: 'Optional notes when stopping and saving.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'log_time_session',
    description: 'Record a manual completed time tracking session.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Session title.' },
        durationMinutes: { type: Type.INTEGER, description: 'Duration in minutes.' },
        category: { type: Type.STRING, description: 'Category e.g. Coding, Study, Work.' },
        date: { type: Type.STRING, description: 'Date YYYY-MM-DD (defaults to today).' },
        linkedTaskId: { type: Type.STRING, description: 'Optional task ID.' },
        linkedGoalId: { type: Type.STRING, description: 'Optional goal ID.' },
        notes: { type: Type.STRING, description: 'Optional session reflection notes.' },
      },
      required: ['title', 'durationMinutes'],
    },
  },
  {
    name: 'save_daily_review',
    description: 'Create or update the user Daily Review journal entry for a date.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: { type: Type.STRING, description: 'Date YYYY-MM-DD (defaults to today).' },
        whatWentWell: { type: Type.STRING, description: 'Highlights and wins from the day.' },
        whatDidNotGoWell: { type: Type.STRING, description: 'Friction points or missed blocks.' },
        delaysReason: { type: Type.STRING, description: 'Root causes of delays if any.' },
        whatLearned: { type: Type.STRING, description: 'Key insights learned.' },
        tomorrowImprovement: { type: Type.STRING, description: 'How tomorrow can improve.' },
        topPriorityTomorrow: { type: Type.STRING, description: 'Single highest-leverage priority for tomorrow.' },
      },
    },
  },
  {
    name: 'query_workspace',
    description:
      'Inspect live WOLI OS data on demand: schedule for any date or range, free time slots, detailed productivity analytics, goal progress breakdown, habit streaks, or full-text search across workspace entities.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        queryType: {
          type: Type.STRING,
          description:
            'One of: daily_schedule, free_slots, productivity_metrics, weekly_summary, goal_breakdown, habit_streaks, pending_tasks, search.',
        },
        date: { type: Type.STRING, description: 'Target date YYYY-MM-DD (defaults to selectedDate or today).' },
        searchTerm: { type: Type.STRING, description: 'Keyword when queryType is search.' },
      },
      required: ['queryType'],
    },
  },
  {
    name: 'navigate_to_view',
    description: 'Navigate the WOLI OS interface to a specific module view and optionally switch the active selected date.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        view: {
          type: Type.STRING,
          description: 'dashboard, planner, tasks, habits, timer, goals, calendar, analytics, history, settings, or assistant.',
        },
        date: { type: Type.STRING, description: 'Optional YYYY-MM-DD date to select in the app header.' },
      },
      required: ['view'],
    },
  },
];

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function formatWorkspaceSnapshotForPrompt(snapshot?: WorkspaceSnapshot): string {
  if (!snapshot) return '';
  const lines: string[] = [];
  lines.push(`Today: ${snapshot.todayDate} | Selected Date: ${snapshot.selectedDate || snapshot.todayDate} | Active View: ${snapshot.currentView || 'dashboard'}`);

  if (snapshot.activeTimer) {
    lines.push(
      `Active Focus Timer: "${snapshot.activeTimer.title}" (${snapshot.activeTimer.category}, ${snapshot.activeTimer.isPaused ? 'PAUSED' : 'RUNNING'})`
    );
  }

  if (snapshot.workingTimeSummary) {
    const w = snapshot.workingTimeSummary;
    lines.push(
      `Today's Working Time: Tracked ${w.trackedFormatted} / Planned ${w.plannedFormatted} (Total Scheduled: ${w.totalScheduledFormatted}, Variance: ${w.varianceMinutes >= 0 ? '+' : ''}${w.varianceMinutes}m)`
    );
  }

  if (snapshot.categories && snapshot.categories.length > 0) {
    lines.push(`Categories: ${snapshot.categories.join(', ')}`);
  }

  if (snapshot.scheduleBlocks && snapshot.scheduleBlocks.length > 0) {
    lines.push(`Schedule Blocks (${snapshot.scheduleBlocks.length} relevant):`);
    for (const b of snapshot.scheduleBlocks.slice(0, 30)) {
      lines.push(
        `  - [id:${b.id}] ${b.date} ${b.startTime}-${b.endTime}${b.endsNextDay ? ' (+1d)' : ''}: "${b.title}" | ${b.category} | status:${b.status} | workTime:${b.includeInWorkingTime !== false}${b.linkedGoalId ? ` | goalId:${b.linkedGoalId}` : ''}`
      );
    }
  } else {
    lines.push(`Schedule Blocks: None scheduled on ${snapshot.selectedDate || snapshot.todayDate}.`);
  }

  if (snapshot.tasks && snapshot.tasks.length > 0) {
    lines.push(`Tasks (${snapshot.tasks.length} active/recent):`);
    for (const t of snapshot.tasks.slice(0, 25)) {
      lines.push(
        `  - [id:${t.id}] "${t.title}" | ${t.status} | priority:${t.priority} | cat:${t.category} | due:${t.dueDate || 'none'} | est:${t.estimatedDuration}m${t.linkedGoalId ? ` | goalId:${t.linkedGoalId}` : ''}`
      );
    }
  }

  if (snapshot.goals && snapshot.goals.length > 0) {
    lines.push(`Goals (${snapshot.goals.length}):`);
    for (const g of snapshot.goals.slice(0, 20)) {
      const syncInfo = g.syncMethod === 'daily_planner_name' && g.matchingTaskNames?.length
        ? ` | plannerSync:[${g.matchingTaskNames.join(', ')}]`
        : '';
      lines.push(
        `  - [id:${g.id}] "${g.title}" | ${g.status} | ${g.currentValue}/${g.targetValue} ${g.unit} (${g.percentage.toFixed(1)}%) | ${g.horizon} | ${g.startDate}..${g.targetDate}${syncInfo}`
      );
    }
  }

  if (snapshot.habits && snapshot.habits.length > 0) {
    lines.push(`Habits (${snapshot.habits.length}):`);
    for (const h of snapshot.habits.slice(0, 20)) {
      lines.push(
        `  - [id:${h.id}] "${h.name}" | ${h.category} | ${h.frequency} | streak:${h.currentStreak}d (best:${h.bestStreak}d) | today:${h.completedToday ? 'DONE' : 'PENDING'}`
      );
    }
  }

  if (snapshot.recentDailyReviews && snapshot.recentDailyReviews.length > 0) {
    lines.push(`Recent Reviews:`);
    for (const r of snapshot.recentDailyReviews.slice(0, 3)) {
      lines.push(`  - ${r.date}: topPriorityTomorrow="${r.topPriorityTomorrow || ''}", wins="${(r.whatWentWell || '').slice(0, 100)}"`);
    }
  }

  return lines.join('\n');
}

export async function callGeminiWithRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 2
): Promise<T> {
  let lastErr: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const status = err?.status || err?.code || 0;
      const msg = String(err?.message || '').toLowerCase();
      const isRetryable =
        status === 429 ||
        status === 500 ||
        status === 503 ||
        msg.includes('rate limit') ||
        msg.includes('overloaded') ||
        msg.includes('temporarily unavailable') ||
        msg.includes('econnreset');

      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      const delayMs = 600 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

export function resolveThinkingLevel(mode?: string): ThinkingLevel {
  if (mode === 'deep') return ThinkingLevel.HIGH;
  if (mode === 'fast') return ThinkingLevel.LOW;
  return ThinkingLevel.MEDIUM;
}

export interface AgentTurnRequest {
  contents: any[];
  workspaceSnapshot?: WorkspaceSnapshot;
  thinkingMode?: 'fast' | 'balanced' | 'deep';
}

export async function executeGeminiAgentTurn(
  ai: GoogleGenAI,
  req: AgentTurnRequest
) {
  const snapshotText = formatWorkspaceSnapshotForPrompt(req.workspaceSnapshot);
  const fullSystemInstruction = snapshotText
    ? `${WOLI_AGENT_SYSTEM_PROMPT}\n\n[LIVE WORKSPACE CONTEXT]\n${snapshotText}`
    : WOLI_AGENT_SYSTEM_PROMPT;

  const thinkingLevel = resolveThinkingLevel(req.thinkingMode);

  const response = await callGeminiWithRetry(() =>
    ai.models.generateContent({
      model: GEMINI_AGENT_MODEL,
      contents: req.contents,
      config: {
        systemInstruction: fullSystemInstruction,
        tools: [{ functionDeclarations: WOLI_AGENT_TOOLS }],
        thinkingConfig: {
          thinkingLevel,
        },
      },
    })
  );

  const candidate = response.candidates?.[0];
  const modelContent = candidate?.content || null;
  const parts = modelContent?.parts || [];

  const toolCalls: Array<{ id?: string; name: string; args: Record<string, any> }> = [];
  const seenKeys = new Set<string>();

  if (Array.isArray(response.functionCalls)) {
    for (const fc of response.functionCalls) {
      if (!fc?.name) continue;
      const key = `${fc.id || ''}:${fc.name}:${JSON.stringify(fc.args || {})}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        toolCalls.push({
          id: fc.id,
          name: fc.name,
          args: (fc.args as Record<string, any>) || {},
        });
      }
    }
  }

  let text = '';
  for (const part of parts as any[]) {
    if (part.text && !part.thought) {
      text += part.text;
    }
    if (part.functionCall?.name) {
      const fc = part.functionCall;
      const key = `${fc.id || ''}:${fc.name}:${JSON.stringify(fc.args || {})}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        toolCalls.push({
          id: fc.id,
          name: fc.name,
          args: (fc.args as Record<string, any>) || {},
        });
      }
    }
  }

  const finalText = text.trim() || (toolCalls.length === 0 ? response.text?.trim() || '' : '');

  return {
    model: GEMINI_AGENT_MODEL,
    status: toolCalls.length > 0 ? ('tool_calls' as const) : ('completed' as const),
    text: finalText,
    toolCalls,
    modelContent,
  };
}
