'use strict';

const { canonicalEmployeeId, rosterDigestV2, sortedJson } = require('./newEventRosterEvidenceV2');
const KNOWN = new Set(['MS','GOODLUCK','P5','P17']);

const CONTRACT = 'attested_untimed_roster_rows_v1';
const SHA256 = /^[a-f0-9]{64}$/;
const MAX_DAYS = 42;

function buildWarningProof(rosters) {
  if (!Array.isArray(rosters) || rosters.length > MAX_DAYS) return null;
  const days = [], observedDates = new Set();
  for (const row of rosters) {
    if (!row || typeof row.date !== 'string' || observedDates.has(row.date)) return null;
    observedDates.add(row.date);
    const entries = row.sourceUnslottedRows ?? [];
    if (!Number.isSafeInteger(row.totalRows) || row.totalRows < 1 ||
        !Number.isSafeInteger(row.other) || row.other < 0 || row.other > row.totalRows ||
        !Array.isArray(entries) || entries.length > row.totalRows) return null;
    const timedLists = [row.onDutyStaffDay,row.onDutyStaffNight,row.coverageStaff,row.orienteeStaff];
    if (timedLists.some(list=>!Array.isArray(list))) return null;
    const timed = new Set(timedLists.flat().map(m=>canonicalEmployeeId(m?.employeeIdNormalized || m?.employeeId)));
    const identities = new Set();
    for (const entry of entries) {
      const id = canonicalEmployeeId(entry?.employeeIdNormalized);
      if (!id || identities.has(id) || timed.has(id) || !KNOWN.has(entry.shiftCode) ||
          !(entry.durationHours === null || (entry.shiftCode === 'MS' && entry.durationHours === 12))) return null;
      identities.add(id);
    }
    // Current live accounting: MS/GOODLUCK are recognized but not timed or counted as `other`.
    // Historical signed rows used all-null unslotted entries counted in `other`.
    const liveOther = entries.filter(e=>e.shiftCode === 'P5' || e.shiftCode === 'P17').length;
    if (row.other !== liveOther && !(entries.every(e=>e.durationHours===null) && row.other===entries.length)) return null;
    if (row.other === 0) continue;
    const digest = rosterDigestV2(row);
    if (!SHA256.test(digest)) return null;
    days.push({ date: row.date, count: row.other, rosterDigest: digest });
  }
  return { contract: CONTRACT, days: days.sort((a,b) => a.date.localeCompare(b.date)) };
}

function warningProofFrom(receipt, rosterDates = receipt?.sourceRosterDates) {
  const proof = receipt?.newEventWarningProof;
  if (proof?.contract !== CONTRACT || !Array.isArray(proof.days) || !Array.isArray(rosterDates)
      || proof.days.length !== receipt.warningsCount || proof.days.length < 1 || proof.days.length > MAX_DAYS) return null;
  const dates = new Set(rosterDates);
  let previous = '';
  for (const day of proof.days) {
    if (!day || !dates.has(day.date) || day.date <= previous || !Number.isSafeInteger(day.count)
        || day.count < 1 || !SHA256.test(day.rosterDigest)) return null;
    previous = day.date;
  }
  return proof;
}

function warningProofMatches(receipt, rosters) {
  const observed = buildWarningProof(rosters);
  if (!observed) return false;
  if (receipt.warningsCount === 0) return observed.days.length === 0 && !receipt.newEventWarningProof;
  const claimed = warningProofFrom(receipt);
  return !!claimed && sortedJson(observed) === sortedJson(claimed);
}

module.exports = { buildWarningProof, warningProofFrom, warningProofMatches };
