'use strict';
// DUTYSYNC 9OL -> 9P incident probe: bounded, READ-ONLY, non-identifying output.
// This proves selected stored data facts, NOT authenticated UI, Save Draft, or Submit.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const { resolveAmbulatoryTrack, dailyClinicalProgressRecordId } = require('../functions/shared/domain/dailyClinicalProgress');
const { resolveOrienteeTrainerTarget } = require('../functions/shared/domain/scheduleCodes');
const { findUniqueTrainerMatch } = require('../functions/orienteeMatching');

function arg(flag) {
  const position = process.argv.indexOf(flag);
  return position < 0 ? '' : String(process.argv[position + 1] || '').trim();
}
function clean(value) { return String(value == null ? '' : value).trim(); }
function codeOf(row) { return clean(row?.orienteeCode || row?.shiftCode || row?.code).toUpperCase().replace(/\s+/g, ''); }
function idOf(row) { return clean(row?.orienteeId || row?.employeeIdNormalized || row?.employeeId || row?.id); }
function sameId(a, b) { return clean(a).toLowerCase() === clean(b).toLowerCase(); }
function validIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function distinctById(rows) {
  const seen = new Set();
  return rows.filter((row) => {
    const id = idOf(row).toLowerCase();
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
function statusOf(manual) { return clean(manual?.status).toLowerCase(); }
function manualIdentity(manual) { return clean(manual?.orienteeEmployeeIdNormalized || manual?.orienteeEmployeeId); }
function manualPreceptor(manual) { return clean(manual?.trainerEmployeeIdNormalized || manual?.trainerEmployeeId); }

async function main() {
  const dateKey = arg('--date');
  if (!validIsoDate(dateKey)) {
    console.error('HOLD: --date YYYY-MM-DD is required; e.g. --date 2026-10-08.');
    process.exitCode = 2;
    return;
  }
  const projectRoot = path.resolve(arg('--projectRoot') || path.resolve(__dirname, '..'));
  const requestedId = arg('--orienteeId');
  const credentialPath = path.resolve(arg('--credentials') || process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(projectRoot, 'serviceAccountKey.json'));
  if (!fs.existsSync(credentialPath)) {
    console.error('HOLD: no locally available credential file. No Production data read.');
    process.exitCode = 3;
    return;
  }
  let admin;
  try {
    admin = createRequire(path.join(projectRoot, 'functions', 'package.json'))('firebase-admin');
  } catch {
    admin = require('firebase-admin');
  }
  const credential = JSON.parse(fs.readFileSync(credentialPath, 'utf8'));
  if (!admin.apps.length) admin.initializeApp({
    credential: admin.credential.cert(credential), projectId: 'staff-request-app',
  });
  const db = admin.firestore();
  const coverageSnap = await db.collection('rosterDailyCoverage').doc(`${dateKey}_ambulatory`).get();
  if (!coverageSnap.exists) {
    console.error('HOLD: Ambulatory coverage document absent for the incident date.');
    process.exitCode = 2;
    return;
  }
  const coverage = coverageSnap.data() || {};
  const allOrientees = [
    ...(Array.isArray(coverage.orienteeStaff) ? coverage.orienteeStaff : []),
    ...(Array.isArray(coverage.coverageStaff) ? coverage.coverageStaff : []),
  ];
  const orienteeRows = distinctById(allOrientees.filter((row) => codeOf(row).startsWith('9OL')))
    .filter((row) => !requestedId || sameId(idOf(row), requestedId));
  if (!orienteeRows.length) {
    console.error('HOLD: no qualifying 9OL coverage row for the incident date / selected orientee.');
    process.exitCode = 2;
    return;
  }
  const staffPool = [
    ...(Array.isArray(coverage.onDutyStaffDay) ? coverage.onDutyStaffDay : []),
    ...(Array.isArray(coverage.onDutyStaffNight) ? coverage.onDutyStaffNight : []),
    ...(Array.isArray(coverage.coverageStaff) ? coverage.coverageStaff : []),
    ...(Array.isArray(coverage.allShiftStaff) ? coverage.allShiftStaff : []),
  ].filter((row) => !codeOf(row).startsWith('9OL'));
  const manualSnap = await db.collection('orienteeManualAssignments').where('date', '==', dateKey).limit(201).get();
  if (manualSnap.size > 200) {
    console.error('HOLD: manual assignment query exceeded the backend review bound of 200.');
    process.exitCode = 2;
    return;
  }
  const manuals = manualSnap.docs.map((doc) => doc.data() || {}).filter((item) => statusOf(item) !== 'inactive');
  console.log('DUTYSYNC 9OL / 9P INCIDENT DATA CHECK — READ ONLY');
  console.log(`Incident date         : ${dateKey}`);
  console.log(`9OL coverage rows     : ${orienteeRows.length}`);
  console.log(`9P staff rows         : ${staffPool.filter((row) => codeOf(row) === '9P').length}`);
  console.log('Personal IDs / emails : REDACTED');
  console.log('Production writes     : NONE');

  let holds = 0;
  for (let index = 0; index < orienteeRows.length; index += 1) {
    const row = orienteeRows[index];
    const id = idOf(row);
    const target = resolveOrienteeTrainerTarget({
      orienteeCode: codeOf(row),
      sourceRosterType: row?.sourceRosterType || row?.rosterType || 'ambulatory',
      sourceShift: row?.sourceShift || row?.shift || 'day',
    });
    const track = resolveAmbulatoryTrack(codeOf(row));
    const auto = findUniqueTrainerMatch(staffPool, row, 'ambulatory', 'day');
    const eligibleManuals = manuals.filter((assignment) => sameId(manualIdentity(assignment), id));
    const selectedManual = eligibleManuals.length === 1 ? eligibleManuals[0] : null;
    const manualTrainerId = manualPreceptor(selectedManual);
    const manualTrainer = manualTrainerId ? staffPool.find((staff) => sameId(idOf(staff), manualTrainerId)) : null;
    const resolved = manualTrainer || (manualTrainerId ? null : auto);
    const rosterValid = target.valid && target.derivedTargetTrainerCode === '9P'
      && target.targetArea === 'ambulatory' && target.targetShift === 'day'
      && track?.id === 'pft' && track.requiresTrainer === true;
    const preceptorValid = !!resolved && codeOf(resolved) === '9P'
      && (!!auto || !!manualTrainer) && eligibleManuals.length <= 1;
    let profileState = 'NOT VERIFIED';
    let recordState = 'NOT VERIFIED';
    let profile = await db.collection('orienteeDirectory').doc(id).get();
    if (!profile.exists) {
      const byOrienteeId = await db.collection('orienteeDirectory').where('orienteeId', '==', id).limit(2).get();
      if (byOrienteeId.size === 1) profile = byOrienteeId.docs[0];
    }
    if (profile.exists) {
      const data = profile.data() || {};
      profileState = data.orienteeActive === false ? 'INACTIVE' : 'FOUND';
      const directoryId = profile.id;
      const stable = `t_${crypto.createHash('sha256').update(directoryId).digest('hex').slice(0, 40)}`;
      const recordId = dailyClinicalProgressRecordId(directoryId, dateKey);
      const recordSnap = await db.collection('educatorHub').doc('dailyClinicalProgress')
        .collection('trainees').doc(stable).collection('items').doc(recordId).get();
      if (recordSnap.exists) {
        const record = recordSnap.data() || {};
        recordState = clean(record.status) || 'STATUS MISSING';
        if (record.area !== 'ambulatory' || record.trackId !== 'pft') recordState += ' / TRACK MISMATCH';
      } else {
        recordState = 'NO RECORD';
      }
    }
    const approved = rosterValid && preceptorValid && profileState === 'FOUND'
      && !recordState.includes('MISMATCH') && eligibleManuals.length <= 1;
    if (!approved) holds += 1;
    console.log(`Case ${index + 1} (non-identifying)`);
    console.log(`  9OL/PFT contract : ${rosterValid ? 'MATCH' : 'HOLD'}`);
    console.log(`  Preceptor roster : ${preceptorValid ? '9P MATCH' : 'HOLD'}`);
    console.log(`  Manual override  : ${eligibleManuals.length === 0 ? 'NONE' : eligibleManuals.length > 1 ? 'AMBIGUOUS' : manualTrainerId ? 'PRESENT' : 'UNASSIGNED'}`);
    console.log(`  Orientee profile : ${profileState}`);
    console.log(`  Daily record     : ${recordState}`);
    console.log(`  Stored data      : ${approved ? 'MATCH' : 'HOLD'}`);
  }
  console.log(`Result: ${holds ? `HOLD / ${holds} case(s) need investigation` : 'STORED-DATA CHECK MATCHED'}`);
  console.log('Authenticated access, wizard, Save Draft, Submit, Preceptor/Educator actions: NOT VERIFIED.');
  console.log('The incident and Production release remain HOLD until the actual affected workflow is verified.');
  process.exitCode = holds ? 2 : 0;
}
main().catch((error) => {
  console.error(`HOLD: read-only probe failed (${clean(error?.code) || 'read-error'}).`);
  process.exitCode = 2;
});
