'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
let assertions = 0;

function check(value, message) {
  assert.ok(value, message);
  assertions += 1;
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function sha256(rel) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex');
}

function unchanged(rel, expected) {
  check(sha256(rel) === expected, `${rel} remains byte-for-byte protected.`);
}

const protectedHashes = {
  'app/EducationalActivitiesScreen.tsx': 'c9dcedcd0b5b4ea16f26cc402fb66db17c72a1528c8fcfbd3fd9aa47bede1480',
  'app/educationalActivities/educationalActivityGovernance.ts': '39525ddfa9627915eb3d5c180258230ab829a324b6c3ccd1c9133b30d5f3d6b4',
  'app/educationalActivities/educationalActivityDomain.ts': '4ae2a2238c9aee73810457c40855d7905669c47600b30ff4a928fcfab0b9b6d6',
  'functions/educationalActivitiesGovernance.js': 'cc1e663e92a17fac95c0913f7934591b1b69b898665c6ead078f7168b3c7d1b6',
  'functions/educationalActivityV2.js': '1db40f541b1e3551dcdcdc6a974130e0681b5706aacecfb0d5cf61e0a9824676',
  'functions/index.js': '401d48550553a2c85be5e42946a27ad1b9eabe69f92fca11fcf50664209ee27d',
  'firestore.rules': '1658f06ce742b504b432f4cf8b27fd22aa9211a413f02484c20877d87bca3e85',
  'firestore.indexes.json': '44e85e56e6f06d08d18ca77c9c6c6bec6480197227a0e7a4d8c8a4d923bedb0a',
  'App.tsx': '96a640fbef67efed303739f5fd534b6a02eac2075ad8991e827ee75ca5dc50c5',
};
Object.entries(protectedHashes).forEach(([rel, expected]) => unchanged(rel, expected));

const profile = read('app/ProfileScreen.tsx');
const profileGroup = read('app/ProfileGroupDetailScreen.tsx');
const management = read('app/EducationalActivityManagementScreen.tsx');
const details = read('app/EducationalActivityManagementDetailsScreen.tsx');
const editor = read('app/EducationalActivityEditorScreen.tsx');
const ui = read('app/educationalActivities/EducationalActivitiesUI.tsx');
const managementUi = read('app/educationalActivities/EducationalManagementUI.tsx');

// Direct Profile destination: preserve verified role/View As gate and remove the duplicate Management Tools row.
check(profile.includes("const user = session.viewerUser || session.currentUser || route?.params?.user || {}"), 'Profile continues to resolve View As identity first.');
check(
  /const canViewEducationManagement = verifiedForManagement\s*&& \(!showcase \|\| showcaseFeatures\?\.education === true\)\s*&& canSeeEducationalManagementEntry\(user\?\.role\)/.test(profile),
  'Direct Education row uses the canonical verified management and Showcase feature gates.',
);
check(profile.includes("key: 'education'"), 'Education is a direct Profile work-tool row.');
check(profile.includes("navigation.navigate('EducationalActivityManagement', { user, entrySource: 'profile' })"), 'Direct Profile row routes to management with Profile source context.');
check(!profileGroup.includes("key: 'educational-activities'"), 'Education is no longer duplicated inside Management Tools.');

// Management landing keeps the authoritative service and pagination contract.
check(management.includes("loadManagedEducationalActivities"), 'Management still uses the existing managed-activities service.');
check(!management.includes("firebase/firestore"), 'Management redesign does not add direct Firestore access.');
check(management.includes("page.nextCursor"), 'Management pagination remains wired to the existing cursor contract.');
check(management.includes("entrySource === 'profile'"), 'Management back handling recognizes direct Profile entry.');
check(management.includes("name: 'MainTabs', params: { screen: 'Profile' }"), 'Profile entry falls back to the Profile tab.');
check(management.includes("No active activities in this loaded page"), 'Client-side status filter does not misrepresent a paginated page as the full dataset.');
check(management.includes("EducationalManagementHero"), 'Premium management hero is installed.');
check(management.includes("EducationalManagementActivityCard"), 'Premium scan-friendly activity cards are installed.');

// Details: new overview is presentation-only; existing server actions remain present.
check(details.includes("const [activeTab, setActiveTab] = useState('overview')"), 'Activity Details opens on the new operational overview.');
check(details.includes("{ key: 'overview', label: 'Overview'"), 'Overview tab is registered.');
check(/\{ key: 'attendees', label: `People/.test(details), 'People label preserves the existing attendees tab key.');
for (const action of [
  'publishEducationalActivity',
  'startEducationalSession',
  'endEducationalSession',
  'decideEducationalAttendanceRequest',
  'updateEducationalManualAttendance',
  'updateEducationalActivityStatus',
]) {
  check(details.includes(action), `${action} remains wired in management details.`);
}
check(details.includes('EducationalActivityCommandHero'), 'Command-center hero is installed in activity details.');
check(details.includes('RegistrationCoverageCard'), 'Registration coverage remains available.');
check(details.includes('EducationalOperationalStatusCard'), 'Operational status remains available.');

// Editor: visual grouping only, existing draft/publish/update contracts remain untouched.
for (const action of [
  'saveEducationalActivityDraft',
  'publishEducationalActivity',
  'updatePublishedEducationalActivity',
  'validateEducationalActivityDraft',
  'generateEducationalSessions',
]) {
  check(editor.includes(action), `${action} remains wired in the activity editor.`);
}
check(editor.includes('EducationalEditorJourney'), 'Premium activity-builder journey is installed.');
check(editor.includes('EducationalActivityPolicyEditor draft={draft} onChange={patch}'), 'Existing policy editor contract remains in use.');
check(editor.includes('DutySyncDateRangeCalendar'), 'Existing DutySync date-range calendar remains in use.');
check(editor.includes('const [editorStep, setEditorStep] = useState(0)'), 'Create Activity uses page-by-page wizard state.');
check(editor.includes('educationalDraftStepErrors(normalized, editorStep)'), 'Each Next action validates the current wizard page.');
check(editor.includes('validateEducationalActivityDraft(normalizedDraft)'), 'Save and Publish re-run full client validation.');
check(editor.includes('Next: People') && editor.includes('Next: Schedule') && editor.includes('Next: Audience') && editor.includes('Next: Policies'), 'Wizard exposes sequential Next navigation across all creation pages.');
check(editor.includes('Review Activity') && editor.includes('previousEditorStep'), 'Review has an explicit reversible final step.');

const service = read('app/educationalActivities/educationalActivityService.ts');
const backend = read('functions/educationalActivities.js');
check(service.includes("'deleteEducationalActivityDraft'"), 'Client delete uses a dedicated callable instead of direct Firestore writes.');
check(details.includes("normalizeEducationalRole(user?.role) === 'owner'"), 'Delete Draft UI is visible only to the canonical Owner role.');
check(details.includes("activity.status === 'draft'"), 'Delete Draft UI is restricted to Draft activities.');
check(backend.includes("actor.role") && backend.includes("Only the Owner can delete an Activity Draft."), 'Server independently enforces Owner-only deletion.');
check(backend.includes("Only Draft Activities can be deleted. Cancel published Activities instead."), 'Server blocks hard deletion after publication.');
check(backend.includes("COLLECTIONS.bookings") && backend.includes("COLLECTIONS.requests") && backend.includes("COLLECTIONS.secrets") && backend.includes("COLLECTIONS.notifications"), 'Delete guard checks top-level operational history.');
check(backend.includes("activityRef.collection('attendanceHistory')") && backend.includes("activityRef.collection('reports')"), 'Delete guard checks Activity audit/report subcollections.');
check(backend.includes("item.ref.collection('endingOperations')") && backend.includes('hasUnexpectedSessionState'), 'Delete guard checks session operational history and unexpected session state.');
check(backend.includes('transaction.delete(activityRef)'), 'Draft deletion is committed in the secure server transaction.');

// Accessibility/readability floor on shared Education controls without changing Hub behavior.
check(ui.includes('accessibilityRole="tablist"'), 'Education tabs expose a tablist role.');
check(ui.includes('accessibilityState={{ selected: active === tab.key }}'), 'Education tabs expose selected state.');
check(/tab:\s*\{[^}]*minHeight:\s*4[4-9]/s.test(ui), 'Education tabs meet the 44pt minimum target.');
check(/chip:\s*\{[^}]*minHeight:\s*4[4-9]/s.test(ui), 'Education chips meet the 44pt minimum target.');
check(managementUi.includes("const READABLE_MUTED = '#5F6C80'"), 'Management visuals use the audited readable muted foreground.');
check(managementUi.includes('accessibilityRole="tab"'), 'Management filters expose tab semantics.');
check(managementUi.includes('accessibilityState={{ selected }}'), 'Management filters expose selected state.');

// Compact management cards: remove the hero-only workflow from white cards and expose Owner Draft actions safely.
check(!managementUi.slice(managementUi.indexOf('export function EducationalManagementActivityCard'), managementUi.indexOf('export function EducationalStatusPill')).includes('EducationalWorkflowGraphic'), 'Management cards no longer render the hero workflow graphic that created the oversized blank middle area.');
check(managementUi.includes("const showDraftMenu = activity.status === 'draft' && !!onEditDraft && !!onDeleteDraft"), 'Draft overflow actions only render when Draft callbacks are explicitly supplied.');
check(managementUi.includes('activityMenuButton') && managementUi.includes('ellipsis-horizontal'), 'Draft cards expose a compact overflow action control.');
check(managementUi.includes('Edit Draft') && managementUi.includes('Delete Draft'), 'Draft overflow menu exposes Edit Draft and Delete Draft actions.');
check(managementUi.includes("hitSlop={{ top: 4, right: 4, bottom: 4, left: 4 }}"), 'Draft overflow control preserves a comfortable effective touch target.');
check(/statCell:\s*\{[^}]*minHeight:\s*56/s.test(managementUi), 'Compact cards reduce stats height without shrinking operational text.');
check(management.includes("const owner = normalizeEducationalRole(user?.role) === 'owner'"), 'Management list derives Owner from the canonical Education role normalizer.');
check(management.includes("onEditDraft={owner && item.status === 'draft'"), 'Edit Draft overflow action is supplied only to Owner Draft cards.');
check(management.includes("onDeleteDraft={owner && item.status === 'draft'"), 'Delete Draft overflow action is supplied only to Owner Draft cards.');
check(management.includes('deleteEducationalActivityDraft(activity.id, user)'), 'List Delete Draft reuses the existing server-enforced delete callable.');
check(management.includes("current.filter((item) => item.id !== activity.id)"), 'Successful list deletion removes only the deleted Draft from the loaded page.');
check(!management.includes('actionError?.message'), 'List Draft deletion never exposes raw backend/Firebase errors to the user.');

console.log(`Educational Management Premium regression smoke passed: ${assertions} assertions.`);
