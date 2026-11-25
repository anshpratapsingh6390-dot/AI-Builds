import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLocalInstruction,
  executeWoliAIActions,
  runWoliAgentTurn,
  buildWorkspaceSnapshot,
  WoliAIContext,
} from './woliAIEngine.ts';
import {
  formatWorkspaceSnapshotForPrompt,
  resolveThinkingLevel,
  WOLI_AGENT_TOOLS,
  GEMINI_AGENT_MODEL,
} from '../../server/woliAgent.ts';

function createMockContext(): WoliAIContext {
  return {
    todayDate: '2026-11-02',
    selectedDate: '2026-11-02',
    currentView: 'planner',
    scheduleBlocks: [
      {
        id: 'block-1',
        title: 'Morning Study',
        date: '2026-11-02',
        startTime: '06:00',
        endTime: '07:00',
        plannedDuration: 60,
        actualDuration: 60,
        status: 'completed',
        category: 'Study',
        priority: 'medium',
        includeInWorkingTime: true,
        createdAt: '2026-11-02T06:00:00Z',
        updatedAt: '2026-11-02T07:00:00Z',
      },
    ],
    tasks: [
      {
        id: 'task-1',
        title: 'Solve LeetCode Daily',
        category: 'Coding',
        priority: 'high',
        status: 'not_started',
        dueDate: '2026-11-02',
        estimatedDuration: 60,
        actualDuration: 0,
        tags: [],
        createdAt: '2026-11-02T06:00:00Z',
        updatedAt: '2026-11-02T06:00:00Z',
      },
    ],
    goals: [
      {
        id: 'goal-1',
        title: 'Master Core DSA',
        category: 'Study',
        horizon: 'monthly',
        startDate: '2026-11-01',
        targetDate: '2026-11-30',
        priority: 'high',
        goalType: 'duration',
        targetValue: 60,
        currentValue: 1,
        unit: 'hours',
        progressMethod: 'automatic_time',
        status: 'active',
        linkedCategories: ['Study', 'Coding'],
        linkedHabitIds: [],
        linkedTaskIds: ['task-1'],
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
      },
    ],
    habits: [
      {
        id: 'habit-1',
        name: 'Technical Reading',
        category: 'Study',
        icon: 'Book',
        color: '#6366f1',
        startDate: '2026-11-01',
        frequency: 'daily',
        selectedWeekdays: [0, 1, 2, 3, 4, 5, 6],
        targetType: 'duration',
        targetQuantity: 30,
        unitOfMeasurement: 'minutes',
        isArchived: false,
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
      },
    ],
    occurrences: [
      {
        id: 'occ-1',
        habitId: 'habit-1',
        date: '2026-11-02',
        status: 'completed',
        completedQuantity: 30,
        completedDuration: 30,
        completedAt: '2026-11-02T08:00:00Z',
        updatedAt: '2026-11-02T08:00:00Z',
      },
    ],
    timeSessions: [
      {
        id: 'session-1',
        title: 'Morning Study',
        category: 'Study',
        startTime: '2026-11-02T06:00:00Z',
        endTime: '2026-11-02T07:00:00Z',
        durationMinutes: 60,
        isManual: false,
        createdAt: '2026-11-02T07:00:00Z',
      },
    ],
    dailyReviews: [],
  };
}

function createMockLifeOSActions(store: any) {
  return {
    addScheduleBlock: async (b: any) => {
      const id = `block-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      store.scheduleBlocks.push({ id, ...b });
      return id;
    },
    updateScheduleBlock: async (id: string, updates: any) => {
      const idx = store.scheduleBlocks.findIndex((b: any) => b.id === id);
      if (idx !== -1) {
        store.scheduleBlocks[idx] = { ...store.scheduleBlocks[idx], ...updates };
      }
    },
    deleteScheduleBlock: async (id: string) => {
      store.scheduleBlocks = store.scheduleBlocks.filter((b: any) => b.id !== id);
    },
    addTask: async (t: any) => {
      const id = `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      store.tasks.push({ id, ...t });
      return id;
    },
    updateTask: async (id: string, updates: any) => {
      const idx = store.tasks.findIndex((t: any) => t.id === id);
      if (idx !== -1) {
        store.tasks[idx] = { ...store.tasks[idx], ...updates };
      }
    },
    deleteTask: async (id: string) => {
      store.tasks = store.tasks.filter((t: any) => t.id !== id);
    },
    toggleTaskStatus: async (id: string) => {
      const t = store.tasks.find((task: any) => task.id === id);
      if (t) {
        t.status = t.status === 'completed' ? 'not_started' : 'completed';
      }
    },
    addGoal: async (g: any) => {
      const id = `goal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      store.goals.push({ id, ...g });
      return id;
    },
    updateGoal: async (id: string, updates: any) => {
      const idx = store.goals.findIndex((g: any) => g.id === id);
      if (idx !== -1) {
        store.goals[idx] = { ...store.goals[idx], ...updates };
      }
    },
    deleteGoal: async (id: string) => {
      store.goals = store.goals.filter((g: any) => g.id !== id);
    },
    completeGoal: async (id: string) => {
      const g = store.goals.find((goal: any) => goal.id === id);
      if (g) g.status = 'completed';
    },
    reopenGoal: async (id: string) => {
      const g = store.goals.find((goal: any) => goal.id === id);
      if (g) g.status = 'active';
    },
    addHabit: async (h: any) => {
      const id = `habit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      store.habits.push({ id, ...h });
      return id;
    },
    deleteHabit: async (id: string) => {
      store.habits = store.habits.filter((h: any) => h.id !== id);
    },
    recordHabitOccurrence: async (habitId: string, date: string, status: any) => {
      store.occurrences.push({ id: `occ-${Date.now()}`, habitId, date, status });
    },
    startTimer: (opts: any) => {
      store.activeTimer = { ...opts, isRunning: true, isPaused: false, startTime: Date.now(), elapsedBeforePause: 0 };
    },
    pauseTimer: () => {
      if (store.activeTimer) store.activeTimer.isPaused = true;
    },
    resumeTimer: () => {
      if (store.activeTimer) store.activeTimer.isPaused = false;
    },
    stopAndSaveTimer: async () => {
      store.activeTimer = null;
    },
    discardTimer: () => {
      store.activeTimer = null;
    },
    recordManualTime: async (session: any) => {
      store.timeSessions.push({ id: `session-${Date.now()}`, ...session });
    },
    saveDailyReview: async (review: any) => {
      store.dailyReviews.push({ id: `drev-${review.date}`, ...review });
    },
    navigateToView: (view: string) => {
      store.navigatedView = view;
    },
    setSelectedDate: (date: string) => {
      store.selectedDate = date;
    },
  };
}

test('TEST 1: Basic text command creates schedule block in IndexedDB', async () => {
  const context = createMockContext();
  const store = { ...context };
  const actions = createMockLifeOSActions(store);

  const parsed = parseLocalInstruction('Schedule DSA tomorrow from 6 AM to 7 AM.', context);
  assert.equal(parsed.intent, 'create_schedule_blocks');
  assert.equal(parsed.data.blocks.length, 1);
  assert.equal(parsed.data.blocks[0].title, 'DSA');
  assert.equal(parsed.data.blocks[0].date, '2026-11-03');
  assert.equal(parsed.data.blocks[0].startTime, '06:00');
  assert.equal(parsed.data.blocks[0].endTime, '07:00');
  assert.equal(parsed.data.blocks[0].includeInWorkingTime, true);

  const res = await executeWoliAIActions(parsed.intent, parsed.data, context, actions);
  assert.equal(res.actionsExecuted.length, 1);
  assert.ok(res.reply.includes('DSA'));
  assert.equal(store.scheduleBlocks.length, 2);
  assert.equal(store.scheduleBlocks[1].title, 'DSA');
});

test('TEST 2: Multiple schedule creation from single command', async () => {
  const context = createMockContext();
  const store = { ...context };
  const actions = createMockLifeOSActions(store);

  const parsed = parseLocalInstruction(
    'Kal subah 6 se 7 DSA, 10 se 11 reading aur 2 se 4 JavaScript schedule kar do.',
    context
  );
  assert.equal(parsed.intent, 'create_schedule_blocks');
  assert.equal(parsed.data.blocks.length, 3);
  assert.equal(parsed.data.blocks[0].title, 'DSA');
  assert.equal(parsed.data.blocks[0].startTime, '06:00');
  assert.equal(parsed.data.blocks[1].title, 'Reading');
  assert.equal(parsed.data.blocks[1].startTime, '10:00');
  assert.equal(parsed.data.blocks[2].title, 'JavaScript');
  assert.equal(parsed.data.blocks[2].startTime, '14:00');
  assert.equal(parsed.data.blocks[2].endTime, '16:00');

  const res = await executeWoliAIActions(parsed.intent, parsed.data, context, actions);
  assert.equal(res.actionsExecuted.length, 3);
  assert.equal(store.scheduleBlocks.length, 4);
});

test('TEST 3: Hindi command for workout creation with working time false', async () => {
  const context = createMockContext();
  const store = { ...context };
  const actions = createMockLifeOSActions(store);

  const parsed = parseLocalInstruction('Kal subah 7 baje workout schedule kar do.', context);
  assert.equal(parsed.intent, 'create_schedule_blocks');
  assert.equal(parsed.data.blocks.length, 1);
  assert.equal(parsed.data.blocks[0].title, 'Workout');
  assert.equal(parsed.data.blocks[0].category, 'Fitness');
  assert.equal(parsed.data.blocks[0].includeInWorkingTime, false);

  const res = await executeWoliAIActions(parsed.intent, parsed.data, context, actions);
  assert.equal(res.actionsExecuted.length, 1);
  assert.equal(store.scheduleBlocks.length, 2);
  assert.equal(store.scheduleBlocks[1].includeInWorkingTime, false);
});

test('TEST 4: Hinglish overnight command (10 PM to 12 AM)', async () => {
  const context = createMockContext();
  const store = { ...context };
  const actions = createMockLifeOSActions(store);

  const parsed = parseLocalInstruction(
    'Aaj raat 10 se 12 JavaScript practice karni hai, schedule kar do.',
    context
  );
  assert.equal(parsed.intent, 'create_schedule_blocks');
  assert.equal(parsed.data.blocks.length, 1);
  assert.equal(parsed.data.blocks[0].startTime, '22:00');
  assert.equal(parsed.data.blocks[0].endTime, '00:00');
  assert.equal(parsed.data.blocks[0].endsNextDay, true);

  const res = await executeWoliAIActions(parsed.intent, parsed.data, context, actions);
  assert.equal(res.actionsExecuted.length, 1);
  assert.equal(store.scheduleBlocks.length, 2);
  assert.equal(store.scheduleBlocks[1].plannedDuration, 120);
});

test('TEST 5: Reschedule / Move follow-up command', async () => {
  const context = createMockContext();
  context.scheduleBlocks.push({
    id: 'block-dsa',
    title: 'DSA',
    date: '2026-11-02',
    startTime: '06:00',
    endTime: '07:00',
    plannedDuration: 60,
    actualDuration: 0,
    status: 'scheduled',
    category: 'Coding',
    priority: 'medium',
    includeInWorkingTime: true,
    createdAt: '2026-11-02T06:00:00Z',
    updatedAt: '2026-11-02T06:00:00Z',
  });
  const store = { ...context };
  const actions = createMockLifeOSActions(store);

  const parsed = parseLocalInstruction('Move DSA to 8 AM', context);
  assert.equal(parsed.intent, 'update_schedule_block');
  assert.equal(parsed.data.newStartTime, '08:00');

  const res = await executeWoliAIActions(parsed.intent, parsed.data, context, actions);
  assert.equal(res.actionsExecuted.length, 1);
  const updated = store.scheduleBlocks.find((b: any) => b.id === 'block-dsa');
  assert.ok(updated, 'block-dsa should be found in store');
  assert.equal(updated!.startTime, '08:00');
  assert.equal(updated!.endTime, '09:00');
});

test('TEST 6: Task creation with deadline (Friday tak DBMS assignment)', async () => {
  const context = createMockContext();
  const store = { ...context };
  const actions = createMockLifeOSActions(store);

  const parsed = parseLocalInstruction(
    'Friday tak DBMS assignment complete karna hai, task bana do.',
    context
  );
  assert.equal(parsed.intent, 'create_task');
  assert.ok(parsed.data.title.toLowerCase().includes('dbms'));

  const res = await executeWoliAIActions(parsed.intent, parsed.data, context, actions);
  assert.equal(res.actionsExecuted.length, 1);
  assert.equal(store.tasks.length, 2);
  assert.ok(store.tasks[1].title.toLowerCase().includes('dbms'));
});

test('TEST 7: Productivity query retrieves real calculation without fabrication', async () => {
  const context = createMockContext();
  const store = { ...context };
  const actions = createMockLifeOSActions(store);

  const parsed = parseLocalInstruction('How much productive working time did I complete today?', context);
  assert.equal(parsed.intent, 'query_productivity');

  const res = await executeWoliAIActions(parsed.intent, parsed.data, context, actions);
  assert.ok(res.reply.includes('Tracked Working Time: 1h'));
  assert.ok(res.reply.includes('Planned Productive Time: 1h'));
});

test('TEST 8: Schedule conflict detection when times overlap', async () => {
  const context = createMockContext();
  const store = { ...context };
  const actions = createMockLifeOSActions(store);

  const parsed = parseLocalInstruction('Schedule DSA from 6 to 7 AM', context);
  const res = await executeWoliAIActions(parsed.intent, parsed.data, context, actions);

  assert.equal(res.conflictDetected, true);
  assert.ok(res.reply.includes('Morning Study'));
});

test('TEST 9: Fixed complete_task accepts taskTitle & taskId from Gemini schema without crashing', async () => {
  const context = createMockContext();
  const store = { ...context, tasks: [...context.tasks.map((t) => ({ ...t }))] };
  const actions = createMockLifeOSActions(store);

  const res = await executeWoliAIActions(
    'complete_task',
    { taskTitle: 'Solve LeetCode Daily', isCompleted: true },
    context,
    actions
  );
  assert.equal(res.actionsExecuted.length, 1);
  assert.equal(res.actionsExecuted[0].undoable, true);
  assert.equal(store.tasks[0].status, 'completed');
  assert.equal(res.toolResult?.success, true);
});

test('TEST 10: create_goal supports Daily Planner task-name auto-sync and valid status', async () => {
  const context = createMockContext();
  const store = { ...context, goals: [...context.goals] };
  const actions = createMockLifeOSActions(store);

  const res = await executeWoliAIActions(
    'create_goal',
    {
      title: 'JavaScript Project 1',
      category: 'Coding',
      targetValue: 6,
      unit: 'hours',
      horizon: 'weekly',
      syncMethod: 'daily_planner_name',
      matchingTaskNames: ['JavaScript Project 1'],
    },
    context,
    actions
  );
  assert.equal(res.actionsExecuted.length, 1);
  const created = store.goals[store.goals.length - 1];
  assert.equal(created.status, 'active');
  assert.equal(created.syncMethod, 'daily_planner_name');
  assert.equal(created.enablePlannerNameSync, true);
  assert.deepEqual(created.matchingTaskNames, ['JavaScript Project 1']);
});

test('TEST 11: Multi-step Gemini 4 agent loop preserves thoughtSignature, chains tools, and synthesizes reply', async () => {
  const context = createMockContext();
  const store: any = {
    ...context,
    scheduleBlocks: [...context.scheduleBlocks],
    tasks: [...context.tasks],
    goals: [...context.goals],
    habits: [...context.habits],
    occurrences: [...context.occurrences],
    timeSessions: [...context.timeSessions],
    dailyReviews: [],
  };
  const actions = createMockLifeOSActions(store);

  const receivedBodies: any[] = [];
  let callCount = 0;

  const mockFetch: any = async (_url: string, init: any) => {
    const body = JSON.parse(init.body);
    receivedBodies.push(body);
    callCount++;

    if (callCount === 1) {
      // Step 1: Gemini queries free slots and creates a synced goal in parallel
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          model: GEMINI_AGENT_MODEL,
          status: 'tool_calls',
          text: '',
          modelContent: {
            role: 'model',
            parts: [
              {
                thoughtSignature: 'sig-step-1',
                functionCall: {
                  id: 'fc-1',
                  name: 'query_workspace',
                  args: { queryType: 'free_slots', date: '2026-11-02' },
                },
              },
              {
                functionCall: {
                  id: 'fc-2',
                  name: 'create_goal',
                  args: {
                    title: 'React Mastery',
                    targetValue: 10,
                    unit: 'hours',
                    horizon: 'weekly',
                    syncMethod: 'daily_planner_name',
                    matchingTaskNames: ['React Mastery'],
                  },
                },
              },
            ],
          },
          toolCalls: [
            { id: 'fc-1', name: 'query_workspace', args: { queryType: 'free_slots', date: '2026-11-02' } },
            {
              id: 'fc-2',
              name: 'create_goal',
              args: {
                title: 'React Mastery',
                targetValue: 10,
                unit: 'hours',
                horizon: 'weekly',
                syncMethod: 'daily_planner_name',
                matchingTaskNames: ['React Mastery'],
              },
            },
          ],
        }),
      };
    }

    if (callCount === 2) {
      // Step 2: Gemini sees free slots & newly created goal, schedules a matching block & starts timer
      const createdGoal = store.goals.find((g: any) => g.title === 'React Mastery');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          model: GEMINI_AGENT_MODEL,
          status: 'tool_calls',
          text: '',
          modelContent: {
            role: 'model',
            parts: [
              {
                functionCall: {
                  id: 'fc-3',
                  name: 'create_schedule_blocks',
                  args: {
                    blocks: [
                      {
                        title: 'React Mastery',
                        date: '2026-11-02',
                        startTime: '09:00',
                        endTime: '11:00',
                        category: 'Coding',
                        includeInWorkingTime: true,
                        linkedGoalId: createdGoal.id,
                      },
                    ],
                  },
                },
              },
              {
                functionCall: {
                  id: 'fc-4',
                  name: 'control_timer',
                  args: { action: 'start', title: 'React Mastery', category: 'Coding' },
                },
              },
            ],
          },
          toolCalls: [
            {
              id: 'fc-3',
              name: 'create_schedule_blocks',
              args: {
                blocks: [
                  {
                    title: 'React Mastery',
                    date: '2026-11-02',
                    startTime: '09:00',
                    endTime: '11:00',
                    category: 'Coding',
                    includeInWorkingTime: true,
                    linkedGoalId: createdGoal.id,
                  },
                ],
              },
            },
            {
              id: 'fc-4',
              name: 'control_timer',
              args: { action: 'start', title: 'React Mastery', category: 'Coding' },
            },
          ],
        }),
      };
    }

    // Step 3: Final grounded response
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        model: GEMINI_AGENT_MODEL,
        status: 'completed',
        text: '**All set!** Created your **React Mastery** weekly goal (10h, synced to Daily Planner), booked **9:00–11:00 AM** in your free slot, and started your Focus Timer.',
        toolCalls: [],
      }),
    };
  };

  const observedStepSnapshots: number[] = [];
  const res = await runWoliAgentTurn(
    'Create a 10h React Mastery goal synced to my planner, schedule 2h in a free slot today, and start the timer',
    [],
    context,
    actions,
    {
      thinkingMode: 'deep',
      fetchImpl: mockFetch,
      onStepUpdate: (steps) => observedStepSnapshots.push(steps.length),
    }
  );

  assert.equal(callCount, 3);
  assert.equal(res.isError, undefined);
  assert.equal(res.modelUsed, GEMINI_AGENT_MODEL);
  assert.ok(res.reply.includes('React Mastery'));
  assert.equal(res.actionsExecuted.length, 3); // create_goal, create_schedule_block, control_timer
  assert.equal(res.agentSteps?.length, 4);
  assert.ok(observedStepSnapshots.length >= 4);

  // Verify thoughtSignature & functionResponse IDs were preserved in Step 2 request
  const step2Contents = receivedBodies[1].contents;
  assert.equal(step2Contents[1].parts[0].thoughtSignature, 'sig-step-1');
  assert.equal(step2Contents[2].parts[0].functionResponse.id, 'fc-1');
  assert.equal(step2Contents[2].parts[1].functionResponse.id, 'fc-2');

  // Verify real DB mutations occurred
  assert.ok(store.goals.some((g: any) => g.title === 'React Mastery'));
  assert.ok(store.scheduleBlocks.some((b: any) => b.title === 'React Mastery' && b.startTime === '09:00'));
  assert.equal(store.activeTimer?.title, 'React Mastery');
});

test('TEST 12: Gemini API error propagates honestly without fabricating fake answers', async () => {
  const context = createMockContext();
  const store = { ...context };
  const actions = createMockLifeOSActions(store);

  const mockFetch: any = async () => ({
    ok: false,
    status: 503,
    json: async () => ({ error: 'GEMINI_API_KEY is not configured on the server.' }),
  });

  const res = await runWoliAgentTurn('Plan my day', [], context, actions, { fetchImpl: mockFetch });
  assert.equal(res.isError, true);
  assert.equal(res.retryPrompt, 'Plan my day');
  assert.ok(res.reply.includes('GEMINI_API_KEY'));
});

test('TEST 13: Workspace snapshot & server prompt formatter produce rich accurate context', () => {
  const context = createMockContext();
  const snapshot = buildWorkspaceSnapshot(context);
  assert.equal(snapshot.workingTimeSummary.trackedMinutes, 60);
  assert.equal(snapshot.currentView, 'planner');
  assert.equal(snapshot.habits[0].completedToday, true);

  const promptText = formatWorkspaceSnapshotForPrompt(snapshot);
  assert.ok(promptText.includes('Morning Study'));
  assert.ok(promptText.includes('Solve LeetCode Daily'));
  assert.ok(promptText.includes('Master Core DSA'));
  assert.ok(promptText.includes('Technical Reading'));
  assert.ok(WOLI_AGENT_TOOLS.length >= 18);
  assert.equal(GEMINI_AGENT_MODEL, 'gemini-4-hydrogen');
  assert.ok(resolveThinkingLevel('fast'));
  assert.ok(resolveThinkingLevel('deep'));
});

