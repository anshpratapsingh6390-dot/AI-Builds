import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Habit, HabitOccurrence, TimeSession, Task } from '../types';
import { buildDaySeries, buildMonthReport, buildYearReport, goalPace, habitConsistency, occurrenceScore, rescheduleStats, summarize, weekdayProfile } from './analytics.ts';

const NOW = '2026-12-12T10:00:00.000Z';
const localIso = (y: number, m: number, d: number, h: number) => new Date(y, m - 1, d, h, 0).toISOString();

const habit = (o: Partial<Habit> & Pick<Habit, 'id'>): Habit => ({
  name: o.id, category: 'Health', icon: 'dumbbell', color: '#0f7f86', startDate: '2026-11-01', frequency: 'daily', selectedWeekdays: [],
  targetType: 'binary', targetQuantity: 1, unitOfMeasurement: '', isArchived: false, createdAt: NOW, updatedAt: NOW, ...o,
});
const occ = (habitId: string, date: string, status: HabitOccurrence['status'], extra: Partial<HabitOccurrence> = {}): HabitOccurrence => ({
  id: `${habitId}-${date}`, habitId, date, status, completedQuantity: 0, completedDuration: 0, updatedAt: NOW, ...extra,
});
const task = (id: string, dueDate: string, status: Task['status']): Task => ({
  id, title: id, dueDate, priority: 'medium', status, category: 'Work', estimatedDuration: 30, actualDuration: 0, tags: [], createdAt: NOW, updatedAt: NOW,
});
const session = (id: string, y: number, m: number, d: number, minutes: number): TimeSession => ({
  id, title: id, startTime: localIso(y, m, d, 9), durationMinutes: minutes, category: 'Work', isManual: false, createdAt: NOW,
});

const data = {
  habits: [habit({ id: 'read' }), habit({ id: 'gym', frequency: 'weekdays' })],
  occurrences: [
    occ('read', '2026-12-07', 'completed'), occ('gym', '2026-12-07', 'completed'),
    occ('read', '2026-12-08', 'completed'), occ('gym', '2026-12-08', 'partial'),
    occ('read', '2026-12-09', 'skipped'),
  ],
  tasks: [task('a', '2026-12-07', 'completed'), task('b', '2026-12-07', 'not_started'), task('c', '2026-12-08', 'cancelled')],
  timeSessions: [session('s1', 2026, 12, 7, 90), session('s2', 2026, 12, 7, 30)],
  scheduleBlocks: [],
};

test('occurrenceScore handles partial progress and skipped days', () => {
  const h = habit({ id: 'water', targetType: 'quantity', targetQuantity: 8 });
  assert.equal(occurrenceScore(h, occ('water', 'd', 'partial', { completedQuantity: 6 })), 0.75);
  assert.equal(occurrenceScore(h, occ('water', 'd', 'skipped')), null);
  assert.equal(occurrenceScore(h, undefined), 0);
  assert.equal(occurrenceScore(habit({ id: 'x' }), occ('x', 'd', 'partial')), 0.5);
});

test('day series: Monday 2026-12-07 blends habits (1.0) and tasks (0.5)', () => {
  const [mon, tue, wed] = buildDaySeries('2026-12-07', '2026-12-09', data);
  assert.equal(mon.habitsScheduled, 2);
  assert.equal(mon.tasksDue, 2);
  assert.equal(mon.trackedMin, 120);
  assert.equal(mon.level, (1 + 0.5) / 2);
  // Tuesday: read=1, gym partial=0.5 -> 0.75. The cancelled task is not "due".
  assert.equal(tue.tasksDue, 0);
  assert.equal(tue.level, 0.75);
  // Wednesday: read skipped (excluded), gym has no record -> 0
  assert.equal(wed.habitsScheduled, 1);
  assert.equal(wed.level, 0);
});

test('summarize ignores future days and reports rates', () => {
  const points = buildDaySeries('2026-12-07', '2026-12-13', data);
  const s = summarize(points, '2026-12-09');
  assert.equal(s.days, 3);
  assert.equal(s.tasksDue, 2);
  assert.equal(s.taskRate, 0.5);
  assert.equal(s.trackedMin, 120);
  assert.equal(s.bestDay?.date, '2026-12-07');
});

test('month report compares with previous month and builds a weekday profile', () => {
  const r = buildMonthReport('2026-12', data, '2026-12-12');
  assert.equal(r.points.length, 31);
  assert.equal(r.month, '2026-12');
  assert.equal(r.weekdays.length, 7);
  assert.ok(r.summary.habitRate !== null);
  // November has no records, only missed habit days, so the delta must exist and be a number
  assert.equal(typeof r.delta.habitRate, 'number');
  const p = weekdayProfile(r.points, '2026-12-12');
  assert.equal(p[1].weekday, 1); // Monday bucket
});

test('year report has 12 months and finds the best one', () => {
  const y = buildYearReport(2026, data, '2026-12-12');
  assert.equal(y.months.length, 12);
  assert.equal(y.months[11].points.length, 31);
  assert.ok(y.bestMonth);
});

test('habit consistency: skipped excluded, best streak counts completed scheduled days', () => {
  const [read, gym] = habitConsistency(data.habits, data.occurrences, '2026-12-07', '2026-12-09', '2026-12-12');
  assert.equal(read.scheduled, 2); // 12-09 skipped
  assert.equal(read.bestStreak, 2);
  assert.equal(gym.scheduled, 3);
  assert.equal(gym.bestStreak, 1); // 12-07 done, 12-08 partial breaks it
});

test('archived habits only count days that have a record', () => {
  const archived = habit({ id: 'old', isArchived: true });
  const pts = buildDaySeries('2026-12-07', '2026-12-08', { ...data, habits: [archived], occurrences: [occ('old', '2026-12-07', 'completed')] });
  assert.equal(pts[0].habitsScheduled, 1);
  assert.equal(pts[1].habitsScheduled, 0);
});

test('goalPace', () => {
  assert.deepEqual(goalPace('2026-12-01', '2026-12-31', 50, '2026-12-16').status, 'on_track'); // expected 50
  assert.equal(goalPace('2026-12-01', '2026-12-31', 80, '2026-12-16').status, 'ahead');
  assert.equal(goalPace('2026-12-01', '2026-12-31', 38, '2026-12-16').status, 'behind');
  assert.equal(goalPace('2026-12-01', '2026-12-31', 10, '2026-12-16').status, 'at_risk');
  assert.equal(goalPace('2026-12-01', '2026-12-31', 100, '2026-12-05').status, 'done');
  assert.equal(goalPace('2026-12-10', '2026-12-31', 0, '2026-12-01').expectedPercent, 0);
});

test('rescheduleStats counts entries inside the range by reason', () => {
  const at = localIso(2026, 12, 10, 9);
  const stats = rescheduleStats(
    [
      { rescheduleHistory: [{ to: 'x', reason: 'no_time', at }, { to: 'y', reason: 'no_time', at }, { to: 'z', at }] },
      { rescheduleHistory: [{ to: 'q', reason: 'blocked', at: localIso(2026, 11, 1, 9) }] },
    ],
    '2026-12-01', '2026-12-31',
  );
  assert.equal(stats.count, 3);
  assert.equal(stats.topReason, 'no_time');
  assert.equal(stats.byReason.unspecified, 1);
});
