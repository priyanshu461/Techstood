import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeWatchPercent,
  formatRemainingDuration,
  isIncompleteWatch,
} from '../watchProgressMath';

test('computeWatchPercent calculates clamped watch completion accurately', () => {
  assert.equal(computeWatchPercent(0, 600), 0);
  assert.equal(computeWatchPercent(300, 600), 50);
  assert.equal(computeWatchPercent(650, 600), 100);
  assert.equal(computeWatchPercent(20, 0), 5);
});

test('isIncompleteWatch shows status bar only for partially watched undismissed classes', () => {
  const base = {
    key: 'lesson:abc',
    courseId: 'c1',
    title: 'Class 1',
    updatedAt: new Date().toISOString(),
  };
  assert.equal(
    isIncompleteWatch({
      ...base,
      positionSeconds: 5,
      durationSeconds: 600,
      percent: 1,
      completed: false,
    }),
    false,
  );
  assert.equal(
    isIncompleteWatch({
      ...base,
      positionSeconds: 180,
      durationSeconds: 600,
      percent: 30,
      completed: false,
    }),
    true,
  );
  assert.equal(
    isIncompleteWatch({
      ...base,
      positionSeconds: 580,
      durationSeconds: 600,
      percent: 97,
      completed: false,
    }),
    false,
  );
  assert.equal(
    isIncompleteWatch({
      ...base,
      positionSeconds: 180,
      durationSeconds: 600,
      percent: 30,
      completed: false,
      dismissed: true,
    }),
    false,
  );
});

test('formatRemainingDuration renders readable time remaining labels', () => {
  assert.equal(formatRemainingDuration(300, 900), '10 min left');
  assert.equal(formatRemainingDuration(0, 5400), '1h 30m left');
  assert.equal(formatRemainingDuration(600, 600), 'Almost done');
});
