const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let checks = 0; const check = (name, fn) => { fn(); checks += 1; console.log('PASS ' + name); };
const spot = read('app/EducatorSpotCheckScreen.tsx');
const spotDetails = read('app/EducatorSpotCheckDetailsScreen.tsx');
const mySpot = read('app/educatorHub/MySpotCheckDetailsView.tsx');
const home = read('app/HomeScreen.tsx');
const trainerHome = read('app/educatorHub/TraineeReviewsHomeCard.tsx');
const trainerList = read('app/educatorHub/TraineeReviewsWorkspace.tsx');
const trainerDetails = read('app/educatorHub/TraineeReviewDetailsView.tsx');
const service = read('app/educatorHub/educatorHubService.ts');
const hub = read('functions/educatorHub.js');
const sum = read('functions/educatorSummative.js');
const projection = read('functions/traineeReviewProjection.js');
const rules = read('firestore.rules');
const guard = read('app/viewAs/guardedFunctions.ts');
const types = read('app/educatorHub/educatorHubTypes.ts');
check('Spot Check is Context -> Comments -> Review with no assessment wall', () => { assert.match(spot, /\['Context', 'Comments', 'Review'\]/); assert.doesNotMatch(spot, /AssessmentButton|SPOT_CHECK_TEMPLATE_V1|Tap Done or Review/); });
check('Spot Context separates clinical, training and activity semantics', () => { for (const label of ['Clinical Placement','Training Context','Clinical Activity','Months in Training','LEVEL','Preceptor']) assert.match(spot, new RegExp(label)); assert.match(spot, /workloadHandled/); assert.match(spot, /workloadTotal/); assert.doesNotMatch(spot, /CLINICAL SNAPSHOT/); });
check('Spot Comments use the exact three Summative note surfaces', () => { for (const label of ['Assignment & Notes','Preceptor Recommendations','Preceptee Recommendations']) assert.match(spot, new RegExp(label.replace('&','&'))); assert.match(spotDetails, /Assignment & Notes/); assert.match(mySpot, /Preceptee Recommendations/); });
check('Spot v2 is explicit and legacy v1 submit remains fail-closed/backward compatible', () => { assert.match(spot, /workflowVersion: 2/); assert.match(hub, /SPOT_WORKFLOW_VERSION = 2/); assert.match(hub, /workflowVersion < SPOT_WORKFLOW_VERSION && !Object\.keys\(responses\)\.length/); assert.match(hub, /workflowV2 \? \{\} : buildNextSummaryState/); });
check('Spot v2 does not mutate checklist analytics', () => { const start = hub.indexOf('const next = workflowV2'); assert(start > 0); assert.match(hub.slice(start, start + 500), /workflowV2 \? \{\} : buildNextSummaryState/); });
check('Trainee sees only v2 Spot Checks, comments, own response and acknowledgement workflow', () => { assert.match(hub, /workflowVersion \|\| 0\) >= SPOT_WORKFLOW_VERSION/); assert.match(hub, /my_spot_list/); assert.match(hub, /respond_spot/); assert.match(mySpot, /Acknowledge Spot Check/); });
check('Final approval is separate; legacy trainer views remain read-only while Daily Clinical uses trainer-scoped action', () => {
  assert.match(hub, /finalize_spot/);
  assert.match(hub, /Only the original educator or Educator Hub administrator/);

  const spotStart = trainerDetails.indexOf('function SpotContent');
  const summativeStart = trainerDetails.indexOf('function SummativeContent');
  const dailyStart = trainerDetails.indexOf('function DailyClinicalContent');
  assert(spotStart > 0 && summativeStart > spotStart && dailyStart > summativeStart);

  const legacyTrainerViews = trainerDetails.slice(spotStart, dailyStart);
  assert.doesNotMatch(legacyTrainerViews, /Approve Evaluation|Give Final Approval|Submit Response|<TextInput/);

  const dailyTrainerView = trainerDetails.slice(dailyStart);
  assert.match(dailyTrainerView, /canAct = !readOnly/);
  assert.match(dailyTrainerView, /content\.requiresTrainer !== false/);
  assert.match(dailyTrainerView, /\['pending_trainer', 'returned_to_trainer'\]\.includes\(content\.status\)/);
  assert.match(dailyTrainerView, /decideDailyClinicalTrainerReview/);
  assert.doesNotMatch(dailyTrainerView, /finalize_spot|Give Final Approval/);
});
check('Trainer projection is server-only, snapshot-bound, and expires finishDate + 14 Riyadh days', () => { assert.match(projection, /TRAINER_REVIEW_GRACE_DAYS = 14/); assert.match(projection, /writeTrainerReviewProjection/); assert.match(hub, /sourceTrainerId !== actor\.employeeId/); assert.match(rules, /match \/educatorHub\/\{document=\*\*\}[\s\S]*allow read, write: if false/); });
check('Spot and Summative create one bounded trainer projection only for eligible new records', () => { assert.match(hub, /if \(workflowV2\) writeTrainerReviewProjection/); assert.match(sum, /writeTrainerReviewProjection/); });
check('Trainer Home availability is server-authoritative and bounded', () => { assert.match(home, /activeTrainer=\{heroTrainees\.length > 0\}/); assert.match(trainerHome, /loadTraineeReviewHomeHint/); assert.match(trainerHome, /loadTraineeReviewHomeAvailability/); assert.match(service, /trainer_reviews_home/); assert.match(hub, /handleTrainerReviewsHome/); assert.match(hub, /trainerItemsRef\(db, actor\.employeeId\)[\s\S]*where\('expiresAtMs', '>=', Date\.now\(\)\)[\s\S]*limit\(1\)/); assert.doesNotMatch(trainerHome, /firebase\/firestore/); });
check('Trainer availability keeps short-lived local cache while backend remains authoritative', () => { assert.match(service, /TRAINEE_REVIEW_HOME_CACHE_MS = 60 \* 1000/); assert.match(service, /AsyncStorage/); assert.match(service, /availableUntilMs/); assert.match(service, /trainer_reviews_list/); assert.match(trainerList, /loadTraineeReviews\(cacheIdentity\)/); });
check('Trainer first-view acknowledgement is idempotent and View As never marks viewed', () => { assert.match(hub, /if \(!viewedAtMs\)/); assert.match(hub, /transaction\.set\(ref, \{ viewedAtMs \}, \{ merge: true \}\)/); assert.match(trainerDetails, /!viewAsPreview && value/); assert.match(trainerDetails, /markTraineeReviewViewed/); });
check('No listeners, polling, AppState loops or new dependencies were introduced', () => { const combined = trainerHome + trainerList + trainerDetails + service; assert.doesNotMatch(combined, /onSnapshot|setInterval|AppState\.addEventListener/); assert.doesNotMatch(combined, /lottie|skia|reanimated|react-native-svg/i); });
check('View As exposes Spot Check and Trainer Review read actions but never mutations', () => {
  assert.match(guard, /'my_spot_list', 'my_spot_details'/);
  assert.doesNotMatch(guard, /EDUCATOR_HUB_VIEW_AS_READ_ACTIONS[\s\S]{0,260}'respond_spot'/);
  assert.match(hub, /VIEW_AS_READ_ACTIONS = new Set\(\[[^\n]*'trainer_reviews_home','trainer_reviews_list','trainer_review_details'[^\n]*\]\)/);
  assert.doesNotMatch(hub, /VIEW_AS_READ_ACTIONS = new Set\([^\n]*spot_progress/);
  assert.doesNotMatch(hub, /VIEW_AS_READ_ACTIONS = new Set\([^\n]*trainer_review_view/);
});

check('Trainer and trainee Spot DTOs contain no checklist/workload analytics', () => { const start=hub.indexOf('function safeSpotOrienteeRecord'); const end=hub.indexOf('function spotCheckSummary',start); const dto=hub.slice(start,end); assert.doesNotMatch(dto,/workloadHandled|workloadTotal|workloadPercent|doneCount|reviewCount|coveragePercent|needsReviewCount/); });
check('Trainer Summative context carries typed months-in-training from the authoritative record', () => { assert.match(types, /TraineeReviewSummativeContent[\s\S]*totalMonths: number/); assert.match(hub, /reviewType: 'summative'[\s\S]*totalMonths: Math\.max\(0, Number\(raw\.totalMonths \|\| 0\)\)/); assert.match(trainerDetails, /Months in Training/); });
check('PremiumCard note styles remain ViewStyle-compatible without array props', () => { assert.doesNotMatch(spotDetails, /<PremiumCard style=\{\[s\.noteCard/); assert.doesNotMatch(mySpot, /<PremiumCard style=\{\[s\.note/); assert.doesNotMatch(trainerDetails, /<PremiumCard style=\{\[s\.note/); });
check('Spot submit narrows level before building the typed v2 payload', () => { assert.match(spot, /!selectedPreceptor \|\| !level\) return;/); });
console.log(`TRAINEE REVIEWS + SPOT CHECK v1.3.1 SMOKE: ${checks} checks passed`);
