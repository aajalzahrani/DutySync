'use strict';

const { canonicalEmployeeId, rosterDigestV2, sortedJson } = require('./newEventRosterEvidenceV2');
const { getSourceScheduleCodeMeaning } = require('./shared/domain/scheduleCodes');

const CONTRACT = 'attested_untimed_roster_rows_v1';
const SHA256 = /^[a-f0-9]{64}$/;
const MAX_DAYS = 42;

function buildWarningProof(rosters) {
  const days = [];
  for (const row of rosters) {
    const entries = (row.sourceUnslottedRows ?? []).filter(entry =>
      entry.shiftCode !== 'MS' && entry.shiftCode !== 'GOODLUCK');
    if (!Number.isSafeInteger(row.other) || row.other < 0 || row.other > row.totalRows
        || !Array.isArray(entries) || row.other !== entries.length) return null;
    if (row.other === 0) continue;
    const identities = new Set();
    for (const entry of entries) {
      const id = canonicalEmployeeId(entry?.employeeIdNormalized);
      if (!id || identities.has(id) || entry.durationHours !== null
          || !getSourceScheduleCodeMeaning(entry.shiftCode)) return null;
      identities.add(id);
    }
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
