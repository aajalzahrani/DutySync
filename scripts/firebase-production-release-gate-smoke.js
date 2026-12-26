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
const historicalContract=require('./helpers/v7-release-compat.cjs').historicalContract(contract);
const reviewedInventory = require('./helpers/r3-function-inventory.cjs')(historicalContract);
require('./helpers/reviewed-m13-production-delta.cjs').verifySource();
check(historicalContract.expectedFunctions.length === reviewedInventory.total + 3, 'historical 164 immutable + exactly three M13 promoted exports');
check(contract.expectedFunctions.length===168 && contract.expectedFunctions.some(row=>row.name==='readShiftEventAdministrativeClosures' && row.version==='v2' && row.runtime==='nodejs22'), 'v7 adds one exact callable without changing historical M13 receipt');
check(new Set(contract.expectedFunctions.map((item) => item.name)).size === contract.expectedFunctions.length, 'function architecture contract has no duplicate names');
const stagedNames = ['getMyNotificationHistory','r3MutateClientWorkflow'];
for(const name of stagedNames){
 check(contract.expectedFunctions.some(item=>item.name===name && item.runtime==='nodejs22' && item.location==='us-central1'),`reviewed live/deploy Function exists: ${name}`);
}
check(reviewedInventory.deferred.length===5 && reviewedInventory.management.length===3 && reviewedInventory.coverageSaves.length===1 && reviewedInventory.history.length===1 && reviewedInventory.added.length===1,
 'five operational Manpower exports remain deferred; three management and one protected save reviewed in 155 Function contract');
check(contract.expectedFunctions.find(item=>item.name==='r3MutateClientWorkflow')?.trigger==='callable',
 'trusted workflow uses Callable ID-token auth, not Firestore AuthContext');
check(!contract.expectedFunctions.some(item=>item.name==='r3DeliverNotificationOutbox') &&
 !fs.readFileSync(path.join(ROOT,'functions','index.js'),'utf8').includes('exports.r3DeliverNotificationOutbox'),
 'R3 notification delivery is atomic in the Callable; no new me-central2 Eventarc trigger');
check(!contract.expectedFunctions.some(item=>item.name==='r3BridgeAuthenticatedClientNotification'),
 'unsafe AuthContext bridge cannot deploy');
check(contract.stagedRelease?.wave==='R3_TRUSTED_CALLABLE' && contract.stagedRelease.productionRulesApproved===false &&
 contract.stagedRelease.productionOtaApproved===false && contract.stagedRelease.manpowerTriggersApproved===false,
 'R3 stage never auto-approves Rules, OTA or Manpower');
check(fs.readFileSync(path.join(ROOT,'functions','index.js'),'utf8').includes("onCall({secrets:['DUTYSYNC_NOTIFICATION_HISTORY_CURSOR_KEY']"),
 'existing notification History secret contract retained');
check(fs.readFileSync(path.join(ROOT,'functions','shared','domain','manpowerFeatureRollout.js'),'utf8').includes("env[RELEASE_ENV] === 'enabled'"),
 'Manpower remains explicit opt-in');

check(contract.expectedRuntime.functionsNode === '22', 'authoritative Functions runtime contract requires Node 22');
check(contract.expectedFunctions.every((item) => item.runtime === 'nodejs22'), 'all exactly reviewed contracted Functions require nodejs22');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Node 22 runtime compatibility' && item.command === 'node' && item.args?.[0] === 'scripts/node-runtime-22-smoke.js'), 'Node 22 runtime compatibility is part of every reviewed Firebase release');
check(typeof contract.protectedFiles['scripts/firebase-production-release-gate.js'] === 'string' && typeof contract.protectedFiles['scripts/node-runtime-22-smoke.js'] === 'string', 'release gate and Node 22 proof are byte-for-byte protected');
check(contract.expectedFunctions.some((item) => item.name === 'educatorHubApi' && item.version === 'v2' && item.trigger === 'callable'), 'Educator Hub callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'educatorSummativeApi' && item.version === 'v2' && item.trigger === 'callable'), 'Educator Summative callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'traineeAttendanceApi' && item.version === 'v2' && item.trigger === 'callable'), 'Trainee Attendance callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'technicalSupportApi' && item.version === 'v2' && item.trigger === 'callable'), 'Technical Support callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'rcaChallengesApi' && item.version === 'v2' && item.trigger === 'callable'), 'RCA Challenges callable is explicitly contracted');
check(contract.expectedFunctions.some((item) => item.name === 'reconcileLegacySwapAcceptance' && item.version === 'v1' && item.trigger === 'providers/cloud.firestore/eventTypes/document.write' && item.runtime === 'nodejs22'), 'Swap Legacy Acceptance reconciliation trigger is explicitly contracted on Node 22');
check(contract.expectedFunctions.some((item) => item.name === 'processTraineeAttendanceAutoCheckoutTask' && item.version === 'v1' && item.trigger === 'taskQueue' && item.runtime === 'nodejs22'), 'Trainee Attendance Auto Checkout Cloud Task worker is explicitly contracted on Node 22');
check(contract.expectedFunctions.some((item) => item.name === 'processDailyClinicalProgressTimeoutTask' && item.version === 'v1' && item.trigger === 'taskQueue' && item.runtime === 'nodejs22'), 'Daily Clinical Progress timeout Cloud Task worker is explicitly contracted on Node 22');
check(contract.expectedFunctions.some((item) => item.name === 'reconcileDailyClinicalProgressTimeouts' && item.version === 'v1' && item.trigger === 'scheduled' && item.runtime === 'nodejs22'), 'Daily Clinical Progress timeout reconciler is explicitly contracted on Node 22');
const attendanceQueueIam = contract.requiredTaskQueueIamBindings.find((item) => item.id === 'trainee-attendance-auto-checkout-enqueuer');
check(attendanceQueueIam?.queue === 'processTraineeAttendanceAutoCheckoutTask', 'Trainee Attendance Auto Checkout queue IAM is explicitly contracted');
check(attendanceQueueIam?.role === 'roles/cloudtasks.enqueuer', 'Trainee Attendance callable requires the least-privilege Cloud Tasks Enqueuer role');
check(attendanceQueueIam?.member === 'serviceAccount:440521834388-compute@developer.gserviceaccount.com', 'Trainee Attendance queue IAM is pinned to the deployed Gen2 runtime service account');
const dailyProgressQueueIam = contract.requiredTaskQueueIamBindings.find((item) => item.id === 'daily-clinical-progress-timeout-enqueuer');
check(dailyProgressQueueIam?.queue === 'processDailyClinicalProgressTimeoutTask', 'Daily Clinical Progress timeout queue IAM is explicitly contracted');
check(dailyProgressQueueIam?.role === 'roles/cloudtasks.enqueuer', 'Educator Hub callable requires the least-privilege Cloud Tasks Enqueuer role');
check(dailyProgressQueueIam?.member === 'serviceAccount:440521834388-compute@developer.gserviceaccount.com', 'Daily Clinical Progress queue IAM is pinned to the deployed Gen2 runtime service account');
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
check(contract.requiredSmokeChecks.some((item) => item.label === 'Swap client direct-write guard' && item.command === 'node' && item.args?.[0] === 'scripts/swap-client-direct-write-guard.js'), 'client direct swap writes are blocked by every reviewed Firebase release');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Swap Smart consumption contract' && item.command === 'node' && item.args?.[0] === 'scripts/swap-smart-consumption-contract-smoke.js'), 'Single and Linked Smart Swap read/write budget is enforced by every reviewed Firebase release');
check(typeof contract.protectedFiles['scripts/swap-smart-consumption-contract-smoke.js'] === 'string', 'Smart Swap consumption contract is byte-for-byte protected');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Requests Swap Center' && item.command === 'node' && item.args?.[0] === 'scripts/requests-main-workspace-regression-smoke.js'), 'Requests Swap Center regression is part of every reviewed Firebase release');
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
check(gateSource.includes("{ env: { DEBUG: '' } }"), 'Firestore index discovery suppresses inherited Firebase DEBUG logs before JSON parsing');
check(gateSource.includes('DUTYSYNC_RELEASE_GATE_ALLOW_PENDING_QUEUE_IAM') && gateSource.includes('valid only in predeploy mode'), 'pending queue IAM allowance is explicit and predeploy-only');
check(gateSource.includes('pending queue IAM requires matching pending Function create allowance'), 'pending queue IAM allowance requires the exact corresponding Function create allowance');
check(gateSource.includes('pending-create allowance is stale because the queue already exists'), 'pending queue IAM allowance fails closed once the queue exists');
check(gateSource.includes('DUTYSYNC_RELEASE_GATE_ALLOW_PENDING_CREATE is valid only in predeploy mode'), 'pending Function creation allowance is rejected outside predeploy mode');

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

const previousFunctionChangeManifest = process.env.DUTYSYNC_RELEASE_GATE_FUNCTION_CHANGE_MANIFEST;
const previousFunctionDeployTargets = process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS;
const functionChangeTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'dutysync-function-change-'));
const functionChangeManifestPath = path.join(functionChangeTemp, 'change.json');
const functionChangeContract = {
  projectId: 'staff-request-app',
  expectedFunctions: [
    { name: 'personnelFileControlApi', version: 'v2', trigger: 'callable', location: 'us-central1', memory: '1024', runtime: 'nodejs22' },
  ],
};
const functionChangeLocal = [{ name: 'personnelFileControlApi', version: 'v2', triggerClass: 'callable' }];
const functionChangeDeployed = [{ name: 'personnelFileControlApi', version: 'v2', trigger: 'callable', location: 'us-central1', memory: '256', runtime: 'nodejs22' }];
function writeFunctionChangeManifest(overrides = {}) {
  fs.writeFileSync(functionChangeManifestPath, `${JSON.stringify({
    schemaVersion: 1,
    projectId: 'staff-request-app',
    changes: [{
      name: 'personnelFileControlApi',
      from: { version: 'v2', trigger: 'callable', location: 'us-central1', memory: '256', runtime: 'nodejs22' },
      to: { version: 'v2', trigger: 'callable', location: 'us-central1', memory: '1024', runtime: 'nodejs22' },
    }],
    ...overrides,
  }, null, 2)}\n`, 'utf8');
}
try {
  process.env.DUTYSYNC_RELEASE_GATE_FUNCTION_CHANGE_MANIFEST = functionChangeManifestPath;
  process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS = 'personnelFileControlApi';
  writeFunctionChangeManifest();

  const exactChangeReport = transitionReport();
  gate.compareFunctionContract(functionChangeContract, functionChangeLocal, functionChangeDeployed, 'predeploy', exactChangeReport, true);
  check(!exactChangeReport.rows.some((row) => row.status === 'FAIL'), 'exact Function topology manifest allows only the declared predeploy memory transition');

  const wrongProductionStateReport = transitionReport();
  gate.compareFunctionContract(functionChangeContract, functionChangeLocal, [{ ...functionChangeDeployed[0], memory: '512' }], 'predeploy', wrongProductionStateReport, true);
  check(wrongProductionStateReport.rows.some((row) => row.status === 'FAIL' && row.label === 'Production Function generation/runtime contract'), 'Function topology manifest rejects an undeclared production from-state');

  process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS = 'anotherFunction';
  const wrongTargetReport = transitionReport();
  gate.compareFunctionContract(functionChangeContract, functionChangeLocal, functionChangeDeployed, 'predeploy', wrongTargetReport, true);
  check(wrongTargetReport.rows.some((row) => row.status === 'FAIL' && row.label === 'Production Function change manifest'), 'Function topology manifest requires deploy targets to exactly match its changes');

  process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS = 'personnelFileControlApi';
  writeFunctionChangeManifest({ changes: [{
    name: 'personnelFileControlApi',
    from: { version: 'v2', trigger: 'callable', location: 'us-central1', memory: '256', runtime: 'nodejs22' },
    to: { version: 'v2', trigger: 'callable', location: 'us-central1', memory: '512', runtime: 'nodejs22' },
  }] });
  const wrongToStateReport = transitionReport();
  gate.compareFunctionContract(functionChangeContract, functionChangeLocal, functionChangeDeployed, 'predeploy', wrongToStateReport, true);
  check(wrongToStateReport.rows.some((row) => row.status === 'FAIL' && row.label === 'Production Function change manifest'), 'Function topology manifest to-state must exactly match the reviewed contract');

  writeFunctionChangeManifest();
  const strictFunctionChangeReport = transitionReport();
  gate.compareFunctionContract(functionChangeContract, functionChangeLocal, functionChangeDeployed, 'strict', strictFunctionChangeReport, true);
  check(strictFunctionChangeReport.rows.some((row) => row.status === 'FAIL' && row.label === 'Production Function change manifest'), 'strict production verification rejects a Function topology transition manifest');
} finally {
  fs.rmSync(functionChangeTemp, { recursive: true, force: true });
  if (previousFunctionChangeManifest === undefined) delete process.env.DUTYSYNC_RELEASE_GATE_FUNCTION_CHANGE_MANIFEST;
  else process.env.DUTYSYNC_RELEASE_GATE_FUNCTION_CHANGE_MANIFEST = previousFunctionChangeManifest;
  if (previousFunctionDeployTargets === undefined) delete process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS;
  else process.env.DUTYSYNC_RELEASE_GATE_DEPLOY_TARGETS = previousFunctionDeployTargets;
}


const windowsNode = gate.prepareSpawn('node', ['example.js'], 'win32', { ComSpec: 'cmd.exe' });
check(windowsNode.executable === 'node' && windowsNode.args[0] === 'example.js', 'Windows node executable remains a direct spawn');
const linuxNpm = gate.prepareSpawn('npm', ['run', 'typecheck'], 'linux', {});
check(linuxNpm.executable === 'npm', 'non-Windows npm remains a direct spawn');

const tsxBin = packageLock.packages?.['node_modules/tsx']?.bin?.tsx;
check(tsxBin === 'dist/cli.mjs', 'installed tsx package exposes the reviewed local CLI path');
const tsxSmokeChecks = contract.requiredSmokeChecks.filter((item) => String(item.args?.[0] || '').includes('tsx/dist/cli.mjs'));
check(tsxSmokeChecks.length === 11, 'all eleven TypeScript smoke regressions use the local tsx CLI directly');
check(tsxSmokeChecks.every((item) => item.command === 'node'), 'TypeScript smoke regressions bypass npx/npm shell resolution');
check(!contract.requiredSmokeChecks.some((item) => item.command === 'npx'), 'release-gate regression contract contains no npx commands');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Ambulatory Code Change End-to-End' && item.command === 'node' && item.args?.[0] === 'scripts/events-ambulatory-code-change-e2e-smoke.js'), 'Ambulatory Code Change server/domain regression is part of every reviewed Firebase release');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Ambulatory Code Change Client + Dashboard' && item.command === 'node' && item.args?.[0] === 'node_modules/tsx/dist/cli.mjs'), 'Ambulatory Code Change client/dashboard regression is part of every reviewed Firebase release');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Time Balance + Coverage' && item.args?.[0] === 'scripts/time-balance-production-regression-smoke.js'), 'Time Balance + Coverage regression is part of every reviewed Firebase release');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Daily Clinical Progress v1.0.0' && item.args?.[0] === 'scripts/daily-clinical-progress-v100-smoke.js'), 'Daily Clinical Progress base contract is part of every reviewed Firebase release');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Daily Clinical Progress Reminders + Checkout Gate v1.1.0' && item.args?.[0] === 'scripts/daily-clinical-progress-v110-notifications-checkout-smoke.js'), 'Daily Clinical Progress reminders and checkout gate regression is part of every reviewed Firebase release');
check(typeof contract.protectedFiles['scripts/daily-clinical-progress-v110-notifications-checkout-smoke.js'] === 'string', 'Daily Clinical Progress v1.1.0 smoke is release-gate protected');
check(contract.requiredSmokeChecks.some((item) => item.args?.includes('scripts/notification-routing-smoke.ts')), 'Daily Statistics and Evaluation notification routing regression is part of every reviewed Firebase release');
check(contract.requiredSmokeChecks.some((item) => item.args?.includes('scripts/load-stats-orientee-reminder-smoke.ts')), 'Daily Statistics and Evaluation reminder coexistence regression is part of every reviewed Firebase release');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Daily Statistics and Evaluation v1.2.1 UX + Back + Keyboard' && item.args?.[0] === 'scripts/daily-statistics-evaluation-v121-ux-smoke.js'), 'Daily Statistics and Evaluation v1.2.1 UX and note-quality regression is part of every reviewed Firebase release');
check(typeof contract.protectedFiles['scripts/daily-statistics-evaluation-v121-ux-smoke.js'] === 'string', 'Daily Statistics and Evaluation v1.2.1 UX smoke is release-gate protected');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Daily Statistics Workflow Integrity v2.0.1' && item.args?.[0] === 'scripts/daily-statistics-workflow-integrity-v201-smoke.js'), 'Daily Statistics Workflow Integrity v2.0.1 is part of every reviewed Firebase release');
check(typeof contract.protectedFiles['scripts/daily-statistics-workflow-integrity-v201-smoke.js'] === 'string', 'Daily Statistics Workflow Integrity v2.0.1 smoke is release-gate protected');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Daily Stats PFT Entry Eligibility v2.0.2' && item.args?.[0] === 'scripts/daily-statistics-workflow-integrity-v202-smoke.js'), 'Daily Stats PFT Entry Eligibility v2.0.2 is part of every reviewed Firebase release');
check(typeof contract.protectedFiles['scripts/daily-statistics-workflow-integrity-v202-smoke.js'] === 'string', 'Daily Stats PFT Entry Eligibility v2.0.2 smoke is release-gate protected');
// The newest review has been structured metadata since the dashboard candidate.
// Preserve that latest review's explicit HOLD rather than treating it as a string.
const latestReview = contract.lastReviewedChange;
check(latestReview && !Array.isArray(latestReview) && typeof latestReview === 'object'
  && latestReview.changeId === 'DUTYSYNC_DASHBOARD_PATCH01_PATCH02_HEADLESS_QA_CANDIDATE_20261101'
  && typeof latestReview.scope === 'string' && latestReview.scope.length > 0
  && latestReview.releaseState === 'QA_HOLD'
  && latestReview.requires === 'OFFICIAL_FIREBASE_OFFLINE_STRICT_AND_EMULATOR_PLUS_EXACT_PRODUCTION_STATUS',
  'latest structured release review remains explicitly QA_HOLD pending full production gates');
// PFT's historical acceptance remains asserted through the mandatory smoke and
// its byte-for-byte protected source; it is not the *latest* review anymore.
const pftSmokePath = 'scripts/daily-statistics-workflow-integrity-v202-smoke.js';
check(contract.requiredSmokeChecks.some((item) => item.label === 'Daily Stats PFT Entry Eligibility v2.0.2'
  && item.command === 'node' && item.args?.[0] === pftSmokePath)
  && typeof contract.protectedFiles[pftSmokePath] === 'string'
  && crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, pftSmokePath))).digest('hex').toUpperCase()
     === contract.protectedFiles[pftSmokePath],
  'PFT Entry Eligibility v2.0.2 remains required and pinned to its exact historical test source');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Trainee Attendance Lifecycle + Trainee Events' && item.args?.[0] === 'scripts/trainee-attendance-wave-smoke.js'), 'Trainee Attendance lifecycle regression is part of every reviewed Firebase release');
check(contract.requiredSmokeChecks.some((item) => item.label === 'Trainee Attendance Breaks' && item.command === 'node' && item.args?.[0] === 'scripts/trainee-attendance-breaks-smoke.js'), 'Trainee Attendance Breaks regression is part of every reviewed Firebase release');
check(typeof contract.protectedFiles['scripts/trainee-attendance-breaks-smoke.js'] === 'string', 'Trainee Attendance Breaks smoke is release-gate protected');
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

const reviewedQuerySurfaceInput = Object.entries(contract.querySurface.files)
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([name, hash]) => `${name}:${hash}`)
  .join('\n');
const reviewedQuerySurfaceSha = crypto.createHash('sha256').update(reviewedQuerySurfaceInput).digest('hex').toUpperCase();
check(reviewedQuerySurfaceSha === contract.querySurface.overallSha256, 'reviewed Firestore query-surface contract digest is internally consistent');

const surface = gate.computeQuerySurface();
const internalCandidate = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/internal-build-candidate.contract.json'), 'utf8'));
check(internalCandidate.productionReady === false, 'internal compatibility candidate does not approve Production');
check(surface.overallSha256 === contract.querySurface.overallSha256, 'Firestore query surface matches the reviewed staged-release contract fingerprint');
check(surface.fileCount === contract.querySurface.fileCount, 'Firestore query-bearing file count matches the reviewed staged-release contract');

check(packageJson.scripts['firebase:release-gate'] === 'node scripts/firebase-production-release-gate.js --mode strict', 'strict release gate npm command is installed');
check(packageJson.scripts['firebase:release-gate:offline'] === 'node scripts/firebase-production-release-gate.js --mode offline', 'offline release gate npm command is installed');
check(packageJson.scripts['firebase:release-gate:predeploy'] === 'node scripts/firebase-production-release-gate.js --mode predeploy', 'predeploy release gate npm command is installed');

const functionsConfig = Array.isArray(firebaseJson.functions) ? firebaseJson.functions[0] : firebaseJson.functions;
check(Array.isArray(functionsConfig.predeploy) && functionsConfig.predeploy.length === 1, 'Firebase Functions has exactly one release-gate predeploy hook');
check(functionsConfig.predeploy[0] === 'npm run firebase:release-gate:predeploy', 'Functions predeploy hook invokes the reviewed npm release-gate command');
check(!firebaseJson.firestore.predeploy && !firebaseJson.firestore.postdeploy, 'Firestore deployment is not trapped by a self-blocking index predeploy hook');

const rulesPath = path.join(ROOT, 'firestore.rules');
const rulesHash = crypto.createHash('sha256').update(fs.readFileSync(rulesPath)).digest('hex').toUpperCase();
check(rulesHash === contract.protectedFiles['firestore.rules'], 'local Firestore Rules match the exact v1.2.1 security candidate attested in the stage-A contract');
const protectedRuleResults = [];
gate.verifyProtectedFiles({ protectedFiles: { 'firestore.rules': contract.protectedFiles['firestore.rules'] } }, {
  pass: label => protectedRuleResults.push({ label, pass: true }),
  fail: label => protectedRuleResults.push({ label, pass: false }),
});
check(protectedRuleResults.length === 1 && protectedRuleResults[0].pass === (rulesHash === contract.protectedFiles['firestore.rules']), 'actual Production guard rejects local Rules drift without adopting it');
const tamperResults = [];
gate.verifyProtectedFiles({ protectedFiles: { 'firestore.rules': '0'.repeat(64) } }, {
  pass: () => tamperResults.push(true), fail: () => tamperResults.push(false),
});
check(tamperResults.length === 1 && tamperResults[0] === false, 'Production Rules fingerprint enforcement fails closed on tampering');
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
check(contract.requiredSmokeChecks.some((item) => item.label === 'Smart Swap permanent policy contract' && item.command === 'node' && item.args?.[0] === 'scripts/swap-smart-permanent-policy-contract-smoke.js'), 'Smart Swap permanent policy regression is mandatory on every reviewed Firebase release');
check(typeof contract.protectedFiles['scripts/smart-swap-permanent-policy.contract.json'] === 'string', 'Smart Swap permanent policy definition is byte-for-byte protected');
check(typeof contract.protectedFiles['scripts/swap-smart-permanent-policy-contract-smoke.js'] === 'string', 'Smart Swap permanent policy smoke is byte-for-byte protected');
check(contract.smartSwapPermanentPolicy?.status === 'LOCKED', 'Smart Swap permanent policy is explicitly marked LOCKED in the release contract');
check(contract.smartSwapPermanentPolicy?.contractFile === 'scripts/smart-swap-permanent-policy.contract.json' && contract.smartSwapPermanentPolicy?.smokeFile === 'scripts/swap-smart-permanent-policy-contract-smoke.js', 'release contract points to the reviewed Smart Swap permanent policy artifacts');

console.log(`\nFirebase production release gate smoke passed: ${assertions} assertions.`);
