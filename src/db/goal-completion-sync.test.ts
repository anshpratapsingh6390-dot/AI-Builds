import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { db, initializeDatabase } from './index';
import {
  buildGoalActivityLinks,
  buildUnifiedActivityItems,
  calculateGoalProgress,
  doesBlockMatchGoalByName,
  evaluateGoalStatus,
  getGoalEffectiveProgressMethod,
  getMatchingScheduleBlocksForGoal,
  getOutOfWindowLinkedBlocksForGoal,
  isProductiveCategoryDefault,
  normalizeActivityName,
  prepareGoalCompletionPatch,
  prepareGoalReopenPatch,
  reconcileGoalActivityLinks,
} from '../utils/rules';
import { Goal, ScheduleBlock, Task, TimeSession } from '../types';

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'goal-test-1',
    title: 'Complete JavaScript Series',
    category: 'Coding',
    horizon: 'weekly',
    startDate: '2026-11-10',
    targetDate: '2026-11-25',
    priority: 'high',
    goalType: 'duration',
    targetValue: 10,
    currentValue: 0,
    unit: 'hours',
    progressMethod: 'automatic_time',
    linkedCategories: [],
    linkedHabitIds: [],
    linkedTaskIds: [],
    linkedScheduleBlockIds: [],
    status: 'active',
    createdAt: '2026-11-10T08:00:00.000Z',
    updatedAt: '2026-11-10T08:00:00.000Z',
    ...overrides,
  };
}

function makeBlock(overrides: Partial<ScheduleBlock> = {}): ScheduleBlock {
  return {
    id: 'block-1',
    title: 'JS Deep Work',
    date: '2026-11-18',
    startTime: '09:00',
    endTime: '11:00',
    plannedDuration: 120,
    actualDuration: 120,
    category: 'Coding',
    priority: 'high',
    status: 'completed',
    includeInWorkingTime: true,
    createdAt: '2026-11-18T08:00:00.000Z',
    updatedAt: '2026-11-18T11:00:00.000Z',
    ...overrides,
  };
}

test('Manual Goal Completion: records metadata & idempotent history without fabricating <100% progress', async () => {
  await db.delete();
  await db.open();
  await initializeDatabase();

  // Case A: 8h of 10h (80%) completed before deadline
  const goal = makeGoal({ id: 'goal-manual-80', linkedScheduleBlockIds: ['blk-8h'] });
  const blk8h = makeBlock({
    id: 'blk-8h',
    title: 'JavaScript Modules',
    plannedDuration: 480,
    actualDuration: 480,
    linkedGoalId: goal.id,
  });
  await db.goals.put(goal);
  await db.scheduleBlocks.put(blk8h);

  const progBefore = calculateGoalProgress(goal, [], [], [], [], [blk8h], '2026-11-18');
  assert.equal(progBefore.currentValue, 8);
  assert.equal(progBefore.percentage, 80);
  assert.equal(progBefore.status, 'active');

  const patch = prepareGoalCompletionPatch(
    goal,
    { currentValue: progBefore.currentValue, targetValue: progBefore.targetValue },
    'manual',
    '2026-11-18T15:00:00.000Z'
  );
  await db.goals.update(goal.id, patch);

  let saved = (await db.goals.get(goal.id))!;
  assert.equal(saved.status, 'completed');
  assert.equal(saved.completionType, 'manual');
  assert.equal(saved.completedByAction, true);
  assert.equal(saved.progressAtCompletion, 8);
  assert.equal(saved.targetAtCompletion, 10);
  assert.equal(saved.completionHistory?.length, 1);

  // Calling prepareGoalCompletionPatch a second time must be idempotent
  const duplicatePatch = prepareGoalCompletionPatch(
    saved,
    { currentValue: 8, targetValue: 10 },
    'manual',
    '2026-11-18T15:05:00.000Z'
  );
  assert.equal(duplicatePatch.completionHistory?.length, 1);

  // Real measured progress remains 80% (never inflated to 100%) & stays completed past deadline
  const progAfter = calculateGoalProgress(saved, [], [], [], [], [blk8h], '2026-12-05');
  assert.equal(progAfter.status, 'completed');
  assert.equal(progAfter.isCompleted, true);
  assert.equal(progAfter.currentValue, 8);
  assert.equal(progAfter.percentage, 80);
  assert.equal(progAfter.completionType, 'manual');

  // Case B: 0h of 10h (0%) manual completion preserves 0%
  const zeroGoal = makeGoal({ id: 'goal-manual-zero', targetValue: 10 });
  const zeroPatch = prepareGoalCompletionPatch(
    zeroGoal,
    { currentValue: 0, targetValue: 10 },
    'manual',
    '2026-11-18T16:00:00.000Z'
  );
  const completedZeroGoal: Goal = { ...zeroGoal, ...zeroPatch };
  const zeroProg = calculateGoalProgress(completedZeroGoal, [], [], [], [], [], '2026-11-18');
  assert.equal(zeroProg.status, 'completed');
  assert.equal(zeroProg.currentValue, 0);
  assert.equal(zeroProg.percentage, 0);
});

test('Automatic Goal Completion & Failed Goal Protection past deadline', () => {
  // Active goal reaching 10h / 10h automatically marks completed
  const activeGoal = makeGoal({ id: 'goal-auto', linkedScheduleBlockIds: ['blk-10h'] });
  const blk10h = makeBlock({
    id: 'blk-10h',
    plannedDuration: 600,
    actualDuration: 600,
    linkedGoalId: activeGoal.id,
  });

  const progAuto = calculateGoalProgress(activeGoal, [], [], [], [], [blk10h], '2026-11-18');
  assert.equal(progAuto.targetAchieved, true);
  assert.equal(progAuto.isCompleted, true);
  assert.equal(progAuto.status, 'completed');
  assert.equal(progAuto.completionType, 'automatic');
  assert.equal(progAuto.percentage, 100);

  // Persisted automatic completion stays completed even past deadline
  const autoPatch = prepareGoalCompletionPatch(
    activeGoal,
    { currentValue: progAuto.currentValue, targetValue: progAuto.targetValue },
    'automatic',
    '2026-11-18T18:00:00.000Z'
  );
  const persistedAutoGoal: Goal = { ...activeGoal, ...autoPatch };
  const afterDeadlineProg = calculateGoalProgress(persistedAutoGoal, [], [], [], [], [blk10h], '2026-12-10');
  assert.equal(afterDeadlineProg.status, 'completed');
  assert.equal(afterDeadlineProg.completionType, 'automatic');

  // Failed goal protection: a goal already marked 'failed' past deadline must NOT silently become 'completed'
  const failedGoal = makeGoal({
    id: 'goal-failed',
    startDate: '2026-11-01',
    targetDate: '2026-11-10',
    status: 'failed',
    linkedScheduleBlockIds: ['blk-late-10h'],
  });
  const lateBlk = makeBlock({
    id: 'blk-late-10h',
    date: '2026-11-09',
    plannedDuration: 600,
    actualDuration: 600,
    linkedGoalId: failedGoal.id,
  });
  const failedStatus = evaluateGoalStatus(
    failedGoal,
    { currentValue: 10, isCompleted: true },
    '2026-11-18'
  );
  assert.equal(failedStatus, 'failed');

  const failedProg = calculateGoalProgress(failedGoal, [], [], [], [], [lateBlk], '2026-11-18');
  assert.equal(failedProg.status, 'failed');
  assert.equal(failedProg.isCompleted, false);
});

test('Reopen Goal restores evaluated status & preserves completion history', async () => {
  await db.delete();
  await db.open();
  await initializeDatabase();

  const goal = makeGoal({
    id: 'goal-reopen',
    startDate: '2026-11-10',
    targetDate: '2026-11-25',
  });
  const compPatch = prepareGoalCompletionPatch(
    goal,
    { currentValue: 4, targetValue: 10 },
    'manual',
    '2026-11-18T10:00:00.000Z'
  );
  const completedGoal: Goal = { ...goal, ...compPatch };
  await db.goals.put(completedGoal);

  // Reopen inside window -> active, preserves event with reopenedAt
  const reopenPatch = prepareGoalReopenPatch(
    completedGoal,
    '2026-11-18',
    '2026-11-18T12:00:00.000Z'
  );
  await db.goals.update(goal.id, reopenPatch);

  const reopened = (await db.goals.get(goal.id))!;
  assert.equal(reopened.status, 'active');
  assert.equal(reopened.completedByAction, false);
  assert.equal(reopened.completedAt, undefined);
  assert.equal(reopened.completionHistory?.length, 1);
  assert.equal(reopened.completionHistory?.[0].reopenedAt, '2026-11-18T12:00:00.000Z');
  assert.equal(reopened.completionHistory?.[0].progressAtCompletion, 4);

  // Re-completing appends a second entry without overwriting the first
  const secondPatch = prepareGoalCompletionPatch(
    reopened,
    { currentValue: 10, targetValue: 10 },
    'automatic',
    '2026-11-19T12:00:00.000Z'
  );
  assert.equal(secondPatch.completionHistory?.length, 2);

  // Reopening a goal whose deadline already passed restores 'failed'
  const pastDeadlineCompleted: Goal = {
    ...completedGoal,
    targetDate: '2026-11-15',
  };
  const pastReopenPatch = prepareGoalReopenPatch(
    pastDeadlineCompleted,
    '2026-11-18',
    '2026-11-18T12:00:00.000Z'
  );
  assert.equal(pastReopenPatch.status, 'failed');
});

test('Daily Planner <-> Goal Sync: standalone blocks, multi-block accumulation, recurring, exclusion, edits & orphan pruning', async () => {
  await db.delete();
  await db.open();
  await initializeDatabase();

  const goal = makeGoal({
    id: 'goal-sync-1',
    startDate: '2026-11-10',
    targetDate: '2026-11-25',
    targetValue: 10,
    unit: 'hours',
    progressMethod: 'automatic_time',
    completionHistory: [
      {
        id: 'hist-prev-1',
        goalId: 'goal-sync-1',
        goalTitle: 'Complete JavaScript Series',
        completionType: 'manual',
        completedAt: '2026-11-15T10:00:00.000Z',
        reopenedAt: '2026-11-16T10:00:00.000Z',
        progressAtCompletion: 3,
        targetAtCompletion: 10,
        unit: 'hours',
      },
    ],
  });

  // 3 standalone Daily Planner blocks (no Task records): 2h, 1.5h, 2h = 5.5h
  const b1 = makeBlock({ id: 'blk-1', title: 'JS Basics', date: '2026-11-17', plannedDuration: 120, actualDuration: 120, linkedGoalId: goal.id });
  const b2 = makeBlock({ id: 'blk-2', title: 'JS Async', date: '2026-11-18', plannedDuration: 90, actualDuration: 90, linkedGoalId: goal.id });
  const b3 = makeBlock({ id: 'blk-3', title: 'JS DOM', date: '2026-11-18', startTime: '14:00', endTime: '16:00', plannedDuration: 120, actualDuration: 120, linkedGoalId: goal.id });
  // Non-working personal block (Count Toward Working Time unchecked) -> must NOT contribute
  const bExcluded = makeBlock({ id: 'blk-personal', title: 'Workout', date: '2026-11-18', plannedDuration: 60, actualDuration: 60, includeInWorkingTime: false, linkedGoalId: goal.id });
  // Future uncompleted recurring block -> must NOT contribute prematurely
  const bFutureRecurring = makeBlock({ id: 'blk-rec-future', title: 'JS Recurring', date: '2026-11-22', plannedDuration: 120, actualDuration: 0, status: 'scheduled', isRecurring: true, linkedGoalId: goal.id });

  await db.goals.put(goal);
  await db.scheduleBlocks.bulkPut([b1, b2, b3, bExcluded, bFutureRecurring]);

  const dbBlocks = await db.scheduleBlocks.toArray();
  const dbTasks = await db.tasks.toArray();
  const dbSessions = await db.timeSessions.toArray();

  // Direct IDB discovery & reconciliation
  const syncRes1 = reconcileGoalActivityLinks({
    goal,
    scheduleBlocks: dbBlocks,
    tasks: dbTasks,
    timeSessions: dbSessions,
    occurrences: [],
    milestones: [],
    referenceDateStr: '2026-11-18',
  });

  assert.equal(syncRes1.reconciledBlockIds.length, 5);
  assert.equal(syncRes1.progress.currentValue, 5.5);
  assert.equal(syncRes1.progress.percentage, 55);
  assert.equal(syncRes1.progress.remaining, 4.5);

  // Unified activity items discover standalone planner blocks cleanly
  const unified = buildUnifiedActivityItems({
    scheduleBlocks: dbBlocks,
    tasks: dbTasks,
    timeSessions: dbSessions,
    linkedScheduleBlockIds: syncRes1.reconciledBlockIds,
    linkedTaskIds: syncRes1.reconciledTaskIds,
  });
  assert.ok(unified.some((item) => item.id === 'blk-1' && item.sourceType === 'planner'));
  assert.ok(unified.some((item) => item.id === 'blk-2' && item.sourceType === 'planner'));

  // Build GoalActivityLink metadata preserving linkedAt
  const links = buildGoalActivityLinks(goal.id, syncRes1.reconciledBlockIds, syncRes1.reconciledTaskIds, [], '2026-11-18T11:00:00.000Z');
  assert.equal(links.length, 5);
  assert.equal(links[0].linkedAt, '2026-11-18T11:00:00.000Z');

  // Edit b1 duration from 2h (120m) -> 3h (180m): 6.5h (65%)
  await db.scheduleBlocks.update('blk-1', { plannedDuration: 180, actualDuration: 180 });
  const afterEditBlocks = await db.scheduleBlocks.toArray();
  const syncResAfterEdit = reconcileGoalActivityLinks({
    goal: { ...goal, linkedScheduleBlockIds: syncRes1.reconciledBlockIds },
    scheduleBlocks: afterEditBlocks,
    tasks: [],
    timeSessions: [],
    occurrences: [],
    milestones: [],
    referenceDateStr: '2026-11-18',
  });
  assert.equal(syncResAfterEdit.progress.currentValue, 6.5);
  assert.equal(syncResAfterEdit.progress.percentage, 65);

  // Delete blk-2 (1.5h) -> orphan ID pruned automatically, remaining = 5.0h (50%), completionHistory untouched
  await db.scheduleBlocks.delete('blk-2');
  const afterDeleteBlocks = await db.scheduleBlocks.toArray();
  const syncResAfterDelete = reconcileGoalActivityLinks({
    goal: { ...goal, linkedScheduleBlockIds: syncRes1.reconciledBlockIds },
    scheduleBlocks: afterDeleteBlocks,
    tasks: [],
    timeSessions: [],
    occurrences: [],
    milestones: [],
    referenceDateStr: '2026-11-18',
  });
  assert.equal(syncResAfterDelete.removedOrphanCount, 1);
  assert.ok(!syncResAfterDelete.reconciledBlockIds.includes('blk-2'));
  assert.equal(syncResAfterDelete.progress.currentValue, 5);
  assert.equal(syncResAfterDelete.progress.percentage, 50);
  assert.equal(goal.completionHistory?.length, 1);
});

test('Multi-block task linking avoids double counting while accumulating across multiple planner blocks', () => {
  const goal = makeGoal({
    id: 'goal-multi-task',
    linkedTaskIds: ['task-multi'],
    linkedScheduleBlockIds: ['mb-1', 'mb-2'],
  });
  const task: Task = {
    id: 'task-multi',
    title: 'Build Full Feature',
    category: 'Coding',
    priority: 'high',
    estimatedDuration: 240,
    actualDuration: 240, // 4h across two 2h blocks
    status: 'completed',
    linkedGoalId: goal.id,
    tags: [],
    createdAt: '2026-11-18T08:00:00.000Z',
    updatedAt: '2026-11-18T12:00:00.000Z',
  };
  const mb1 = makeBlock({
    id: 'mb-1',
    title: 'Build Full Feature (Part 1)',
    plannedDuration: 120,
    actualDuration: 120,
    linkedTaskId: task.id,
    linkedGoalId: goal.id,
  });
  const mb2 = makeBlock({
    id: 'mb-2',
    title: 'Build Full Feature (Part 2)',
    startTime: '13:00',
    endTime: '15:00',
    plannedDuration: 120,
    actualDuration: 120,
    linkedTaskId: task.id,
    linkedGoalId: goal.id,
  });
  const sess: TimeSession = {
    id: 'sess-mb1',
    title: 'Part 1 timer',
    startTime: '2026-11-18T09:00:00Z',
    endTime: '2026-11-18T11:00:00Z',
    durationMinutes: 120,
    category: 'Coding',
    linkedTaskId: task.id,
    linkedScheduleBlockId: mb1.id,
    linkedGoalId: goal.id,
    isManual: false,
    createdAt: '2026-11-18T09:00:00Z',
  };

  // Total must be 4h (240m), NOT 6h or 8h
  const prog = calculateGoalProgress(goal, [sess], [task], [], [], [mb1, mb2], '2026-11-18');
  assert.equal(prog.totalEligibleActualMinutes, 240);
  assert.equal(prog.currentValue, 4);
  assert.equal(prog.percentage, 40);
});

test('Section 11 Scenario: Task-name daily sync accumulates Day 1-4 -> auto-completes at 100% -> auto-reverts if reopened', async () => {
  await db.delete();
  await db.open();
  await initializeDatabase();

  let goal = makeGoal({
    id: 'goal-js-proj-1',
    title: 'JavaScript Project 1',
    category: 'Coding',
    horizon: 'weekly',
    startDate: '2026-11-11',
    targetDate: '2026-11-20',
    targetValue: 6,
    unit: 'hours',
    progressMethod: 'automatic_time',
    syncMethod: 'daily_planner_name',
    enablePlannerNameSync: true,
    matchingTaskNames: ['JavaScript Project 1'],
    linkedCategories: ['Coding'], // Even if legacy/extra category exists, strict daily_planner_name must NOT pull unrelated Coding tasks
  });

  // Unrelated Coding tasks that must NEVER pollute JavaScript Project 1
  const unrelated1 = makeBlock({
    id: 'blk-unrelated-1',
    title: 'JavaScript Project 2',
    date: '2026-11-12',
    plannedDuration: 180,
    actualDuration: 180,
    category: 'Coding',
    status: 'completed',
    includeInWorkingTime: true,
  });
  const unrelated2 = makeBlock({
    id: 'blk-unrelated-2',
    title: 'Review JavaScript Project 1',
    date: '2026-11-13',
    plannedDuration: 120,
    actualDuration: 120,
    category: 'Coding',
    status: 'completed',
    includeInWorkingTime: true,
  });

  // Day 1: 1h completed -> 1/6 = 16.67%
  const d1 = makeBlock({
    id: 'blk-d1',
    title: 'JavaScript Project 1',
    date: '2026-11-11',
    plannedDuration: 60,
    actualDuration: 60,
    status: 'completed',
  });

  await db.goals.put(goal);
  await db.scheduleBlocks.bulkPut([unrelated1, unrelated2, d1]);

  let blocks = await db.scheduleBlocks.toArray();
  let prog = calculateGoalProgress(goal, [], [], [], [], blocks, '2026-11-18');
  assert.equal(prog.currentValue, 1);
  assert.equal(prog.percentage, 16.67);
  assert.equal(prog.status, 'active');
  assert.equal(prog.matchedRecordsCount, 1);

  // Day 2: +2h (case-insensitive + extra spaces) -> 3/6 = 50%
  const d2 = makeBlock({
    id: 'blk-d2',
    title: '  javascript   project 1 ',
    date: '2026-11-12',
    plannedDuration: 120,
    actualDuration: 120,
    status: 'completed',
  });
  await db.scheduleBlocks.put(d2);
  blocks = await db.scheduleBlocks.toArray();
  prog = calculateGoalProgress(goal, [], [], [], [], blocks, '2026-11-18');
  assert.equal(prog.currentValue, 3);
  assert.equal(prog.percentage, 50);
  assert.equal(prog.status, 'active');

  // Day 3: +1.5h -> 4.5/6 = 75%
  const d3 = makeBlock({
    id: 'blk-d3',
    title: 'JavaScript Project 1',
    date: '2026-11-13',
    plannedDuration: 90,
    actualDuration: 90,
    status: 'completed',
  });
  await db.scheduleBlocks.put(d3);
  blocks = await db.scheduleBlocks.toArray();
  prog = calculateGoalProgress(goal, [], [], [], [], blocks, '2026-11-18');
  assert.equal(prog.currentValue, 4.5);
  assert.equal(prog.percentage, 75);
  assert.equal(prog.status, 'active');

  // Day 4: +1.5h -> 6/6 = 100% -> AUTOMATIC COMPLETED
  const d4 = makeBlock({
    id: 'blk-d4',
    title: 'JAVASCRIPT PROJECT 1',
    date: '2026-11-14',
    plannedDuration: 90,
    actualDuration: 90,
    status: 'completed',
  });
  await db.scheduleBlocks.put(d4);
  blocks = await db.scheduleBlocks.toArray();
  prog = calculateGoalProgress(goal, [], [], [], [], blocks, '2026-11-18');
  assert.equal(prog.currentValue, 6);
  assert.equal(prog.percentage, 100);
  assert.equal(prog.targetAchieved, true);
  assert.equal(prog.status, 'completed');
  assert.equal(prog.completionType, 'automatic');

  // Persist automatic completion in DB
  const compPatch = prepareGoalCompletionPatch(goal, prog, 'automatic', '2026-11-18T12:00:00.000Z');
  await db.goals.update(goal.id, compPatch);
  goal = (await db.goals.get(goal.id))!;
  assert.equal(goal.status, 'completed');
  assert.equal(goal.completionHistory?.length, 1);

  // Reopen Day 4 task (mark scheduled with 0 actualDuration) -> drops to 4.5h (75%) and AUTO-REVERTS!
  await db.scheduleBlocks.update('blk-d4', { status: 'scheduled', actualDuration: 0 });
  blocks = await db.scheduleBlocks.toArray();
  prog = calculateGoalProgress(goal, [], [], [], [], blocks, '2026-11-18');
  assert.equal(prog.currentValue, 4.5);
  assert.equal(prog.percentage, 75);
  assert.equal(prog.targetAchieved, false);
  assert.equal(prog.status, 'active');

  const revertPatch = prepareGoalReopenPatch(goal, '2026-11-18', '2026-11-18T12:05:00.000Z');
  await db.goals.update(goal.id, revertPatch);
  const revertedGoal = (await db.goals.get(goal.id))!;
  assert.equal(revertedGoal.status, 'active');
  assert.equal(revertedGoal.completionHistory?.[0].reopenedAt, '2026-11-18T12:05:00.000Z');
});

test('Multi-alias matching, date-window bounds, exclusions, edits/renames, multi-goal sharing, and no double-counting', () => {
  assert.equal(normalizeActivityName('  JS   Project   1  '), 'js project 1');

  const goal1 = makeGoal({
    id: 'goal-a',
    title: 'JavaScript Project 1',
    startDate: '2026-11-10',
    targetDate: '2026-11-20',
    targetValue: 10,
    syncMethod: 'daily_planner_name',
    enablePlannerNameSync: true,
    matchingTaskNames: [
      'JavaScript Project 1',
      'JavaScript Project 1 Development',
      'JavaScript Project 1 Debugging',
    ],
  });

  // Goal 2 intentionally tracks the same Daily Planner activity name simultaneously
  const goal2 = makeGoal({
    id: 'goal-b',
    title: 'Weekly Coding Sprint',
    startDate: '2026-11-10',
    targetDate: '2026-11-20',
    targetValue: 5,
    syncMethod: 'daily_planner_name',
    enablePlannerNameSync: true,
    matchingTaskNames: ['JavaScript Project 1'],
  });

  const blocks: ScheduleBlock[] = [
    // Eligible primary name (2h) + explicitly linked to goal1 (must NOT double count)
    makeBlock({
      id: 'm1',
      title: 'JavaScript Project 1',
      date: '2026-11-15',
      plannedDuration: 120,
      actualDuration: 120,
      status: 'completed',
      linkedGoalId: goal1.id,
    }),
    // Eligible alias 1 on same day (1h)
    makeBlock({
      id: 'm2',
      title: 'JavaScript Project 1 Development',
      date: '2026-11-15',
      plannedDuration: 60,
      actualDuration: 60,
      status: 'completed',
    }),
    // Eligible alias 2 (1.5h)
    makeBlock({
      id: 'm3',
      title: 'JavaScript Project 1 Debugging',
      date: '2026-11-18',
      plannedDuration: 90,
      actualDuration: 90,
      status: 'completed',
    }),
    // Incomplete scheduled block -> must contribute 0
    makeBlock({
      id: 'm4',
      title: 'JavaScript Project 1',
      date: '2026-11-19',
      plannedDuration: 120,
      actualDuration: 0,
      status: 'scheduled',
    }),
    // Excluded from Working Time -> must contribute 0
    makeBlock({
      id: 'm5',
      title: 'JavaScript Project 1',
      date: '2026-11-17',
      plannedDuration: 120,
      actualDuration: 120,
      status: 'completed',
      includeInWorkingTime: false,
    }),
    // Outside date window (before startDate) -> must contribute 0
    makeBlock({
      id: 'm6',
      title: 'JavaScript Project 1',
      date: '2026-11-05',
      plannedDuration: 180,
      actualDuration: 180,
      status: 'completed',
    }),
    // Non-matching similar name -> must contribute 0
    makeBlock({
      id: 'm7',
      title: 'JavaScript Project 2',
      date: '2026-11-18',
      plannedDuration: 180,
      actualDuration: 180,
      status: 'completed',
    }),
  ];

  // Timer session linked to m1 -> must deduplicate against m1 (still 2h, not 4h)
  const sess: TimeSession = {
    id: 's-m1',
    title: 'JavaScript Project 1',
    startTime: '2026-11-15T09:00:00Z',
    endTime: '2026-11-15T11:00:00Z',
    durationMinutes: 120,
    category: 'Coding',
    linkedScheduleBlockId: 'm1',
    isManual: false,
    createdAt: '2026-11-15T09:00:00Z',
  };

  assert.equal(doesBlockMatchGoalByName('JavaScript Project 1 Debugging', goal1), true);
  assert.equal(doesBlockMatchGoalByName('JavaScript Project 2', goal1), false);

  const matchedForGoal1 = getMatchingScheduleBlocksForGoal(goal1, blocks);
  // m1..m5 are inside date window (m6 out of date, m7 wrong name)
  assert.equal(matchedForGoal1.length, 5);

  const prog1 = calculateGoalProgress(goal1, [sess], [], [], [], blocks, '2026-11-18');
  // 2h + 1h + 1.5h = 4.5h (270m)
  assert.equal(prog1.totalEligibleActualMinutes, 270);
  assert.equal(prog1.currentValue, 4.5);
  assert.equal(prog1.percentage, 45);
  assert.equal(prog1.completedMatchedRecordsCount, 3); // m1, m2, m3 (m5 excluded from working time)

  // Multi-goal intentional sharing: goal2 also picks up m1 (2h / 5h = 40%) without interference from m1.linkedGoalId = goal1.id
  const prog2 = calculateGoalProgress(goal2, [sess], [], [], [], blocks, '2026-11-18');
  assert.equal(prog2.currentValue, 2);
  assert.equal(prog2.percentage, 40);

  // Rename m3 away from alias -> drops from 4.5h to 3h
  const renamedBlocks = blocks.map((b) =>
    b.id === 'm3' ? { ...b, title: 'Unrelated Refactoring' } : b
  );
  const progAfterRename = calculateGoalProgress(goal1, [sess], [], [], [], renamedBlocks, '2026-11-18');
  assert.equal(progAfterRename.currentValue, 3);
  assert.equal(progAfterRename.percentage, 30);
});

test('Regression: productive category defaults, effective progress method, and out-of-window linked block detection', () => {
  assert.equal(isProductiveCategoryDefault('Work'), true);
  assert.equal(isProductiveCategoryDefault('Study'), true);
  assert.equal(isProductiveCategoryDefault('Coding'), true);
  assert.equal(isProductiveCategoryDefault('Break'), false);
  assert.equal(isProductiveCategoryDefault('Personal'), false);
  assert.equal(isProductiveCategoryDefault('Sleep'), false);

  const durationGoal = makeGoal({
    id: 'goal-win-1',
    startDate: '2026-11-15',
    targetDate: '2026-11-20',
    linkedScheduleBlockIds: ['blk-before', 'blk-inside', 'blk-after', 'blk-cancelled'],
  });
  assert.equal(getGoalEffectiveProgressMethod(durationGoal), 'automatic_time');

  const blocks: ScheduleBlock[] = [
    makeBlock({ id: 'blk-before', date: '2026-11-10', linkedGoalId: durationGoal.id }),
    makeBlock({ id: 'blk-inside', date: '2026-11-18', linkedGoalId: durationGoal.id }),
    makeBlock({ id: 'blk-after', date: '2026-11-25', linkedGoalId: durationGoal.id }),
    makeBlock({ id: 'blk-cancelled', date: '2026-11-01', status: 'cancelled', linkedGoalId: durationGoal.id }),
    makeBlock({ id: 'blk-unlinked', date: '2026-11-01' }),
  ];

  const outOfWindow = getOutOfWindowLinkedBlocksForGoal(durationGoal, blocks);
  assert.deepEqual(
    outOfWindow.map((b) => b.id).sort(),
    ['blk-after', 'blk-before']
  );

  // Expanding the goal window to include linked blocks makes previously excluded blocks count immediately
  const expandedGoal: Goal = {
    ...durationGoal,
    startDate: '2026-11-10',
    targetDate: '2026-11-25',
  };
  assert.equal(getOutOfWindowLinkedBlocksForGoal(expandedGoal, blocks).length, 0);
  const prog = calculateGoalProgress(expandedGoal, [], [], [], [], blocks, '2026-11-18');
  // 3 non-cancelled blocks * 2h each = 6h (60%)
  assert.equal(prog.currentValue, 6);
  assert.equal(prog.percentage, 60);
});


