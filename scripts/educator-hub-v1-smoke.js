'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
let passed = 0;
function check(name, fn) { fn(); passed += 1; console.log(`PASS ${name}`); }
function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }

const templateSource = read('app/educatorHub/spotCheckTemplateV1.ts');
const backendTemplate = require(path.join(root, 'functions', 'educatorHubTemplateV1.js'));
const appIds = Array.from(templateSource.matchAll(/\{ id: '([a-zA-Z0-9.]+)', label:/g), (match) => match[1]);
check('app template contains exactly 62 checklist items', () => assert.equal(appIds.length, 62));
check('app/backend checklist IDs remain exactly in parity', () => assert.deepEqual([...appIds].sort(), [...backendTemplate.ALL_ITEM_IDS].sort()));
check('SharePoint NaN artifact is excluded from the template', () => assert(!/\bNaN\b/.test(templateSource)));
check('template version is explicit', () => assert.match(templateSource, /SPOT_CHECK_TEMPLATE_VERSION = 1/));

const home = read('app/HomeScreen.tsx');
check('Home imports the Educator Hub card and local gate', () => assert.match(home, /EducatorHubHomeCard[\s\S]*canUseEducatorHubFromHomeContext/));
check('Home renders Educator Hub without adding a dedicated Firebase load', () => {
  assert.match(home, /educatorHubHomeAccess\.allowed[\s\S]*<EducatorHubHomeCard/);
  const start = home.indexOf('const educatorHubHomeAccess');
  const addedArea = home.slice(start, start + 1000);
  assert.doesNotMatch(addedArea, /getDoc|getDocs|collection\(|query\(|onSnapshot/);
});

const card = read('app/educatorHub/EducatorHubHomeCard.tsx');
check('client access gate contains Owner, 8994, same-day Riyadh 9D', () => {
  assert.match(card, /roleKey[\s\S]*=== 'owner'/);
  assert.match(card, /employeeId === '8994'/);
  assert.match(card, /riyadhCalendarDateKey/);
  assert.match(card, /filter\(\(item\) => item\.date === todayDateKey\)/);
  assert.match(card, /todayRows\.some\(\(item\) => isEducation9DCode\(item\.shiftCode\)\)/);
});
check('Home card responds to narrow width and larger font scale', () => {
  assert.match(card, /useWindowDimensions/);
  assert.match(card, /width < 380 \|\| fontScale > 1\.12/);
});

const service = read('app/educatorHub/educatorHubService.ts');
check('all cloud calls use the existing guardedFunctions wrapper', () => {
  assert.match(service, /from '\.\.\/viewAs\/guardedFunctions'/);
  assert.doesNotMatch(service, /from 'firebase\/functions'/);
});
check('one Educator Hub callable endpoint is used', () => assert.match(service, /API_NAME = 'educatorHubApi'/));

const backend = read('functions/educatorHub.js');
check('backend stores Spot Checks under the independent Educator Hub namespace', () => {
  assert.match(backend, /HUB_ROOT_COLLECTION = 'educatorHub'/);
  assert.match(backend, /HUB_ROOT_DOCUMENT = 'spotChecks'/);
  assert.match(backend, /db\.collection\(HUB_ROOT_COLLECTION\)\.doc\(HUB_ROOT_DOCUMENT\)/);
  assert.doesNotMatch(backend, /db\.collection\('educationalActivities'\)/);
});
check('backend exposes a payload/context handler factory', () => {
  assert.match(backend, /function createEducatorHubHandler\(/);
  assert.match(
    backend,
    /const educatorHubHandler = async function educatorHubHandler\(payload = \{\}, context = \{\}\)/,
  );
  assert.match(backend, /return educatorHubHandler/);
  assert.doesNotMatch(backend, /request\?\.data|request\?\.auth/);
});
check('backend verifies active caller then Owner, 8994 or today 9D', () => {
  assert.match(backend, /evaluateEmployeeAccess/);
  assert.match(backend, /PRIVILEGED_EMPLOYEE_ID = '8994'/);
  assert.match(backend, /loadTodayCoverageDocs\(actor\.todayDateKey\)/);
  assert.match(backend, /collectEducation9DIds/);
});
check('backend access loads bounded exact coverage docs only', () => assert.match(backend, /\['cc', 'gc', 'ambulatory', 'admin'\]/));
check('history is bounded to 10 and recent to 20 with a collision-safe single-field cursor', () => {
  assert.match(backend, /HISTORY_LIMIT = 10/);
  assert.match(backend, /RECENT_LIMIT = 20/);
  assert.match(backend, /orderBy\('historySortKey', 'desc'\)\.limit\(HISTORY_LIMIT\)/);
  assert.match(backend, /nextCursorKey/);
  assert.doesNotMatch(backend, /startAfter\(cursorMs\)|orderBy\('submittedAtMs'/);
});
check('submit uses deterministic idempotency with content conflict detection', () => {
  assert.match(backend, /deterministicSpotCheckId/);
  assert.match(backend, /requestFingerprint/);
  assert.match(backend, /already used with different content/);
  assert.match(backend, /db\.runTransaction/);
  assert.match(backend, /transaction\.create\(checkRef/);
});
check('submitted record has no update/delete action in API', () => assert.doesNotMatch(backend, /action === ['"](?:update|edit|delete|remove)_spot_check/));

const featureFiles = [
  'app/EducatorHubScreen.tsx',
  'app/EducatorTraineeProfileScreen.tsx',
  'app/EducatorSpotCheckScreen.tsx',
  'app/EducatorSpotCheckDetailsScreen.tsx',
  'app/educatorHub/educatorHubService.ts',
].map(read).join('\n');
check('Educator Hub introduces no realtime listener or polling', () => assert.doesNotMatch(featureFiles, /onSnapshot|setInterval\(/));
check('Spot Check screen uses the production unsaved-changes guard', () => assert.match(read('app/EducatorSpotCheckScreen.tsx'), /useUnsavedChangesGuard\(navigation,/));
check('Spot Check uses focused Context, Comments and Review steps with no assessment wall', () => { const source = read('app/EducatorSpotCheckScreen.tsx'); assert.match(source, /\['Context', 'Comments', 'Review'\]/); assert.doesNotMatch(source, /SPOT_CHECK_TEMPLATE_V1\.map/); });
check('progress UI stays user-facing without technical competency commentary', () => {
  const source = read('app/educatorHub/EducatorHubUI.tsx');
  assert.match(source, /workflowV2SpotCheckCount/);
  assert.match(source, /SPOT CHECK PROGRESS/);
  assert.doesNotMatch(source, /This is not a competency score/);
});

const navBack = read('scripts/navigation-back-gesture-smoke.ts');
check('navigation back cardinalities are fully derived from approved route inventories', () => {
  const start = navBack.indexOf("test('every registered route appears exactly once in the route matrix'");
  const end = navBack.indexOf("test('Executive Showcase control remains an explicit internal-only route'", start);
  assert(start >= 0 && end > start);
  const block = navBack.slice(start, end);
  for (const assertion of [
    'assert.equal(registeredRoutes.length, expectedRoutes.length + internalOnlyRoutes.length);',
    'assert.equal(sharedRegisteredRoutes.length, expectedRoutes.length);',
    'assert.equal(matrixRows.length, expectedRoutes.length + internalOnlyRoutes.length);',
    'assert.equal(sharedMatrixRows.length, expectedRoutes.length);',
  ]) assert.equal(block.split(assertion).length - 1, 1);
  assert.doesNotMatch(block, /assert\.equal\(\s*(?:registeredRoutes|sharedRegisteredRoutes|matrixRows|sharedMatrixRows)\.length\s*,\s*(?:58|59)\s*\);/);
});

const navCoverage = read('scripts/navigation-route-coverage-smoke.ts');
check('route coverage cardinalities are source-derived rather than hardcoded', () => {
  assert.match(navCoverage, /sharedRegistered\.length === sharedMatrixRows\.length/);
  assert.match(navCoverage, /matrixRows\.length === registered\.length/);
  assert.doesNotMatch(navCoverage, /sharedRegistered\.length === (?:57|62)|matrixRows\.length === (?:58|63)|sharedMatrixRows\.length === (?:57|62)/);
});
const navAudit = read('docs/navigation-gesture-audit.md');
check('navigation audit repairs pre-existing TimeBalance omission', () => assert(navAudit.includes('| TimeBalance |')));
for (const route of ['EducatorHub', 'EducatorTraineeProfile', 'EducatorSpotCheck', 'EducatorSpotCheckDetails']) {
  check(`navigation audit documents ${route}`, () => assert(navAudit.includes(`| ${route} |`)));
}

const index = read('functions/index.js');
check('functions index uses the normalized callable wrapper', () => {
  assert.match(index, /createEducatorHubCallable/);
  assert.match(index, /handler: educatorHubHandler/);
  assert.match(index, /normalizeCallableInvocation/);
  assert.match(index, /exports\.educatorHubApi = functions\.https\.onCall\(educatorHubCallable\)/);
});

const app = read('App.tsx');
for (const route of ['EducatorHub', 'EducatorTraineeProfile', 'EducatorSpotCheck', 'EducatorSpotCheckDetails']) {
  check(`App registers ${route}`, () => assert.match(app, new RegExp(`name=["']${route}["']`)));
}

console.log(`EDUCATOR HUB V1.1 SMOKE: ${passed} checks passed`);
