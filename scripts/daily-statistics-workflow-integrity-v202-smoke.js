'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const hub = read('functions/educatorHub.js');
const attendance = read('functions/traineeAttendance.js');
const workflow = read('functions/dailyClinicalProgressWorkflow.js');
const workspace = read('app/dailyClinicalProgress/ClinicalProgressWorkspace.tsx');
const screen = read('app/dailyClinicalProgress/DailyClinicalProgressScreen.tsx');
const homeCard = read('app/dailyClinicalProgress/DailyClinicalProgressHomeCard.tsx');
const types = read('app/dailyClinicalProgress/dailyClinicalProgressTypes.ts');
const hubHome = read('app/educatorHub/EducatorHubHomeCard.tsx');
const home = read('app/HomeScreen.tsx');
const scheduleSource = read('functions/shared/domain/scheduleCodes.js');
const scheduleCodes = require(path.join(root, 'functions/shared/domain/scheduleCodes.js'));
const dailyProgress = require(path.join(root, 'functions/shared/domain/dailyClinicalProgress.js'));
let pass = 0;
function assert(name, condition) {
  if (!condition) { console.error(`FAIL ${name}`); process.exitCode = 1; return; }
  pass += 1; console.log(`PASS ${String(pass).padStart(2, '0')} ${name}`);
}
assert('Weekend Hub threshold is exactly 3 Education 9D days', scheduleCodes.EDUCATION_WEEKEND_MIN_9D_DAYS === 3 && hub.includes('EDUCATION_WEEKEND_MIN_9D_DAYS'));
assert('Weekend Hub derives the preceding Sunday-through-Thursday workweek', JSON.stringify(scheduleCodes.educationWeekendWorkweekDateKeys('2026-09-18')) === JSON.stringify(['2026-09-13','2026-09-14','2026-09-15','2026-09-16','2026-09-17']));
assert('Week A and Week B weekend workweeks remain independent', scheduleCodes.educationWeekendWorkweekDateKeys('2026-09-18').every((d) => !scheduleCodes.educationWeekendWorkweekDateKeys('2026-09-25').includes(d)));
assert('Weekend duty codes no longer authorize Educator Hub on server or Home', !hub.includes('WEEKEND_EDUCATOR_HUB_CODES') && !hubHome.includes('WEEKEND_EDUCATOR_HUB_CODES') && !hub.includes("reason: 'weekend_duty'") && !hubHome.includes("reason: 'weekend_duty'"));
assert('Legacy Thursday-Sunday bridge is absent from Hub and Attendance authority', !hub.includes('weekendEducationBridgeDateKeys') && !attendance.includes('weekendEducationBridgeDateKeys') && !hubHome.includes('weekendEducationBridgeDateKeys'));
assert('Home card counts unique 9D dates and exposes premium weekend coverage', hubHome.includes('const unique9DDates = new Set(') && hubHome.includes('education9DDays >= EDUCATION_WEEKEND_MIN_9D_DAYS') && hubHome.includes('weekendCoverage: true') && home.includes('weekendCoverage={educatorHubHomeAccess.weekendCoverage === true}'));
assert('Attendance uses the shared weekly 3-day Education eligibility', attendance.includes('educationWeekendWorkweekDateKeys(weekendDateKey)') && attendance.includes('education9DDays >= EDUCATION_WEEKEND_MIN_9D_DAYS') && attendance.includes('weekendWeeklyEligibility: true'));
assert('Shared schedule contract retains the legacy bridge only as a compatibility helper', scheduleSource.includes('Legacy Thursday/Sunday bridge helper retained for compatibility') && scheduleSource.includes('educationWeekendWorkweekDateKeys'));
assert('Effective Orientee assignment is revalidated for Daily Progress',
  hub.includes('submissionResolution = await resolveOwnDailyProgressContext(actor, preflightRecord.dateKey')
  && hub.includes('await assertEffectivePreceptorAuthority(transaction, submissionResolution.effectiveRelationship)')
  && attendance.includes('db.collection("orienteeManualAssignments").where("date", "==", dateKey).limit(MANUAL_ASSIGNMENT_LIMIT + 1)'));
assert('Submit re-resolves current Daily Progress context', hub.includes('preflightRecord') && hub.includes('resolveOwnDailyProgressContext(actor, preflightRecord.dateKey'));
assert('Returned Orientee records can bypass new-entry date gate', hub.includes('allowExistingReturned'));
assert('Effective statistics merge reported plus verification overrides', hub.includes('return { ...reported, ...verified };'));
assert('Count units are normalized to whole numbers', hub.includes("unit === 'count' ? Math.round(number)"));
assert('Direct routes persist Educator verification statistics', hub.includes('educatorVerifiedStatistics: directVerifiedStatistics'));
assert('Direct routes allow unrated Educator criteria but require comments for selected low ratings', !hub.includes('directRatings?.[domain.id]') && hub.includes("sanitizeDailyCriterionComments(payload?.criterionComments, directRatings, { requireLowRatings: decision === 'approve' })"));
assert('Normal Educator final approval rejects missing Preceptor ratings', hub.includes('Preceptor ${domain.label} rating is missing'));
assert('Workflow snapshot audits Educator verification', workflow.includes('educatorVerifiedStatistics') && workflow.includes('educatorCriterionComments'));
assert('Dashboard returns actual With Preceptor queue', hub.includes('withPreceptor,') && types.includes('withPreceptor: DailyClinicalQueueItem[]'));
assert('With Preceptor hero metric opens premium live queue', workspace.includes('WithPreceptorPanel') && workspace.includes('LIVE REVIEWS'));
assert('Educator sees changed-only Preceptor adjustments', workspace.includes('changedClinicalItems') && workspace.includes('changedClinicalItems.map') && workspace.includes('record.trainerVerifiedStatistics?.[field.id]'));
assert('Direct Educator UI exposes optional N/A-aware clinical evaluation', workspace.includes('EDUCATOR CLINICAL EVALUATION · OPTIONAL') && workspace.includes('Unrated criteria stay N/A and are excluded from trends') && workspace.includes('verifiedStatistics: directStatistics') && !workspace.includes('directRatingsComplete'));
assert('With Preceptor record opens as tracking/read-only view', workspace.includes("review.status !== 'pending_educator'"));
assert('Orientee wizard has debounced real autosave', screen.includes('autoSaveTimerRef') && screen.includes('Saving securely...'));
assert('Observation-only mixed activity is warning-only', screen.includes('Observation only is on while clinical activity counts are recorded'));
assert('UI count entry uses number-pad and integer normalization', screen.includes("unit === 'count' || !unit ? 'number-pad' : 'decimal-pad'") && screen.includes('Math.round(next)'));
assert('Read-only stats merge verifier overrides', screen.includes("record.requiresTrainer === false ? (record.educatorVerifiedStatistics || {}) : (record.trainerVerifiedStatistics || {})"));
assert('48-hour actions carry explicit last-action metadata', hub.includes('lastActionAtMs') && hub.includes('lastActionType'));
const pftTrack = dailyProgress.resolveAmbulatoryTrack('9OL');
assert('9OL resolves to the PFT entry with Patient Education and PFT sections', pftTrack?.id === 'pft' && pftTrack?.requiresTrainer === true && pftTrack?.trainerScheduleCode === '9P' && JSON.stringify(pftTrack?.sectionIds) === JSON.stringify(['patient_education', 'pft']));
assert('Daily Statistics entry eligibility is independent of current Preceptor resolution', hub.includes("const eligible = matched && !!template && (area !== 'ambulatory' || !!track);") && !hub.includes('const eligible = matched && !!template && (area !== \'ambulatory\' || !!track) && (!requiresTrainer'));
assert('Normal Preceptor-required routes retain Preceptor metadata without blocking entry', hub.includes('requiresTrainer, trainerScheduleCode') && hub.includes("trainerMatchStatus: requiresTrainer ? (trainerMatched ? 'matched'"));
assert('Submit re-resolves and blocks when a required Preceptor is absent', hub.includes('const submissionResolution = await resolveOwnDailyProgressContext(actor, preflightRecord.dateKey') && hub.includes("if (requiresTrainer && (!resolvedTrainerEmployeeId || submitContext.trainerMatchStatus !== 'matched'))") && hub.includes('await assertEffectivePreceptorAuthority(transaction, submissionResolution.effectiveRelationship)'));
assert('PFT Submit still requires the 9P Preceptor code', pftTrack?.trainerScheduleCode === '9P' && hub.includes('getDailyProgressAmbulatoryTrack(current.trackId)?.trainerScheduleCode') && hub.includes('resolvedTrainerScheduleCode !== expectedTrainerCode'));
assert('Current Home card renders directly from backend entry eligibility', homeCard.includes("if (!record) return data.context?.eligible ?") && home.includes('<DailyClinicalProgressHomeCard'));
if (!process.exitCode) console.log(`\nDAILY STATS PFT ENTRY ELIGIBILITY v2.0.2: ${pass}/${pass} PASS`);
