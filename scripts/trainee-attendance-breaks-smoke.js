#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const backend = read('functions/traineeAttendance.js');
const indexSource = read('functions/index.js');
const screen = read('app/TraineeAttendanceScreen.tsx');
const control = read('app/TraineeAttendanceControlPanelScreen.tsx');
const service = read('app/traineeAttendance/traineeAttendanceService.ts');
const types = read('app/traineeAttendance/traineeAttendanceTypes.ts');

const helperStart = backend.indexOf('function normalizeBreakEntries(attendance)');
const helperEnd = backend.indexOf('function publicSession(', helperStart);
assert(helperStart >= 0 && helperEnd > helperStart, 'Break helper source block is missing');
const helperSource = backend.slice(helperStart, helperEnd);
const context = { Date, Math, Number, String };
vm.createContext(context);
vm.runInContext(`
  const BREAK_ALLOWANCE_MINUTES = 60;
  const BREAK_ALLOWANCE_MS = BREAK_ALLOWANCE_MINUTES * 60 * 1000;
  function clean(value, max = 500) { return String(value == null ? '' : value).trim().slice(0, max); }
  ${helperSource}
  this.breakApi = { BREAK_ALLOWANCE_MINUTES, BREAK_ALLOWANCE_MS, breakState, closeActiveBreakFields };
`, context);
const { BREAK_ALLOWANCE_MINUTES, BREAK_ALLOWANCE_MS, breakState, closeActiveBreakFields } = context.breakApi;

let count = 0;
function check(label, fn) {
  fn();
  count += 1;
  console.log(`PASS ${String(count).padStart(2, '0')} ${label}`);
}

check('break allowance is exactly 60 minutes', () => {
  assert.strictEqual(BREAK_ALLOWANCE_MINUTES, 60);
  assert.strictEqual(BREAK_ALLOWANCE_MS, 60 * 60 * 1000);
});

check('multiple completed breaks preserve the remaining balance', () => {
  const state = breakState({
    breakUsedMs: 35 * 60 * 1000,
    breaks: [
      { id: 'b1', startedAtMs: 1000, endedAtMs: 20 * 60 * 1000 + 1000, durationMs: 20 * 60 * 1000 },
      { id: 'b2', startedAtMs: 30 * 60 * 1000, endedAtMs: 45 * 60 * 1000, durationMs: 15 * 60 * 1000 },
    ],
  }, 10 * 60 * 60 * 1000, 50 * 60 * 1000);
  assert.strictEqual(state.usedMs, 35 * 60 * 1000);
  assert.strictEqual(state.remainingMs, 25 * 60 * 1000);
  assert.strictEqual(state.onBreak, false);
});

check('active break countdown includes live elapsed time', () => {
  const start = 1_000_000;
  const state = breakState({
    breakUsedMs: 20 * 60 * 1000,
    activeBreakId: 'active',
    activeBreakStartedAtMs: start,
    activeBreakAutoEndAtMs: start + 40 * 60 * 1000,
    breaks: [{ id: 'active', startedAtMs: start, endedAtMs: 0, durationMs: 0 }],
  }, start + 8 * 60 * 60 * 1000, start + 5 * 60 * 1000);
  assert.strictEqual(state.onBreak, true);
  assert.strictEqual(state.usedMs, 25 * 60 * 1000);
  assert.strictEqual(state.remainingMs, 35 * 60 * 1000);
});

check('closing a break cannot exceed the 60 minute shift allowance', () => {
  const start = 2_000_000;
  const result = closeActiveBreakFields({
    breakUsedMs: 50 * 60 * 1000,
    activeBreakId: 'b3',
    activeBreakStartedAtMs: start,
    activeBreakAutoEndAtMs: start + 10 * 60 * 1000,
    scheduledEndMs: start + 4 * 60 * 60 * 1000,
    breaks: [{ id: 'b3', startedAtMs: start, endedAtMs: 0, durationMs: 0 }],
  }, start + 30 * 60 * 1000, 'trainee', start + 4 * 60 * 60 * 1000);
  assert.strictEqual(result.update.breakUsedMs, BREAK_ALLOWANCE_MS);
  assert.strictEqual(result.closed.durationMs, 10 * 60 * 1000);
  assert.strictEqual(result.closed.endReason, 'limit_reached');
  assert.strictEqual(result.update.activeBreakId, '');
});

check('active break auto-closes at shift end when shift ends first', () => {
  const start = 3_000_000;
  const shiftEnd = start + 12 * 60 * 1000;
  const result = closeActiveBreakFields({
    breakUsedMs: 0,
    activeBreakId: 'late-break',
    activeBreakStartedAtMs: start,
    activeBreakAutoEndAtMs: shiftEnd,
    scheduledEndMs: shiftEnd,
    breaks: [{ id: 'late-break', startedAtMs: start, endedAtMs: 0, durationMs: 0 }],
  }, shiftEnd + 30 * 60 * 1000, 'auto', shiftEnd);
  assert.strictEqual(result.closed.endedAtMs, shiftEnd);
  assert.strictEqual(result.closed.durationMs, 12 * 60 * 1000);
  assert.strictEqual(result.closed.endReason, 'shift_end');
});

check('break mutation is trainee-owned and uses the existing callable surface', () => {
  assert.match(backend, /async function handleBreakAttendance\(payload, currentActor\)/);
  assert.match(backend, /action === "break_attendance"/);
  assert.match(backend, /ownTraineeRelationship\(authority, currentActor, sessionId\)/);
  assert.match(service, /'break_attendance'/);
});

check('break start is fail-closed on Cloud Task scheduling before transaction commit', () => {
  const handlerAt = backend.indexOf('async function handleBreakAttendance');
  const scheduleAt = backend.indexOf('await scheduleBreakTimeoutTask', handlerAt);
  const transactionAt = backend.indexOf('db.runTransaction', handlerAt);
  assert(handlerAt >= 0 && scheduleAt > handlerAt && transactionAt > scheduleAt);
  assert.match(indexSource, /cleanTaskType === 'break_timeout'/);
  assert.match(indexSource, /processTraineeAttendanceAutoCheckoutTask/);
});

check('break lifecycle allows only one active break inside a checked-in shift', () => {
  const handlerAt = backend.indexOf('async function handleBreakAttendance');
  const handlerEnd = backend.indexOf('async function handleEarlyLeaveRequest', handlerAt);
  const block = backend.slice(handlerAt, handlerEnd);
  assert.match(block, /preStatus !== "CHECKED_IN"/);
  assert.match(block, /serverNowMs >= preTimes\.endMs/);
  assert.match(block, /preBreakState\.onBreak/);
  assert.match(block, /preBreakState\.remainingMs <= 0/);
  assert.match(block, /currentBreakState\.onBreak \|\| clean\(existing\.activeBreakId/);
});

check('duplicate break requests are recognized before another timeout task is scheduled', () => {
  const handlerAt = backend.indexOf('async function handleBreakAttendance');
  const duplicateAt = backend.indexOf('lastBreakClientRequestId', handlerAt);
  const scheduleAt = backend.indexOf('await scheduleBreakTimeoutTask', handlerAt);
  assert(handlerAt >= 0 && duplicateAt > handlerAt && scheduleAt > duplicateAt);
});

check('existing task queue handles break timeout without adding a Function export', () => {
  assert.match(backend, /taskType === "break_timeout"/);
  assert.match(backend, /action: "break_auto_end"/);
  assert.match(indexSource, /exports\.processTraineeAttendanceAutoCheckoutTask/);
  assert(!/exports\.processTraineeAttendanceBreak/i.test(indexSource));
});

check('normal checkout self checkout early leave and auto checkout close an active break', () => {
  assert.match(backend, /closeActiveBreakFields\(existing \|\| \{\}, serverNowMs, "check_out"/);
  assert.match(backend, /action === "check_out" \|\| action === "early_leave"/);
  assert.match(backend, /closeActiveBreakFields\(existing, Math\.min\(taskNowMs/);
});

check('client session contract exposes balance timer active break and break history', () => {
  for (const token of ['breakAllowanceMs', 'breakUsedMs', 'breakRemainingMs', 'breakOnGoing', 'activeBreakStartedAtMs', 'activeBreakAutoEndAtMs', 'breaks: TraineeAttendanceBreak[]']) {
    assert(types.includes(token), `Missing ${token}`);
  }
});

check('trainee UI provides live premium Break Balance Start Break and End Break controls', () => {
  for (const token of ['BREAK BALANCE', 'BreakBalanceCard', 'Start Break', 'End Break', 'TIME REMAINING', 'REMAINING TODAY']) {
    assert(screen.includes(token), `Missing ${token}`);
  }
  assert.match(screen, /setInterval\(\(\) => setClockNowMs\(Date\.now\(\)\), 1000\)/);
});

check('Attendance Control shows each break start end duration and total used', () => {
  for (const token of ['BreakTimeline', 'Break in progress', 'No break recorded', "{'→'}", 'breakDurationLabel']) {
    assert(control.includes(token), `Missing ${token}`);
  }
});

check('break flow stays independent from QR and location paths', () => {
  const start = backend.indexOf('async function handleBreakAttendance');
  const end = backend.indexOf('async function handleEarlyLeaveRequest', start);
  const block = backend.slice(start, end);
  assert(!/qrToken|confirmationToken|location|latitude|longitude/i.test(block));
});

console.log(`Trainee Attendance Breaks smoke: ${count}/${count} passed`);
