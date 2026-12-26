'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');

function compose(source) {
  let code = source.replace(/\r\n/g, '\n');
  function replace(before, after) {
    assert.equal(code.split(before).length, 2, before);
    code = code.replace(before, () => after);
  }
  replace("const crypto = require('crypto');",
    "const crypto = require('crypto');\nconst {createEducationDutyReads} = require('./sharedEducationDutyReads.cjs');");
  const factory = /function createEducatorHubHandler\(\{\n/.exec(code);
  assert.ok(factory);
  replace(factory[0], factory[0] + "  educationDutyReadsFactory = createEducationDutyReads,\n");
  const start = code.indexOf('  async function loadTodayCoverageDocs(dateKey)');
  const end = code.indexOf('  // Reuse the exact same 3-of-5', start);
  assert.ok(start >= 0 && end > start);
  code = code.slice(0, start) + `  const withEducationDuty = educationDutyReadsFactory({db, limit: DUTY_OPERATIONAL_LOCK_LIMIT, HttpsError});
  function loadTodayCoverageDocs(dateKey) {
    return withEducationDuty(view => view.coverage(dateKey));
  }

  async function loadEffectiveEducation9DIds(dateKey, view) {
    const [coverageDocs, locks] = await Promise.all([view.coverage(dateKey), view.locks(dateKey)]);
    const snapshot = applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), locks, canonicalEmployeeId);
    return collectEducation9DIdsFromDutySnapshot(snapshot, canonicalEmployeeId, isEducation9DCode);
  }

` + code.slice(end);
  replace('  async function loadWeekendEducation9DEligibility(actor) {', '  async function loadWeekendEducation9DEligibility(actor, view) {');
  const linkStart = code.indexOf('  async function loadWeekendEducation9DEligibility(');
  const linkEnd = code.indexOf('  async function canManageAssignedEducator(', linkStart);
  const week = code.slice(linkStart, linkEnd);
  replace(week, week.replace("await db.collection('employees').where('authUid', '==', actor.uid).limit(2).get()",
    'await view.links(actor.uid)').replace('loadEffectiveEducation9DIds(dateKey)', 'loadEffectiveEducation9DIds(dateKey, view)'));
  replace(`    const education9DIds = await loadEffectiveEducation9DIds(actor.todayDateKey);
    if (education9DIds.has(actor.employeeId)) return true;
    if (!isRiyadhWeekendDate(actor.todayDateKey)) return false;
    const weekend = await loadWeekendEducation9DEligibility(actor);
    return weekend.eligible;`, `    return withEducationDuty(async view => {
      const education9DIds = await loadEffectiveEducation9DIds(actor.todayDateKey, view);
      if (education9DIds.has(actor.employeeId)) return true;
      if (!isRiyadhWeekendDate(actor.todayDateKey)) return false;
      return (await loadWeekendEducation9DEligibility(actor, view)).eligible;
    });`);
  replace(`    if (needsCoverage) {
      [coverageDocs, operationalLocks] = await Promise.all([
        loadTodayCoverageDocs(actor.todayDateKey),
        loadDutyOperationalLocks(actor.todayDateKey),
      ]);`, `    const readDuty = async view => {
      [coverageDocs, operationalLocks] = await Promise.all([
        view.coverage(actor.todayDateKey),
        view.locks(actor.todayDateKey),
      ]);`);
  replace(`        weekendEducationEligibility = await loadWeekendEducation9DEligibility(actor);
        if (weekendEducationEligibility.eligible) education9DIds.add(actor.employeeId);
      }
    }
    const decision = resolveAccessDecision(`, `        weekendEducationEligibility = await loadWeekendEducation9DEligibility(actor, view);
        if (weekendEducationEligibility.eligible) education9DIds.add(actor.employeeId);
      }
    };
    if (needsCoverage) {
      if (dutyView) await readDuty(dutyView);
      else await withEducationDuty(readDuty);
    }
    const decision = resolveAccessDecision(`);
  replace('  async function assertAccess(context, payload, action) {',
    '  async function assertAccess(context, payload, action, dutyView) {');
  replace(`    const actor = await assertAccess(context || {}, payload, action);
    if (action === 'education_coverage') return loadEducationCoverageSnapshot({ db, todayDateKey: actor.todayDateKey, HttpsError });`,
    `    if (action === 'education_coverage') return withEducationDuty(async view => {
      const actor = await assertAccess(context || {}, payload, action, view);
      return loadEducationCoverageSnapshot({db, todayDateKey:actor.todayDateKey, HttpsError, dutyView:view});
    });
    const actor = await assertAccess(context || {}, payload, action);`);
  const from = code.indexOf('  async function coverageForActor(actor)');
  const to = code.indexOf('  async function getOrientee(', from);
  assert.ok(from >= 0 && to > from);
  const removed = code.slice(from, to);
  assert.ok(removed.includes('async function loadDutyOperationalLocks(dateKey)') && removed.includes('async function operationalDutySnapshot'));
  code = code.slice(0, from) + `  async function coverageForActor(actor) {
    if (Array.isArray(actor.coverageDocs)) return actor.coverageDocs;
    return loadTodayCoverageDocs(actor.todayDateKey);
  }

  async function operationalDutySnapshot(actor, dateKey = actor.todayDateKey) {
    const cached = dateKey === actor.todayDateKey && Array.isArray(actor.coverageDocs) && Array.isArray(actor.operationalLocks);
    const [coverageDocs, locks] = cached ? [actor.coverageDocs, actor.operationalLocks]
      : await withEducationDuty(view => Promise.all([view.coverage(dateKey), view.locks(dateKey)]));
    return applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), locks, canonicalEmployeeId);
  }

` + code.slice(to);
  assert.ok(!code.includes('loadDutyOperationalLocks('));
  return code;
}

function composeCoverage(source) {
  let code = source.replace(/\r\n/g, '\n');
  function replace(before, after) {
    assert.equal(code.split(before).length, 2, before);
    code = code.replace(before, () => after);
  }
  replace('async function loadEducationCoverageSnapshot({ db, todayDateKey, HttpsError }) {',
    `async function loadEducationCoverageSnapshot({ db, todayDateKey, HttpsError, dutyView }) {
  const collection = dutyView ? dutyView.collection : name => db.collection(name);
  const get = dutyView ? dutyView.get : ref => ref.get();`);
  for (const statement of [
    "db.collection('rosterDailyCoverage').doc(`${date}_${type}`).get()",
    "db.collection('settings').doc('coverage').get()",
    "db.collection('bookings').where('periodLabels', 'array-contains', label).limit(LIMIT_BOOKING + 1).get()",
    "db.collection('shiftEvents').where('affectedDates', 'array-contains', date).limit(LIMIT_EVENT + 1).get()",
  ]) replace(statement, 'get(' + statement.replace('db.collection(', 'collection(').slice(0,-6) + ')');
  return code;
}

if (require.main === module) {
  const [input, target, module = 'hub'] = process.argv.slice(2);
  assert.ok(['hub', 'coverage'].includes(module));
  const output = (module === 'hub' ? compose : composeCoverage)(fs.readFileSync(input, 'utf8'));
  fs.writeFileSync(target, output, { flag: 'wx' });
}
module.exports = { compose, composeCoverage };
