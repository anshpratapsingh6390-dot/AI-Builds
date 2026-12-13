import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { db, exportFullBackup, restoreFromBackup } from './index';
import {
  carryOverBlocksOp,
  rescheduleBlockOp,
  rescheduleTaskOp,
  undoRescheduleOp,
} from './rescheduleOps';
import { checkTimeOverlap } from '../utils/dateUtils';
import type { ScheduleBlock, Task } from '../types';

function makeTask(overrides: Partial<Task> = {}): Task {
  const now = '2026-12-10T09:00:00.000Z';
  return {
    id: overrides.id ?? `task-${Math.random().toString(36).slice(2, 8)}`,
    title: 'Write design doc',
    dueDate: '2026-12-11',
    priority: 'medium',
    status: 'not_started',
    category: 'Work',
    estimatedDuration: 60,
    actualDuration: 0,
    tags: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeBlock(overrides: Partial<ScheduleBlock> = {}): ScheduleBlock {
  const now = '2026-12-10T09:00:00.000Z';
  return {
    id: overrides.id ?? `block-${Math.random().toString(36).slice(2, 8)}`,
    title: 'Deep work',
    date: '2026-12-11',
    startTime: '09:00',
    endTime: '10:00',
    plannedDuration: 60,
    actualDuration: 0,
    category: 'Work',
    priority: 'medium',
    status: 'scheduled',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function resetTables() {
  await db.tasks.clear();
  await db.scheduleBlocks.clear();
}

test('rescheduleTaskOp moves linked block in sync and undo restores exact prior state', async () => {
  await resetTables();
  const block = makeBlock({
    id: 'blk-sync-1',
    date: '2026-12-11',
    startTime: '09:00',
    endTime: '10:00',
    linkedTaskId: 'task-sync-1',
  });
  const task = makeTask({
    id: 'task-sync-1',
    dueDate: '2026-12-11',
    scheduleBlockId: 'blk-sync-1',
  });
  await db.scheduleBlocks.put(block);
  await db.tasks.put(task);

  const res = await rescheduleTaskOp({
    id: 'task-sync-1',
    toDate: '2026-12-13',
    reason: 'no_time',
    today: '2026-12-12',
    dayStartHour: 6,
    dayEndHour: 23,
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  const updatedTask = await db.tasks.get('task-sync-1');
  const updatedBlock = await db.scheduleBlocks.get('blk-sync-1');
  assert.equal(updatedTask?.dueDate, '2026-12-13');
  assert.equal(updatedTask?.rescheduleHistory?.length, 1);
  assert.equal(updatedTask?.rescheduleHistory?.[0].reason, 'no_time');
  assert.equal(updatedBlock?.date, '2026-12-13');
  assert.equal(updatedBlock?.rescheduleHistory?.length, 1);

  // Undo restores exact previous values and removes the history entry
  const undoRes = await undoRescheduleOp(res.snapshot);
  assert.equal(undoRes.ok, true);

  const restoredTask = await db.tasks.get('task-sync-1');
  const restoredBlock = await db.scheduleBlocks.get('blk-sync-1');
  assert.equal(restoredTask?.dueDate, '2026-12-11');
  assert.equal(restoredTask?.rescheduleHistory, undefined);
  assert.equal(restoredBlock?.date, '2026-12-11');
  assert.equal(restoredBlock?.startTime, '09:00');
  assert.equal(restoredBlock?.endTime, '10:00');
  assert.equal(restoredBlock?.rescheduleHistory, undefined);
});

test('rescheduleTaskOp is atomic: failed linked block placement changes nothing', async () => {
  await resetTables();
  // Fill entire target day 08:00-10:00 so a 120-min block cannot fit inside 08:00-10:00 window
  await db.scheduleBlocks.put(
    makeBlock({
      id: 'blk-blocker',
      title: 'Full day workshop',
      date: '2026-12-13',
      startTime: '08:00',
      endTime: '10:00',
      plannedDuration: 120,
    })
  );
  await db.scheduleBlocks.put(
    makeBlock({
      id: 'blk-linked-fail',
      date: '2026-12-11',
      startTime: '08:00',
      endTime: '10:00',
      plannedDuration: 120,
      linkedTaskId: 'task-linked-fail',
    })
  );
  await db.tasks.put(
    makeTask({
      id: 'task-linked-fail',
      dueDate: '2026-12-11',
      scheduleBlockId: 'blk-linked-fail',
    })
  );

  const res = await rescheduleTaskOp({
    id: 'task-linked-fail',
    toDate: '2026-12-13',
    today: '2026-12-12',
    dayStartHour: 8,
    dayEndHour: 10,
  });

  assert.equal(res.ok, false);
  const unchangedTask = await db.tasks.get('task-linked-fail');
  const unchangedBlock = await db.scheduleBlocks.get('blk-linked-fail');
  assert.equal(unchangedTask?.dueDate, '2026-12-11');
  assert.equal(unchangedTask?.rescheduleHistory, undefined);
  assert.equal(unchangedBlock?.date, '2026-12-11');
});

test('rescheduleBlockOp syncs linked open task dueDate and rejects overlaps without changes', async () => {
  await resetTables();
  await db.scheduleBlocks.put(
    makeBlock({
      id: 'blk-existing',
      title: 'Morning standup',
      date: '2026-12-14',
      startTime: '09:00',
      endTime: '10:00',
      plannedDuration: 60,
    })
  );
  await db.scheduleBlocks.put(
    makeBlock({
      id: 'blk-move',
      title: 'Feature work',
      date: '2026-12-11',
      startTime: '09:00',
      endTime: '10:00',
      plannedDuration: 60,
      linkedTaskId: 'task-move',
    })
  );
  await db.tasks.put(
    makeTask({
      id: 'task-move',
      dueDate: '2026-12-11',
      scheduleBlockId: 'blk-move',
    })
  );

  // Explicit colliding time fails cleanly
  const collide = await rescheduleBlockOp({
    id: 'blk-move',
    toDate: '2026-12-14',
    toStartTime: '09:30',
    today: '2026-12-12',
  });
  assert.equal(collide.ok, false);
  assert.equal((await db.scheduleBlocks.get('blk-move'))?.date, '2026-12-11');
  assert.equal((await db.tasks.get('task-move'))?.dueDate, '2026-12-11');

  // Auto-slot succeeds and updates linked open task dueDate
  const moved = await rescheduleBlockOp({
    id: 'blk-move',
    toDate: '2026-12-14',
    today: '2026-12-12',
  });
  assert.equal(moved.ok, true);
  const blockAfter = await db.scheduleBlocks.get('blk-move');
  const taskAfter = await db.tasks.get('task-move');
  assert.equal(blockAfter?.date, '2026-12-14');
  assert.equal(taskAfter?.dueDate, '2026-12-14');
});

test('carryOverBlocksOp moves 3 slipped blocks to today with zero overlaps verified by checkTimeOverlap', async () => {
  await resetTables();
  // Existing block today 09:00 - 10:30
  await db.scheduleBlocks.put(
    makeBlock({
      id: 'blk-today-fixed',
      title: 'Already planned',
      date: '2026-12-12',
      startTime: '09:00',
      endTime: '10:30',
      plannedDuration: 90,
    })
  );

  // Three slipped blocks from yesterday
  const slipped = [
    makeBlock({ id: 'slip-1', title: 'Slip A', date: '2026-12-11', startTime: '09:00', endTime: '10:00', plannedDuration: 60 }),
    makeBlock({ id: 'slip-2', title: 'Slip B', date: '2026-12-11', startTime: '10:00', endTime: '11:30', plannedDuration: 90 }),
    makeBlock({ id: 'slip-3', title: 'Slip C', date: '2026-12-11', startTime: '14:00', endTime: '15:00', plannedDuration: 60 }),
  ];
  await db.scheduleBlocks.bulkPut(slipped);

  const res = await carryOverBlocksOp({
    ids: slipped.map((b) => b.id),
    toDate: '2026-12-12',
    reason: 'no_time',
    today: '2026-12-12',
    dayStartHour: 6,
    dayEndHour: 23,
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.movedCount, 3);
  assert.equal(res.unplaced.length, 0);

  const todayBlocks = (await db.scheduleBlocks.where('date').equals('2026-12-12').toArray());
  assert.equal(todayBlocks.length, 4);

  // Pairwise checkTimeOverlap must be false for every pair
  for (let i = 0; i < todayBlocks.length; i++) {
    for (let j = i + 1; j < todayBlocks.length; j++) {
      const a = todayBlocks[i];
      const b = todayBlocks[j];
      assert.equal(
        checkTimeOverlap(a.startTime, a.endTime, b.startTime, b.endTime, false, false),
        false,
        `Blocks ${a.id} (${a.startTime}-${a.endTime}) and ${b.id} (${b.startTime}-${b.endTime}) overlapped`
      );
    }
  }

  // Undo restores all 3 blocks to yesterday
  await undoRescheduleOp(res.snapshot);
  const afterUndo = await db.scheduleBlocks.where('date').equals('2026-12-12').toArray();
  assert.equal(afterUndo.length, 1);
  assert.equal(afterUndo[0].id, 'blk-today-fixed');
});

test('exportFullBackup and restoreFromBackup preserve rescheduleHistory on tasks and blocks', async () => {
  await resetTables();
  const task = makeTask({
    id: 'task-backup-hist',
    dueDate: '2026-12-15',
    rescheduleHistory: [
      { from: '2026-12-11', to: '2026-12-13', at: '2026-12-12T10:00:00.000Z', reason: 'no_time' },
      { from: '2026-12-13', to: '2026-12-15', at: '2026-12-12T11:00:00.000Z', reason: 'blocked' },
    ],
  });
  const block = makeBlock({
    id: 'block-backup-hist',
    date: '2026-12-15',
    rescheduleHistory: [
      {
        from: '2026-12-11',
        to: '2026-12-15',
        at: '2026-12-12T10:30:00.000Z',
        reason: 'low_energy',
      },
    ],
  });
  await db.tasks.put(task);
  await db.scheduleBlocks.put(block);

  const backup = await exportFullBackup();
  await resetTables();
  assert.equal(await db.tasks.count(), 0);

  const restored = await restoreFromBackup(backup, 'replace');
  assert.equal(restored.success, true);

  const tAfter = await db.tasks.get('task-backup-hist');
  const bAfter = await db.scheduleBlocks.get('block-backup-hist');
  assert.equal(tAfter?.rescheduleHistory?.length, 2);
  assert.equal(tAfter?.rescheduleHistory?.[1].reason, 'blocked');
  assert.equal(bAfter?.rescheduleHistory?.length, 1);
  assert.equal(bAfter?.rescheduleHistory?.[0].to, '2026-12-15');
});
