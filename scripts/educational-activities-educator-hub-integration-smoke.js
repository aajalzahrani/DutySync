'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
let assertions = 0;
function check(value, message) {
  assert.ok(value, message);
  assertions += 1;
  console.log(`PASS: ${message}`);
}

const profile = read('app/ProfileScreen.tsx');
const home = read('app/HomeScreen.tsx');
const employeeActivities = read('app/EducationalActivitiesScreen.tsx');
const hub = read('app/EducatorHubScreen.tsx');
const management = read('app/EducationalActivityManagementScreen.tsx');
const details = read('app/EducationalActivityManagementDetailsScreen.tsx');
const editor = read('app/EducationalActivityEditorScreen.tsx');
const service = read('app/educationalActivities/educationalActivityService.ts');
const governance = read('app/educationalActivities/educationalActivityGovernance.ts');
const backend = read('functions/educationalActivities.js');
const index = read('functions/index.js');
const routing = read('app/notifications/notificationRouting.ts');
const alertPresentation = read('app/notifications/alertPresentation.ts');
const portalLinking = read('app/portal/portalLinking.ts');
const educatorHubBackend = require(path.join(ROOT, 'functions', 'educatorHub.js'));

// IA: management has one primary visible home in Educator Hub.
check(!profile.includes("navigation.navigate('EducationalActivityManagement'"), 'Profile no longer exposes Education Activities management.');
check(!profile.includes("key: 'education'"), 'Profile no longer contains the former Education work-tool row.');
check(home.includes('<EducationalHomeCard'), 'Home keeps the employee-facing Education card.');
check(home.includes("navigation.navigate('EducationalActivities'"), 'Home keeps the employee Education Activities destination.');
check(!home.includes("navigation.navigate('EducationalActivityManagement'"), 'Home no longer exposes a parallel management entry.');
check(!employeeActivities.includes('EducationalStudioEntryCard'), 'Employee Education Activities no longer exposes a parallel Studio entry.');
check(employeeActivities.includes("navigation.navigate('EducationalActivityManagementDetails'"), 'Scoped Speaker/Organizer management details remain reachable.');

check(hub.includes("['owner', 'education_9d', 'employee_8994'].includes(accessReason)"), 'Educator Hub gates Education Activities to Owner, Education 9D, and employee 8994.');
check(hub.includes("navigation.navigate('EducationalActivityManagement', { user, entrySource: 'educator_hub' })"), 'Educator Hub is the primary management entry.');
check(hub.includes('Plan, publish and run learning activities from one place.'), 'Educator Hub exposes the premium human-readable Activities surface.');
check(hub.includes('minHeight: 154') && hub.includes('activityToolArrow: { width: 44, height: 44'), 'Premium Activities surface preserves responsive sizing and a 44pt primary affordance.');

// Authorization: reuse the exact Educator Hub server resolver, then explicitly omit weekend-only access.
const handlerPos = index.indexOf('const educatorHubHandler = createEducatorHubHandler({');
const activitiesPos = index.indexOf('const educationalActivityFunctions = createEducationalActivitiesFunctions({');
check(handlerPos >= 0 && handlerPos < activitiesPos, 'Educator Hub access handler is created before Education Activities authorization wiring.');
check(index.includes('resolveEducatorHubAccess: (context, payload = {}) => educatorHubHandler({'), 'Education Activities reuse the production Educator Hub access resolver.');
check(index.includes("action: 'access'"), 'Education Activities resolve the canonical Educator Hub access action.');
check(backend.includes("new Set(['owner', 'employee_8994', 'education_9d'])"), 'Education Activities explicitly allow only non-weekend Educator Hub reasons.');
check(!backend.includes('MANAGER_ROLES'), 'Legacy Line Manager/Operation role allowlist is removed from Education Activities.');
check(!backend.includes('canCreateDraft(actor.role)'), 'Draft creation no longer derives authority from the legacy role gate.');
check(backend.includes("canCreateDraft: managerAccess && actor.viewAsPreview !== true"), 'Server permissions disable creation during View As.');
check(backend.includes('canViewReport: managerAccess'), 'Reports follow the new management authority.');

const { resolveAccessDecision } = educatorHubBackend;
check(resolveAccessDecision({ actorRole: 'owner', actorEmployeeId: '1', education9DIds: new Set(), weekendDutyIds: new Set(), weekend: false }).reason === 'owner', 'Canonical Hub access identifies Owner.');
check(resolveAccessDecision({ actorRole: 'employee', actorEmployeeId: '8994', education9DIds: new Set(), weekendDutyIds: new Set(), weekend: false }).reason === 'employee_8994', 'Canonical Hub access identifies employee 8994.');
check(resolveAccessDecision({ actorRole: 'employee', actorEmployeeId: '9001', education9DIds: new Set(['9001']), weekendDutyIds: new Set(), weekend: false }).reason === 'education_9d', 'Canonical Hub access identifies effective Education 9D.');
check(resolveAccessDecision({ actorRole: 'employee', actorEmployeeId: '9002', education9DIds: new Set(), weekendDutyIds: new Set(['9002']), weekend: true }).allowed === false, 'Unverified weekend-only caller fields cannot confer Education management access.');
check(resolveAccessDecision({ actorRole: 'employee', actorEmployeeId: '9002', education9DIds: new Set(['9002']), weekendDutyIds: new Set(), weekend: true }).reason === 'education_9d', 'Server-verified Education coverage remains eligible on weekends.');
check(!backend.includes("'weekend_duty'"), 'Education Activities never promotes weekend-only access into management authority.');

// View As + cache isolation.
check(service.includes('managed:${identityKey}:${cursorKey}${previewCacheSuffix}'), 'Managed Activities cache is isolated by View As context.');
check(management.includes("const viewAsReadOnly = appSession.isViewAsActive"), 'Management landing detects View As.');
check(management.includes("const canCreate = accessState === 'allowed' && !viewAsReadOnly"), 'Management landing disables creation in View As.');
check(details.includes("const readOnly = viewAsReadOnly ||"), 'Activity management details are read-only in View As.');
check(editor.includes('&& !viewAsReadOnly') && editor.includes('managementAccessVerified'), 'Editor requires verified management navigation and rejects View As mutation.');

// Cross-platform input/navigation contracts.
check(editor.includes('{...keyboardAwareScrollProps}'), 'Activity editor keeps shared iOS/Android keyboard-aware scrolling.');
check(details.includes('{...keyboardAwareScrollProps}'), 'Management details use shared keyboard-aware scrolling.');
check(details.includes('KeyboardAvoidingView') && details.includes("Platform.OS === 'ios' ? 'padding' : 'height'"), 'Search modal adapts to iOS and Android keyboards.');
check(management.includes("entrySource === 'educator_hub'"), 'Management Back returns to Educator Hub.');
check(management.includes("entrySource === 'profile'"), 'Legacy Profile source fallback remains for route compatibility.');
check(details.includes("params: { user, entrySource }"), 'Management details preserve source-aware Back behavior.');
check(editor.includes("params: { user, entrySource }"), 'Editor preserves source-aware Back behavior.');
check(editor.includes('{ user, activityId: result.activityId, entrySource }'), 'Editor preserves Hub source after save and publish.');

// Deep link and notification compatibility remain unchanged.
check(portalLinking.includes("EducationalActivityManagement: 'education/manage'"), 'Existing management deep-link route remains registered.');
check(routing.includes("targetRoute: 'EducationalActivityDetails'") || routing.includes("'EducationalActivityDetails'"), 'Education notification routing still targets Activity Details.');
check(alertPresentation.includes('EducationalActivityDetails'), 'Foreground alert presentation still supports Education Activity Details.');

// No replacement client authority layer remains.
check(!governance.includes('canSeeEducationalManagementEntry'), 'Legacy client management visibility authority is removed.');
check(!governance.includes('canCreateEducationalDraft'), 'Legacy client draft authority is removed.');

console.log(`Education Activities -> Educator Hub integration smoke passed: ${assertions} assertions.`);
