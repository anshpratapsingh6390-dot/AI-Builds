import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ScheduleBlock, Task } from '../types';
import { findFreeSlot, getCatchUpItems, planBlockReschedule, planCarryOver, planTaskReschedule, quickTargets } from './reschedule.ts';

const NOW = '2026-12-12T10:00:00.000Z';

const block = (o: Partial<ScheduleBlock> & Pick<ScheduleBlock, 'id' | 'date' | 'startTime' | 'endTime'>): ScheduleBlock => ({
  title: o.id,
  plannedDuration: 60,
  actualDuration: 0,
  category: 'Work',
  priority: 'medium',
  status: 'scheduled',
  createdAt: NOW,
  updatedAt: NOW,
  ...o,
});
const task = (o: Partial<Task> & Pick<Task, 'id'>): Task => ({
  title: o.id,
  priority: 'medium',
  status: 'not_started',
  category: 'Work',
  estimatedDuration: 30,
  actualDuration: 0,
  tags: [],
  createdAt: NOW,
  updatedAt: NOW,
  ...o,
});

test('quickTargets: Saturday 2026-12-12', () => {
  assert.deepEqual(quickTargets('2026-12-12', 1), [
    { id: 'tomorrow', date: '2026-12-13' },
    { id: 'weekend', date: '2026-12-19' },
    { id: 'next_week', date: '2026-12-14' },
  ]);
});

test('quickTargets drops duplicate dates (Friday: weekend == tomorrow, Sunday: next week == tomorrow)', () => {
  assert.deepEqual(quickTargets('2026-12-11', 1).map((t) => [t.id, t.date]), [['tomorrow', '2026-12-12'], ['next_week', '2026-12-14']]);
  assert.deepEqual(quickTargets('2026-12-13', 1).map((t) => [t.id, t.date]), [['tomorrow', '2026-12-14'], ['weekend', '2026-12-19']]);
});

test('getCatchUpItems: priority first, block replaces its linked task, finished work ignored', () => {
  const tasks = [
    task({ id: 't-old', dueDate: '2026-12-08', priority: 'low' }),
    task({ id: 't-linked', dueDate: '2026-12-10', priority: 'high' }),
    task({ id: 't-done', dueDate: '2026-12-09', status: 'completed' }),
    task({ id: 't-today', dueDate: '2026-12-12' }),
  ];
  const blocks = [
    block({ id: 'b-linked', date: '2026-12-10', startTime: '09:00', endTime: '10:00', linkedTaskId: 't-linked', priority: 'high' }),
    block({ id: 'b-stale', date: '2026-12-09', startTime: '09:00', endTime: '10:00', linkedTaskId: 't-done' }),
    block({ id: 'b-ancient', date: '2026-11-01', startTime: '09:00', endTime: '10:00' }),
    block({ id: 'b-ok', date: '2026-12-11', startTime: '09:00', endTime: '10:00', status: 'completed' }),
  ];
  const items = getCatchUpItems({ tasks, scheduleBlocks: blocks, today: '2026-12-12' });
  assert.deepEqual(items.map((i) => `${i.kind}:${i.id}`), ['block:b-linked', 'task:t-old']);
  assert.equal(items[0].daysLate, 2);
});

test('findFreeSlot: first gap, respects notBefore, ignores cancelled, null when full', () => {
  const day = '2026-12-14';
  const blocks = [
    block({ id: 'a', date: day, startTime: '09:00', endTime: '10:00' }),
    block({ id: 'b', date: day, startTime: '10:00', endTime: '11:30' }),
    block({ id: 'c', date: day, startTime: '06:00', endTime: '07:00', status: 'cancelled' }),
  ];
  const base = { blocks, date: day, durationMin: 60, dayStartHour: 6, dayEndHour: 22 };
  assert.deepEqual(findFreeSlot(base), { startTime: '06:00', endTime: '07:00' });
  assert.deepEqual(findFreeSlot({ ...base, notBeforeTime: '09:00' }), { startTime: '11:30', endTime: '12:30' });
  assert.equal(findFreeSlot({ ...base, blocks: [block({ id: 'x', date: day, startTime: '06:00', endTime: '22:00', plannedDuration: 960 })] }), null);
});

test('planBlockReschedule: auto slot, history, and guard rails', () => {
  const b = block({ id: 'slip', date: '2026-12-11', startTime: '09:00', endTime: '10:00' });
  const other = block({ id: 'o', date: '2026-12-12', startTime: '09:00', endTime: '10:30' });

  const auto = planBlockReschedule({ block: b, toDate: '2026-12-12', blocks: [b, other], dayStartHour: 6, dayEndHour: 22, reason: 'no_time', nowIso: NOW });
  assert.ok(auto.ok);
  if (auto.ok) {
    assert.equal(auto.startTime, '10:30');
    assert.equal(auto.patch.date, '2026-12-12');
    assert.equal(auto.patch.status, 'scheduled');
    assert.deepEqual(auto.patch.rescheduleHistory, [{ from: '2026-12-11', to: '2026-12-12', reason: 'no_time', at: NOW }]);
  }

  const clash = planBlockReschedule({ block: b, toDate: '2026-12-12', toStartTime: '09:30', blocks: [b, other], dayStartHour: 6, dayEndHour: 22, nowIso: NOW });
  assert.equal(clash.ok, false);

  const done = planBlockReschedule({ block: { ...b, status: 'completed' }, toDate: '2026-12-12', blocks: [b], dayStartHour: 6, dayEndHour: 22, nowIso: NOW });
  assert.equal(done.ok, false);

  const same = planBlockReschedule({ block: b, toDate: '2026-12-11', toStartTime: '09:00', blocks: [b], dayStartHour: 6, dayEndHour: 22, nowIso: NOW });
  assert.equal(same.ok, false);
});

test('planCarryOver stacks blocks without overlaps and reports what did not fit', () => {
  const from = '2026-12-11';
  const b1 = block({ id: 'b1', date: from, startTime: '09:00', endTime: '10:00' });
  const b2 = block({ id: 'b2', date: from, startTime: '09:30', endTime: '10:30' });
  const res = planCarryOver({ blocksToMove: [b2, b1], allBlocks: [b1, b2], toDate: '2026-12-12', dayStartHour: 6, dayEndHour: 22, nowIso: NOW });
  assert.deepEqual(res.moved.map((m) => [m.blockId, m.startTime, m.endTime]), [['b1', '09:00', '10:00'], ['b2', '10:00', '11:00']]);
  assert.equal(res.unplaced.length, 0);

  const wall = block({ id: 'wall', date: '2026-12-12', startTime: '06:00', endTime: '22:00', plannedDuration: 960 });
  const tight = planCarryOver({
    blocksToMove: [b1],
    allBlocks: [b1, wall],
    toDate: '2026-12-12',
    dayStartHour: 6,
    dayEndHour: 22,
    nowIso: NOW,
  });
  assert.equal(tight.unplaced.length, 1);
});

test('planTaskReschedule appends history and sets a readable delay reason', () => {
  const t = task({ id: 't', dueDate: '2026-12-10' });
  const patch = planTaskReschedule(t, '2026-12-14', 'low_energy', NOW);
  assert.equal(patch.dueDate, '2026-12-14');
  assert.equal(patch.delayReason, 'Low energy');
  assert.equal(patch.rescheduleHistory.length, 1);
  const again = planTaskReschedule({ ...t, ...patch }, '2026-12-16', 'blocked', NOW);
  assert.equal(again.rescheduleHistory.length, 2);
});
