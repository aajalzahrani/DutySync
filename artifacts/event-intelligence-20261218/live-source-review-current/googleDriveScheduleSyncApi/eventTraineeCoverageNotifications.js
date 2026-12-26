"use strict";

const crypto = require('crypto');

function clean(value, max = 300) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function isActive(event, activeStatuses) {
  return !!event
    && activeStatuses.has(clean(event.status, 90).toLowerCase())
    && clean(event.scheduleImpactStatus || 'active', 30).toLowerCase() !== 'superseded';
}

function coverageRows(event, activeStatuses) {
  if (!isActive(event, activeStatuses)) return [];
  const seen = new Set();
  return (Array.isArray(event.traineeCoverageAssignments) ? event.traineeCoverageAssignments : [])
    .map((row) => {
      const date = clean(row?.date, 20);
      const orienteeKey = clean(row?.orienteeKey || row?.itemKey, 320);
      const traineeEmployeeId = clean(row?.traineeEmployeeId, 120);
      const replacementTrainerEmployeeId = clean(row?.replacementTrainerEmployeeId, 120);
      const displacedTrainerEmployeeId = clean(row?.displacedTrainerEmployeeId, 120);
      const coverageDocumentId = clean(row?.coverageDocumentId, 180);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !orienteeKey || !traineeEmployeeId
        || !replacementTrainerEmployeeId || !coverageDocumentId) return null;
      return {
        date, orienteeKey, traineeEmployeeId,
        traineeName: clean(row?.traineeName || 'Orientee', 200),
        replacementTrainerEmployeeId,
        displacedTrainerEmployeeId,
        replacementTrainerName: clean(row?.replacementTrainerName || 'Assigned preceptor', 200),
        coverageDocumentId,
        key: `${date}|${orienteeKey}|${traineeEmployeeId}`,
      };
    })
    .filter(Boolean)
    .filter((row) => {
      if (seen.has(row.key)) return false;
      seen.add(row.key);
      return true;
    })
    .sort((a, b) => a.key.localeCompare(b.key));
}

function coverageRowsFingerprint(event, activeStatuses) {
  return JSON.stringify(coverageRows(event, activeStatuses)
    .map((row) => [row.key, row.replacementTrainerEmployeeId, row.displacedTrainerEmployeeId, row.coverageDocumentId]));
}

function notificationKey({ eventId, row, recipientEmployeeId, action, revision }) {
  const fingerprint = [eventId, row.key, row.replacementTrainerEmployeeId,
    recipientEmployeeId, action, revision].join('|');
  return `event_trainee_coverage:${crypto.createHash('sha256').update(fingerprint).digest('hex')}`;
}

function buildEventTraineeCoverageNotificationPlan({ eventId, before, after, activeStatuses }) {
  const previousRows = coverageRows(before, activeStatuses);
  const nextRows = coverageRows(after, activeStatuses);
  const previous = new Map(previousRows.map((row) => [row.key, row]));
  const next = new Map(nextRows.map((row) => [row.key, row]));
  const revision = Math.max(1, Number(after?.operationalRevision || after?.revision || 1));
  const plans = [];
  const emit = (row, recipientEmployeeId, action, title, body) => {
    if (!recipientEmployeeId) return;
    plans.push({
      eventKey: notificationKey({ eventId, row, recipientEmployeeId, action, revision }),
      recipientEmployeeId, action, title, body,
      date: row.date,
      coverageDocumentId: row.coverageDocumentId,
      replacementTrainerEmployeeId: row.replacementTrainerEmployeeId,
    });
  };
  for (const key of new Set([...previous.keys(), ...next.keys()])) {
    const oldRow = previous.get(key);
    const newRow = next.get(key);
    // An amendment can change the original trainer without changing the
    // replacement, and a cancellation must notify the original as restored.
    const replacementChanged = oldRow?.replacementTrainerEmployeeId !== newRow?.replacementTrainerEmployeeId
      || oldRow?.coverageDocumentId !== newRow?.coverageDocumentId;
    const displacedChanged = oldRow?.displacedTrainerEmployeeId !== newRow?.displacedTrainerEmployeeId;
    if (!replacementChanged && !displacedChanged) continue;
    if (oldRow && replacementChanged) {
      emit(oldRow, oldRow.replacementTrainerEmployeeId, 'released', 'Preceptor Coverage Updated',
        `Your preceptor coverage for ${oldRow.traineeName} on ${oldRow.date} has ended.`);
    }
    if (newRow && replacementChanged) {
      emit(newRow, newRow.traineeEmployeeId, 'assigned', 'Preceptor Coverage Updated',
        `Your preceptor for ${newRow.date} is now ${newRow.replacementTrainerName}.`);
      emit(newRow, newRow.replacementTrainerEmployeeId, 'assigned', 'New Preceptor Coverage',
        `You are assigned to cover ${newRow.traineeName} on ${newRow.date}.`);
    } else if (oldRow && !newRow) {
      emit(oldRow, oldRow.traineeEmployeeId, 'cancelled', 'Preceptor Coverage Updated',
        `The preceptor coverage for ${oldRow.date} has ended. Check your current assignment.`);
    }
    if (oldRow && displacedChanged) {
      emit(oldRow, oldRow.displacedTrainerEmployeeId, 'restored', 'Preceptor Coverage Event Ended',
        `The Event-based preceptor reassignment for ${oldRow.traineeName} on ${oldRow.date} has ended. Check the current assignment.`);
    }
    if (newRow && displacedChanged) {
      emit(newRow, newRow.displacedTrainerEmployeeId, 'displaced', 'Preceptor Coverage Reassigned',
        `Preceptor coverage for ${newRow.traineeName} on ${newRow.date} is assigned to ${newRow.replacementTrainerName}.`);
    }
  }
  // An employee may be both old and new trainer in chained coverage; avoid
  // duplicate messages from the same event/revision/recipient/action.
  return Array.from(new Map(plans.map((plan) => [plan.eventKey, plan])).values());
}

module.exports = {
  buildEventTraineeCoverageNotificationPlan,
  coverageRows,
  coverageRowsFingerprint,
};
