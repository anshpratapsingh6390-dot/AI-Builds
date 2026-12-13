import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatHash, parseHash, routeToView, viewToRoute } from './hashRoute.ts';

test('parses sections, tabs and date', () => {
  assert.deepEqual(parseHash('#/plan/calendar?date=2026-12-12'), { section: 'plan', tab: 'calendar', date: '2026-12-12' });
  assert.deepEqual(parseHash('#/goals'), { section: 'goals' });
});

test('falls back to Today for unknown or empty hashes', () => {
  assert.deepEqual(parseHash(''), { section: 'today' });
  assert.deepEqual(parseHash('#/nonsense/foo'), { section: 'today' });
});

test('drops invalid tab and invalid date', () => {
  assert.deepEqual(parseHash('#/goals/zzz?date=tomorrow'), { section: 'goals' });
});

test('round trips', () => {
  const r = { section: 'progress' as const, tab: 'reviews', date: '2026-01-05' };
  assert.deepEqual(parseHash(formatHash(r)), r);
});

test('maps to legacy views and back', () => {
  assert.equal(routeToView({ section: 'today' }), 'dashboard');
  assert.equal(routeToView({ section: 'plan' }), 'planner');
  assert.equal(routeToView({ section: 'plan', tab: 'time' }), 'timer');
  assert.equal(routeToView({ section: 'progress', tab: 'reviews' }), 'history');
  assert.deepEqual(viewToRoute('calendar'), { section: 'plan', tab: 'calendar' });
  assert.deepEqual(viewToRoute('dashboard'), { section: 'today' });
  assert.deepEqual(viewToRoute('assistant'), { section: 'assistant' });
});
