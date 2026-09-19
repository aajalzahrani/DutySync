#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const gate = require('./firebase-production-release-gate');

const ROOT = path.resolve(__dirname, '..');
const contract = JSON.parse(fs.readFileSync(path.join(__dirname, 'firebase-production-release-gate.contract.json'), 'utf8'));
const localIndexes = JSON.parse(fs.readFileSync(path.join(ROOT, 'firestore.indexes.json'), 'utf8').replace(/^\uFEFF/, ''));
const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
const firebaseJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8').replace(/^\uFEFF/, ''));
const packageLock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8').replace(/^\uFEFF/, ''));

let assertions = 0;
function check(condition, message) {
  assert.ok(condition, message);
  assertions += 1;
  console.log(`PASS ${message}`);
}

check(contract.projectId === 'staff-request-app', 'production project is pinned to staff-request-app');
check(contract.databaseId === '(default)', 'default Firestore database is pinned');
check(contract.expectedFunctions.length === 144, 'function architecture contract contains 144 reviewed Functions including Device Account Binding, Trainee Attendance Auto Checkout, Personnel File platform functions, employee authority mutation and employee directory read');
check(new Set(contract.expectedFunctions.map((item) => item.name)).size === contract.expectedFunctions.length, 'function architecture contract has no duplicate names');
check(contract.expectedRuntime.functionsNode === '22', 'authoritative Functions runtime contract requires Node 22');
check(contract.expectedFunctions.every((item) => item.runtime === 'nodejs22'), 'all 144 contracted Functions require nodejs22');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Node 22 runtime compatibility' && item.command === 'node' && item.args?.[0] === 'scripts/node-runtime-22-smoke.js'), 'Node 22 runtime compatibility is part of every reviewed Firebase release');
check(typeof contract.protectedFiles['scripts/firebase-production-release-gate.js'] === 'string' && typeof contract.protectedFiles['scripts/node-runtime-22-smoke.js'] === 'string', 'release gate and Node 22 proof are byte-for-byte protected');
check(contract.expectedFunctions.some((item) => item.name === 'educatorHubApi' && item.version === 'v2' && item.trigger === 'callable'), 'Educator Hub callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'educatorSummativeApi' && item.version === 'v2' && item.trigger === 'callable'), 'Educator Summative callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'traineeAttendanceApi' && item.version === 'v2' && item.trigger === 'callable'), 'Trainee Attendance callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'technicalSupportApi' && item.version === 'v2' && item.trigger === 'callable'), 'Technical Support callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'processTraineeAttendanceAutoCheckoutTask' && item.version === 'v1' && item.trigger === 'taskQueue' && item.runtime === 'nodejs22'), 'Trainee Attendance Auto Checkout Cloud Task worker is explicitly contracted on Node 22');
const attendanceQueueIam = contract.requiredTaskQueueIamBindings.find((item) => item.id === 'trainee-attendance-auto-checkout-enqueuer');
check(attendanceQueueIam?.queue === 'processTraineeAttendanceAutoCheckoutTask', 'Trainee Attendance Auto Checkout queue IAM is explicitly contracted');
check(attendanceQueueIam?.role === 'roles/cloudtasks.enqueuer', 'Trainee Attendance callable requires the least-privilege Cloud Tasks Enqueuer role');
check(attendanceQueueIam?.member === 'serviceAccount:440521834388-compute@developer.gserviceaccount.com', 'Trainee Attendance queue IAM is pinned to the deployed Gen2 runtime service account');
check(gate.hasIamBinding({ bindings: [{ role: attendanceQueueIam.role, members: [attendanceQueueIam.member] }] }, attendanceQueueIam), 'queue IAM validator accepts the exact required binding');
check(!gate.hasIamBinding({ bindings: [{ role: attendanceQueueIam.role, members: ['serviceAccount:other@example.iam.gserviceaccount.com'] }] }, attendanceQueueIam), 'queue IAM validator rejects the wrong principal');
check(!gate.hasIamBinding({ bindings: [{ role: 'roles/cloudtasks.viewer', members: [attendanceQueueIam.member] }] }, attendanceQueueIam), 'queue IAM validator rejects a role without enqueue permission');
check(contract.expectedFunctions.some((item) => item.name === 'claimCurrentDeviceAccountBinding' && item.version === 'v2' && item.trigger === 'callable'), 'Device Account Binding callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'mutateEmployeeDirectory' && item.version === 'v2' && item.trigger === 'callable'), 'employee authority mutation callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'readEmployeeDirectory' && item.version === 'v2' && item.trigger === 'callable'), 'employee directory read callable is explicitly contracted');
check(!contract.expectedFunctions.some((item) => item.name === 'syncDashboardRequestsSummaryOnRequestWrite'), 'retired Dashboard Request summary trigger is absent from the production topology contract');
check(!contract.expectedFunctions.some((item) => item.name === 'syncDashboardRequestsSummaryOnSwapWrite'), 'retired Dashboard Swap summary trigger is absent from the production topology contract');
check(contract.expectedFunctions.some((item) => item.name === 'mutateShiftEventOperational' && item.version === 'v2'), 'operational event mutation remains v2');
check(contract.expectedFunctions.some((item) => item.name === 'loadOperationsPulseReadModel' && item.version === 'v1'), 'Operations Pulse callable remains v1');
check(contract.expectedFunctions.some((item) => item.name === 'loadMyTimeBalance' && item.version === 'v2' && item.trigger === 'callable'), 'Time Balance employee read callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'reconcileEducationSessionCredits' && item.version === 'v1' && item.trigger.endsWith('document.update')), 'Education Time Balance reconciliation update trigger is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'reconcileEducationAttendanceCorrection' && item.version === 'v1' && item.trigger.endsWith('document.create')), 'Education attendance correction trigger is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'listScheduledBroadcasts' && item.version === 'v2' && item.trigger === 'callable'), 'Broadcast scheduled-list callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'scheduleBroadcastNotification' && item.version === 'v2' && item.trigger === 'callable'), 'Broadcast schedule callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'cancelScheduledBroadcast' && item.version === 'v2' && item.trigger === 'callable'), 'Broadcast cancel callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'processScheduledBroadcastTask' && item.version === 'v1' && item.trigger === 'taskQueue'), 'Broadcast Cloud Task worker is explicitly contracted');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Broadcast v1.6.1' && item.command === 'node' && item.args?.[0] === 'scripts/broadcast-v161-smoke.js'), 'Broadcast v1.6.1 regression is part of every reviewed Firebase release');
check(gate.deployedTriggerClass('providers/cloud.firestore/eventTypes/document.update') === 'firestore:write', 'Firestore document.update is normalized to the write trigger class');

const directTable = 'â”‚ mutateShiftEventOperational â”‚ v2 â”‚ callable â”‚ us-central1 â”‚ 256 â”‚ nodejs20 â”‚';
const directParsed = gate.parseFunctionsList(directTable);
check(directParsed.length === 1 && directParsed[0].name === 'mutateShiftEventOperational', 'Firebase function table parser handles native box drawing output');
const mojibakeParsed = gate.parseFunctionsList('Î“Ã¶Ã© mutateShiftEventOperational Î“Ã¶Ã© v2 Î“Ã¶Ã© callable Î“Ã¶Ã© us-central1 Î“Ã¶Ã© 256 Î“Ã¶Ã© nodejs20 Î“Ã¶Ã©');
check(mojibakeParsed.length === 1 && mojibakeParsed[0].version === 'v2', 'Firebase function table parser handles PowerShell mojibake output');
const windowsNpm = gate.prepareSpawn('npm', ['run', 'typecheck'], 'win32', { ComSpec: 'C:\\Windows\\System32\\cmd.exe' });
check(windowsNpm.executable === 'C:\\Windows\\System32\\cmd.exe', 'Windows npm executes through ComSpec instead of directly spawning npm.cmd');
check(windowsNpm.args.join('|') === '/d|/s|/c|npm run typecheck', 'Windows npm ordinary CLI tokens are not over-quoted');
const windowsGcloud = gate.prepareSpawn('gcloud', ['firestore', 'indexes', 'composite', 'list'], 'win32', { COMSPEC: 'cmd.exe' });
check(windowsGcloud.executable === 'cmd.exe', 'Windows gcloud executes through COMSPEC fallback');
check(windowsGcloud.args[3] === 'gcloud firestore indexes composite list', 'Windows gcloud ordinary CLI tokens are not over-quoted');

const windowsFirebase = gate.prepareSpawn('firebase', ['functions:list', '--project', 'staff-request-app'], 'win32', { ComSpec: 'cmd.exe' });
check(windowsFirebase.args[3] === 'firebase functions:list --project staff-request-app', 'Windows Firebase command names are passed without literal quote characters');
const windowsFirebaseIndexes = gate.prepareSpawn('firebase', ['firestore:indexes', '--project', 'staff-request-app'], 'win32', { ComSpec: 'cmd.exe' });
check(windowsFirebaseIndexes.args[3] === 'firebase firestore:indexes --project staff-request-app', 'Windows Firebase default-database index discovery omits the database flag');

const windowsGcloudFull = gate.prepareSpawn('gcloud', ['firestore', 'indexes', 'composite', 'list', '--project', 'staff-request-app', '--format=json'], 'win32', { ComSpec: 'cmd.exe' });
check(windowsGcloudFull.args[3] === 'gcloud firestore indexes composite list --project staff-request-app --format=json', 'Windows gcloud default-database index-state discovery omits the database flag');
check(gate.quoteWindowsShellArg('functions:list') === 'functions:list', 'Windows shell quoting leaves Firebase command tokens literal');
check(gate.databaseCliArgs('(default)').length === 0, 'default Firestore database is selected by omitting --database');
check(gate.databaseCliArgs('secondary').join('|') === '--database|secondary', 'non-default Firestore database keeps an explicit --database argument');
const gateSource = fs.readFileSync(path.join(__dirname, 'firebase-production-release-gate.js'), 'utf8');
check(gateSource.includes("mode === 'offline' || !productionDiscoveryAvailable"), 'function parity does not cascade false missing-inventory errors after discovery failure');
check(gateSource.includes('discovery.deployedIndexesAvailable !== false') && gateSource.includes('discovery.indexStatesAvailable !== false'), 'index parity/readiness do not cascade false NOT_FOUND errors after discovery failure');
check(gateSource.includes("'tasks', 'queues', 'get-iam-policy'") && gateSource.includes('verifyTaskQueueIamBindings(contract, mode, report)'), 'live release gate validates required Cloud Tasks queue IAM before smoke execution');

function transitionReport() {
  const rows = [];
  return {
    rows,
    pass(label, detail = '') { rows.push({ status: 'PASS', label, detail }); },
    fail(label, detail = '') { rows.push({ status: 'FAIL', label, detail }); },
  };
}

const transitionContract = {
  projectId: 'staff-request-app',
  expectedRuntime: { functionsNode: '22' },
  expectedFunctions: [
    { name: 'runtimeCompleted', version: 'v2', trigger: 'callable', location: 'us-central1', memory: '256', runtime: 'nodejs22' },
    { name: 'runtimeNext', version: 'v1', trigger: 'callable', location: 'us-central1', memory: '256', runtime: 'nodejs22' },
    { name: 'runtimePending', version: 'v2', trigger: 'scheduled', location: 'us-central1', memory: '512', runtime: 'nodejs22' },
  ],
};
const transitionLocal = [
  { name: 'runtimeCompleted', version: 'v2', triggerClass: 'callable' },
  { name: 'runtimeNext', version: 'v1', triggerClass: 'callable' },
  { name: 'runtimePending', version: 'v2', triggerClass: 'scheduled' },
];
const transitionDeployed = [
  { name: 'runtimeCompleted', version: 'v2', trigger: 'callable', location: 'us-central1', memory: '256', runtime: 'nodejs22' },
  { name: 'runtimeNext', version: 'v1', trigger: 'callable', location: 'us-central1', memory: '256', runtime: 'nodejs20' },
  { name: 'runtimePending', version: 'v2', trigger: 'scheduled', location: 'us-central1', memory: '512', runtime: 'nodejs20' },
];
const previousRuntimeTransition = process.env.DUTYSYNC_RELEASE_GATE_ALLOW_RUNTIME_TRANSITION;
const previousRuntimeManifest = process.env.DUTYSYNC_RELEASE_GATE_RUNTIME_MANIFEST;
const previousDeployTargets = process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS;
const rolloutTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'dutysync-runtime-rollout-'));
const rolloutManifestPath = path.join(rolloutTemp, 'batch.json');
const transitionNames = transitionContract.expectedFunctions.map((item) => item.name).sort();
function writeRolloutManifest(overrides = {}) {
  fs.writeFileSync(rolloutManifestPath, `${JSON.stringify({
    schemaVersion: 1,
    projectId: 'staff-request-app',
    fromRuntime: 'nodejs20',
    toRuntime: 'nodejs22',
    functionCount: transitionNames.length,
    functionNamesSha256: gate.sha256(transitionNames.join('\n')),
    completedFunctions: ['runtimeCompleted'],
    pendingFunctions: ['runtimeNext', 'runtimePending'],
    nextBatch: ['runtimeNext'],
    ...overrides,
  }, null, 2)}\n`, 'utf8');
}
try {
  delete process.env.DUTYSYNC_RELEASE_GATE_ALLOW_RUNTIME_TRANSITION;
  process.env.DUTYSYNC_RELEASE_GATE_RUNTIME_MANIFEST = rolloutManifestPath;
  process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS = 'runtimeNext';
  writeRolloutManifest();

  const predeployTransitionReport = transitionReport();
  gate.compareFunctionContract(transitionContract, transitionLocal, transitionDeployed, 'predeploy', predeployTransitionReport, true);
  check(!predeployTransitionReport.rows.some((row) => row.status === 'FAIL'), 'per-Function nodejs20-to-nodejs22 rollout manifest accepts only the declared production state');

  const randomMixtureReport = transitionReport();
  gate.compareFunctionContract(transitionContract, transitionLocal, transitionDeployed.map((item) => item.name === 'runtimePending' ? { ...item, runtime: 'nodejs22' } : item), 'predeploy', randomMixtureReport, true);
  check(randomMixtureReport.rows.some((row) => row.status === 'FAIL' && row.label === 'Production Function generation/runtime contract'), 'rollout manifest rejects an undeclared nodejs22 Function');

  const thirdRuntimeReport = transitionReport();
  gate.compareFunctionContract(transitionContract, transitionLocal, transitionDeployed.map((item) => item.name === 'runtimeNext' ? { ...item, runtime: 'nodejs18' } : item), 'predeploy', thirdRuntimeReport, true);
  check(thirdRuntimeReport.rows.some((row) => row.status === 'FAIL' && row.label === 'Production Function generation/runtime contract'), 'rollout manifest rejects every runtime other than the per-Function nodejs20/nodejs22 expectation');

  process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS = 'runtimePending';
  const targetMismatchReport = transitionReport();
  gate.compareFunctionContract(transitionContract, transitionLocal, transitionDeployed, 'predeploy', targetMismatchReport, true);
  check(targetMismatchReport.rows.some((row) => row.status === 'FAIL' && row.label === 'Production runtime rollout manifest'), 'rollout manifest requires deploy targets to exactly match nextBatch');

  process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS = 'runtimeNext';
  writeRolloutManifest({ pendingFunctions: ['runtimeNext'] });
  const partitionReport = transitionReport();
  gate.compareFunctionContract(transitionContract, transitionLocal, transitionDeployed, 'predeploy', partitionReport, true);
  check(partitionReport.rows.some((row) => row.status === 'FAIL' && row.label === 'Production runtime rollout manifest'), 'rollout manifest requires a complete disjoint Function partition');

  writeRolloutManifest();
  process.env.DUTYSYNC_RELEASE_GATE_ALLOW_RUNTIME_TRANSITION = 'nodejs20->nodejs22';
  const legacyReport = transitionReport();
  gate.compareFunctionContract(transitionContract, transitionLocal, transitionDeployed, 'predeploy', legacyReport, true);
  check(legacyReport.rows.some((row) => row.status === 'FAIL' && row.label === 'Production runtime rollout manifest'), 'legacy broad runtime allowance is rejected');
  delete process.env.DUTYSYNC_RELEASE_GATE_ALLOW_RUNTIME_TRANSITION;

  const strictTransitionReport = transitionReport();
  gate.compareFunctionContract(transitionContract, transitionLocal, transitionDeployed, 'strict', strictTransitionReport, true);
  check(strictTransitionReport.rows.some((row) => row.status === 'FAIL' && row.label === 'Production runtime rollout manifest'), 'strict production verification rejects a rollout manifest');

  delete process.env.DUTYSYNC_RELEASE_GATE_RUNTIME_MANIFEST;
  delete process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS;
  const strictFinalReport = transitionReport();
  gate.compareFunctionContract(transitionContract, transitionLocal, transitionContract.expectedFunctions, 'strict', strictFinalReport, true);
  check(!strictFinalReport.rows.some((row) => row.status === 'FAIL'), 'strict production verification accepts only the fully completed nodejs22 inventory');
} finally {
  fs.rmSync(rolloutTemp, { recursive: true, force: true });
  if (previousRuntimeTransition === undefined) delete process.env.DUTYSYNC_RELEASE_GATE_ALLOW_RUNTIME_TRANSITION;
  else process.env.DUTYSYNC_RELEASE_GATE_ALLOW_RUNTIME_TRANSITION = previousRuntimeTransition;
  if (previousRuntimeManifest === undefined) delete process.env.DUTYSYNC_RELEASE_GATE_RUNTIME_MANIFEST;
  else process.env.DUTYSYNC_RELEASE_GATE_RUNTIME_MANIFEST = previousRuntimeManifest;
  if (previousDeployTargets === undefined) delete process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS;
  else process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS = previousDeployTargets;
}


const windowsNode = gate.prepareSpawn('node', ['example.js'], 'win32', { ComSpec: 'cmd.exe' });
check(windowsNode.executable === 'node' && windowsNode.args[0] === 'example.js', 'Windows node executable remains a direct spawn');
const linuxNpm = gate.prepareSpawn('npm', ['run', 'typecheck'], 'linux', {});
check(linuxNpm.executable === 'npm', 'non-Windows npm remains a direct spawn');

const tsxBin = packageLock.packages?.['node_modules/tsx']?.bin?.tsx;
check(tsxBin === 'dist/cli.mjs', 'installed tsx package exposes the reviewed local CLI path');
const tsxSmokeChecks = contract.requiredSmokeChecks.filter((item) => String(item.args?.[0] || '').includes('tsx/dist/cli.mjs'));
check(tsxSmokeChecks.length === 7, 'all seven TypeScript smoke regressions use the local tsx CLI directly');
check(tsxSmokeChecks.every((item) => item.command === 'node'), 'TypeScript smoke regressions bypass npx/npm shell resolution');
check(!contract.requiredSmokeChecks.some((item) => item.command === 'npx'), 'release-gate regression contract contains no npx commands');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Time Balance + Coverage' && item.args?.[0] === 'scripts/time-balance-production-regression-smoke.js'), 'Time Balance + Coverage regression is part of every reviewed Firebase release');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Trainee Attendance Lifecycle + Trainee Events' && item.args?.[0] === 'scripts/trainee-attendance-wave-smoke.js'), 'Trainee Attendance lifecycle regression is part of every reviewed Firebase release');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Device Account Binding' && item.command === 'node' && item.args?.[0] === 'scripts/device-account-binding-smoke.js'), 'Device Account Binding regression is part of every reviewed Firebase release');

const canonical = gate.canonicalIndex({
  collectionGroup: 'shiftEvents',
  queryScope: 'COLLECTION',
  fields: [
    { fieldPath: 'endDate', order: 'ASCENDING' },
    { fieldPath: 'startDate', order: 'ASCENDING' },
    { fieldPath: '__name__', order: 'ASCENDING' },
  ],
});
check(canonical.fields.length === 2, 'implicit __name__ Firestore index field is ignored during parity');
const apiShapedKey = gate.indexKey({
  name: 'projects/staff-request-app/databases/(default)/collectionGroups/shiftEvents/indexes/example',
  queryScope: 'COLLECTION',
  fields: [
    { fieldPath: 'endDate', order: 'ASCENDING' },
    { fieldPath: 'startDate', order: 'ASCENDING' },
    { fieldPath: '__name__', order: 'ASCENDING' },
  ],
});
check(apiShapedKey === gate.indexKey({
  collectionGroup: 'shiftEvents',
  queryScope: 'COLLECTION',
  fields: [
    { fieldPath: 'endDate', order: 'ASCENDING' },
    { fieldPath: 'startDate', order: 'ASCENDING' },
  ],
}), 'gcloud API index resource names resolve back to collection-group parity keys');

const localKeys = new Set((localIndexes.indexes || []).map(gate.indexKey));
check(localKeys.size === (localIndexes.indexes || []).length, 'local Firestore composite indexes contain no duplicates');
for (const critical of contract.criticalQueryIndexes) {
  check(localKeys.has(gate.indexKey(critical.requiredIndex)), `critical index exists locally: ${critical.id}`);
}

const multiRange = gate.scanMultiRangeQueries();
const actualMultiRangeKeys = new Set(multiRange.map(gate.querySiteKey));
const expectedMultiRangeKeys = new Set(contract.criticalQueryIndexes.map(gate.querySiteKey));
check(actualMultiRangeKeys.size === expectedMultiRangeKeys.size, 'all multi-field inequality query sites are explicitly contracted');
for (const key of expectedMultiRangeKeys) check(actualMultiRangeKeys.has(key), `multi-range query contract is present: ${key}`);

const surface = gate.computeQuerySurface();
check(surface.overallSha256 === contract.querySurface.overallSha256, 'Firestore query surface matches reviewed SHA256 fingerprint');
check(surface.fileCount === contract.querySurface.fileCount, 'Firestore query-bearing file count matches contract');

check(packageJson.scripts['firebase:release-gate'] === 'node scripts/firebase-production-release-gate.js --mode strict', 'strict release gate npm command is installed');
check(packageJson.scripts['firebase:release-gate:offline'] === 'node scripts/firebase-production-release-gate.js --mode offline', 'offline release gate npm command is installed');
check(packageJson.scripts['firebase:release-gate:predeploy'] === 'node scripts/firebase-production-release-gate.js --mode predeploy', 'predeploy release gate npm command is installed');

const functionsConfig = Array.isArray(firebaseJson.functions) ? firebaseJson.functions[0] : firebaseJson.functions;
check(Array.isArray(functionsConfig.predeploy) && functionsConfig.predeploy.length === 1, 'Firebase Functions has exactly one release-gate predeploy hook');
check(functionsConfig.predeploy[0] === 'npm run firebase:release-gate:predeploy', 'Functions predeploy hook invokes the reviewed npm release-gate command');
check(!firebaseJson.firestore.predeploy && !firebaseJson.firestore.postdeploy, 'Firestore deployment is not trapped by a self-blocking index predeploy hook');

const rulesPath = path.join(ROOT, 'firestore.rules');
const rulesHash = crypto.createHash('sha256').update(fs.readFileSync(rulesPath)).digest('hex').toUpperCase();
check(rulesHash === contract.protectedFiles['firestore.rules'], 'Firestore Rules remain byte-for-byte protected');
const typeScriptCheck = contract.requiredSmokeChecks.find((item) => item.label === 'TypeScript');
check(typeScriptCheck && typeScriptCheck.command === 'node', 'TypeScript regression bypasses npm/cmd shell launching');
check(Array.isArray(typeScriptCheck.args) && typeScriptCheck.args.join('|') === 'node_modules/typescript/bin/tsc|--noEmit', 'TypeScript regression executes the local compiler directly');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Educator Trainee Reviews v1.3.1' && item.command === 'node' && item.args?.[0] === 'scripts/educator-trainee-reviews-v130-smoke.js'), 'Trainee Reviews v1.3.1 regression is part of every reviewed Firebase release');
check(typeof contract.protectedFiles['functions/educatorHub.js'] === 'string', 'Educator Hub backend is release-gate protected');
check(typeof contract.protectedFiles['functions/traineeReviewProjection.js'] === 'string', 'Trainer review projection backend is release-gate protected');
check(typeof contract.protectedFiles['functions/deviceAccountBinding.js'] === 'string', 'Device Account Binding backend is release-gate protected');
check(typeof contract.protectedFiles['functions/employeeAuthorityMutation.js'] === 'string', 'Device reset authorization path is release-gate protected');
check(typeof contract.protectedFiles['scripts/device-account-binding-smoke.js'] === 'string', 'Device Account Binding smoke is release-gate protected');
check(contract.requiredSmokeChecks.length >= 10, 'release gate includes broad authorization/runtime regression coverage');

console.log(`\nFirebase production release gate smoke passed: ${assertions} assertions.`);
