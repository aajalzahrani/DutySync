import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  getBalancedGridItemWidth,
  getResponsiveColumnCount,
} from '../app/layout/responsiveLayout';

const root = path.resolve(process.cwd());
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
let passed = 0;
function test(name: string, run: () => void) { run(); passed += 1; console.log(`PASS ${name}`); }
function assertStyleMinHeightAtLeast(source: string, styleName: string, minimum: number) {
  const pattern = new RegExp(`${styleName}:\\s*\\{[^}]*minHeight:\\s*(\\d+)`, 's');
  const match = pattern.exec(source);
  assert.ok(match, `${styleName} must declare minHeight`);
  const actual = Number(match[1]);
  assert.ok(Number.isFinite(actual) && actual >= minimum, `${styleName} minHeight ${actual} is below ${minimum}`);
}

const screens = [
  'app/EducatorHubScreen.tsx',
  'app/EducatorTraineeProfileScreen.tsx',
  'app/EducatorSpotCheckScreen.tsx',
  'app/EducatorSpotCheckDetailsScreen.tsx',
];
const combined = screens.map(read).join('\n');
const hub = read('app/EducatorHubScreen.tsx');
const profile = read('app/EducatorTraineeProfileScreen.tsx');
const spot = read('app/EducatorSpotCheckScreen.tsx');
const details = read('app/EducatorSpotCheckDetailsScreen.tsx');
const homeCard = read('app/educatorHub/EducatorHubHomeCard.tsx');
const ui = read('app/educatorHub/EducatorHubUI.tsx');
const service = read('app/educatorHub/educatorHubService.ts');
const backend = read('functions/educatorHub.js');
const responsiveSmoke = read('scripts/cross-device-responsive-layout-smoke.ts');

for (const file of screens) {
  test(`${file} owns top/bottom Safe Area`, () => {
    const source = read(file);
    assert.match(source, /SafeAreaView/);
    assert.match(source, /edges=\{\['top', 'bottom'\]\}/);
  });
}

test('input-heavy Hub and Spot Check screens use the shared keyboard-aware scroll contract', () => {
  assert.match(hub, /keyboardAwareScrollProps/);
  assert.match(spot, /keyboardAwareScrollProps/);
});

test('root-stack Educator screens do not apply tab-bar content clearance', () => {
  assert.doesNotMatch(combined, /getTabScreenContentBottomPadding/);
});

test('Spot Check uses AdaptiveGrid instead of fixed two-column widths', () => {
  assert.match(spot, /AdaptiveGrid minItemWidth=\{136\} maxColumns=\{2\}/);
  assert.doesNotMatch(spot, /width:\s*['"](?:48|49|50)%['"]/);
});

test('shared Educator UI uses AdaptiveGrid for metric/action/history groups', () => {
  assert.match(ui, /AdaptiveGrid minItemWidth=\{92\} maxColumns=\{3\}/);
  assert.match(ui, /AdaptiveGrid minItemWidth=\{128\} maxColumns=\{2\}/);
});

test('Home card adapts to width and font scaling without device-model branches', () => {
  assert.match(homeCard, /useWindowDimensions/);
  assert.match(homeCard, /width < 380 \|\| fontScale > 1\.12/);
  assert.doesNotMatch(homeCard, /DeviceInfo|deviceName|iPhone\s*\d|Pixel\s*\d|Galaxy\s*S\d/i);
});

test('shared Educator hero adapts to width/font scale and retains 44pt back/action targets', () => {
  assert.match(ui, /useWindowDimensions/);
  assert.match(ui, /backBtn:\s*\{\s*width:\s*44,\s*height:\s*44/);
  assert.match(ui, /heroAction:\s*\{\s*minHeight:\s*44/);
});

test('Spot Check Context, level and navigation controls meet 44pt minimums', () => {
  assertStyleMinHeightAtLeast(spot, 'levelTile', 44);
  assertStyleMinHeightAtLeast(spot, 'preceptorRow', 44);
  assertStyleMinHeightAtLeast(spot, 'backAction', 44);
  assertStyleMinHeightAtLeast(spot, 'continueAction', 44);
});

test('profile tabs and history load-more controls meet touch-target requirements', () => {
  assert.match(profile, /tab:\s*\{[^}]*minHeight:\s*44/s);
  assert.match(profile, /loadMore:\s*\{[^}]*minHeight:\s*48/s);
});

test('Educator screens rely on the production stack back helper only', () => {
  screens.forEach((file) => assert.match(read(file), /goBackOrFallback/));
  assert.doesNotMatch(combined, /navigation(?:\?|\.)*\.?goBack\s*(?:\?\.|\.)?\s*\(/);
  assert.doesNotMatch(combined, /BackHandler|hardwareBackPress|PanResponder|GestureDetector|Gesture\.Pan|fullScreenGestureEnabled/);
});

test('Spot Check uses the production unsaved-change coordinator', () => {
  assert.match(spot, /useUnsavedChangesGuard\(navigation,\s*dirty && !submitting\)/);
});

test('Educator feature introduces no React Native Modal requiring a new dismissal contract', () => {
  assert.doesNotMatch(combined, /<Modal\b/);
});

test('Educator client transport is guarded and adds no direct Firestore client dependency', () => {
  assert.match(service, /from '\.\.\/viewAs\/guardedFunctions'/);
  assert.doesNotMatch(service, /firebase\/firestore|firebase\/functions/);
  assert.doesNotMatch(combined, /firebase\/firestore|onSnapshot|setInterval\(/);
});

test('Home access gate consumes already-loaded roster items and Riyadh calendar date only', () => {
  assert.match(homeCard, /buildDashboardTimeContext\(input\.now \|\| new Date\(\)\)\.riyadhCalendarDateKey/);
  assert.match(homeCard, /input\.rosterItems/);
  assert.match(homeCard, /const todayRows = \(input\.rosterItems \|\| \[\]\)\.filter\(\(item\) => item\.date === todayDateKey\)/);
  assert.match(homeCard, /const hasEducationDuty = todayRows\.some\(\(item\) => isEducation9DCode\(item\.shiftCode\)\)/);
  assert.doesNotMatch(homeCard, /firebase|firestore|getDoc|getDocs|collection\(|query\(/i);
});

test('backend samples the Riyadh authorization date once per resolved actor', () => {
  assert.match(backend, /const todayDateKey = todayIsoRiyadh\(\);/);
  const actorStart = backend.indexOf('async function resolveActor');
  const actorEnd = backend.indexOf('async function loadTodayCoverageDocs', actorStart);
  assert(actorStart >= 0 && actorEnd > actorStart);
  const actorBlock = backend.slice(actorStart, actorEnd);
  assert.equal((actorBlock.match(/todayIsoRiyadh\(\)/g) || []).length, 1);
});

test('backend uses only numbered 9D schedule-code predicate for daily Education access', () => {
  assert.match(backend, /isEducation9DCode\(coverageMemberCode\(member\)\)/);
});

test('project responsive QA still declares the full reviewed width/font matrix', () => {
  for (const width of [320, 340, 360, 375, 390, 393, 402, 414, 430, 440, 330, 350, 370, 380, 400, 420]) {
    assert(responsiveSmoke.includes(String(width)), `missing width ${width}`);
  }
  assert(responsiveSmoke.includes('1.15'), 'missing font scale 1.15');
  assert(/1\.3(?:0)?/.test(responsiveSmoke), 'missing font scale 1.30');
});

test('Educator AdaptiveGrid profiles remain non-overflowing on phones and tablets', () => {
  const widths = [320, 375, 440, 768, 820, 1024];
  const fontScales = [1, 1.15, 1.3];
  const profiles = [
    { minItemWidth: 92, maxColumns: 3, itemCount: 6, gap: 10 },
    { minItemWidth: 128, maxColumns: 2, itemCount: 4, gap: 10 },
    { minItemWidth: 136, maxColumns: 2, itemCount: 4, gap: 10 },
  ];
  for (const viewportWidth of widths) {
    const containerWidth = viewportWidth - 36;
    for (const fontScale of fontScales) {
      for (const profile of profiles) {
        const columns = getResponsiveColumnCount({ containerWidth, fontScale, ...profile });
        const itemWidth = getBalancedGridItemWidth({
          containerWidth,
          gap: profile.gap,
          columns,
          itemCount: profile.itemCount,
          index: 0,
        });
        const rowWidth = (itemWidth * columns) + (profile.gap * (columns - 1));
        assert(rowWidth <= containerWidth + 0.001, `${viewportWidth}/${fontScale}/${profile.minItemWidth}`);
      }
    }
  }
});

test('Educator feature contains no device-name specific responsive logic', () => {
  assert.doesNotMatch(`${combined}\n${homeCard}\n${ui}`, /DeviceInfo|deviceName|iPhone\s*\d|Pixel\s*\d|Galaxy\s*S\d/i);
});

test('details screen remains scrollable with safe bottom content clearance', () => {
  assert.match(details, /ScrollView/);
  assert.match(details, /paddingBottom:\s*48/);
});

const traineeReviewHome = read('app/educatorHub/TraineeReviewsHomeCard.tsx');
const traineeReviews = read('app/educatorHub/TraineeReviewsWorkspace.tsx');
const traineeReviewDetails = read('app/educatorHub/TraineeReviewDetailsView.tsx');
const mySpotDetails = read('app/educatorHub/MySpotCheckDetailsView.tsx');

test('Trainee Reviews and trainee Spot details preserve Safe Area and production back contracts', () => {
  for (const source of [traineeReviews, traineeReviewDetails, mySpotDetails]) {
    assert.match(source, /SafeAreaView/);
    assert.match(source, /goBackOrFallback/);
    assert.doesNotMatch(source, /BackHandler|hardwareBackPress|PanResponder|GestureDetector|Gesture\.Pan/);
  }
});

test('new review surfaces retain 44pt navigation and response targets', () => {
  assert.match(traineeReviews, /back:\s*\{\s*width:\s*44,\s*height:\s*44/);
  assert.match(traineeReviewDetails, /back:\s*\{\s*width:\s*44,\s*height:\s*44/);
  assert.match(mySpotDetails, /back:\s*\{\s*width:\s*44,\s*height:\s*44/);
  assert.match(mySpotDetails, /submit:\s*\{\s*minHeight:\s*54/);
});

test('Trainee Reviews Home card is responsive and performs no network read', () => {
  assert.match(traineeReviewHome, /useWindowDimensions/);
  assert.match(traineeReviewHome, /width < 380 \|\| fontScale > 1\.12/);
  assert.doesNotMatch(traineeReviewHome, /httpsCallable|firebase\/firestore|firebase\/functions|onSnapshot|setInterval\(/);
});

console.log(`EDUCATOR HUB PLATFORM CONTRACT SMOKE: ${passed} checks passed`);
