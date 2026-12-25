import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateProblem, nearestDate, openSlots, resolveDay, today } from '../src/dates.js';
import { loadSettings } from '../src/settings.js';

const { slotEnds } = loadSettings({});
const ist = (text) => Date.parse(`${text}+05:30`);
const thursday = ist('2026-12-24T10:00');

test('the day changes at midnight in India, not in UTC', () => {
  assert.equal(today(ist('2026-12-24T00:10')), '2026-12-24');
  assert.equal(today(ist('2026-12-24T23:50')), '2026-12-24');
});

test('day labels become dates', () => {
  const cases = {
    today: '2026-12-24', tomorrow: '2026-12-25', day_after_tomorrow: '2026-12-26',
    saturday: '2026-12-26', '+3': '2026-12-27', '2026-12-28': '2026-12-28',
  };
  for (const [label, date] of Object.entries(cases)) assert.equal(resolveDay(label, thursday), date, label);
  for (const label of ['someday', '2026-02-30', '']) assert.equal(resolveDay(label, thursday), null, label);
});

test('the window is today to three days ahead, without Sundays', () => {
  assert.equal(dateProblem('2026-12-24', 'evening', thursday, slotEnds), null);
  assert.equal(dateProblem('2026-12-26', 'morning', thursday, slotEnds), null);
  assert.equal(dateProblem('2026-12-23', 'morning', thursday, slotEnds), 'past');
  assert.equal(dateProblem('2026-12-27', 'morning', thursday, slotEnds), 'sunday');
  assert.equal(dateProblem('2026-12-28', 'morning', thursday, slotEnds), 'too_far');
});

test('a slot that has ended today is refused', () => {
  const at4pm = ist('2026-12-24T16:00');
  assert.equal(dateProblem('2026-12-24', 'morning', at4pm, slotEnds), 'slot_ended');
  assert.deepEqual(openSlots('2026-12-24', at4pm, slotEnds), ['evening']);
  assert.equal(dateProblem('2026-12-24', null, ist('2026-12-24T20:00'), slotEnds), 'slot_ended');
});

test('the nearest day for a Sunday is Monday, or Saturday when Monday is too far', () => {
  const friday = ist('2026-12-25T10:00');
  assert.equal(nearestDate('2026-12-27', 'morning', friday, slotEnds), '2026-12-28');
  assert.equal(nearestDate('2026-12-27', 'morning', thursday, slotEnds), '2026-12-26');
});

test('the nearest day skips a slot that has ended', () => {
  assert.equal(nearestDate('2026-12-24', 'morning', ist('2026-12-24T12:05'), slotEnds), '2026-12-25');
});
