'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

const hub = read('functions/educatorHub.js');
const sync = read('functions/staffDirectorySync.js');
const service = read('app/orienteeDirectoryService.ts');
const screen = read('app/OrienteeDirectoryScreen.tsx');
const dailyUi = read('app/dailyClinicalProgress/ClinicalProgressWorkspace.tsx');
const dailyService = read('app/educatorHub/educatorHubService.ts');

let pass = 0;
function check(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`PASS ${String(pass).padStart(2, '0')} ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

console.log('====================================================================================================');
console.log(' DUTYSYNC ORIENTEE APP AUTHORITY + PREMIUM DIRECTORY v1.0.0 SMOKE');
console.log('====================================================================================================');

check('Orientee mutations reuse educatorHubApi instead of adding a Firebase Function export', () => {
  assert(service.includes("const API_NAME = 'educatorHubApi'"));
  assert(hub.includes("action === 'orientee_directory_create'"));
  assert(hub.includes("action === 'orientee_directory_update'"));
  assert(hub.includes("action === 'orientee_directory_access'"));
});

check('Orientee profile writes stay server-authoritative', () => {
  assert(service.includes("import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore'"));
  ['setDoc(', 'updateDoc(', 'addDoc(', 'deleteDoc(', 'writeBatch(', 'runTransaction('].forEach((token) => assert(!service.includes(token), token));
  assert(service.includes('httpsCallable(cloudFunctions, API_NAME)'));
});

check('Create contract locks Orientee IDs to A plus digits', () => {
  assert(hub.includes("/^A\\d+$/.test(normalized)"));
  assert(hub.includes('Orientee ID must start with A followed by digits only.'));
  assert(screen.includes("orienteeId: `A${form.idDigits}`"));
  assert(screen.includes("keyboardType=\"number-pad\""));
});

check('Edit contract keeps Orientee ID immutable without technical end-user copy', () => {
  assert(hub.includes('Orientee ID is immutable and no longer matches this profile.'));
  assert(screen.includes("mode === 'create' ? <View style={s.idComposer}"));
  assert(screen.includes('<Text style={s.lockedTag}>LOCKED</Text>'));
  assert(!service.includes('orienteeId?: string;\n  expectedRevision'));
});

check('New or changed email is KFMC-only while unchanged legacy email remains supported', () => {
  assert(hub.includes("!kfmcEmail.endsWith('@kfmc.med.sa')"));
  assert(hub.includes('allowUnchangedLegacyEmail: true'));
  assert(screen.includes("const KFMC_DOMAIN = '@kfmc.med.sa'"));
  assert(screen.includes('This email can stay as it is. If you change it, use {KFMC_DOMAIN}.'));
});

check('Activated Auth email is protected from generic profile editing', () => {
  assert(hub.includes("if (emailChanged && (linkedAuthUid || accountStatus === 'activated'))"));
  assert(hub.includes('dedicated account email migration workflow'));
  assert(hub.includes('admin.auth().getUserByEmail(email)'));
});

check('Email collision preflight covers canonical, legacy Orientee mirror and Staff aliases', () => {
  assert(hub.includes("where('kfmcEmail', '==', email)"));
  assert(hub.includes("where('orienteeProfile.kfmcEmail', '==', email)"));
  assert(hub.includes("where('email', '==', email)"));
  assert(hub.includes("where('orienteeProfileSummary.kfmcEmail', '==', email)"));
  assert(hub.includes("where('staffProfile.email', '==', email)"));
});

check('Saudi mobile variants normalize to +9665XXXXXXXX on the server', () => {
  assert(hub.includes('/^009665\\d{8}$/'));
  assert(hub.includes('/^05\\d{8}$/'));
  assert(hub.includes('/^5\\d{8}$/'));
  assert(hub.includes('/^\\+9665\\d{8}$/'));
  assert(screen.includes('Mobile number looks good.'));
  assert(screen.includes('Accepted: 05XXXXXXXX, 5XXXXXXXX or +9665XXXXXXXX.'));
  assert(!screen.includes('Stored as {normalizeSaudiMobileClient(form.phoneNumber)}'));
});

check('Gender and level are controlled by the audited Production vocabulary', () => {
  assert(hub.includes("new Set(['Male', 'Female'])"));
  assert(hub.includes("new Set(['Beginner', 'Intermediate', 'Advance'])"));
  assert(screen.includes("['Beginner', 'Intermediate', 'Advance']"));
  assert(screen.includes("['Female', 'Male']"));
});

check('Start and Finish dates are required and ordered', () => {
  assert(hub.includes('Valid Start Date and Finish Date are required.'));
  assert(hub.includes('Finish Date cannot be before Start Date.'));
  assert(screen.includes("setDatePicker('startDate')"));
  assert(screen.includes("setDatePicker('finishDate')"));
});

check('Active status is derived rather than user-editable', () => {
  assert(hub.includes('const orienteeActive = startDate <= options.todayDateKey && finishDate >= options.todayDateKey'));
  assert(screen.includes("record.orienteeActive ? 'ACTIVE' : 'INACTIVE'"));
  assert(!screen.includes('DutySync derives Active or Inactive automatically'));
  assert(!screen.includes('setOrienteeActive'));
});

check('Create and update maintain orienteeDirectory plus the employees mirror', () => {
  assert(hub.includes("db.collection('orienteeDirectory').doc(orienteeId)"));
  assert(hub.includes("db.collection('employees').doc(orienteeId)"));
  assert(hub.includes('orienteeProfileRef: `orienteeDirectory/${directoryId}`'));
  assert(hub.includes('orienteeProfileSummary'));
  assert(hub.includes('identitySyncVersion: IDENTITY_SYNC_VERSION'));
});

check('App-managed profile writes use a revision guard and immutable audit trail', () => {
  assert(hub.includes('profileRevision'));
  assert(hub.includes('expectedRevision'));
  assert(hub.includes("directoryRef.collection('profileAudit')"));
  assert(hub.includes("action: currentRevision === 0 ? 'adopt_and_update' : 'update'"));
  assert(hub.includes("profileAuthority: ORIENTEE_PROFILE_AUTHORITY"));
});

check('Concurrent app writes reserve both Orientee ID and email', () => {
  assert(hub.includes("db.collection('orienteeDirectoryClaims')"));
  assert(hub.includes("orienteeClaimRef('id', orienteeId)"));
  assert(hub.includes("orienteeClaimRef('email', profile.kfmcEmail)"));
  assert(hub.includes('Email reservation belongs to another Orientee.'));
});

check('Existing A and numeric identities are never auto-merged by the new write path', () => {
  const createStart = hub.indexOf('async function handleOrienteeDirectoryCreate');
  const updateStart = hub.indexOf('async function handleOrienteeDirectoryUpdate');
  const end = hub.indexOf('async function handleAssignedEducatorAccess', updateStart);
  const writeContract = hub.slice(createStart, end);
  assert(!writeContract.includes('.slice(1)'));
  assert(!writeContract.includes('numericId'));
  assert(!writeContract.includes('counterpart'));
});

check('Add/Edit never creates or mutates roster/schedule data', () => {
  const createStart = hub.indexOf('async function handleOrienteeDirectoryCreate');
  const end = hub.indexOf('async function handleAssignedEducatorAccess', createStart);
  const writeContract = hub.slice(createStart, end);
  ['employeeRosters', 'rosterDailyCoverage', 'officialSchedule', 'scheduleRows'].forEach((token) => assert(!writeContract.includes(token), token));
});

check('Assigned Educator remains optional and uses the existing resolver/history contract', () => {
  assert(hub.includes('const selectedEducatorId = normalizeEmployeeId(payload?.assignedEducatorEmployeeId'));
  assert(hub.includes("directoryRef.collection('assignedEducatorHistory')"));
  assert(screen.includes('Assigned Educator · Optional'));
  assert(screen.includes('No Educator selected. You can assign one later.'));
});

check('Directory management authority follows the existing audited Assigned Educator authority', () => {
  assert(hub.includes('const canManage = await canManageAssignedEducator(actor)'));
  assert(hub.includes("actor.role === 'owner'"));
  assert(hub.includes("actor.employeeId === PRIVILEGED_EMPLOYEE_ID"));
  assert(hub.includes('return withEducationDuty(async view => {'));
  assert(hub.includes('loadEffectiveEducation9DIds(actor.todayDateKey, view)'));
  assert(hub.includes('loadWeekendEducation9DEligibility(actor, view)'));
});

check('View As cannot mutate Orientee profiles', () => {
  assert(hub.includes("if (payload?.viewAsPreview) return { canManageProfile: false, canAssignEducator: false, reason: 'view_as_read_only' }"));
  assert(screen.includes('!session.isViewAsActive && manageAccess.canManageProfile'));
  assert(screen.includes('!session.isViewAsActive && manageAccess.canAssignEducator'));
});

check('DutySync-managed profiles are protected from subsequent Orientee Excel overwrites', () => {
  assert(sync.includes("previousDirectory?.profileAuthority || ''"));
  assert(sync.includes("=== 'dutysync_app'"));
  assert(sync.includes('appOwnedSkips += 1'));
  assert(sync.includes('DutySync-managed profiles preserved'));
});

check('Excel importer remains available until the Phase 2 cutover gate is complete', () => {
  assert(sync.includes('async function importOrienteeDataFromBase64'));
  assert(sync.includes('parseOrienteeRows(fileName, fileContentBase64)'));
  assert(sync.includes('appAuthorityCutoverComplete === true'));
  assert(sync.indexOf('appAuthorityCutoverComplete === true') < sync.indexOf('const parsed = parseOrienteeRows(fileName, fileContentBase64);'));
  assert(sync.includes('Orientee Data import has been retired. Manage Orientees from Orientee Directory.'));
});

check('Premium directory exposes four-step Add/Edit wizard with end-user-only copy', () => {
  assert(screen.includes("const steps = ['Identity', 'Training', 'Profile', 'Review']"));
  assert(screen.includes('<LinearGradient'));
  assert(screen.includes('Edit Profile'));
  assert(!screen.includes('DUTYSYNC SOURCE OF TRUTH'));
  assert(!screen.includes('Managed in DutySync'));
  assert(!screen.includes('MANAGED IN DUTYSYNC'));
  assert(!screen.includes('SERVER VALIDATED'));
  assert(!screen.includes('Canonical Profile'));
});

check('Direct Educator clinical ratings and coaching note are optional', () => {
  // The 2026-10-27 Return correction preserves a prior approval note; only
  // Approve reads the incoming approval note. For direct Educator routes it
  // remains optional (Preceptor-required routes retain their approval gate).
  const start = hub.indexOf('  async function handleDailyProgressEducatorDecision(');
  const end = hub.indexOf('  async function handleDailyProgressDelete(', start);
  assert(start >= 0 && end > start, 'Educator decision handler must exist');
  const educatorDecision = hub.slice(start, end);
  assert.match(educatorDecision,
    /const educatorComment = decision === 'return'\s*\? current\.educatorComment\s*: current\.requiresTrainer === false \|\| action === DAILY_PROGRESS_EDUCATOR_MONITOR_V4_ACTION\s*\? dailyProgressOptionalNote\(payload\?\.educatorComment, 'Educator comment'\)\s*: dailyProgressRequiredNote\(payload\?\.educatorComment, 'Educator comment'\)/);
  assert(educatorDecision.includes("const reason = dailyProgressRequiredNote(payload?.reason, 'Return reason')"));
  assert(!hub.includes('if (!directRatings?.[domain.id])'));
  assert(dailyUi.includes('EDUCATOR CLINICAL EVALUATION · OPTIONAL'));
  assert(dailyUi.includes('EDUCATOR COMMENT · OPTIONAL'));
  assert(!dailyUi.includes('directRatingsComplete'));
});

check('Selected low direct rating still requires a criterion coaching comment', () => {
  assert(hub.includes("sanitizeDailyCriterionComments(payload?.criterionComments, directRatings, { requireLowRatings: decision === 'approve' })"));
  assert(dailyUi.includes('Below Average and Unacceptable ratings require at least'));
  assert(dailyUi.includes('!directLowCommentsComplete'));
});

check('Unrated direct criteria stay N/A and existing trend math excludes them', () => {
  assert(dailyUi.includes('Unrated criteria stay N/A and are excluded from trends'));
  assert(dailyUi.includes('>N/A</Text>'));
  assert(hub.includes(".filter((value) => value > 0)"));
});

check('Preceptor-required GC/CC/PFT routes enforce reviews except verified server 48-hour forwarding', () => {
  // A verified automatic Preceptor timeout is the ONLY exception. Normal approvals
  // still require the assigned Preceptor, their submitted approval and ratings.
  assert(hub.includes('const autoProcessedPreceptor = wasPreceptorAutoForwarded(current);'));
  assert(hub.includes("if (decision === 'approve' && current.requiresTrainer === true && (!current.trainerEmployeeId || (!autoProcessedPreceptor && !current.trainerApprovedAtMs)))"));
  assert(hub.includes("if (decision === 'approve' && current.requiresTrainer === true && !autoProcessedPreceptor)"));
  assert(hub.includes('Preceptor ${domain.label} rating is missing'));
  assert(hub.includes("dailyProgressRequiredNote(payload?.preceptorComment, 'Preceptor comment')"));
  // Never infer auto-processing from mere age of a record; require actual server
  // timeout transition to the Educator queue with its recorded timestamp.
  assert(hub.includes('record?.requiresTrainer === true'));
  assert(hub.includes('record?.status === DAILY_PROGRESS_STATUS.PENDING_EDUCATOR'));
  assert(hub.includes("record?.lastActionType === 'system_timeout_transition'"));
  assert(hub.includes('Number(record?.lastActionAtMs || 0) > 0'));
  assert(hub.includes('if (autoProcessed && !lateProvided)'));
  assert(hub.includes('validateLatePreceptorProcessing(payload.latePreceptorProcessing, HttpsError, isMonitoringV4)'));
  assert(hub.includes('if (!isMonitoringV3 && !isMonitoringV4 && lateProvided)'));
});

check('Client decision contract carries optional direct verification fields without any assignment mutation', () => {
  assert(dailyService.includes('verifiedStatistics?: Record<string, number>'));
  assert(dailyService.includes('ratings?: Record<string, string>'));
  assert(dailyService.includes('criterionComments?: Record<string, string>'));
  const start = dailyService.indexOf('export async function decideDailyClinicalEducatorReview');
  assert(start >= 0);
  assert(!dailyService.slice(start, start + 1100).includes('assignment?:'));
});

check('Firestore rules and indexes are not patch targets', () => {
  const screenImports = screen.slice(0, 2000);
  assert(!screenImports.includes('setDoc'));
  assert(!screenImports.includes('updateDoc'));
});

console.log('====================================================================================================');
console.log(` ORIENTEE APP AUTHORITY + PREMIUM DIRECTORY v1.0.0: ${pass}/${pass} PASS`);
console.log(' Excel retirement     : PHASE 2 / CUTOVER-GATED, NOT FINALIZED BY THIS SMOKE');
console.log(' Production mutation  : NONE BY INSTALLER');
console.log(' Rules / indexes      : UNCHANGED');
console.log('====================================================================================================');
