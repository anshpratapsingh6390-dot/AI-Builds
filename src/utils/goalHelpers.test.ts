import test from 'node:test';
import assert from 'node:assert/strict';
import type { Goal } from '../types';
import { computeGoalPace } from '../design/uiHelpers.ts';
import { PACE_COPY } from '../design/Waterline.tsx';
import {
  appendDeadlineNote,
  buildGoalLadder,
  formatDeadlineLabel,
  formatStayOnPace,
} from '../design/goalHelpers.ts';

function makeGoal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'g-1',
    title: 'Deep study',
    category: 'Study',
    horizon: 'monthly',
    startDate: '2026-11-01',
    targetDate: '2026-11-21',
    priority: 'high',
    goalType: 'duration',
    targetValue: 20,
    currentValue: 10,
    unit: 'hours',
    progressMethod: 'automatic_time',
    linkedCategories: [],
    linkedHabitIds: [],
    linkedTaskIds: [],
    status: 'active',
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    ...overrides,
  };
}

test('formatStayOnPace handles zero days left, already done, target reached early, overdue, and normal pace', () => {
  // 1. Already done -> null (hidden)
  const doneGoal = makeGoal({ status: 'completed', currentValue: 20 });
  const donePace = computeGoalPace(doneGoal, 100, '2026-11-10');
  assert.equal(formatStayOnPace(doneGoal, donePace, '2026-11-10'), null);

  // 2. Zero days left (due today) with 0.75 hours remaining -> 45 min today
  const dueTodayGoal = makeGoal({ targetValue: 20, currentValue: 19.25, targetDate: '2026-11-21', unit: 'hours' });
  const dueTodayPace = computeGoalPace(dueTodayGoal, 96.25, '2026-11-21');
  assert.equal(dueTodayPace.daysLeft, 0);
  assert.equal(
    formatStayOnPace(dueTodayGoal, dueTodayPace, '2026-11-21'),
    'Finish about 45 min today to stay on pace.'
  );

  // 3. Target reached early while still active
  const earlyGoal = makeGoal({ targetValue: 20, currentValue: 22, status: 'active' });
  const earlyPace = computeGoalPace(earlyGoal, 100, '2026-11-10');
  assert.equal(formatStayOnPace(earlyGoal, earlyPace, '2026-11-10'), 'Target reached.');

  // 4. Overdue -> Deadline passed.
  const overdueGoal = makeGoal({ targetDate: '2026-11-10', currentValue: 8 });
  const overduePace = computeGoalPace(overdueGoal, 40, '2026-11-15');
  assert.equal(formatStayOnPace(overdueGoal, overduePace, '2026-11-15'), 'Deadline passed.');

  // 5. Normal mid-window pace: 7.5 hours left over 10 days -> 0.75 hr/day -> 45 min a day
  const midGoal = makeGoal({ targetValue: 20, currentValue: 12.5, targetDate: '2026-11-21', unit: 'hours' });
  const midPace = computeGoalPace(midGoal, 62.5, '2026-11-11');
  assert.equal(
    formatStayOnPace(midGoal, midPace, '2026-11-11'),
    'Do about 45 min a day to stay on pace.'
  );

  // 6. Before start -> divides by planned window length (20 days -> 1 hour a day)
  const upcomingGoal = makeGoal({ startDate: '2026-11-01', targetDate: '2026-11-21', targetValue: 20, currentValue: 0, status: 'upcoming' });
  const upcomingPace = computeGoalPace(upcomingGoal, 0, '2026-10-25');
  assert.equal(
    formatStayOnPace(upcomingGoal, upcomingPace, '2026-10-25'),
    'Do about 1 hour a day to stay on pace.'
  );
});

test('computeGoalPace returns A little behind for 62% done vs 70% expected', () => {
  const g = makeGoal({ startDate: '2026-11-01', targetDate: '2026-11-21', targetValue: 100, currentValue: 62 });
  const pace = computeGoalPace(g, 62, '2026-11-15');
  assert.equal(Math.round(pace.expectedPercent), 70);
  assert.equal(pace.status, 'behind');
  assert.equal(PACE_COPY[pace.status], 'A little behind');
});

test('buildGoalLadder groups longest to shortest and never hides active children of archived parents', () => {
  const yearParent = makeGoal({ id: 'g-year', horizon: 'yearly', title: 'Year parent' });
  const monthChild = makeGoal({ id: 'g-month-child', horizon: 'monthly', parentGoalId: 'g-year', title: 'Child under year' });
  const orphanActiveChild = makeGoal({
    id: 'g-orphan',
    horizon: 'weekly',
    parentGoalId: 'g-archived-parent',
    title: 'Active child of archived parent',
  });

  const ladder = buildGoalLadder([orphanActiveChild, monthChild, yearParent]);
  assert.equal(ladder.length, 2);
  assert.equal(ladder[0].horizon, 'yearly');
  assert.equal(ladder[0].nodes.length, 1);
  assert.equal(ladder[0].nodes[0].goal.id, 'g-year');
  assert.equal(ladder[0].nodes[0].children.length, 1);
  assert.equal(ladder[0].nodes[0].children[0].goal.id, 'g-month-child');

  assert.equal(ladder[1].horizon, 'weekly');
  assert.equal(ladder[1].nodes[0].goal.id, 'g-orphan');
});

test('appendDeadlineNote and formatDeadlineLabel format readable plain copy', () => {
  assert.equal(
    appendDeadlineNote('', '2026-11-30', '2026-12-15', 'Scope grew'),
    'Deadline moved from 30 Nov to 15 Dec (Scope grew)'
  );
  assert.equal(formatDeadlineLabel('2026-11-30', '2026-11-12'), '30 Nov, 18 days left');
  assert.equal(formatDeadlineLabel('2026-11-30', '2026-11-30'), '30 Nov, due today');
});
