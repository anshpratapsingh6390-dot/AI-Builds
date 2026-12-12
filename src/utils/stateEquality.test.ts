import test from 'node:test';
import assert from 'node:assert/strict';
import { isDeepEqual, reconcileObject, reconcileRecordArray } from './stateEquality';

test('isDeepEqual handles primitives, nested arrays, and plain objects', () => {
  assert.equal(isDeepEqual(1, 1), true);
  assert.equal(isDeepEqual('a', 'b'), false);
  assert.equal(
    isDeepEqual(
      { id: '1', tags: ['deep', 'work'], meta: { count: 2 } },
      { id: '1', tags: ['deep', 'work'], meta: { count: 2 } }
    ),
    true
  );
  assert.equal(
    isDeepEqual(
      { id: '1', tags: ['deep', 'work'], meta: { count: 2 } },
      { id: '1', tags: ['deep', 'work'], meta: { count: 3 } }
    ),
    false
  );
  assert.equal(isDeepEqual({ a: 1 }, { a: 1, b: undefined }), false);
});

test('reconcileRecordArray preserves array identity when all rows are unchanged', () => {
  const prev = [
    { id: 't1', title: 'Read', status: 'pending', tags: ['study'] },
    { id: 't2', title: 'Write', status: 'completed', tags: [] },
  ];
  const next = [
    { id: 't1', title: 'Read', status: 'pending', tags: ['study'] },
    { id: 't2', title: 'Write', status: 'completed', tags: [] },
  ];

  const result = reconcileRecordArray(prev, next);
  assert.equal(result, prev);
});

test('reconcileRecordArray preserves unchanged item identities when one row mutates', () => {
  const row1 = { id: 't1', title: 'Read', status: 'pending' };
  const row2 = { id: 't2', title: 'Write', status: 'pending' };
  const prev = [row1, row2];
  const next = [
    { id: 't1', title: 'Read', status: 'pending' },
    { id: 't2', title: 'Write', status: 'completed' },
  ];

  const result = reconcileRecordArray(prev, next);
  assert.notEqual(result, prev);
  assert.equal(result[0], row1);
  assert.notEqual(result[1], row2);
  assert.equal(result[1].status, 'completed');
});

test('reconcileObject preserves activeTimer reference when fields are unchanged', () => {
  const timerA = {
    title: 'Deep Work',
    category: 'Work',
    startTime: 1700000000000,
    elapsedBeforePause: 0,
    isRunning: true,
    isPaused: false,
  };
  const timerB = { ...timerA };
  const timerC = { ...timerA, isPaused: true };

  assert.equal(reconcileObject(timerA, timerB), timerA);
  assert.equal(reconcileObject(timerA, timerC), timerC);
});
