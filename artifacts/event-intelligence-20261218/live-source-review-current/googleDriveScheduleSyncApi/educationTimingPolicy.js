'use strict';
const crypto = require('crypto');
const { classifyScheduleCode } = require('./shared/domain/scheduleCodes');

function parseIsoDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}
function offsetIsoDay(day, count) {
  const date = parseIsoDay(day);
  if (!date || !Number.isInteger(count) || Math.abs(count) > 365) return '';
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
function scheduledWindow(scheduledDateKey) {
  if (!parseIsoDay(scheduledDateKey)) return null;
  return { min: offsetIsoDay(scheduledDateKey, -2), max: offsetIsoDay(scheduledDateKey, 2) };
}
function withinScheduledWindow(scheduledDateKey, actualDateKey, todayDateKey) {
  const window = scheduledWindow(scheduledDateKey);
  return !!window && !!parseIsoDay(actualDateKey) && !!parseIsoDay(todayDateKey) &&
    actualDateKey >= window.min && actualDateKey <= window.max && actualDateKey <= todayDateKey;
}
function assessmentScheduleId(kind, directoryId, plannedDateKey) {
  if (!['spot_check','summative'].includes(kind) || !directoryId || !parseIsoDay(plannedDateKey)) return '';
  return `plan_${crypto.createHash('sha256').update(`${kind}|${directoryId}|${plannedDateKey}`).digest('hex').slice(0, 40)}`;
}
function assessmentScheduleRef(db, id) {
  if (!/^plan_[0-9a-f]{40}$/.test(String(id || ''))) return null;
  return db.collection('educatorHub').doc('training').collection('scheduledAssessmentDates').doc(id);
}
// Planning is explicit, authorized and immutable. It is not reconstructed history.
async function createAssessmentPlan({ db, kind, directoryId, plannedDateKey, actor, firestore }) {
  const id = assessmentScheduleId(kind, directoryId, plannedDateKey);
  if (!id) throw new Error('A valid scheduled assessment date and trainee are required.');
  const ref = assessmentScheduleRef(db, id);
  const nowMs = Date.now();
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      const old = snap.data() || {};
      if (old.kind !== kind || old.directoryId !== directoryId || old.plannedDateKey !== plannedDateKey || old.schemaVersion !== 1) {
        throw new Error('Scheduled assessment date has conflicting provenance.');
      }
      return;
    }
    tx.create(ref, {
      schemaVersion: 1, kind, directoryId, plannedDateKey,
      createdByEmployeeId: actor.employeeId, createdByUid: actor.uid,
      createdAtMs: nowMs, createdAt: firestore.FieldValue.serverTimestamp(),
      source: 'educator_explicit_date_planning',
    });
  });
  return { scheduleId: id, plannedDateKey, minDateKey: offsetIsoDay(plannedDateKey, -2), maxDateKey: offsetIsoDay(plannedDateKey, 2) };
}
function verifyAssessmentPlan(raw, { kind, directoryId, actualDateKey, todayDateKey }) {
  return raw && raw.schemaVersion === 1 && raw.kind === kind && raw.directoryId === directoryId &&
    raw.source === 'educator_explicit_date_planning' && Number(raw.createdAtMs || 0) > 0 &&
    withinScheduledWindow(raw.plannedDateKey, actualDateKey, todayDateKey);
}

function canonicalShiftEnd({ dateKey, shiftCode, shift, sourceMember = {}, rosterType = '' }) {
  if (!parseIsoDay(dateKey)) return { dueAtMs: 0, source: '' };
  const code = String(shiftCode || '').trim().toUpperCase();
  const classified = classifyScheduleCode(code, { rosterType });
  const dutyShift = String(shift || '').trim().toLowerCase();
  const actualShift = dutyShift === 'night' ? 'night' : dutyShift === 'day' ? 'day' : '';
  if (!actualShift || !classified.isWorking || !['day','night'].includes(classified.shift) || classified.shift !== actualShift) return { dueAtMs: 0, source: '' };
  const duration = Number(sourceMember?.targetDurationHours || sourceMember?.durationHours || classified.durationHours);
  if (![6,9,12].includes(duration) || (actualShift === 'night' && duration !== 12)) return { dueAtMs: 0, source: '' };
  let startTime = actualShift === 'night' ? '19:00' : duration === 6 ? '10:00' : '07:00';
  let endTime = actualShift === 'night' ? '07:00' : duration === 9 || duration === 6 ? '16:00' : '19:00';
  let source = 'verified_roster_code';
  // The published roster's actual start/end pair wins over a code-based default,
  // but never trust an isolated or malformed time string.
  const rosterStart = String(sourceMember?.startTime || '').trim();
  const rosterEnd = String(sourceMember?.endTime || '').trim();
  const validClock = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (rosterStart || rosterEnd) {
    if (!validClock.test(rosterStart) || !validClock.test(rosterEnd)) return { dueAtMs: 0, source: '' };
    startTime = rosterStart; endTime = rosterEnd; source = 'published_roster_time';
  }
  const startMinute = Number(startTime.slice(0,2)) * 60 + Number(startTime.slice(3));
  const endMinute = Number(endTime.slice(0,2)) * 60 + Number(endTime.slice(3));
  const endDateKey = endMinute <= startMinute ? offsetIsoDay(dateKey, 1) : dateKey;
  const dueAtMs = Date.parse(`${endDateKey}T${endTime}:00+03:00`);
  return Number.isFinite(dueAtMs) && dueAtMs > 0 ? { dueAtMs, source } : { dueAtMs: 0, source: '' };
}
function firstEntryLate({ firstTraineeSubmittedAtMs, traineeSubmissionDueAtMs }) {
  const first = Number(firstTraineeSubmittedAtMs || 0), due = Number(traineeSubmissionDueAtMs || 0);
  return Number.isSafeInteger(first) && first > 0 && Number.isSafeInteger(due) && due > 0 ? first > due : null;
}
// Version transition only: old clients retain the exact former date restrictions.
// New clients must supply a real scheduled-date ID, which submit handlers check
// against the immutable plan inside their Firestore transactions.
function resolveSubmissionSchedule(payload, kind, actualDateKey, todayDateKey) {
  const input = payload && typeof payload === 'object' ? payload : {};
  if (!['spot_check', 'summative'].includes(kind) || !parseIsoDay(actualDateKey) || !parseIsoDay(todayDateKey)) {
    return { allowed: false, reason: 'Invalid assessment date.' };
  }
  if (actualDateKey > todayDateKey) {
    return { allowed: false, reason: 'Assessment date cannot be in the future.' };
  }
  if (Object.prototype.hasOwnProperty.call(input, 'scheduleId')) {
    const scheduleId = typeof input.scheduleId === 'string' ? input.scheduleId.trim() : '';
    if (!/^plan_[0-9a-f]{40}$/.test(scheduleId)) {
      return { allowed: false, reason: 'Confirm a valid scheduled evaluation date.' };
    }
    return { allowed: true, mode: 'scheduled', scheduleId };
  }
  if (Object.prototype.hasOwnProperty.call(input, 'plannedDateKey')) {
    return { allowed: false, reason: 'Scheduled date must be confirmed before assessment submission.' };
  }
  if (kind === 'spot_check' && actualDateKey !== todayDateKey) {
    return { allowed: false, reason: 'Spot Check date must be today in Riyadh for this app version.' };
  }
  // Historical Summative submissions were allowed on any nonfuture date;
  // retain that exact legacy rule until the client population has migrated.
  return { allowed: true, mode: 'legacy', scheduleId: '' };
}
module.exports = { parseIsoDay, offsetIsoDay, scheduledWindow, withinScheduledWindow,
 assessmentScheduleId, assessmentScheduleRef, createAssessmentPlan, verifyAssessmentPlan, canonicalShiftEnd, firstEntryLate,
 resolveSubmissionSchedule };
