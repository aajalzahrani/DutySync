'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
let pass = 0;
function check(label, fn) {
  fn();
  pass += 1;
  console.log(`PASS ${String(pass).padStart(2, '0')} ${label}`);
}

console.log('====================================================================================================');
console.log(' DUTYSYNC END-USER PERMISSION COPY + DAILY STATISTICS GRID v1.1.7');
console.log('====================================================================================================');

const files = {
  daily: read('app/dailyClinicalProgress/DailyClinicalProgressScreen.tsx'),
  educator: read('app/dailyClinicalProgress/ClinicalProgressWorkspace.tsx'),
  preceptor: read('app/educatorHub/TraineeReviewDetailsView.tsx'),
  reviews: read('app/educatorHub/TraineeReviewsWorkspace.tsx'),
  events: read('app/educatorHub/TraineeEventsWorkspace.tsx'),
  attendance: read('app/TraineeAttendanceScreen.tsx'),
  attendanceControl: read('app/TraineeAttendanceControlPanelScreen.tsx'),
  viewAsSheet: read('app/viewAs/ViewAsSheet.tsx'),
  viewAsBanner: read('app/viewAs/ViewAsBanner.tsx'),
  profile: read('app/ProfileScreen.tsx'),
  profileGroup: read('app/ProfileGroupDetailScreen.tsx'),
  runtime: read('app/viewAs/viewAsRuntime.ts'),
  guard: read('app/viewAs/guardedFunctions.ts'),
  myEvaluations: read('app/MyEvaluationsScreen.tsx'),
  myEvaluationDetails: read('app/MyEvaluationDetailsScreen.tsx'),
  mySpotCheckDetails: read('app/educatorHub/MySpotCheckDetailsView.tsx'),
  educatorSpotCheck: read('app/EducatorSpotCheckScreen.tsx'),
  educatorSpotCheckDetails: read('app/EducatorSpotCheckDetailsScreen.tsx'),
  educatorTraineeProfile: read('app/EducatorTraineeProfileScreen.tsx'),
  trainerWorkspace: read('app/educatorHub/EducationTrainerWorkspace.tsx'),
  activityManagement: read('app/EducationalActivityManagementScreen.tsx'),
  activityManagementDetails: read('app/EducationalActivityManagementDetailsScreen.tsx'),
  employeeManagement: read('app/EmployeeManagementScreen.tsx'),
  accessRequests: read('app/AccessRequestsScreen.tsx'),
  requestAccess: read('app/RequestAccessScreen.tsx'),
  ownerPasswordReset: read('app/OwnerPasswordResetScreen.tsx'),
  resourceTable: read('app/ResourceTableScreen.tsx'),
  showcaseControl: read('app/showcase/ExecutiveShowcaseControlScreen.tsx'),
  evaluationCenter: read('app/EducatorEvaluationCenterScreen.tsx'),
  orienteeDirectory: read('app/OrienteeDirectoryScreen.tsx'),
  educatorHubUi: read('app/educatorHub/EducatorHubUI.tsx'),
};

const permissionUi = [
  ['Daily Statistics', files.daily],
  ['Educator Daily Progress', files.educator],
  ['Preceptor review', files.preceptor],
  ['Orientee Reviews', files.reviews],
  ['Orientee Events', files.events],
  ['Attendance', files.attendance],
  ['Attendance Control', files.attendanceControl],
  ['View As sheet', files.viewAsSheet],
  ['My Evaluations', files.myEvaluations],
  ['My Evaluation details', files.myEvaluationDetails],
  ['My Spot Check details', files.mySpotCheckDetails],
  ['Educator Spot Check', files.educatorSpotCheck],
  ['Educator Spot Check details', files.educatorSpotCheckDetails],
  ['Educator orientee profile', files.educatorTraineeProfile],
  ['Education trainer workspace', files.trainerWorkspace],
  ['Educational activity management', files.activityManagement],
  ['Educational activity management details', files.activityManagementDetails],
  ['Employee management', files.employeeManagement],
  ['Access Requests', files.accessRequests],
  ['Request Access', files.requestAccess],
  ['Owner password reset', files.ownerPasswordReset],
  ['Resource management', files.resourceTable],
  ['Executive Showcase control', files.showcaseControl],
  ['Evaluation Center', files.evaluationCenter],
  ['Orientee Directory', files.orienteeDirectory],
  ['Educator Hub UI', files.educatorHubUi],
];

check('global View As banner remains the single authoritative preview indicator', () => {
  assert(files.viewAsBanner.includes('VIEW AS · {label}'));
  assert(files.viewAsBanner.includes('{roleLabel} · READ ONLY'));
});

check('permission-aware screens do not repeat the global View As read-only banner', () => {
  const forbidden = ['VIEW AS · READ ONLY', 'View As · Read only', 'Read-only preview', 'READ-ONLY PREVIEW'];
  for (const [name, source] of permissionUi) {
    for (const token of forbidden) assert(!source.includes(token), `${name}: ${token}`);
  }
  assert(!files.profile.includes('READ-ONLY WORK IDENTITY'));
  assert(!files.profileGroup.includes('READ-ONLY PREVIEW'));
});

check('reviewed end-user permission surfaces contain no implementation vocabulary', () => {
  const globallyForbidden = [
    'Cloud Function ', 'server-side', 'tombstone', 'permission gate',
    'workflow engine', 'Node 22', 'audit trail', 'audit history', 'Mutating actions',
    'protected employee directory', 'Firebase Authentication', 'production Firestore',
  ];
  for (const [name, source] of permissionUi) {
    for (const token of globallyForbidden) assert(!source.includes(token), `${name}: ${token}`);
  }
  assert(!files.ownerPasswordReset.includes('Firebase Auth could not update this employee.'));
  assert(!files.resourceTable.includes('Firebase rules'));
  assert(!files.showcaseControl.includes('real Firebase account'));
  assert(!files.showcaseControl.includes('Production Firestore'));
  assert(!files.showcaseControl.includes('Cloud Functions remain blocked'));
  assert(!files.evaluationCenter.includes('AUDIT TRAIL'));
  assert(!files.evaluationCenter.includes('ACTIVE WORKFLOW'));
});

check('reviewed visible UI copy has zero technical implementation language', () => {
  const visibleLine = /<Text|Alert\.alert|setError\(|setNotice\(|subtitle=|helper>|EmptyBox|ProfileJourneyHero|AppHeader/;
  const forbidden = /\b(?:Firebase|Firestore|Cloud Function|educatorHubApi|backend|server-side|tombstone|authorization|permission gate|runtime|Node 22|OTA|EAS|API endpoint|stack trace|document ID|collection name)\b/i;
  for (const [name, source] of permissionUi) {
    const visibleCopy = source.split(/\r?\n/).filter((line) => visibleLine.test(line)).join('\n');
    assert(!forbidden.test(visibleCopy), `${name}: technical implementation copy detected`);
  }
});

check('View As errors never append internal action or callable names', () => {
  assert(files.runtime.includes('super(VIEW_AS_READ_ONLY_MESSAGE);'));
  assert(!files.runtime.includes('`${VIEW_AS_READ_ONLY_MESSAGE} (${action})`'));
  assert(files.runtime.includes("This action isn't available in View As."));
});

check('Orientee Review History is permitted as a read-only employee View As action', () => {
  assert(files.guard.includes("'trainer_review_history'"));
});

check('Daily Statistics View As keeps mutation controls disabled without duplicate explanatory cards', () => {
  assert(files.daily.includes('disabled={viewAsPreview}'));
  assert(files.daily.includes('viewAsPreview || shiftSatisfaction < 1'));
  assert(!files.daily.includes('DutySync will move the entry to the next review step'));
});

check('48-hour status distinguishes correction reminders from pending review time', () => {
  const start = files.daily.indexOf('function ActionDueCard(');
  const end = files.daily.indexOf('function ReadOnlyRecord(', start);
  assert(start >= 0 && end > start, 'Daily Statistics action due card must be present');
  const card = files.daily.slice(start, end);
  const returned = "status === 'returned_to_trainee' || status === 'returned_to_trainer'";
  assert(card.includes("const remainingHours = Math.max(0, Math.ceil("), 'Remaining hours are calculated');
  assert(card.includes(`${returned} ? 'Reminder in about ' : 'About '`), 'Returned records must describe a reminder, not an automatic advance');
  assert(card.includes(`${returned} ? '' : ' remaining'`), 'Only pending Preceptor review uses the remaining-time label');
  assert(card.includes('}{remainingHours} hour'), 'Status text must display the calculated hours');
  assert(!files.daily.includes('TIME TO ACT'));
  assert(!files.preceptor.includes('48-hour action window'));
});

check('Orientee Daily Statistics uses a genuine two-column item grid', () => {
  assert(files.daily.includes("fieldGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between'"));
  assert(files.daily.includes("numericCard: { width: '48%'"));
  assert(files.daily.includes("satisfactionBlock: { width: '100%'"));
});

check('Preceptor Daily Statistics verification uses a genuine two-column item grid', () => {
  assert(files.preceptor.includes("dailyStatsGrid:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between'"));
  assert(files.preceptor.includes("dailyStatCard:{width:'48%'"));
  assert(files.preceptor.includes('<View style={s.dailyStatsGrid}>{section.items.map'));
});

check('Clinical Snapshot stays two-column in the Orientee and Educator review surfaces', () => {
  assert(files.daily.includes('style={styles.snapshotGrid}'));
  assert(files.daily.includes("snapshotTile: { width: '48%'"));
  assert(files.educator.includes('style={s.snapshotGrid}'));
  assert(files.educator.includes("snapshot: { width: '48%'"));
});

check('raw service error messages are not surfaced by the patched permission screens', () => {
  const patchedErrorSurfaces = permissionUi.filter(([name]) => name !== 'Education trainer workspace');
  for (const [name, source] of patchedErrorSurfaces) {
    let exposedSource = source;
    if (name === 'Attendance') {
      // A raw error is needed only for internal QR / justification / progress routing.
      // No raw backend error is allowed to reach any user-facing state or alert.
      const internalClassification = "const rawMessage = String(selfError?.message || '');";
      assert(source.includes(internalClassification), 'Attendance: internal error classification must be preserved');
      assert(source.includes("const message = `Could not ${attendanceAction === 'check_in' ? 'check in' : 'check out'} right now.`;"), 'Attendance: friendly error copy missing');
      const classificationLines = source.split(/\r?\n/).filter((line) => /\brawMessage\b/.test(line));
      assert.equal(classificationLines.length, 4, 'Attendance: raw error use must be limited to the known routing branches');
      assert(classificationLines[0].includes(internalClassification), 'Attendance: raw error use must begin with its private declaration');
      for (const line of classificationLines.slice(1)) {
        assert(/\.test\(rawMessage\)/.test(line), 'Attendance: raw error may only be read by branch classifiers');
      }
      exposedSource = source.replace(internalClassification, '');
    }
    assert(!/\?\.message\s*\|\|/.test(exposedSource), name);
    assert(!/String\([^\n]*\.message/.test(exposedSource), name);
  }
});

check('Preceptor review context is concise', () => {
  assert(files.preceptor.includes('Previous performance at a glance'));
  assert(!files.preceptor.includes('It does not change the current record'));
});

check('Educator review removes redundant ownership and read-only explanations', () => {
  assert(!files.educator.includes("Assigned Educator shows the orientee's primary educator"));
  assert(!files.educator.includes('The submitted details cannot be changed here'));
});

check('View As sheet uses plain end-user copy', () => {
  assert(files.viewAsSheet.includes('Preview DutySync as another role or employee.'));
  assert(files.viewAsSheet.includes('Preview only'));
  assert(files.viewAsSheet.includes('Changes are unavailable until you exit View As.'));
});

check('Attendance controls preserve read-only enforcement after copy cleanup', () => {
  assert(files.attendance.includes('disabled={viewAsPreview || !checkInQrAvailable}'));
  assert(files.attendance.includes('disabled={readOnly}'));
  assert(files.attendanceControl.includes('Available after exiting View As.'));
});

check('Profile entry points no longer duplicate read-only mode labels', () => {
  assert(files.profile.includes("subtitle: 'Preview DutySync by role or employee.'"));
  assert(files.profile.includes('<Text style={s.heroKicker}>YOUR WORK IDENTITY</Text>'));
  assert(files.profileGroup.includes('<Text style={s.heroModeText}>{groupMeta.eyebrow}</Text>'));
});

check('extended View As education surfaces rely on the global banner instead of duplicate preview labels', () => {
  assert(!files.myEvaluations.includes('<Text style={s.previewText}>PREVIEW</Text>'));
  assert(!files.myEvaluationDetails.includes('VIEW AS · READ ONLY'));
  assert(!files.mySpotCheckDetails.includes('VIEW AS · READ ONLY'));
  assert(!files.mySpotCheckDetails.includes('>READ ONLY</Text>'));
  assert(!files.educatorSpotCheck.includes("viewAsPreview ? 'Preview only'"));
  assert(!files.activityManagement.includes('<Text style={localStyles.previewTitle}>Read-only preview</Text>'));
  assert(!files.activityManagementDetails.includes("? 'Read-only preview'"));
});

check('owner and educator permission copy contains no implementation names', () => {
  assert(!files.educatorSpotCheckDetails.includes('audit tombstone'));
  assert(!files.employeeManagement.includes('Firebase Authentication'));
  assert(!files.employeeManagement.includes('production Firestore'));
  assert(!files.employeeManagement.includes('Cloud Functions remain hard-blocked'));
  assert(!files.employeeManagement.includes('local sandbox'));
  assert(!files.employeeManagement.includes('min sandbox'));
  assert(!files.profileGroup.includes('local sandbox'));
  assert(!files.educatorHubUi.includes('>Workflow</Text>'));
});

check('audited extended patched permission screens do not surface raw service messages', () => {
  const extended = [
    files.myEvaluations,
    files.myEvaluationDetails,
    files.mySpotCheckDetails,
    files.educatorSpotCheck,
    files.educatorSpotCheckDetails,
    files.activityManagementDetails,
    files.employeeManagement,
  ];
  for (const source of extended) {
    assert(!source.includes('?.message ||'));
    assert(!source.includes('.message ||'));
  }
});

check('permission restrictions stay enforced after copy cleanup', () => {
  assert(files.myEvaluationDetails.includes('const canRespond = responseRequired && !preview;'));
  assert(files.mySpotCheckDetails.includes("const canRespond=!!item&&item.status==='pending_trainee_review'&&!preview&&!blocked;"));
  assert(files.educatorSpotCheck.includes('(step === 2 && viewAsPreview)'));
  assert(files.trainerWorkspace.includes('viewAsReadOnly'));
  assert(files.activityManagement.includes('viewAsReadOnly'));
});

check('access and owner tools use plain end-user copy', () => {
  assert(!files.accessRequests.includes('protected Owner review'));
  assert(!files.accessRequests.includes("error?.message || 'Could not update the access request.'"));
  assert(!files.requestAccess.includes("error?.message || 'Could not submit your request.'"));
  assert(!files.ownerPasswordReset.includes('single targeted employee lookup'));
  assert(!files.ownerPasswordReset.includes('one targeted lookup only'));
  assert(files.ownerPasswordReset.includes('Could not update this employee account.'));
  assert(files.resourceTable.includes('You do not have access to update this content.'));
});

check('Executive Showcase owner copy explains outcomes without infrastructure details', () => {
  assert(files.showcaseControl.includes('USER-ASSIGNED PREVIEW'));
  assert(files.showcaseControl.includes('Changes made in the preview do not affect live data.'));
  assert(files.employeeManagement.includes('interactive preview'));
  assert(files.employeeManagement.includes('Standard DutySync access for this employee.'));
  assert(!files.showcaseControl.includes('USER-ASSIGNED SANDBOX'));
});

check('Education permission surfaces avoid workflow and audit jargon', () => {
  assert(files.evaluationCenter.includes('RECENT ACTIVITY'));
  assert(files.evaluationCenter.includes('TO REVIEW'));
  assert(!files.educatorTraineeProfile.includes('Current workflow status'));
  assert(!files.educatorTraineeProfile.includes('operational history'));
  assert(!files.trainerWorkspace.includes('View As is read-only.'));
  assert(!files.trainerWorkspace.includes('operational management role'));
});

check('Orientee Directory uses concise copy and does not surface raw assignment errors', () => {
  assert(files.orienteeDirectory.includes('Find, add and manage Orientees.'));
  assert(files.orienteeDirectory.includes("setError('Could not update Assigned Educator. Please try again.');"));
  assert(!files.orienteeDirectory.includes('setError(saveError?.message'));
  assert(!files.orienteeDirectory.includes('One trusted profile for training identity, contact details and education ownership.'));
});

console.log(`DUTYSYNC END-USER PERMISSION COPY + DAILY STATISTICS GRID v1.1.7: ${pass} PASS, 0 FAIL`);
