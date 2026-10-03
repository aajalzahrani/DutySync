'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
let assertions = 0;

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

function pass(label, condition) {
  if (!condition) throw new Error(`FAIL: ${label}`);
  assertions += 1;
  console.log(`PASS: ${label}`);
}

const employee = read('app/EmployeeManagementScreen.tsx');
const assignment = read('app/showcase/executiveShowcaseAssignment.ts');
const types = read('app/showcase/executiveShowcaseTypes.ts');
const storage = read('app/showcase/executiveShowcaseStorage.ts');
const session = read('app/session/AppSessionContext.tsx');
const banner = read('app/showcase/ExecutiveShowcaseBanner.tsx');
const control = read('app/showcase/ExecutiveShowcaseControlScreen.tsx');
const profile = read('app/ProfileScreen.tsx');
const guardedFirestore = read('app/viewAs/guardedFirestore.ts');
const guardedFunctions = read('app/viewAs/guardedFunctions.ts');
const authorityService = read('app/employeeAuthorityService.ts');
const authorityBackend = read('functions/employeeAuthorityMutation.js');

pass('Employee Management owns the user-assignment control', employee.includes('Save Access Experience') && employee.includes('saveExecutiveShowcaseAccess'));
pass('Assignment is stored separately from role', employee.includes("accessExperience: showcaseEnabled ? EXECUTIVE_SHOWCASE_ACCESS_EXPERIENCE : 'standard'") && employee.includes('executiveShowcase: assignment'));

const assignmentSaveStart = employee.indexOf('async function saveExecutiveShowcaseAccess()');
const assignmentSaveEnd = employee.indexOf('async function deleteSelectedEmployee()', assignmentSaveStart);
const assignmentSave = employee.slice(assignmentSaveStart, assignmentSaveEnd);
pass('Executive Showcase assignment never writes a role field', assignmentSaveStart > -1 && assignmentSaveEnd > assignmentSaveStart && !/\brole\s*:/.test(assignmentSave));
pass('Executive Showcase assignment uses the trusted selected-employee callable', assignmentSave.includes('setEmployeeShowcaseAuthority({') && assignmentSave.includes('targetDocumentId: selected._docId') && !assignmentSave.includes("doc(db, 'employees'"));
pass('Executive Showcase service uses the narrow authority endpoint', authorityService.includes("httpsCallable(cloudFunctions, 'mutateEmployeeDirectory')") && authorityService.includes("action: 'set_showcase'"));
pass('Executive Showcase backend resolves only the validated target document', authorityBackend.includes('safeDocumentId(payload?.targetDocumentId') && authorityBackend.includes('db.collection("employees").doc(documentId)'));
pass('Only Primary Owner can save Showcase assignment', assignmentSave.includes('if (!selected || !isPrimaryOwner)'));
pass('Primary Owner target is explicitly blocked', assignmentSave.includes('selectedIsPrimaryOwner'));
pass('Currently managing account is explicitly blocked', assignmentSave.includes('selectedIsCurrentAccount'));
pass('Target account must be login-ready before enabling', assignmentSave.includes('selectedShowcaseAccountReady') && employee.includes('Activate account first'));
pass('Primary Owner ID protection is centralized from the audited existing value', assignment.includes("EXECUTIVE_SHOWCASE_PROTECTED_PRIMARY_OWNER_EMPLOYEE_ID = '7838'"));
pass('Runtime ignores assigned Showcase on protected Primary Owner', assignment.includes('if (!user || isExecutiveShowcaseProtectedPrimaryOwner(user)) return null'));
pass('Assigned access is a separate accessExperience value', types.includes("EXECUTIVE_SHOWCASE_ACCESS_EXPERIENCE = 'executive_showcase'"));
pass('Assigned configuration keeps duration fixed to 30 minutes', types.includes('EXECUTIVE_SHOWCASE_DURATION_MINUTES = 30') && assignment.includes('configuredDuration !== EXECUTIVE_SHOWCASE_DURATION_MINUTES'));
pass('Pulse remains unavailable in assigned v1.2', /pulse:\s*false/.test(types) && types.includes('pulse: false'));
pass('Session distinguishes assigned user from Owner preview', types.includes("'owner_preview' | 'assigned_user'") && session.includes("mode: 'assigned_user'"));
pass('Assigned user signs in as the real Firebase account before sandbox activation', session.includes('assignedShowcaseConfigWhenReady(user)') && session.includes('ensureAssignedShowcase(user)'));
pass('Assigned viewer remains a Demo persona while real currentUser is preserved', session.includes('DEMO_PERSONAS.line_manager') && session.includes('const viewerUser = showcaseUser || viewAsState?.user || currentUser'));
pass('Assigned sessions persist by account key, not a shared global active key', storage.includes('ACTIVE_SESSION_PREFIX') && storage.includes('activeSessionKey(accountKey)'));
pass('Each Showcase session has an isolated demo state key', storage.includes('dutysync:executive-showcase:demo:v1:'));
pass('Expired assigned sessions rotate to a fresh sandbox instead of falling into Production', session.includes('rotateAssignedExecutiveShowcase') && session.includes("showcaseState.mode === 'assigned_user'"));
pass('Assigned session rotation deletes old local session data first', session.includes('clearActiveExecutiveShowcaseSession(active.accountKey, active.sessionId)') && session.includes('resetDemoState()'));
pass('Assigned rotation never falls through to Production when entitlement changes mid-session', session.includes('assignedShowcaseConfigWhenReady(latestUserRef.current) || active.config') && session.includes('Never drop an already-isolated assigned session into Production mid-login'));
pass('Assigned banner does not expose Return-to-Owner exit action', banner.includes("const assigned = session.isAssignedShowcaseSession") && banner.includes('{!assigned && ('));
pass('Assigned sign-out cannot trigger the Owner-preview navigation callback', banner.includes('!wasAssignedRef.current') && banner.includes('wasAssignedRef.current = session.isAssignedShowcaseSession'));
pass('Assigned user can sign out cleanly from Profile', profile.includes('if (session.isAssignedShowcaseSession)') && profile.includes('signOutSafely({ force: true })'));
pass('Owner control now directs assignment through Employee Management', control.includes("navigation.navigate('EmployeeManagement')") && control.includes('separate employee account'));
pass('Owner control no longer starts a self Showcase session', !control.includes('startExecutiveShowcase(') && !control.includes('Start 30-Minute Showcase'));
pass('Firestore production mutations remain hard blocked while Showcase runtime is active', guardedFirestore.includes('assertExecutiveShowcaseProductionAllowed'));
pass('Cloud Functions remain hard blocked while Showcase runtime is active', guardedFunctions.includes('assertExecutiveShowcaseProductionAllowed'));
pass('Employee Management explains preview isolation without implementation copy', employee.includes('30-minute preview') && employee.includes('changes stay in the preview and do not affect live data') && !employee.includes('production Firestore mutations and Cloud Functions remain hard-blocked'));
pass('Primary Owner protection is visibly explained in Employee Management', employee.includes('Owner account protected') && employee.includes('cannot be assigned Executive Showcase access'));

console.log(`executive-showcase-user-assignment-smoke: ${assertions} assertions passed`);
