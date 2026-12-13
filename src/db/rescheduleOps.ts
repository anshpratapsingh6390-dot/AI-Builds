import { db } from './index';
import {
  isOpenTask,
  planBlockReschedule,
  planCarryOver,
  planTaskReschedule,
  reasonLabel,
  type RescheduleReason,
} from '../design/reschedule';
import type { RescheduleUndoSnapshot } from '../design/uiHelpers';
import type { ScheduleBlock, Task } from '../types';

export type RescheduleTaskResult =
  | {
      ok: true;
      toDate: string;
      movedBlock?: { id: string; startTime: string; endTime: string };
      snapshot: RescheduleUndoSnapshot;
    }
  | { ok: false; error: string };

export type RescheduleBlockResult =
  | {
      ok: true;
      toDate: string;
      startTime: string;
      endTime: string;
      snapshot: RescheduleUndoSnapshot;
    }
  | { ok: false; error: string };

export type CarryOverResult =
  | {
      ok: true;
      toDate: string;
      movedCount: number;
      unplaced: Array<{ block: ScheduleBlock; error: string }>;
      snapshot: RescheduleUndoSnapshot;
    }
  | {
      ok: false;
      error: string;
      unplaced: Array<{ block: ScheduleBlock; error: string }>;
    };

export type UndoRescheduleResult = { ok: true } | { ok: false; error: string };

/**
 * Moves a task to `toDate` in a single Dexie transaction.
 * If the task has a linked open schedule block, moves that block to the first free slot on `toDate`.
 * If either plan fails, changes nothing and returns `{ ok: false, error }`.
 */
export async function rescheduleTaskOp(params: {
  id: string;
  toDate: string;
  reason?: RescheduleReason;
  today: string;
  dayStartHour?: number;
  dayEndHour?: number;
}): Promise<RescheduleTaskResult> {
  const { id, toDate, reason, today, dayStartHour = 6, dayEndHour = 23 } = params;
  const now = new Date().toISOString();

  return db.transaction('rw', db.tasks, db.scheduleBlocks, async () => {
    const task = await db.tasks.get(id);
    if (!task) {
      return { ok: false, error: 'Task not found.' } as const;
    }
    if (!isOpenTask(task)) {
      return { ok: false, error: 'Finished or closed tasks stay where they are.' } as const;
    }
    if (toDate < today) {
      return { ok: false, error: 'Pick today or a future date.' } as const;
    }
    if (task.dueDate === toDate) {
      return { ok: false, error: 'That is where it already is.' } as const;
    }

    const taskPatch = planTaskReschedule(task, toDate, reason, now);

    let linkedBlock: ScheduleBlock | undefined;
    if (task.scheduleBlockId) {
      linkedBlock = await db.scheduleBlocks.get(task.scheduleBlockId);
    }
    if (!linkedBlock) {
      const byTask = await db.scheduleBlocks.where('linkedTaskId').equals(task.id).first();
      if (byTask) linkedBlock = byTask;
    }

    let blockPatch: Partial<ScheduleBlock> | null = null;
    let movedBlockInfo: { id: string; startTime: string; endTime: string } | undefined;
    let blocksBefore: RescheduleUndoSnapshot['blocksBefore'];

    if (
      linkedBlock &&
      linkedBlock.status !== 'completed' &&
      linkedBlock.status !== 'cancelled'
    ) {
      const allBlocks = await db.scheduleBlocks.toArray();
      const blockPlan = planBlockReschedule({
        block: linkedBlock,
        toDate,
        blocks: allBlocks,
        dayStartHour,
        dayEndHour,
        reason,
        nowIso: now,
      });
      if (!blockPlan.ok) {
        return { ok: false, error: blockPlan.error } as const;
      }
      blockPatch = blockPlan.patch;
      movedBlockInfo = {
        id: linkedBlock.id,
        startTime: blockPlan.startTime,
        endTime: blockPlan.endTime,
      };
      blocksBefore = [
        {
          id: linkedBlock.id,
          date: linkedBlock.date,
          startTime: linkedBlock.startTime,
          endTime: linkedBlock.endTime,
          status: linkedBlock.status,
          historyLength: Array.isArray(linkedBlock.rescheduleHistory)
            ? linkedBlock.rescheduleHistory.length
            : 0,
        },
      ];
    }

    const snapshot: RescheduleUndoSnapshot = {
      kind: 'task',
      taskBefore: {
        id: task.id,
        dueDate: task.dueDate,
        status: task.status,
        delayReason: task.delayReason,
        historyLength: Array.isArray(task.rescheduleHistory) ? task.rescheduleHistory.length : 0,
      },
      ...(blocksBefore ? { blocksBefore } : {}),
    };

    await db.tasks.update(task.id, {
      ...taskPatch,
      updatedAt: now,
    });

    if (linkedBlock && blockPatch) {
      await db.scheduleBlocks.update(linkedBlock.id, {
        ...blockPatch,
        updatedAt: now,
      });
    }

    return {
      ok: true,
      toDate,
      ...(movedBlockInfo ? { movedBlock: movedBlockInfo } : {}),
      snapshot,
    } as const;
  });
}

/**
 * Moves a schedule block to `toDate` (and optional `toStartTime`) in a single Dexie transaction.
 * If the block has an open linked task, updates that task's `dueDate` to `toDate`.
 * If placement fails, changes nothing and returns `{ ok: false, error }`.
 */
export async function rescheduleBlockOp(params: {
  id: string;
  toDate: string;
  toStartTime?: string;
  reason?: RescheduleReason;
  today: string;
  dayStartHour?: number;
  dayEndHour?: number;
}): Promise<RescheduleBlockResult> {
  const { id, toDate, toStartTime, reason, today, dayStartHour = 6, dayEndHour = 23 } = params;
  const now = new Date().toISOString();

  return db.transaction('rw', db.tasks, db.scheduleBlocks, async () => {
    const block = await db.scheduleBlocks.get(id);
    if (!block) {
      return { ok: false, error: 'Schedule block not found.' } as const;
    }
    if (toDate < today) {
      return { ok: false, error: 'Pick today or a future date.' } as const;
    }

    const allBlocks = await db.scheduleBlocks.toArray();
    const blockPlan = planBlockReschedule({
      block,
      toDate,
      toStartTime,
      blocks: allBlocks,
      dayStartHour,
      dayEndHour,
      reason,
      nowIso: now,
    });

    if (!blockPlan.ok) {
      return { ok: false, error: blockPlan.error } as const;
    }

    let linkedTask: Task | undefined;
    if (block.linkedTaskId) {
      const candidate = await db.tasks.get(block.linkedTaskId);
      if (candidate && isOpenTask(candidate)) {
        linkedTask = candidate;
      }
    }

    const snapshot: RescheduleUndoSnapshot = {
      kind: 'block',
      blocksBefore: [
        {
          id: block.id,
          date: block.date,
          startTime: block.startTime,
          endTime: block.endTime,
          status: block.status,
          historyLength: Array.isArray(block.rescheduleHistory) ? block.rescheduleHistory.length : 0,
        },
      ],
      ...(linkedTask
        ? {
            taskBefore: {
              id: linkedTask.id,
              dueDate: linkedTask.dueDate,
              status: linkedTask.status,
              delayReason: linkedTask.delayReason,
              historyLength: Array.isArray(linkedTask.rescheduleHistory)
                ? linkedTask.rescheduleHistory.length
                : 0,
            },
          }
        : {}),
    };

    await db.scheduleBlocks.update(block.id, {
      ...blockPlan.patch,
      updatedAt: now,
    });

    if (linkedTask && linkedTask.dueDate !== toDate) {
      await db.tasks.update(linkedTask.id, {
        dueDate: toDate,
        ...(reason ? { delayReason: reasonLabel(reason) ?? linkedTask.delayReason } : {}),
        updatedAt: now,
      });
    }

    return {
      ok: true,
      toDate,
      startTime: blockPlan.startTime,
      endTime: blockPlan.endTime,
      snapshot,
    } as const;
  });
}

/**
 * Carries over multiple slipped schedule blocks to `toDate` in a single Dexie transaction.
 * Applies all blocks that fit without overlapping and returns any unplaced blocks.
 */
export async function carryOverBlocksOp(params: {
  ids: string[];
  toDate: string;
  reason?: RescheduleReason;
  today: string;
  dayStartHour?: number;
  dayEndHour?: number;
}): Promise<CarryOverResult> {
  const { ids, toDate, reason, dayStartHour = 6, dayEndHour = 23 } = params;
  const now = new Date().toISOString();

  return db.transaction('rw', db.tasks, db.scheduleBlocks, async () => {
    const allBlocks = await db.scheduleBlocks.toArray();
    const blockById = new Map(allBlocks.map((b) => [b.id, b]));
    const idSet = new Set(ids);
    const selectedBlocks = allBlocks.filter((b) => idSet.has(b.id));

    if (selectedBlocks.length === 0) {
      return { ok: false, error: 'No blocks selected to move.', unplaced: [] } as const;
    }

    const plan = planCarryOver({
      blocksToMove: selectedBlocks,
      allBlocks,
      toDate,
      dayStartHour,
      dayEndHour,
      reason,
      nowIso: now,
    });

    const unplacedWithBlocks = plan.unplaced
      .map((u) => {
        const b = blockById.get(u.blockId);
        return b ? { block: b, error: u.error } : null;
      })
      .filter((x): x is { block: ScheduleBlock; error: string } => x !== null);

    if (plan.moved.length === 0) {
      const firstErr = unplacedWithBlocks[0]?.error || 'No free slots on that day.';
      return { ok: false, error: firstErr, unplaced: unplacedWithBlocks } as const;
    }

    const blocksBefore: NonNullable<RescheduleUndoSnapshot['blocksBefore']> = [];

    for (const item of plan.moved) {
      const orig = blockById.get(item.blockId);
      if (!orig) continue;

      blocksBefore.push({
        id: orig.id,
        date: orig.date,
        startTime: orig.startTime,
        endTime: orig.endTime,
        status: orig.status,
        historyLength: Array.isArray(orig.rescheduleHistory) ? orig.rescheduleHistory.length : 0,
      });

      await db.scheduleBlocks.update(orig.id, {
        ...item.patch,
        updatedAt: now,
      });

      if (orig.linkedTaskId) {
        const linkedTask = await db.tasks.get(orig.linkedTaskId);
        if (linkedTask && isOpenTask(linkedTask)) {
          await db.tasks.update(linkedTask.id, {
            dueDate: toDate,
            updatedAt: now,
          });
        }
      }
    }

    return {
      ok: true,
      toDate,
      movedCount: plan.moved.length,
      unplaced: unplacedWithBlocks,
      snapshot: {
        kind: 'carry_over',
        blocksBefore,
      },
    } as const;
  });
}

/**
 * Restores exact previous values (date, time, status, dueDate, delayReason, and history length)
 * from a RescheduleUndoSnapshot in one Dexie transaction.
 */
export async function undoRescheduleOp(
  snapshot: RescheduleUndoSnapshot
): Promise<UndoRescheduleResult> {
  const now = new Date().toISOString();

  return db.transaction('rw', db.tasks, db.scheduleBlocks, async () => {
    if (snapshot.taskBefore) {
      const current = await db.tasks.get(snapshot.taskBefore.id);
      if (current) {
        const trimmedHistory = Array.isArray(current.rescheduleHistory)
          ? current.rescheduleHistory.slice(0, snapshot.taskBefore.historyLength)
          : undefined;
        await db.tasks.update(current.id, {
          dueDate: snapshot.taskBefore.dueDate,
          status: snapshot.taskBefore.status,
          delayReason: snapshot.taskBefore.delayReason,
          rescheduleHistory: trimmedHistory && trimmedHistory.length > 0 ? trimmedHistory : undefined,
          updatedAt: now,
        });
      }
    }

    if (snapshot.blocksBefore && snapshot.blocksBefore.length > 0) {
      for (const prev of snapshot.blocksBefore) {
        const current = await db.scheduleBlocks.get(prev.id);
        if (current) {
          const trimmedHistory = Array.isArray(current.rescheduleHistory)
            ? current.rescheduleHistory.slice(0, prev.historyLength)
            : undefined;
          await db.scheduleBlocks.update(current.id, {
            date: prev.date,
            startTime: prev.startTime,
            endTime: prev.endTime,
            status: prev.status,
            rescheduleHistory: trimmedHistory && trimmedHistory.length > 0 ? trimmedHistory : undefined,
            updatedAt: now,
          });
        }
      }
    }

    return { ok: true } as const;
  });
}
