const functions = require('firebase-functions');
// Former Gen1 registrations now use the reviewed Gen2 signature adapter.
const functionsV1 = require('./gen2Compatibility');
const { onCall, onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const crypto = require('crypto');
const admin = require('firebase-admin');
const { getFunctions } = require('firebase-admin/functions');
const { normalizeCallableInvocation } = require('./callableInvocation');
const { createEducationCoverageCallable } = require('./educationCoverageCallable');
const {
  importScheduleFromBase64,
  detectRosterType,
} = require('./rosterSync');
const {
  PERSONNEL_FILE_INVALID_MESSAGE,
  importPersonnelFileFromBase64,
  isPersonnelFileName,
} = require('./personnelFileSync');
const { createPersonnelFilePlatform } = require('./personnelFilePlatform');
const {
  STAFF_DATA_ROSTER_TYPE,
  ORIENTEE_DATA_ROSTER_TYPE,
  importStaffDataFromBase64,
  importOrienteeDataFromBase64,
  isStaffDataFileName,
  isOrienteeDataFileName,
} = require('./staffDirectorySync');
const {
  canonicalEmployeeId,
  employeeIdLookupPlan,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
} = require('./employeeIdentity');
const {
  collectEducationOrientees,
  educationReminderDedupeKey,
  evaluateEducationMatches,
  isEducation9DCode,
  resolveTargetContext,
} = require('./orienteeMatching');
const { normalizeRole } = require('./roles');
const viewAsConfig = require('./shared/viewAsConfig.json');
const {
  collectDeliveryTargets,
  createNotificationOnce,
  disableAllNotificationDevicesForEmployee,
  isEligibleNotificationRecipient,
  isValidExpoPushToken,
  maskPushToken,
  notificationEligibility,
  registerDevice,
  updateOwnedDevice,
} = require('./notificationReliability');
const { buildCanonicalNotificationFields } = require('./notificationContract');
const { resolveNotificationRecipientAuthority } = require('./notificationRecipientAuthority');
const { createTrustedWorkflow } = require('./r3TrustedWorkflow');
const {
  SwapDecisionError,
  closeStartedSwapRequests,
  createSwapRequestTransaction,
  validateSmartSwapDiscovery,
  finalizeSwapDecisionTransaction,
  reconcileLegacySwapAcceptanceTransaction,
  respondToSwapTransaction,
  shouldReconcileLegacyAcceptanceWrite,
} = require('./swapDecision');
const {
  DEFAULT_SWAP_AUTO_APPROVAL_SETTINGS,
  SWAP_AUTO_APPROVAL_CONFIG_VERSION,
  normalizeSwapAutoApprovalSettings,
} = require('./swapAutoApproval');
const { SwapDerivedScheduleError } = require('./swapDerivedScheduleSync');
const { createSelfDeleteAccountHandler: createSelfDeleteAccountCoreHandler } = require('./selfDeleteAccount');
const { createTechnicalSupportHandler } = require('./technicalSupport');
const { createPublishedSchedulingCalendarHandler } = require('./publishedSchedulingCalendarRead');

function createSelfDeleteAccountHandler(options) {
  const handler = createSelfDeleteAccountCoreHandler(options);
  return async (requestOrData, responseOrContext) => {
    const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
    return handler(payload, context);
  };
}
const {
  buildOneDriveContentBaselinePatch,
  decideOneDriveQueueImport,
  findActiveOneDriveQueueMatch,
  hashWorkbookSemanticContent,
  shouldPersistOneDriveContentBaselineForSkip,
} = require('./oneDriveContentHash');
const { needsOneDriveCertificationImport } = require('./shared/domain/manpowerOneDriveCertificationGate');
const {
  acquireOneDriveImportLease,
  releaseOneDriveImportLease,
} = require('./rosterImportLease');
const {
  classifyEventNotificationRecipient,
  pushContentForNotification,
} = require('./eventNotificationContract');
const { createEducationalActivitiesFunctions } = require('./educationalActivities');
const { createEducatorHubCallable, createEducatorHubHandler, buildDutyRosterSnapshot, applyOperationalLocksToDutySnapshot } = require('./educatorHub');
const { createTraineeAttendanceAutoCheckoutFunctions, createTraineeAttendanceCallable, createTraineeAttendanceHandler } = require('./traineeAttendance');
const {
  getDailyClinicalTemplate,
  normalizeDailyClinicalArea,
  resolveAmbulatoryTrack: resolveDailyClinicalAmbulatoryTrack,
  isDailyClinicalSubmittedStatus,
  dailyClinicalTraineeKey,
  dailyClinicalProgressRecordId,
} = require('./shared/domain/dailyClinicalProgress');
const { createEducatorSummativeCallable, createEducatorSummativeHandler } = require('./educatorSummative');
const { createAppControlHandlers } = require('./appControl');
const { createOperationsPulseReadModel } = require('./operationsPulseReadModel');
const { createPlanBaselineService } = require('./planBaselineService');
const { createLoadStatsReminderFunctions } = require('./loadStatsReminder');
const { createNotificationHealthHandler } = require('./notificationHealth');
const { createActingSupervisorAccessHandler } = require('./actingSupervisorAccess');
const { createShiftEventMutationHandler, processDueEventLifecycle, ACTIVE_EVENT_STATUSES } = require('./shiftEventMutation');
// P01+P02 staged operational bridge. Secrets are NOT generated or deployed by this patch.
const {principalHasCurrentAccess} = require('./employeeDirectoryRead');
const {createNewEventSearchAuthority} = require('./newEventSearchAuthority');
const {createNewEventEmployeeSearch} = require('./newEventEmployeeSearch');
const {createNewEventSelectionTransactionGuard} = require('./newEventSelectionTransactionGuard');
const {createNewEventEffectiveDutyAdapter} = require('./newEventEffectiveDutyAdapter');
const {
  keyFromEnv, invalidateOnImport,recordTrustedImport,createTrustedIndexOrchestrator,
} = require('./newEventTrustedImportPipeline');
const NEW_EVENT_SOURCE_BRIDGE_ENABLED = process.env.DUTYSYNC_NEW_EVENT_SOURCE_BRIDGE_ENABLED === 'true';
// Capture real import provenance even while client search is closed. This
// cannot enable Event search or auto-check OneDrive; only the existing trusted
// import callback can write verified receipts. An emergency capture kill switch
// remains available without altering any user's OneDrive check setting.
const NEW_EVENT_SOURCE_PROVENANCE_CAPTURE_ENABLED =
  process.env.DUTYSYNC_NEW_EVENT_SOURCE_PROVENANCE_CAPTURE_DISABLED !== 'true';

const { buildEventTraineeCoverageNotificationPlan, coverageRowsFingerprint } = require('./eventTraineeCoverageNotifications');
const { createTimeBalanceFunctions } = require('./timeBalance');
const { runDailyPersonnelNotifications } = require('./personnelNotifications');
const { createRcaChallengesHandler } = require('./rcaChallenges');
const {
  audienceLabel: getBroadcastAudienceLabel,
  normalizeAudience: normalizeBroadcastAudience,
  loadBroadcastEmployeeDirectory,
  resolveBroadcastAudience,
  freezeBroadcastRecipientBindings,
  readFrozenBroadcastRecipients,
  searchBroadcastEmployees,
} = require('./broadcastAudience');
const {
  createAccessPrincipalHandlers,
  syncAccessPrincipalForEmployee,
} = require('./accessPrincipal');
const { createEmployeeAuthorityMutationHandler } = require('./employeeAuthorityMutation');
const { createEmployeeDirectoryReadHandler } = require('./employeeDirectoryRead');
const { createManpowerVacationBookingMutationHandler } = require('./manpowerVacationBookingMutation');
const { createManpowerOfficialCalendarHandler } = require('./manpowerOfficialCalendar');
const { createManpowerOperationalReadModelHandler } = require('./manpowerOperationalReadModel');
const { issueRequests: issueManpowerNeededRequests } = require('./manpowerOperationalDispatcher');
const { createManpowerResponseHandler } = require('./manpowerOperationalResponse');
// Coordinator remains disabled until calendar, Emulator, and on-device gates PASS.
const { isReleaseEnvironmentEnabled } = require('./shared/domain/manpowerFeatureRollout');
const { createManpowerFeatureAvailabilityHandler } = require('./manpowerFeatureAvailability');
const MANPOWER_OPERATIONAL_RELEASE_ENABLED = isReleaseEnvironmentEnabled();
const { claimEmployeeAuthUidBinding } = require('./employeeAuthUidBinding');
const {
  DeviceAccountBindingError,
  claimDeviceAccountBinding,
  releaseDeviceAccountBindingsForAuthUid,
} = require('./deviceAccountBinding');

admin.initializeApp();

const db = admin.firestore();
// Let the transaction runner receive ABORTED instead of retry-request replaying
// a transactional read against a closed transaction ID. Use the installed GAX
// status-aware streaming implementation; never retry INVALID_ARGUMENT ourselves.
db.settings({ gaxServerStreamingRetries: true });
const auth = admin.auth();
const storage = admin.storage();
const PRIMARY_OWNER_EMPLOYEE_ID = '7838';

const rcaChallengesHandler = createRcaChallengesHandler({
  admin,
  db,
  HttpsError: functions.https.HttpsError,
  resolveAuthenticatedEmployee: (...args) => resolveAuthenticatedEmployee(...args),
  normalizeRole,
});

exports.rcaChallengesApi = onCall({ timeoutSeconds: 60, memory: '256MiB' }, async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  return rcaChallengesHandler(payload, context);
});

async function enqueueDailyClinicalProgressTimeoutTask({ recordId, directoryId, dueAtMs, expectedStatus = '', expectedRevision = 0 }) {
  const cleanRecordId = String(recordId || '').trim();
  const cleanDirectoryId = String(directoryId || '').trim();
  const scheduledAtMs = Number(dueAtMs || 0);
  if (!cleanRecordId || !cleanDirectoryId || !Number.isFinite(scheduledAtMs)) {
    throw new Error('Daily Clinical Progress timeout task identity is invalid.');
  }
  // Cloud Tasks accepts a schedule in the immediate future. If a safety reconciler
  // discovers an already-due record, dispatch it immediately rather than failing.
  const scheduleTimeMs = Math.max(Date.now() + 1000, scheduledAtMs);
  const queue = getFunctions().taskQueue('processDailyClinicalProgressTimeoutTask');
  await queue.enqueue(
    {
      recordId: cleanRecordId,
      directoryId: cleanDirectoryId,
      dueAtMs: scheduledAtMs,
      expectedStatus: String(expectedStatus || '').trim(),
      expectedRevision: Number(expectedRevision || 0),
    },
    { scheduleTime: new Date(scheduleTimeMs), dispatchDeadlineSeconds: 120 },
  );
}

const educatorHubHandler = createEducatorHubHandler({
  admin,
  db,
  HttpsError: functions.https.HttpsError,
  canonicalEmployeeId,
  normalizeRole,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  isEducation9DCode,
  scheduleDailyProgressTimeoutTask: enqueueDailyClinicalProgressTimeoutTask,
});

const educationalActivityFunctions = createEducationalActivitiesFunctions({
  functions,
  functionsV1,
  admin,
  db,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  resolveEducatorHubAccess: (context, payload = {}) => educatorHubHandler({
    ...(payload?.viewAsPreview ? { viewAsPreview: payload.viewAsPreview } : {}),
    action: 'access',
  }, context),
});

const educatorHubCallable = createEducatorHubCallable({
  handler: educatorHubHandler,
  normalizeCallableInvocation,
});

async function enqueueTraineeAttendanceTask({ sessionId, dueAtMs, taskType = 'auto_checkout', activeBreakId = '' }) {
  const cleanSessionId = String(sessionId || '').trim();
  const scheduledAtMs = Number(dueAtMs || 0);
  const cleanTaskType = String(taskType || 'auto_checkout').trim().toLowerCase();
  const cleanBreakId = String(activeBreakId || '').trim();
  if (!cleanSessionId || !Number.isFinite(scheduledAtMs) || scheduledAtMs <= Date.now()) {
    throw new Error('Orientee Attendance task schedule is invalid.');
  }
  if (cleanTaskType !== 'auto_checkout' && cleanTaskType !== 'break_timeout') {
    throw new Error('Orientee Attendance task type is invalid.');
  }
  if (cleanTaskType === 'break_timeout' && !cleanBreakId) {
    throw new Error('Orientee Attendance break timeout identity is required.');
  }
  const queue = getFunctions().taskQueue('processTraineeAttendanceAutoCheckoutTask');
  const payload = cleanTaskType === 'break_timeout'
    ? { sessionId: cleanSessionId, dueAtMs: scheduledAtMs, taskType: cleanTaskType, activeBreakId: cleanBreakId }
    : { sessionId: cleanSessionId, dueAtMs: scheduledAtMs };
  await queue.enqueue(
    payload,
    { scheduleTime: new Date(scheduledAtMs), dispatchDeadlineSeconds: 120 },
  );
}

function enqueueTraineeAttendanceAutoCheckoutTask(input) {
  return enqueueTraineeAttendanceTask({ ...input, taskType: 'auto_checkout' });
}

function enqueueTraineeAttendanceBreakTimeoutTask(input) {
  return enqueueTraineeAttendanceTask({ ...input, taskType: 'break_timeout' });
}

const traineeAttendanceHandler = createTraineeAttendanceHandler({
  admin,
  db,
  HttpsError: functions.https.HttpsError,
  resolveAuthenticatedEmployee: (...args) => resolveAuthenticatedEmployee(...args),
  normalizeRole,
  canonicalEmployeeId,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  createNotificationOnce,
  scheduleAutoCheckoutTask: enqueueTraineeAttendanceAutoCheckoutTask,
  scheduleBreakTimeoutTask: enqueueTraineeAttendanceBreakTimeoutTask,
  verifyEducatorHubReadAccess: (context) => educatorHubHandler({ action: "access" }, context),
});
const traineeAttendanceCallable = createTraineeAttendanceCallable({
  handler: traineeAttendanceHandler,
  normalizeCallableInvocation,
});
const traineeAttendanceAutoCheckout = createTraineeAttendanceAutoCheckoutFunctions({
  admin,
  db,
  getFunctions,
  createNotificationOnce,
});

const educatorSummativeHandler = createEducatorSummativeHandler({
  db,
  HttpsError: functions.https.HttpsError,
  canonicalEmployeeId,
  evaluateEmployeeAccess,
  isEducation9DCode,
});
const educatorSummativeCallable = createEducatorSummativeCallable({
  handler: educatorSummativeHandler,
  normalizeCallableInvocation,
});

const appControlHandlers = createAppControlHandlers({
  functions,
  admin,
  db,
  normalizeRole,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
});

const accessPrincipalHandlers = createAccessPrincipalHandlers({
  functions,
  admin,
  db,
  canonicalEmployeeId,
  normalizeRole,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
});

const planBaselineService = createPlanBaselineService({
  functions,
  functionsV1,
  admin,
  db,
  normalizeRole,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  normalizeCallableInvocation,
});

const operationsPulseReadModel = createOperationsPulseReadModel({
  functions,
  functionsV1,
  admin,
  db,
  normalizeRole,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  normalizeCallableInvocation,
  planBaseline: planBaselineService.helpers,
});

const loadStatsReminderFunctions = createLoadStatsReminderFunctions({
  functionsV1,
  db,
  admin,
});

const notificationHealthHandler = createNotificationHealthHandler({
  functions,
  db,
  resolveCaller: resolveAuthenticatedEmployee,
  normalizeRole,
});

const validateActingSupervisorAccessHandler = createActingSupervisorAccessHandler({
  functions,
  db,
  resolveAuthenticatedEmployee,
  normalizeRole,
});

const historicalAdministrativeClosureReadHandler = require('./historicalAdministrativeClosure')
  .createAdministrativeClosureReadHandler({
    db,
    resolveAuthenticatedEmployee,
    normalizeRole,
    canonicalEmployeeId,
    HttpsError: functions.https.HttpsError,
  });

// The same transaction-bound adapter is used by search and Event save.
// Direct SDK fallbacks, client-provided roles, and unsigned import flags are forbidden.
const readNewEventEffectiveDuty = createNewEventEffectiveDutyAdapter({db,canonicalId:canonicalEmployeeId});
const verifyNewEventSelection = createNewEventSelectionTransactionGuard({
  db,principalCurrent:principalHasCurrentAccess,
  personCurrent:(person)=>evaluateEmployeeAccess(person,todayIsoRiyadh()).allowed === true,
  normalizeRole,canonicalId:canonicalEmployeeId,readEffectiveDuty:readNewEventEffectiveDuty,
});
const resolveNewEventAuthority = createNewEventSearchAuthority({
  db,HttpsError:functions.https.HttpsError,normalizeRole,principalHasCurrentAccess,
  evaluateEmployeeAccess,todayIsoRiyadh,canonicalEmployeeId,
  // Acting is excluded: no verified date/shift-bound Acting resolver was supplied.
  resolveActing:null,
});

const mutateShiftEventOperationalHandler = createShiftEventMutationHandler({
  functions,
  admin,
  db,
  resolveAuthenticatedEmployee,
  normalizeRole,
  canonicalEmployeeId,
  verifyNewEventSelection:NEW_EVENT_SOURCE_BRIDGE_ENABLED ? verifyNewEventSelection
    : async()=>{throw Error('source_bridge_disabled');},
  requireVerifiedEventSelection:false, // legacy migration remains explicitly gated
});

const mutateEmployeeDirectoryHandler = createEmployeeAuthorityMutationHandler({
  admin,
  db,
  canonicalEmployeeId,
  normalizeRole,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  HttpsError: functions.https.HttpsError,
  releaseDeviceAccountBindingsForAuthUid,
  invalidateNewEventDirectoryInTransaction:NEW_EVENT_SOURCE_PROVENANCE_CAPTURE_ENABLED ? async(transaction)=>{
    const ref=db.collection('newEventSearchSourceState').doc('event_global');
    // Read before writing to participate in the transaction retry protocol.
    await transaction.get(ref);
    transaction.set(ref,{status:'pending_certification',
      generation:require('node:crypto').randomBytes(16).toString('hex'),
      invalidatedAt:admin.firestore.FieldValue.serverTimestamp(),
      reason:'employee_directory_changed'}, {merge:true});
  } : undefined,
});

const readEmployeeDirectoryHandler = createEmployeeDirectoryReadHandler({
  functions,
  db,
  canonicalEmployeeId,
  normalizeRole,
});

const publishedSchedulingCalendarHandler = createPublishedSchedulingCalendarHandler({db,functions});
// R3 scope: readPublishedSchedulingCalendar is deferred, not an active export.

const timeBalanceService = createTimeBalanceFunctions({
  functions,
  functionsV1,
  admin,
  db,
  resolveAuthenticatedEmployee,
  normalizeRole,
  canonicalEmployeeId,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
});

const personnelFilePlatform = createPersonnelFilePlatform({
  functionsV1,
  admin,
  db,
  HttpsError: functions.https.HttpsError,
  resolveAuthenticatedEmployee,
  normalizeRole,
  canonicalEmployeeId,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
});

const technicalSupportHandler = createTechnicalSupportHandler({
  admin,
  db,
  HttpsError: functions.https.HttpsError,
  resolveAuthenticatedEmployee,
  canonicalEmployeeId,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  createNotificationOnce,
  assertPrimaryOwnerActor,
  primaryOwnerEmployeeId: PRIMARY_OWNER_EMPLOYEE_ID,
});

Object.entries(timeBalanceService.callables).forEach(([name, handler]) => {
  exports[name] = functions.https.onCall(async (requestOrData, responseOrContext) => {
    const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
    return handler(payload, context);
  });
});
Object.entries(timeBalanceService.triggers).forEach(([name, handler]) => {
  exports[name] = handler;
});

exports.personnelFileControlApi = onCall({ timeoutSeconds: 300, memory: '1GiB' }, async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  return personnelFilePlatform.handler(payload, context);
});
exports.technicalSupportApi = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  return technicalSupportHandler(payload, context);
});
exports.purgeInactivePersonnelFileOnEmployeeInactive = personnelFilePlatform.inactiveTrigger;

Object.entries(educationalActivityFunctions).forEach(([name, handler]) => {
  exports[name] = handler;
});

exports.educatorHubApi = functions.https.onCall(educatorHubCallable);
// Deploy this read-only endpoint alone: educatorHubApi's historical approval
// implementation is deliberately NOT part of the independent 9D cutover.
exports.readEducation9DCoverage = onCall({ region: 'us-central1', memory: '256MiB', timeoutSeconds: 60 }, createEducationCoverageCallable({
  admin, db, HttpsError: functions.https.HttpsError, normalizeCallableInvocation,
  canonicalEmployeeId, normalizeRole, evaluateEmployeeAccess, todayIsoRiyadh, isEducation9DCode,
}));
exports.processDailyClinicalProgressTimeoutTask = functionsV1.tasks.taskQueue({
  retryConfig: { maxAttempts: 5, minBackoffSeconds: 30 },
  rateLimits: { maxConcurrentDispatches: 10 },
}).onDispatch(async (payload) => educatorHubHandler.processDailyProgressTimeoutTask(payload || {}));
exports.reconcileDailyClinicalProgressTimeouts = functionsV1.pubsub
  .schedule('every 30 minutes')
  .timeZone('Asia/Riyadh')
  .onRun(async () => educatorHubHandler.reconcileDailyProgressTimeouts());
exports.educatorSummativeApi = functions.https.onCall(educatorSummativeCallable);
exports.traineeAttendanceApi = functions.https.onCall(traineeAttendanceCallable);
exports.processTraineeAttendanceAutoCheckoutTask = functionsV1.tasks.taskQueue({
  retryConfig: { maxAttempts: 5, minBackoffSeconds: 30 },
  rateLimits: { maxConcurrentDispatches: 10 },
}).onDispatch(traineeAttendanceAutoCheckout.onTask);

Object.entries(planBaselineService.exports).forEach(([name, handler]) => {
  exports[name] = handler;
});

Object.entries(operationsPulseReadModel.exports).forEach(([name, handler]) => {
  exports[name] = handler;
});

Object.entries(loadStatsReminderFunctions).forEach(([name, handler]) => {
  exports[name] = handler;
});

exports.getNotificationHealth = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  return notificationHealthHandler(payload, context);
});

const notificationHistoryHandler = require('./notificationHistory').createNotificationHistoryHandler({db,functions,auth});
const loadStatsMutationHandler = require('./loadStatsMutation').createLoadStatsMutationHandler({db,admin,functions});
// Protected Load Stats save. This export never sends reminders or Manpower requests.
// Deployment is deliberately separate from local patch installation.
exports.mutateLoadStatsShift = onCall({ region: 'us-central1' }, async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  return loadStatsMutationHandler(payload, context);
});
exports.getMyNotificationHistory = onCall({secrets:['DUTYSYNC_NOTIFICATION_HISTORY_CURSOR_KEY']}, async (requestOrData, responseOrContext) => {
  const {payload,context} = normalizeCallableInvocation(requestOrData,responseOrContext);
  return notificationHistoryHandler(payload,context);
});

exports.validateActingSupervisorAccess = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  return validateActingSupervisorAccessHandler(payload, context);
});

const dashboardCoverageReadHandler = require('./dashboardCoverageRead').createDashboardCoverageReadHandler({
  db, admin, HttpsError: functionsV1.https.HttpsError,
});
exports.readDashboardEventCoverage = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  return dashboardCoverageReadHandler(payload, context);
});
Object.assign(exports, require('./dashboardCoverageInvalidation').createDashboardCoverageTriggers({ functionsV1, db, admin }));

// Phase 4A READ ONLY: server validates immutable source updateTime before
// reporting an administrative History overlay. No closure writer is exported.
exports.readShiftEventAdministrativeClosures = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  return historicalAdministrativeClosureReadHandler(payload, context);
});

// Dedicated indexed search callable. The secret must be 32 random bytes encoded
// as 64 hex characters; absent secrets fail closed (not a directory scan).
// An internal scheduled retry carries the SEAL secret (v1 queue workers do
// not have an authenticated secret binding). It is disabled by default and
// never accepts a client payload or self-asserted ready flags.
exports.certifyNewEventEmployeeSearchIndex = onSchedule({
  serviceAccount: 'dutysync-event-certifier@staff-request-app.iam.gserviceaccount.com',region:'us-central1',schedule:'every 30 minutes',
  secrets:['DUTYSYNC_NEW_EVENT_IMPORT_SEAL_KEY'],timeoutSeconds:300,memory:'1GiB'},async()=>{
  if(!NEW_EVENT_SOURCE_PROVENANCE_CAPTURE_ENABLED && !NEW_EVENT_SOURCE_BRIDGE_ENABLED)return;
  // Never generate missing source records; inspect only an already recorded
  // trusted import state before attempting a private certification.
  const current=await db.collection('newEventSearchSourceState').doc('event_global').get();
  if(!current.exists || !['pending_certification','ready'].includes(current.data()?.status))return;
  const key=keyFromEnv('DUTYSYNC_NEW_EVENT_IMPORT_SEAL_KEY');
  if(!key){console.warn('New Event index seal key unavailable.');return;}
  try {await createTrustedIndexOrchestrator({db,sealKey:key}).certifyAndPublish();}
  catch(error){console.warn('New Event index remains HOLD:',String(error?.code||'source_not_certified').slice(0,80));}
});

exports.searchNewEventEmployees = onCall({
  serviceAccount: 'dutysync-event-search@staff-request-app.iam.gserviceaccount.com',
  invoker: 'public', // Firebase callable transport; requires separately signed IAM approval.
  region:'us-central1',secrets:['DUTYSYNC_NEW_EVENT_SEARCH_CURSOR_KEY'],
  timeoutSeconds:60,memory:'512MiB'}, async (requestOrData,responseOrContext)=>{
  const {payload,context}=normalizeCallableInvocation(requestOrData,responseOrContext);
  if(!NEW_EVENT_SOURCE_BRIDGE_ENABLED)throw new functions.https.HttpsError('failed-precondition','Employee search is unavailable.');
  const cursorKey=keyFromEnv('DUTYSYNC_NEW_EVENT_SEARCH_CURSOR_KEY');
  if(!cursorKey)throw new functions.https.HttpsError('failed-precondition','Employee search is unavailable.');
  const search=createNewEventEmployeeSearch({db,HttpsError:functions.https.HttpsError,
    resolveAuthority:resolveNewEventAuthority,cursorKey,
    readDuty:async(identityKey,form,authority,row)=>{
      try {
        return await db.runTransaction(async transaction=>{
          const manifestSnap=await transaction.get(db.collection('newEventEmployeeSearchManifests').doc(authority.scopeKey));
          const employeeSnap=await transaction.get(db.collection('employees').doc(identityKey));
          if(!manifestSnap.exists||!employeeSnap.exists)return {identityCurrent:false,status:'UNKNOWN',complete:false,fresh:false};
          const person=employeeSnap.data()||{};
          const currentId=canonicalEmployeeId(person.employeeIdNormalized||person.employeeId);
          const identityCurrent=Boolean(currentId&&currentId===row?.employeeIdCanonical
            &&String(person.fullName||person.employeeName||'').trim()===row?.displayName
            &&evaluateEmployeeAccess(person,todayIsoRiyadh()).allowed===true);
          if(!identityCurrent)return {identityCurrent:false,status:'UNKNOWN',complete:false,fresh:false};
          const duty=await readNewEventEffectiveDuty({transaction,identityKey,
            employeeId:person.employeeIdNormalized||person.employeeId,form,manifest:manifestSnap.data()});
          return {...duty,identityCurrent:true};
        });
      }catch{return {status:'UNKNOWN',complete:false,fresh:false};}
    },
  });
  return search(payload,context);
});

exports.mutateShiftEventOperational = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const dashboardAckStartedAt = Date.now();
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const result = await mutateShiftEventOperationalHandler(payload, context);
  // Read-only post-commit projection. Its failure never changes the successful
  // Event mutation response or causes a duplicate write/push on client retry.
  if (result?.ok && Array.isArray(payload.dashboardCoverageSlots) && payload.dashboardCoverageSlots.length <= 16 && Date.now() - dashboardAckStartedAt < 20000) {
    let deadline;
    try {
      const projection = await Promise.race([
        dashboardCoverageReadHandler({ slots: payload.dashboardCoverageSlots }, context),
        new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('coverage_read_timeout')), 4000); }),
      ]);
      result.dashboardCoverageProjection = projection;
    } catch { console.warn('Dashboard coverage reconciliation pending after Event commit.'); }
    finally { if (deadline) clearTimeout(deadline); }
  }
  if (result?.ok && MANPOWER_OPERATIONAL_RELEASE_ENABLED) {
    try {
      await require('./manpowerRecipientHandoff').reconcileRecipients({db,admin,enabled:true});
    } catch  {
      // The Event already committed. Do not misreport it as failed or duplicate
      // its mutation; the existing Event trigger and reply path can reconcile.
      console.warn('Manpower recipient reconciliation pending after Event mutation.');
    }
  }
  return result;
});

const mutateManpowerVacationBookingHandler = createManpowerVacationBookingMutationHandler({ functions, admin, db });
exports.mutateManpowerVacationBooking = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const {payload,context} = normalizeCallableInvocation(requestOrData,responseOrContext);
  return mutateManpowerVacationBookingHandler(payload,context);
});

const bookingHandoffTrigger = require('./manpowerBookingHandoffTrigger').createBookingHandoffTrigger({
  db, admin, enabled: () => MANPOWER_OPERATIONAL_RELEASE_ENABLED,
});
// Certified server-managed Bookings trigger a fresh bounded recipient handoff.
exports.reconcileManpowerBookingOnWrite = functionsV1
  .runWith({failurePolicy:true})
  .firestore.document('bookings/{bookingId}')
  .onWrite((change) => bookingHandoffTrigger(change));

// Owner-authorized calendar and rollout control. No release is implicit.
const manpowerAvailabilityHandler = createManpowerFeatureAvailabilityHandler({db,functions});
exports.getManpowerFeatureAvailability = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const {payload,context} = normalizeCallableInvocation(requestOrData,responseOrContext);
  return manpowerAvailabilityHandler(payload,context);
});

// Owner-authorized calendar administration only. Does NOT enable dispatch or responses.
const manpowerOfficialCalendarHandler = createManpowerOfficialCalendarHandler({ db, admin, functions });
exports.manpowerOfficialCalendarApi = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const {payload,context} = normalizeCallableInvocation(requestOrData,responseOrContext);
  return manpowerOfficialCalendarHandler(payload,context);
});

// A bounded server-only coverage resolver; Dashboard remains on its legacy
// read path until complete Emulator / calendar / release verification.
const manpowerOperationalReadModelHandler = createManpowerOperationalReadModelHandler({ db, functions });
// Existing callable read path is loadOperationsPulseReadModel/action=operational_slot.
// No extra coverage callable; avoids redundant API and source divergence.

// Same Firestore transaction issues the request and its notification.
// Uses the EXISTING notifications trigger; no duplicate push sender.
// Feature-gated OFF for the local candidate build.
exports.issueManpowerNeededAt1300 = functionsV1.pubsub
  .schedule('0 13 * * 0-4')
  .timeZone('Asia/Riyadh')
  .onRun(async () => {
    const result = await issueManpowerNeededRequests({
      db,admin,now:new Date(),enabled:MANPOWER_OPERATIONAL_RELEASE_ENABLED,
    });
    // No names, employee IDs, message text or notification tokens in logs.
    console.log('MANPOWER_1300_RESULT',JSON.stringify({state:result.state,issued:result.issued}));
    return null;
  });

const manpowerNeededResponseHandler = createManpowerResponseHandler({
  db, admin, functions, enabled: MANPOWER_OPERATIONAL_RELEASE_ENABLED,
});
exports.submitManpowerNeededResponse = functions.https.onCall(async (requestOrData,responseOrContext) => {
  const {payload,context} = normalizeCallableInvocation(requestOrData,responseOrContext);
  return manpowerNeededResponseHandler(payload,context);
});

exports.mutateEmployeeDirectory = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  return mutateEmployeeDirectoryHandler(payload, context);
});

exports.readEmployeeDirectory = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  return readEmployeeDirectoryHandler(payload, context);
});

const appControlCallableExports = {
  loadAppControl: appControlHandlers.load,
  saveAppControlDraft: appControlHandlers.savePolicyDraft,
  validateAppControlDraft: appControlHandlers.validatePolicyDraft,
  previewAppControlImpact: appControlHandlers.previewPolicyImpact,
  publishAppControlPolicy: appControlHandlers.publishPolicy,
  rollbackAppControlPolicy: appControlHandlers.rollbackPolicy,
  registerKnownAppRelease: appControlHandlers.registerKnownRelease,
  saveAdvertisementDraft: appControlHandlers.saveAdvertisementDraft,
  publishAdvertisement: appControlHandlers.publishAdvertisement,
  pauseAdvertisement: appControlHandlers.pauseAdvertisement,
  resumeAdvertisement: appControlHandlers.resumeAdvertisement,
  archiveAdvertisement: appControlHandlers.archiveAdvertisement,
  rollbackAdvertisement: appControlHandlers.rollbackAdvertisement,
  updateAdsSettings: appControlHandlers.updateAdsSettings,
};

Object.entries(appControlCallableExports).forEach(([name, handler]) => {
  exports[name] = functions.https.onCall(async (requestOrData, responseOrContext) => {
    const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
    return handler(payload, context);
  });
});

exports.backfillEmployeeAccessPrincipals = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  return accessPrincipalHandlers.backfill(payload, context);
});

exports.syncEmployeeAccessPrincipalOnWrite = functionsV1.firestore
  .document('employees/{employeeDocId}')
  .onWrite((change) => accessPrincipalHandlers.onEmployeeWrite(change));

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function normalizeEmployeeIdForSecurity(value) {
  try {
    return canonicalEmployeeId(value);
  } catch {
    return '';
  }
}

function isPrimaryOwnerEmployee(data = {}) {
  return normalizeEmployeeIdForSecurity(data.employeeId || data.id) === PRIMARY_OWNER_EMPLOYEE_ID;
}

function isProtectedRole(role) {
  const value = normalizeRole(role);
  return value === 'owner' || value === 'operation';
}

function assertPrimaryOwnerActor(actor) {
  if (!isPrimaryOwnerEmployee({ ...(actor?.data || {}), id: actor?.id })) {
    throw new functions.https.HttpsError('permission-denied', 'You do not have permission to perform this action.');
  }
}

function assertProtectedEmployeeNotModifiedByOther(actor, targetData = {}) {
  if (isPrimaryOwnerEmployee(targetData) && !isPrimaryOwnerEmployee({ ...(actor?.data || {}), id: actor?.id })) {
    throw new functions.https.HttpsError('permission-denied', 'You do not have permission to perform this action.');
  }
}

function isSystemSyncNotification(data) {
  const type = String(data?.type || data?.targetType || '').trim().toLowerCase();
  const title = String(data?.title || '').trim().toLowerCase();
  const message = String(data?.message || data?.body || '').trim().toLowerCase();

  return type === 'schedule_sync'
    || type === 'sync'
    || title.startsWith('schedule sync')
    || message.includes('deadline_exceeded')
    || message.includes('webhook')
    || message.includes('import is starting');
}

function normalizeRequestedAccessRole(role) {
  const value = String(role || 'employee').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (value === 'operation' || value === 'operations') return 'operation';
  if (value === 'line_manager' || value === 'linemanager' || value === 'manager') return 'line_manager';
  if (value === 'supervisor' || value === 'sup' || value === 'shift_supervisor') return 'supervisor';
  return 'employee';
}

function normalizeBroadcastTargetScope(value) {
  const scope = String(value || 'all').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (scope === 'all' || scope === 'employees' || scope === 'employee' || scope === 'staff') return 'all';
  if (scope === 'supervisor' || scope === 'supervisors') return 'supervisor';
  if (scope === 'line_manager' || scope === 'line_managers' || scope === 'manager' || scope === 'managers') return 'line_manager';
  if (scope === 'operation' || scope === 'operations') return 'operation';
  return '';
}

function getBroadcastTargetLabel(scope) {
  if (scope === 'supervisor') return 'Supervisors';
  if (scope === 'line_manager') return 'Line Managers';
  if (scope === 'operation') return 'Operation';
  return 'All Employees';
}

function matchesBroadcastTarget(employeeData, scope) {
  if (scope === 'all') return true;
  return normalizeRole(employeeData?.role) === scope;
}

function hashBase64Content(base64) {
  const cleaned = String(base64 || '').trim();
  if (!cleaned) return '';
  return crypto.createHash('sha1').update(Buffer.from(cleaned, 'base64')).digest('hex');
}

function hashOneDriveWorkbookContent(base64) {
  try {
    return hashWorkbookSemanticContent(base64);
  } catch (error) {
    console.log('OneDrive semantic hash warning:', error?.message || error);
    return '';
  }
}

function getOneDriveContentHashByType(settings) {
  return settings?.lastContentHashByRosterType && typeof settings.lastContentHashByRosterType === 'object'
    ? settings.lastContentHashByRosterType
    : {};
}

function matchesProcessedOneDriveFile(settings, rosterType, fileHash, contentHash, includeGlobalRawHash = false) {
  const cleanRosterType = normalizeRosterTypeKey(rosterType);
  const cleanFileHash = String(fileHash || '').trim();
  const cleanContentHash = String(contentHash || '').trim();
  const rawHashByType = settings?.lastFileHashByRosterType && typeof settings.lastFileHashByRosterType === 'object'
    ? settings.lastFileHashByRosterType
    : {};
  const contentHashByType = getOneDriveContentHashByType(settings);
  const previousRawHash = String(rawHashByType[cleanRosterType] || '').trim();
  const previousContentHash = String(contentHashByType[cleanRosterType] || '').trim();

  if (cleanContentHash && previousContentHash && cleanContentHash === previousContentHash) return true;
  if (cleanFileHash && previousRawHash && cleanFileHash === previousRawHash) return true;
  return includeGlobalRawHash
    && cleanFileHash
    && cleanFileHash === String(settings?.lastFileHash || '').trim();
}

function isWithinHours(timestampValue, hours) {
  if (!timestampValue) return false;
  const date = typeof timestampValue?.toDate === 'function'
    ? timestampValue.toDate()
    : typeof timestampValue?.seconds === 'number'
      ? new Date(timestampValue.seconds * 1000)
      : new Date(timestampValue);
  if (Number.isNaN(date.getTime())) return false;
  return Date.now() - date.getTime() < hours * 60 * 60 * 1000;
}

const PERSONNEL_FILE_ROSTER_TYPE = "personnel_file";
const PERSONNEL_FILE_COOLDOWN_HOURS = 2;
const PERSONNEL_FILE_UNCHANGED_MESSAGE = "Personnel File is unchanged. Skipping duplicate writes.";
const PERSONNEL_FILE_COOLDOWN_MESSAGE = "Personnel File sync was processed recently. Next automatic import will run after the 2-hour window.";
const DIRECTORY_DATA_COOLDOWN_HOURS = 2;
const DIRECTORY_DATA_UNCHANGED_MESSAGES = {
  [STAFF_DATA_ROSTER_TYPE]: "Staff Data is unchanged. Skipping duplicate writes.",
  [ORIENTEE_DATA_ROSTER_TYPE]: "Orientee Data is unchanged. Skipping duplicate writes.",
};
const DIRECTORY_DATA_COOLDOWN_MESSAGES = {
  [STAFF_DATA_ROSTER_TYPE]: "Staff Data sync was processed recently. Next automatic import will run after the 2-hour window.",
  [ORIENTEE_DATA_ROSTER_TYPE]: "Orientee Data sync was processed recently. Next automatic import will run after the 2-hour window.",
};

function isPersonnelRosterType(value) {
  return String(value || "").trim().toLowerCase() === PERSONNEL_FILE_ROSTER_TYPE;
}

function isDirectoryDataRosterType(value) {
  const v = String(value || "").trim().toLowerCase();
  return v === STAFF_DATA_ROSTER_TYPE || v === ORIENTEE_DATA_ROSTER_TYPE;
}

function getRosterTypeMapValue(mapValue, rosterType) {
  return mapValue && typeof mapValue === "object" ? mapValue[rosterType] : undefined;
}

function getOneDrivePersonnelSkip(settings, rosterType, fileHash, contentHash, isForceForThisRoster) {
  if (!isPersonnelRosterType(rosterType) || (!fileHash && !contentHash)) return null;
  const processedAtByType = settings.lastProcessedAtByRosterType && typeof settings.lastProcessedAtByRosterType === "object"
    ? settings.lastProcessedAtByRosterType
    : {};
  if (matchesProcessedOneDriveFile(settings, rosterType, fileHash, contentHash)) {
    return {
      reason: isForceForThisRoster ? "force_unchanged" : "unchanged",
      status: isForceForThisRoster ? "force_unchanged_skipped" : "unchanged_skipped",
      statusLabel: "No changes",
      message: PERSONNEL_FILE_UNCHANGED_MESSAGE,
    };
  }
  if (!isForceForThisRoster && isWithinHours(getRosterTypeMapValue(processedAtByType, PERSONNEL_FILE_ROSTER_TYPE), PERSONNEL_FILE_COOLDOWN_HOURS)) {
    return {
      reason: "cooldown",
      status: "cooldown_skipped",
      statusLabel: "Cooldown skipped",
      message: PERSONNEL_FILE_COOLDOWN_MESSAGE,
    };
  }
  return null;
}

function getOneDriveDirectoryDataSkip(settings, rosterType, fileHash, contentHash, isForceForThisRoster) {
  if (!isDirectoryDataRosterType(rosterType) || (!fileHash && !contentHash)) return null;
  const processedAtByType = settings.lastProcessedAtByRosterType && typeof settings.lastProcessedAtByRosterType === "object"
    ? settings.lastProcessedAtByRosterType
    : {};
  if (matchesProcessedOneDriveFile(settings, rosterType, fileHash, contentHash)) {
    return {
      reason: isForceForThisRoster ? "force_unchanged" : "unchanged",
      status: isForceForThisRoster ? "force_unchanged_skipped" : "unchanged_skipped",
      statusLabel: "No changes",
      message: DIRECTORY_DATA_UNCHANGED_MESSAGES[rosterType] || "Directory file is unchanged. Skipping duplicate writes.",
    };
  }
  if (!isForceForThisRoster && isWithinHours(getRosterTypeMapValue(processedAtByType, rosterType), DIRECTORY_DATA_COOLDOWN_HOURS)) {
    return {
      reason: "cooldown",
      status: "cooldown_skipped",
      statusLabel: "Cooldown skipped",
      message: DIRECTORY_DATA_COOLDOWN_MESSAGES[rosterType] || "Directory sync was processed recently. Next automatic import will run after the 2-hour window.",
    };
  }
  return null;
}

async function getEmployeeByEmployeeId(employeeId) {
  let lookupPlan;
  try {
    lookupPlan = employeeIdLookupPlan(employeeId);
  } catch {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid Employee ID. Use ASCII letters A-Z and digits 0-9 only.');
  }
  const { canonicalId, directDocumentIds, employeeIdQueryValues } = lookupPlan;
  if (!canonicalId) return null;

  for (const documentId of directDocumentIds) {
    const direct = await db.collection('employees').doc(documentId).get();
    if (direct.exists) return { id: direct.id, ref: direct.ref, data: direct.data() };
  }

  const normalized = await db.collection('employees').where('employeeIdNormalized', '==', canonicalId).limit(1).get();
  if (!normalized.empty) {
    const doc = normalized.docs[0];
    return { id: doc.id, ref: doc.ref, data: doc.data() };
  }

  for (const candidate of employeeIdQueryValues) {
    const snap = await db.collection('employees').where('employeeId', '==', candidate).limit(1).get();
    if (!snap.empty) {
      const doc = snap.docs[0];
      return { id: doc.id, ref: doc.ref, data: doc.data() };
    }
  }
  return null;
}

async function getEmployeeByEmail(email) {
  const value = normalizeEmail(email);
  if (!value) return null;
  const snap = await db.collection('employees').where('email', '==', value).limit(1).get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ref: doc.ref, data: doc.data() };
}

async function getEmployeeByIdOrEmail(value) {
  const identifier = String(value || '').trim();
  if (!identifier) return null;
  if (identifier.includes('@')) return getEmployeeByEmail(identifier);
  return getEmployeeByEmployeeId(identifier);
}

async function notifyPrimaryOwnerAboutAccessRequest(requestId, message) {
  const owner = await getEmployeeByEmployeeId(PRIMARY_OWNER_EMPLOYEE_ID);
  if (!owner) return { id: '', created: false, reason: 'primary_owner_not_found' };
  return createNotificationOnce({
    db,
    admin,
    eventKey: `access_request:${requestId}:${PRIMARY_OWNER_EMPLOYEE_ID}`,
    recipientEmployeeId: PRIMARY_OWNER_EMPLOYEE_ID,
    type: 'access_request',
    title: 'New Access Request',
    body: message,
    pushTitle: 'New Access Request',
    pushBody: 'A new access request is waiting for review.',
    entityType: 'access_request',
    entityId: requestId,
    targetRoute: 'AccessRequests',
    data: {
      requestId,
      relatedId: requestId,
      delivery: { inApp: true, push: true },
      shouldPush: true,
    },
  });
}

async function assertOwner(context, payload = {}) {
  if (context?.auth?.token?.firebase?.tenant != null) throw new functions.https.HttpsError('permission-denied', 'This account is not available in this application.');
  let uid = context?.auth?.uid || '';
  let tokenEmail = normalizeEmail(context?.auth?.token?.email);

  // Mobile fallback: some React Native/Firebase callable sessions may not attach
  // context.auth even when the user is signed in. In that case, verify the ID
  // token manually and continue with the same Owner check.
  const suppliedToken = String(payload.idToken || payload.authToken || '').trim();
  if (!uid && suppliedToken) {
    try {
      const decoded = await auth.verifyIdToken(suppliedToken);
      if (decoded.firebase?.tenant != null) throw new Error('unsupported_auth_tenant');
      uid = decoded.uid || '';
      tokenEmail = normalizeEmail(decoded.email);
    } catch (error) {
      console.log('assertOwner token verification failed:', error?.code || error?.message || error);
    }
  }

  if (!uid) {
    throw new functions.https.HttpsError('unauthenticated', 'Authentication is required. Please sign out and sign in again.');
  }

  let employee = null;

  const byUid = await db.collection('employees').where('authUid', '==', uid).limit(1).get();
  if (!byUid.empty) {
    const doc = byUid.docs[0];
    employee = { id: doc.id, ref: doc.ref, data: doc.data() };
  } else if (tokenEmail) {
    employee = await getEmployeeByEmail(tokenEmail);
  }

  if (!employee || normalizeRole(employee.data.role) !== 'owner') {
    throw new functions.https.HttpsError('permission-denied', 'Only Owner can perform this action.');
  }
  return { ...employee, callerUid: uid };
}

async function assertRosterUploader(context, payload = {}) {
  if (context?.auth?.token?.firebase?.tenant != null) throw new functions.https.HttpsError('permission-denied', 'This account is not available in this application.');
  let uid = context?.auth?.uid || '';
  let tokenEmail = normalizeEmail(context?.auth?.token?.email);

  const suppliedToken = String(payload.idToken || payload.authToken || '').trim();
  if (!uid && suppliedToken) {
    try {
      const decoded = await auth.verifyIdToken(suppliedToken);
      if (decoded.firebase?.tenant != null) throw new Error('unsupported_auth_tenant');
      uid = decoded.uid || '';
      tokenEmail = normalizeEmail(decoded.email);
    } catch (error) {
      console.log('assertRosterUploader token verification failed:', error?.code || error?.message || error);
    }
  }

  if (!uid) {
    throw new functions.https.HttpsError('unauthenticated', 'Authentication is required. Please sign out and sign in again.');
  }

  let employee = null;

  const byUid = await db.collection('employees').where('authUid', '==', uid).limit(1).get();
  if (!byUid.empty) {
    const doc = byUid.docs[0];
    employee = { id: doc.id, ref: doc.ref, data: doc.data() };
  } else if (tokenEmail) {
    employee = await getEmployeeByEmail(tokenEmail);
  }

  const role = normalizeRole(employee?.data?.role);
  if (!employee || (role !== 'owner' && role !== 'operation')) {
    throw new functions.https.HttpsError('permission-denied', 'Only Owner or Operation can perform this action.');
  }

  return { ...employee, callerUid: uid, role };
}

async function resolveAuthenticatedEmployee(context, payload = {}) {
  if (context?.auth?.token?.firebase?.tenant != null) throw new functions.https.HttpsError('permission-denied', 'This account is not available in this application.');
  let uid = context?.auth?.uid || '';
  let tokenEmail = normalizeEmail(context?.auth?.token?.email);
  const suppliedToken = String(payload.idToken || payload.authToken || '').trim();
  if (!uid && suppliedToken) {
    try {
      const decoded = await auth.verifyIdToken(suppliedToken);
      if (decoded.firebase?.tenant != null) throw new Error('unsupported_auth_tenant');
      uid = decoded.uid || '';
      tokenEmail = normalizeEmail(decoded.email);
    } catch (error) {
      console.log('Authenticated employee token verification failed:', error?.code || error?.message || error);
    }
  }
  if (!uid) throw new functions.https.HttpsError('unauthenticated', 'Authentication is required.');

  const byUid = await db.collection('employees').where('authUid', '==', uid).limit(1).get();
  if (!byUid.empty) {
    const docSnap = byUid.docs[0];
    return { id: docSnap.id, ref: docSnap.ref, data: docSnap.data() || {}, callerUid: uid };
  }
  if (tokenEmail) {
    const employee = await getEmployeeByEmail(tokenEmail);
    if (employee) return { ...employee, callerUid: uid };
  }
  throw new functions.https.HttpsError('permission-denied', 'Employee profile is not linked to this account.');
}


async function resolveSmartSwapDiscoveryEmployee(context, payload = {}) {
  const realEmployee = await resolveAuthenticatedEmployee(context, payload);
  const preview = payload?.viewAsPreview && typeof payload.viewAsPreview === 'object' ? payload.viewAsPreview : null;
  if (!preview) return realEmployee;

  const configuredOwnerEmail = normalizeEmail(viewAsConfig?.ownerEmail);
  const tokenEmail = normalizeEmail(context?.auth?.token?.email);
  const realRole = normalizeRole(realEmployee?.data?.role);
  if (!configuredOwnerEmail || realRole !== 'owner' || tokenEmail !== configuredOwnerEmail) {
    throw new functions.https.HttpsError('permission-denied', 'View As is restricted to the configured Owner account.');
  }
  if (String(preview.mode || '').trim().toLowerCase() !== 'employee') {
    throw new functions.https.HttpsError('permission-denied', 'Smart Swap View As requires a selected employee.');
  }
  const employeeDocumentId = String(preview.employeeDocumentId || '').trim();
  if (!employeeDocumentId) throw new functions.https.HttpsError('invalid-argument', 'Select an employee to preview.');
  const target = await db.collection('employees').doc(employeeDocumentId).get();
  if (!target.exists) throw new functions.https.HttpsError('not-found', 'Preview employee was not found.');
  const data = target.data() || {};
  if (!evaluateEmployeeAccess(data, todayIsoRiyadh()).allowed) {
    throw new functions.https.HttpsError('failed-precondition', 'Preview employee account is not active.');
  }
  return { id: target.id, ref: target.ref, data, callerUid: realEmployee.callerUid, viewAsPreview: true, realActorId: realEmployee.id };
}

function mapDeviceAccountBindingError(error) {
  if (!(error instanceof DeviceAccountBindingError)) return error;
  if (error.code === 'device-account-conflict') {
    return new functions.https.HttpsError('permission-denied', error.message, { reason: 'device-account-conflict' });
  }
  if (error.code === 'employee-access-blocked' || error.code === 'employee-auth-mismatch') {
    return new functions.https.HttpsError('permission-denied', error.message, { reason: error.code });
  }
  if (error.code === 'device-identity-unavailable') {
    return new functions.https.HttpsError('failed-precondition', error.message, { reason: error.code });
  }
  if (['invalid-device-platform', 'invalid-device-identifier', 'invalid-application-id', 'invalid-device-binding-actor', 'unsupported-device-binding-schema'].includes(error.code)) {
    return new functions.https.HttpsError('invalid-argument', error.message, { reason: error.code });
  }
  return new functions.https.HttpsError('internal', 'Device verification failed.');
}

function mapNotificationDeviceError(error) {
  const code = String(error?.message || error || '');
  if (code === 'invalid_device_id' || code === 'invalid_expo_push_token') {
    return new functions.https.HttpsError('invalid-argument', code === 'invalid_device_id' ? 'Invalid installation identifier.' : 'Invalid Expo push token.');
  }
  if (code === 'device_not_owned') return new functions.https.HttpsError('permission-denied', 'This notification device belongs to another account.');
  if (code === 'missing_employee_id') return new functions.https.HttpsError('failed-precondition', 'Employee ID is missing.');
  return error;
}

function mapSwapDecisionError(error) {
  if (error instanceof SwapDecisionError || error instanceof SwapDerivedScheduleError) {
    return new functions.https.HttpsError(error.code, error.message);
  }
  return error;
}

const SWAP_AUTO_APPROVAL_SETTINGS_REF = db.collection('systemSettings').doc('swapAutoApproval');

function assertOwnerForSwapSettings(employee) {
  const role = normalizeRole(employee?.data?.role);
  if (role !== 'owner') {
    throw new functions.https.HttpsError('permission-denied', 'Only Owner can manage Swap Auto Approval.');
  }
}

function swapAutoApprovalSettingsResponse(raw = {}) {
  const normalized = normalizeSwapAutoApprovalSettings(raw);
  return {
    ...normalized,
    configVersion: SWAP_AUTO_APPROVAL_CONFIG_VERSION,
    smartSwapsOnly: true,
    allowSameDaySwap: false,
    minimumLeadHours: 1,
    closeAtShiftStart: true,
    updatedAt: raw.updatedAt?.toDate ? raw.updatedAt.toDate().toISOString() : null,
    updatedByEmployeeId: String(raw.updatedByEmployeeId || ''),
    updatedByName: String(raw.updatedByName || ''),
  };
}

exports.getSwapAutoApprovalSettings = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const employee = await resolveAuthenticatedEmployee(context, payload);
  assertOwnerForSwapSettings(employee);
  const snapshot = await SWAP_AUTO_APPROVAL_SETTINGS_REF.get();
  return {
    ok: true,
    settings: swapAutoApprovalSettingsResponse(snapshot.exists ? snapshot.data() || {} : DEFAULT_SWAP_AUTO_APPROVAL_SETTINGS),
  };
});

exports.setSwapAutoApprovalEnabled = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  if (typeof payload.enabled !== 'boolean') {
    throw new functions.https.HttpsError('invalid-argument', 'enabled must be true or false.');
  }
  const employee = await resolveAuthenticatedEmployee(context, payload);
  assertOwnerForSwapSettings(employee);
  const access = evaluateEmployeeAccess(employee.data, todayIsoRiyadh());
  if (!access.allowed) {
    throw new functions.https.HttpsError('permission-denied', 'This account cannot perform management actions.');
  }

  const snapshot = await SWAP_AUTO_APPROVAL_SETTINGS_REF.get();
  const current = normalizeSwapAutoApprovalSettings(snapshot.exists ? snapshot.data() || {} : {});
  const settings = {
    ...current,
    configVersion: SWAP_AUTO_APPROVAL_CONFIG_VERSION,
    autoApprovalEnabled: payload.enabled,
    smartSwapsOnly: true,
    allowSameDaySwap: false,
    minimumLeadHours: 1,
    closeAtShiftStart: true,
  };
  const updatedByEmployeeId = String(employee.data?.employeeId || employee.data?.employeeIdNormalized || employee.id || '').trim();
  const updatedByName = String(employee.data?.fullName || employee.data?.employeeName || employee.data?.name || updatedByEmployeeId).trim();
  await SWAP_AUTO_APPROVAL_SETTINGS_REF.set({
    ...settings,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedByEmployeeId,
    updatedByName,
    updatedByAuthUid: String(employee.callerUid || ''),
  }, { merge: true });

  return {
    ok: true,
    settings: { ...settings, updatedAt: new Date().toISOString(), updatedByEmployeeId, updatedByName },
  };
});

exports.createSwapRequest = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const requestShape = String(payload.requestShape || 'single').trim().toLowerCase();
  const discoveryOnly = payload.discoveryOnly === true;
  if (discoveryOnly) {
    if (String(payload.requestMode || '').trim().toLowerCase() !== 'smart') {
      throw new functions.https.HttpsError('invalid-argument', 'Smart discovery validation requires Smart Swap mode.');
    }
    const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
    if (!candidates.length) return { ok: true, requestShape: requestShape === 'linked' ? 'linked' : 'single', eligibleKeys: [] };
    const employee = await resolveSmartSwapDiscoveryEmployee(context, payload);
    try {
      return await validateSmartSwapDiscovery({
        db,
        actor: employee,
        payload: { ...payload, requestShape: requestShape === 'linked' ? 'linked' : 'single' },
        now: new Date(),
      });
    } catch (error) {
      throw mapSwapDecisionError(error);
    }
  }
  if (requestShape === 'linked') {
    const legs = Array.isArray(payload.linkedLegs) ? payload.linkedLegs : [];
    if (legs.length !== 2 || legs.some((leg) => !String(leg?.toUserId || '').trim() || !String(leg?.yourShiftDate || '').trim() || !String(leg?.colleagueShiftDate || '').trim())) {
      throw new functions.https.HttpsError('invalid-argument', 'Linked Swap requires two complete swap selections.');
    }
  } else {
    const toUserId = String(payload.toUserId || '').trim();
    const yourShiftDate = String(payload.yourShiftDate || '').trim();
    const colleagueShiftDate = String(payload.colleagueShiftDate || '').trim();
    if (!toUserId || !yourShiftDate || !colleagueShiftDate) {
      throw new functions.https.HttpsError('invalid-argument', 'toUserId, yourShiftDate, and colleagueShiftDate are required.');
    }
  }

  const employee = await resolveAuthenticatedEmployee(context, payload);
  try {
    return await createSwapRequestTransaction({
      db,
      admin,
      actor: employee,
      payload,
    });
  } catch (error) {
    throw mapSwapDecisionError(error);
  }
});

exports.respondToSwap = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const swapId = String(payload.swapId || '').trim();
  const response = String(payload.response || '').trim();
  if (!swapId || !response) {
    throw new functions.https.HttpsError('invalid-argument', 'swapId and response are required.');
  }

  const employee = await resolveAuthenticatedEmployee(context, payload);
  try {
    return await respondToSwapTransaction({
      db,
      admin,
      actor: employee,
      swapId,
      response,
      declineReasonCode: String(payload.declineReasonCode || '').trim(),
    });
  } catch (error) {
    throw mapSwapDecisionError(error);
  }
});


exports.reconcileLegacySwapAcceptance = functionsV1
  .runWith({ timeoutSeconds: 300, memory: '256MB', failurePolicy: true })
  .firestore.document('swaps/{swapId}')
  .onWrite(async (change, context) => {
    const before = change.before.exists ? change.before.data() || {} : null;
    const after = change.after.exists ? change.after.data() || {} : null;
    if (!shouldReconcileLegacyAcceptanceWrite(before, after)) return null;

    const result = await reconcileLegacySwapAcceptanceTransaction({
      db,
      admin,
      swapId: context.params.swapId,
      now: new Date(),
      observedBeforeStatus: String(before?.status || '').trim(),
    });
    console.log('Legacy swap acceptance reconciliation:', {
      swapId: context.params.swapId,
      outcome: result.outcome,
      idempotent: result.idempotent === true,
      repairedStatus: result.repairedStatus || null,
    });
    return null;
  });

exports.finalizeSwapDecision = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const swapId = String(payload.swapId || '').trim();
  const decision = String(payload.decision || '').trim();
  if (!swapId || !decision) {
    throw new functions.https.HttpsError('invalid-argument', 'swapId and decision are required.');
  }

  const employee = await resolveAuthenticatedEmployee(context);
  const access = evaluateEmployeeAccess(employee.data, todayIsoRiyadh());
  if (!access.allowed) {
    throw new functions.https.HttpsError('permission-denied', 'This account cannot perform management actions.');
  }

  try {
    return await finalizeSwapDecisionTransaction({
      db,
      admin,
      actor: employee,
      swapId,
      decision,
      reasonContractVersion: Number(payload.reasonContractVersion || 0),
      reasonCode: String(payload.reasonCode || '').trim(),
      reasonNote: String(payload.reasonNote || '').trim(),
    });
  } catch (error) {
    throw mapSwapDecisionError(error);
  }
});

exports.closeStartedSwapRequests = functionsV1.pubsub
  .schedule('every 5 minutes')
  .timeZone('Asia/Riyadh')
  .onRun(async () => {
    const result = await closeStartedSwapRequests({ db, admin, now: new Date() });
    console.log('Closed started swap requests:', result);
    return null;
  });

exports.claimCurrentDeviceAccountBinding = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const employee = await resolveAuthenticatedEmployee(context, payload);
  let employeeId = '';
  try {
    employeeId = canonicalEmployeeId(employee.data.employeeIdNormalized || employee.data.employeeId || employee.id);
  } catch {
    throw new functions.https.HttpsError('failed-precondition', 'Employee ID is invalid.');
  }
  const access = evaluateEmployeeAccess(employee.data, todayIsoRiyadh());
  try {
    return await claimDeviceAccountBinding({
      db,
      admin,
      actor: {
        uid: employee.callerUid,
        linkedAuthUid: String(employee.data.authUid || ''),
        employeeId,
        employeeDocumentId: employee.id,
        accessAllowed: access.allowed === true,
      },
      payload,
    });
  } catch (error) {
    throw mapDeviceAccountBindingError(error);
  }
});

exports.registerNotificationDevice = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const employee = await resolveAuthenticatedEmployee(context, payload);
  const eligibility = notificationEligibility(employee.data, new Date());
  if (!eligibility.eligible) {
    throw new functions.https.HttpsError('permission-denied', 'This account is not eligible for notifications.');
  }
  try {
    return await registerDevice({
      db,
      admin,
      employee: employee.data,
      employeeDocId: employee.id,
      authUid: employee.callerUid,
      payload,
    });
  } catch (error) {
    throw mapNotificationDeviceError(error);
  }
});

exports.setNotificationDeviceEnabled = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const employee = await resolveAuthenticatedEmployee(context, payload);
  if (payload.enabled === true && !isEligibleNotificationRecipient(employee.data, new Date())) {
    throw new functions.https.HttpsError('permission-denied', 'This account is not eligible for notifications.');
  }
  try {
    return await updateOwnedDevice({
      db,
      admin,
      employee: employee.data,
      employeeDocId: employee.id,
      deviceId: String(payload.deviceId || ''),
      enabled: payload.enabled === true,
      reason: payload.enabled === true ? '' : 'UserDisabled',
    });
  } catch (error) {
    throw mapNotificationDeviceError(error);
  }
});

exports.disableCurrentNotificationDevice = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const employee = await resolveAuthenticatedEmployee(context, payload);
  try {
    return await updateOwnedDevice({
      db,
      admin,
      employee: employee.data,
      employeeDocId: employee.id,
      deviceId: String(payload.deviceId || ''),
      enabled: false,
      reason: String(payload.reason || 'Logout').slice(0, 80),
    });
  } catch (error) {
    throw mapNotificationDeviceError(error);
  }
});

exports.syncNotificationDevicesOnEmployeeAccessChange = functionsV1.firestore
  .document('employees/{employeeDocId}')
  .onWrite(async (change) => {
    const before = change.before.exists ? change.before.data() || {} : {};
    const after = change.after.exists ? change.after.data() || {} : null;
    const wasBlocked = before.isActive === false || before.accessApproved === false || before.manuallyDisabled === true;
    const isBlocked = !after || after.isActive === false || after.accessApproved === false || after.manuallyDisabled === true;
    const employeeId = String(after?.employeeIdNormalized || after?.employeeId || before.employeeIdNormalized || before.employeeId || change.before.id || '').trim();

    if (!after) {
      await disableAllNotificationDevicesForEmployee({
        db,
        admin,
        employeeId,
        reason: 'AccountDeleted',
      });
      await releaseDeviceAccountBindingsForAuthUid({
        db,
        authUid: String(before.authUid || '').trim(),
      });
      return null;
    }

    if (!isBlocked || wasBlocked) return null;
    await disableAllNotificationDevicesForEmployee({
      db,
      admin,
      employeeId,
      reason: 'AccountDisabled',
    });
    return null;
  });

exports.activateEmployeeAccount = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload } = normalizeCallableInvocation(requestOrData, responseOrContext);

const employeeIdInput = String(payload.employeeIdRaw || payload.employeeId || payload.employeeID || payload.id || '').trim();
let employeeId = '';
try {
  employeeId = canonicalEmployeeId(employeeIdInput);
} catch {
  throw new functions.https.HttpsError('invalid-argument', 'Invalid Employee ID. Use ASCII letters A-Z and digits 0-9 only.');
}
const email = normalizeEmail(payload.email || payload.workEmail);
const password = String(payload.password || payload.newPassword || '').trim();

  if (!employeeId || !email || password.length < 6) {
    throw new functions.https.HttpsError('invalid-argument', 'Employee ID, email, and password are required.');
  }

  const employee = await getEmployeeByEmployeeId(employeeIdInput);
  if (!employee) {
    throw new functions.https.HttpsError('not-found', 'Employee not found.');
  }

  const employeeEmail = normalizeEmail(employee.data.email);
  if (!employeeEmail || employeeEmail !== email) {
    throw new functions.https.HttpsError('failed-precondition', 'Employee ID and email do not match our records.');
  }

  if (employee.data.accountStatus === 'activated') {
    throw new functions.https.HttpsError('already-exists', 'This account is already activated.');
  }

  const access = evaluateEmployeeAccess(employee.data, todayIsoRiyadh());
  if (!access.allowed) {
    if (access.reason === 'source_not_started' && access.effectiveAccessStartDate) {
      throw new functions.https.HttpsError('failed-precondition', `This orientee access starts on ${access.effectiveAccessStartDate}.`);
    }
    throw new functions.https.HttpsError('failed-precondition', 'This employee record is inactive or outside its current access period. Please contact RCA Operation.');
  }

  let userRecord;
  let createdAuthUser = false;
  try {
    userRecord = await auth.getUserByEmail(email);
  } catch (error) {
    if (error.code !== 'auth/user-not-found') throw error;
    userRecord = await auth.createUser({
      email,
      password,
      displayName: employee.data.fullName || employee.data.employeeName || employeeId,
      disabled: false,
    });
    createdAuthUser = true;
  }

  await claimEmployeeAuthUidBinding({
    db,
    admin,
    uid: userRecord.uid,
    employeeDocumentId: employee.id,
    canonicalEmployeeId,
    HttpsError: functions.https.HttpsError,
  });

  if (!createdAuthUser) {
    await auth.updateUser(userRecord.uid, {
      password,
      displayName: employee.data.fullName || employee.data.employeeName || employeeId,
      disabled: false,
    });
  }

  await employee.ref.set({
    accountStatus: 'activated',
    mustChangePassword: false,
    activatedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  await syncAccessPrincipalForEmployee({
    db,
    admin,
    employeeDocumentId: employee.id,
    employee: { ...employee.data, authUid: userRecord.uid, accountStatus: 'activated' },
    previousAuthUid: employee.data.authUid,
    canonicalEmployeeId,
    normalizeRole,
  });

  return { ok: true };
});

exports.resetEmployeeTemporaryPassword = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const owner = await assertOwner(context, payload);

  const identifier = String(payload.employeeIdOrEmail || '').trim();
  const temporaryPassword = String(payload.temporaryPassword || '').trim();
  if (!identifier || temporaryPassword.length < 6) {
    throw new functions.https.HttpsError('invalid-argument', 'Employee email and temporary password are required.');
  }

  const employee = await getEmployeeByIdOrEmail(identifier);
  if (!employee) {
    throw new functions.https.HttpsError('not-found', 'Employee not found.');
  }
  assertProtectedEmployeeNotModifiedByOther(owner, { ...(employee.data || {}), id: employee.id });
  if (isProtectedRole(employee.data.role)) assertPrimaryOwnerActor(owner);

  const email = normalizeEmail(employee.data.email);
  if (!email) {
    throw new functions.https.HttpsError('failed-precondition', 'Employee has no email in the imported record.');
  }

  let uid = employee.data.authUid || '';
  let resolvedAuthUser = null;
  if (!uid) {
    try {
      const userRecord = await auth.getUserByEmail(email);
      uid = userRecord.uid;
      resolvedAuthUser = userRecord;
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
      const created = await auth.createUser({
        email,
        password: temporaryPassword,
        displayName: employee.data.fullName || employee.data.employeeName || employee.data.employeeId || email,
        disabled: false,
      });
      uid = created.uid;
      resolvedAuthUser = created;
    }
  } else {
    resolvedAuthUser = await auth.getUser(uid);
  }
  if (normalizeEmail(resolvedAuthUser?.email) !== email) {
    throw new functions.https.HttpsError('failed-precondition', 'Employee and Firebase account email do not match.');
  }

  await claimEmployeeAuthUidBinding({
    db,
    admin,
    uid,
    employeeDocumentId: employee.id,
    canonicalEmployeeId,
    HttpsError: functions.https.HttpsError,
  });

  await auth.updateUser(uid, {
    password: temporaryPassword,
    disabled: false,
  });

  await employee.ref.set({
    accountStatus: 'activated',
    mustChangePassword: true,
    passwordResetAt: admin.firestore.FieldValue.serverTimestamp(),
    passwordResetByUid: owner.callerUid,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  await syncAccessPrincipalForEmployee({
    db,
    admin,
    employeeDocumentId: employee.id,
    employee: { ...employee.data, authUid: uid, accountStatus: 'activated' },
    previousAuthUid: employee.data.authUid,
    canonicalEmployeeId,
    normalizeRole,
  });

  return { ok: true };
});

exports.deleteEmployeeAccount = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const owner = await assertOwner(context, payload);
  const employeeId = String(payload.employeeId || '').trim();
  if (!employeeId) {
    throw new functions.https.HttpsError('invalid-argument', 'Employee ID is required.');
  }

  const employee = await getEmployeeByEmployeeId(employeeId);
  if (!employee) {
    throw new functions.https.HttpsError('not-found', 'Employee not found.');
  }
  if (isPrimaryOwnerEmployee({ ...(employee.data || {}), id: employee.id })) {
    throw new functions.https.HttpsError('permission-denied', 'You do not have permission to perform this action.');
  }
  if (isProtectedRole(employee.data.role)) assertPrimaryOwnerActor(owner);

  let uidToDelete = String(employee.data.authUid || '').trim();
  const email = normalizeEmail(employee.data.email);

  if (!uidToDelete && email) {
    try {
      const userRecord = await auth.getUserByEmail(email);
      uidToDelete = userRecord.uid;
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
    }
  }

  if (uidToDelete) {
    await claimEmployeeAuthUidBinding({
      db,
      admin,
      uid: uidToDelete,
      employeeDocumentId: employee.id,
      canonicalEmployeeId,
      HttpsError: functions.https.HttpsError,
    });
    try {
      await auth.deleteUser(uidToDelete);
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
    }
  }

  await disableAllNotificationDevicesForEmployee({
    db,
    admin,
    employeeId: employee.data.employeeIdNormalized || employee.data.employeeId || employee.id,
    reason: 'AccountDeleted',
  });
  await employee.ref.delete();
  return { ok: true };
});

exports.deleteMyAccount = functions.https.onCall(createSelfDeleteAccountHandler({
  db,
  auth,
  functions,
  admin,
  canonicalEmployeeId,
  claimEmployeeAuthUidBinding,
}));

exports.submitAccessRequest = functions.https.onCall(async (data) => {
  const payload = data && data.data ? data.data : data || {};
  const fullName = String(payload.fullName || payload.name || '').trim();
  const employeeId = String(payload.employeeId || payload.employeeID || '').trim();
  const email = normalizeEmail(payload.email || payload.workEmail);
  const requestedRole = normalizeRequestedAccessRole(payload.requestedRole || payload.role);
  const reason = String(payload.reason || payload.notes || '').trim();

  if (!fullName || !email) {
    throw new functions.https.HttpsError('invalid-argument', 'Full name and email are required.');
  }

  const requestRef = db.collection('accessRequests').doc();
  await requestRef.set({
    fullName,
    employeeId,
    email,
    requestedRole,
    requestedRoleLabel: requestedRole === 'line_manager' ? 'Line Manager' : requestedRole === 'operation' ? 'Operation' : requestedRole === 'supervisor' ? 'Supervisor' : 'Employee',
    reason,
    status: 'pending',
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    source: 'login_request',
  });

  try {
    await notifyPrimaryOwnerAboutAccessRequest(
      requestRef.id,
      `${fullName} requested ${requestedRole.replace('_', ' ')} access.`
    );
  } catch (error) {
    console.log('Access request notification error:', error?.code || error?.message || error);
    await requestRef.set({
      notificationDeliveryStatus: 'failed',
      notificationDeliveryError: String(error?.code || error?.message || 'notification_failed').slice(0, 160),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true }).catch(() => null);
  }

  return { ok: true, requestId: requestRef.id };
});

exports.reviewAccessRequest = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const owner = await assertOwner(context, payload);

  const requestId = String(payload.requestId || '').trim();
  const decision = String(payload.decision || '').trim().toLowerCase();
  if (!requestId) {
    throw new functions.https.HttpsError('invalid-argument', 'requestId is required.');
  }
  if (!['approved', 'rejected'].includes(decision)) {
    throw new functions.https.HttpsError('invalid-argument', 'decision must be approved or rejected.');
  }

  const requestRef = db.collection('accessRequests').doc(requestId);
  const requestSnap = await requestRef.get();
  if (!requestSnap.exists) {
    throw new functions.https.HttpsError('not-found', 'Access request not found.');
  }

  const requestData = requestSnap.data() || {};
  const requestedRole = normalizeRequestedAccessRole(requestData.requestedRole || 'employee');
  if (decision === 'approved' && isProtectedRole(requestedRole)) assertPrimaryOwnerActor(owner);
  const nextStatus = decision === 'approved' ? 'approved' : 'rejected';
  const reviewedAt = admin.firestore.FieldValue.serverTimestamp();
  await requestRef.set({
    status: nextStatus,
    reviewedAt,
    reviewedByUid: owner.callerUid,
    reviewedByName: String(owner.data.fullName || owner.data.employeeName || 'Owner'),
    reviewedByRole: 'owner',
    updatedAt: reviewedAt,
  }, { merge: true });

  const employeeTarget = await getEmployeeByIdOrEmail(requestData.employeeId || requestData.email || '');
  if (employeeTarget) {
    await employeeTarget.ref.set({
      accessRequestStatus: nextStatus,
      accessRequestedRole: requestedRole,
      accessReviewedAt: reviewedAt,
      accessReviewedByUid: owner.callerUid,
      accessReviewedByName: String(owner.data.fullName || owner.data.employeeName || 'Owner'),
      updatedAt: reviewedAt,
    }, { merge: true });

    const notificationTitle = decision === 'approved' ? 'Access Request Approved' : 'Access Request Rejected';
    const notificationMessage = decision === 'approved'
      ? 'Your access request was approved. You can continue with account activation.'
      : 'Your access request was rejected by the Owner.';
    await createNotificationForUserIfNotRecentDuplicate(
      employeeTarget.id || employeeTarget.data.employeeId,
      notificationTitle,
      notificationMessage,
      {
        type: 'access_request',
        targetType: 'access_request',
        targetId: requestId,
      },
      30
    );
  }

  return { ok: true, status: nextStatus };
});

function pickNotificationUserId(data) {
  return String(
    data.recipientEmployeeId ||
    data.userId ||
    data.employeeId ||
    data.employeeDocId ||
    data.receiverEmployeeId ||
    ""
  ).trim();
}

async function getEmployeeForPush(userId) {
  if (!userId) return null;

  const direct = await db.collection("employees").doc(userId).get();
  if (direct.exists) return { id: direct.id, ref: direct.ref, data: direct.data() || {} };

  const normalizedEmployeeId = normalizeEmployeeIdForSecurity(userId);
  if (normalizedEmployeeId) {
    const byNormalizedEmployeeId = await db.collection("employees").where("employeeIdNormalized", "==", normalizedEmployeeId).limit(1).get();
    if (!byNormalizedEmployeeId.empty) {
      const doc = byNormalizedEmployeeId.docs[0];
      return { id: doc.id, ref: doc.ref, data: doc.data() || {} };
    }
  }

  const byEmployeeId = await db.collection("employees").where("employeeId", "==", userId).limit(1).get();
  if (!byEmployeeId.empty) {
    const doc = byEmployeeId.docs[0];
    return { id: doc.id, ref: doc.ref, data: doc.data() || {} };
  }

  const normalizedEmail = String(userId || "").trim().toLowerCase();
  if (normalizedEmail.includes("@")) {
    const byEmail = await db.collection("employees").where("email", "==", normalizedEmail).limit(1).get();
    if (!byEmail.empty) {
      const doc = byEmail.docs[0];
      return { id: doc.id, ref: doc.ref, data: doc.data() || {} };
    }
  }

  return null;
}

async function resolveEmployeeForNotificationPush(notification) {
  // R3 boundary: never route private push by employee ID, email or first-match alias.
  const uid = typeof notification?.recipientAuthUid === 'string'
    ? notification.recipientAuthUid.trim() : '';
  if (!uid || uid.includes('/')) return null;
  const match = await db.collection('employees').where('authUid', '==', uid).limit(2).get();
  if (match.size !== 1) return null;
  const employee = match.docs[0];
  return { id: employee.id, ref: employee.ref, data: employee.data() || {} };
}

function notificationPushBindingMatches(notification, employee) {
  const data = employee?.data || {};
  // Consistency of aliases is not sufficient proof for sending a lock-screen message.
  // The UID itself must be present and equal to the verified employee Auth UID.
  const notificationUid = typeof notification?.recipientAuthUid === 'string'
    ? notification.recipientAuthUid.trim() : '';
  const employeeUid = typeof data.authUid === 'string' ? data.authUid.trim() : '';
  if (!notificationUid || notificationUid.includes('/') || notificationUid !== employeeUid) return false;
  let legacyId;
  try { legacyId = canonicalEmployeeId(data.employeeIdNormalized || data.employeeId); }
  catch { return false; }
  return !require('./notificationIdentityConsistency').historicalBindingConflict(notification, {
    uid: employeeUid,
    documentId: typeof employee?.id === 'string' ? employee.id : '',
    exactId: String(data.employeeIdExact || data.employeeIdRaw || data.employeeId || '')
      .trim().normalize('NFKC').replace(/\s+/g, '').toUpperCase(),
    legacyId,
  });
}

async function getEmployeeForNotificationPush(notification) {
  const employee = await resolveEmployeeForNotificationPush(notification);
  if (!employee || !notificationPushBindingMatches(notification, employee)) return null;
  // Active access principal is the server-owned authority; employees.authUid
  // alone is not sufficient to certify a current recipient.
  const uid = notification.recipientAuthUid.trim();
  const principalSnap = await db.collection('employeeAccessPrincipals').doc(uid).get();
  const principal = principalSnap.exists ? principalSnap.data() : null;
  const {principalHasCurrentAccess} = require('./employeeDirectoryRead');
  if (!principalHasCurrentAccess(principal, uid, Date.now())) return null;
  if (String(principal.employeeDocumentId || '').trim() !== employee.id) return null;
  return employee;
}

async function createNotificationForUser(userId, title, message, data = {}) {
  const cleanUserId = String(userId || "").trim();
  if (!cleanUserId) return { created: false, reason: "missing_identity" };
  const syncNotification = isSystemSyncNotification({ ...data, title, message });
  const notificationRef = db.collection("notifications").doc();
  try {
    return await db.runTransaction(async (tx) => {
      // Authority MUST be resolved before the Firestore document is created.
      const binding = await resolveNotificationRecipientAuthority({
        db, tx, recipientEmployeeId: cleanUserId, data,
      });
      const contractFields = buildCanonicalNotificationFields({
        type: data.type || "schedule_sync",
        recipientEmployeeId: cleanUserId,
        entityType: data.targetType || data.entityType,
        entityId: data.targetId || data.entityId,
        targetRoute: data.targetRoute,
        data: { ...data, ...binding },
      });
      tx.create(notificationRef, {
        userId: cleanUserId,
        employeeId: cleanUserId,
        recipientEmployeeId: cleanUserId,
        title,
        message,
        body: message,
        requestId: String(data.requestId || ""),
        bookingId: String(data.bookingId || ""),
        swapId: String(data.swapId || ""),
        ...contractFields,
        read: false,
        isRead: false,
        category: syncNotification ? "sync" : String(data.category || data.type || "general"),
        hiddenFromAlerts: syncNotification,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { created: true, reason: "created", id: notificationRef.id };
    });
  } catch (error) {
    if (error?.code !== 'notification-recipient-unverified') throw error;
    console.warn('R3_NOTIFICATION_QUARANTINED', error.reasonCode || 'unknown');
    return { created: false, reason: 'recipient_unverified' };
  }
}

async function createNotificationForUserIfNotRecentDuplicate(userId, title, message, data = {}, minutes = 15) {
  const cleanUserId = String(userId || "").trim();
  if (!cleanUserId) return;
  const type = String(data.type || "schedule_sync");
  const cutoff = Date.now() - Math.max(1, Number(minutes || 15)) * 60 * 1000;
  const snap = await db.collection("notifications")
    .where("userId", "==", cleanUserId)
    .where("type", "==", type)
    .orderBy("createdAt", "desc")
    .limit(8)
    .get();

  const normalizedTitle = String(title || "").trim().toLowerCase();
  const normalizedMessage = String(message || "").trim().toLowerCase();
  const hasRecentDuplicate = snap.docs.some((doc) => {
    const row = doc.data() || {};
    const createdAt = row.createdAt && typeof row.createdAt.toDate === "function" ? row.createdAt.toDate().getTime() : 0;
    if (!createdAt || createdAt < cutoff) return false;
    const oldTitle = String(row.title || "").trim().toLowerCase();
    const oldMessage = String(row.message || row.body || "").trim().toLowerCase();
    return oldTitle === normalizedTitle && oldMessage === normalizedMessage;
  });

  if (hasRecentDuplicate) return;
  await createNotificationForUser(cleanUserId, title, message, data);
}

const notificationAckHandler=require('./notificationServerAck').createNotificationAckHandler({db,auth,functions});
exports.markNotificationRead = functions.https.onCall(async (requestOrData,responseOrContext)=>{
 const {payload,context}=normalizeCallableInvocation(requestOrData,responseOrContext);
 return notificationAckHandler(payload,context);
});

async function loadBroadcastAudience(targetScope) {
  const [employeesSnap, activeDevicesSnap] = await Promise.all([
    db.collection('employees').limit(1500).get(),
    db.collection('notificationDevices').where('enabled', '==', true).limit(1500).get(),
  ]);
  const activeDeviceEmployees = new Set();
  activeDevicesSnap.docs.forEach((docSnap) => {
    const row = docSnap.data() || {};
    if (row.registrationStatus !== 'active' || row.permissionStatus !== 'granted' || !isValidExpoPushToken(row.expoPushToken)) return;
    const employeeId = normalizeEmployeeIdForSecurity(row.employeeId);
    if (employeeId) activeDeviceEmployees.add(employeeId);
  });

  const recipients = [];
  const excludedReasons = {};
  const exclude = (reason) => { excludedReasons[reason] = Number(excludedReasons[reason] || 0) + 1; };
  employeesSnap.docs.forEach((docSnap) => {
    const employee = docSnap.data() || {};
    if (!matchesBroadcastTarget(employee, targetScope)) {
      exclude('role_mismatch');
      return;
    }
    const employeeId = normalizeEmployeeIdForSecurity(employee.employeeIdNormalized || employee.employeeId || docSnap.id);
    if (!employeeId) {
      exclude('missing_employee_id');
      return;
    }
    const eligibility = notificationEligibility(employee, new Date());
    if (!eligibility.eligible) {
      exclude(eligibility.reason);
      return;
    }
    const hasLegacyFallback = isValidExpoPushToken(employee.pushToken || employee.expoPushToken);
    if (!activeDeviceEmployees.has(employeeId) && !hasLegacyFallback) {
      exclude('no_active_device');
      return;
    }
    recipients.push({ id: docSnap.id, employeeId, data: employee });
  });
  return {
    recipients,
    eligibleCount: recipients.length,
    excludedCount: Object.values(excludedReasons).reduce((sum, count) => sum + Number(count || 0), 0),
    excludedReasons,
  };
}

function broadcastMessageHash(title, body) {
  return crypto.createHash('sha256').update(`${String(title || '').trim()}\n${String(body || '').trim()}`).digest('hex');
}

function assertBroadcastId(value) {
  const clean = String(value || '').trim();
  if (!/^[A-Za-z0-9_-]{12,80}$/.test(clean)) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid broadcast identifier.');
  }
  return clean;
}

function broadcastPreviewExpiryMs() {
  return 5 * 60 * 1000;
}

exports.previewBroadcastRecipients = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const owner = await assertOwner(context, payload);
  const action = String(payload.action || '').trim().toLowerCase();

  if (action === 'directory_v1') {
    const candidates = await loadBroadcastEmployeeDirectory({ db, now: new Date() });
    return { version: 1, candidates };
  }

  if (action === 'search_employee') {
    const query = String(payload.query || '').trim();
    if (!query) return { candidates: [] };
    const candidates = await searchBroadcastEmployees({ db, query, now: new Date() });
    return { candidates };
  }

  // Backward-compatible v1 preview contract for installed clients that still send targetScope only.
  if (!payload.audience || typeof payload.audience !== 'object') {
    const targetScope = normalizeBroadcastTargetScope(payload.targetScope || 'all');
    if (!targetScope) throw new functions.https.HttpsError('invalid-argument', 'Invalid broadcast target.');
    const audience = await loadBroadcastAudience(targetScope);
    return {
      eligibleCount: audience.eligibleCount,
      excludedCount: audience.excludedCount,
      excludedReasons: audience.excludedReasons,
      targetScope,
      targetLabel: getBroadcastTargetLabel(targetScope),
    };
  }

  const title = String(payload.title || '').trim();
  const body = String(payload.body || '').trim();
  if (!title || !body) {
    throw new functions.https.HttpsError('invalid-argument', 'Enter the broadcast title and message before verifying recipients.');
  }
  if (title.length > 120 || body.length > 1000) {
    throw new functions.https.HttpsError('invalid-argument', 'Title or body is too long.');
  }

  const broadcastId = assertBroadcastId(payload.broadcastId);
  const normalizedAudience = normalizeBroadcastAudience(payload.audience, payload.targetScope || 'all');
  if (!normalizedAudience) throw new functions.https.HttpsError('invalid-argument', 'Invalid broadcast audience.');

  let resolved;
  try {
    resolved = freezeBroadcastRecipientBindings(await resolveBroadcastAudience({ db, audience: normalizedAudience, now: new Date() }));
  } catch (error) {
    if (String(error?.message || '') === 'invalid_audience') {
      throw new functions.https.HttpsError('invalid-argument', 'Invalid broadcast audience.');
    }
    if (['broadcast-device-budget-exceeded', 'broadcast-binding-budget-exceeded'].includes(error?.code)) {
      throw new functions.https.HttpsError('resource-exhausted', 'Recipient verification exceeded its bounded limit. No broadcast was sent. Verify a narrower audience.');
    }
    throw error;
  }

  const verifiedAtMs = Date.now();
  const expiresAtMs = verifiedAtMs + broadcastPreviewExpiryMs();
  const previewToken = crypto.randomBytes(18).toString('hex');
  const messageHash = broadcastMessageHash(title, body);
  const recipientEmployeeIds = resolved.recipients.map((recipient) => recipient.employeeId);
  const previewRef = db.collection('broadcastRecipientPreviews').doc(broadcastId);

  await previewRef.set({
    version: 2,
    status: 'verified',
    broadcastId,
    previewToken,
    ownerUid: owner.callerUid,
    ownerEmployeeId: String(owner.data.employeeId || owner.id || '').trim(),
    messageHash,
    audience: resolved.audience,
    targetLabel: resolved.targetLabel,
    context: resolved.context || null,
    recipientEmployeeIds,
    recipientBindingVersion: 1,
    recipientBindings: resolved.recipientBindings,
    eligibleCount: resolved.eligibleCount,
    excludedCount: resolved.excludedCount,
    excludedReasons: resolved.excludedReasons,
    verifiedAtMs,
    expiresAtMs,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: false });

  return {
    previewVersion: 2,
    previewToken,
    broadcastId,
    eligibleCount: resolved.eligibleCount,
    excludedCount: resolved.excludedCount,
    excludedReasons: resolved.excludedReasons,
    targetLabel: resolved.targetLabel,
    audience: resolved.audience,
    context: resolved.context,
    recipientPreview: resolved.recipientPreview,
    hiddenRecipientCount: resolved.hiddenRecipientCount,
    verifiedAtMs,
    expiresAtMs,
  };
});


const BROADCAST_SCHEDULE_MAX_MS = 30 * 24 * 60 * 60 * 1000;
const BROADCAST_SCHEDULE_MIN_LEAD_MS = 60 * 1000;

function scheduledBroadcastSummary(id, row = {}) {
  return {
    id,
    title: String(row.title || '').trim(),
    body: String(row.body || '').trim(),
    audience: row.audience && typeof row.audience === 'object' ? row.audience : null,
    targetLabel: String(row.targetLabel || getBroadcastAudienceLabel(row.audience || {})).trim() || 'Selected audience',
    status: String(row.status || 'scheduled'),
    scheduledAtMs: Number(row.scheduledAtMs || 0),
    revision: Number(row.revision || 1),
    recipientCount: Math.max(0, Number(row.recipientCount || 0)),
    excludedCount: Math.max(0, Number(row.excludedCount || 0)),
    failureReason: String(row.failureReason || ''),
  };
}

async function resolveCurrentOwnerByUid(uid) {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return null;
  const snap = await db.collection('employees').where('authUid', '==', cleanUid).limit(1).get();
  if (snap.empty) return null;
  const docSnap = snap.docs[0];
  const data = docSnap.data() || {};
  if (normalizeRole(data.role) !== 'owner') return null;
  return { id: docSnap.id, data, callerUid: cleanUid };
}

async function enqueueScheduledBroadcastTask(scheduleId, revision, scheduledAtMs) {
  const queue = getFunctions().taskQueue('processScheduledBroadcastTask');
  await queue.enqueue(
    { scheduleId, revision },
    { scheduleTime: new Date(scheduledAtMs), dispatchDeadlineSeconds: 300 },
  );
}

exports.listScheduledBroadcasts = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const owner = await assertOwner(context, payload);
  const snap = await db.collection('scheduledBroadcasts').where('ownerUid', '==', owner.callerUid).limit(100).get();
  const rows = snap.docs
    .map((docSnap) => scheduledBroadcastSummary(docSnap.id, docSnap.data() || {}))
    .sort((left, right) => Number(left.scheduledAtMs || 0) - Number(right.scheduledAtMs || 0));
  return { items: rows };
});

exports.scheduleBroadcastNotification = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const owner = await assertOwner(context, payload);
  const title = String(payload.title || '').trim();
  const body = String(payload.body || '').trim();
  if (!title || !body) throw new functions.https.HttpsError('invalid-argument', 'Title and body are required.');
  if (title.length > 120 || body.length > 1000) throw new functions.https.HttpsError('invalid-argument', 'Title or body is too long.');
  const audience = normalizeBroadcastAudience(payload.audience, payload.targetScope || 'all');
  if (!audience) throw new functions.https.HttpsError('invalid-argument', 'Invalid broadcast audience.');
  const scheduledAtMs = Number(payload.scheduledAtMs || 0);
  const nowMs = Date.now();
  if (!Number.isFinite(scheduledAtMs) || scheduledAtMs < nowMs + BROADCAST_SCHEDULE_MIN_LEAD_MS) {
    throw new functions.https.HttpsError('invalid-argument', 'Choose a send time at least one minute from now.');
  }
  if (scheduledAtMs > nowMs + BROADCAST_SCHEDULE_MAX_MS) {
    throw new functions.https.HttpsError('invalid-argument', 'Scheduled broadcasts can be created up to 30 days ahead.');
  }
  const requestedId = String(payload.scheduleId || '').trim();
  const ref = requestedId ? db.collection('scheduledBroadcasts').doc(assertBroadcastId(requestedId)) : db.collection('scheduledBroadcasts').doc();
  let revision = 1;
  if (requestedId) {
    const existing = await ref.get();
    if (!existing.exists) throw new functions.https.HttpsError('not-found', 'Scheduled broadcast was not found.');
    const row = existing.data() || {};
    if (String(row.ownerUid || '') !== owner.callerUid) throw new functions.https.HttpsError('permission-denied', 'This scheduled broadcast belongs to another owner.');
    if (!['scheduled', 'failed'].includes(String(row.status || ''))) throw new functions.https.HttpsError('failed-precondition', 'Only scheduled or failed broadcasts can be edited.');
    revision = Number(row.revision || 0) + 1;
  }
  const targetLabel = getBroadcastAudienceLabel(audience);
  await ref.set({
    title, body, audience, targetLabel,
    scheduledAtMs,
    scheduledAt: admin.firestore.Timestamp.fromMillis(scheduledAtMs),
    ownerUid: owner.callerUid,
    ownerEmployeeId: String(owner.data.employeeId || owner.id || '').trim(),
    ownerName: String(owner.data.fullName || owner.data.employeeName || owner.data.name || owner.id || '').trim(),
    revision,
    status: 'scheduled',
    failureReason: '',
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    ...(requestedId ? {} : { createdAt: admin.firestore.FieldValue.serverTimestamp() }),
  }, { merge: true });
  try {
    await enqueueScheduledBroadcastTask(ref.id, revision, scheduledAtMs);
    await ref.set({ taskEnqueuedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
  } catch (error) {
    await ref.set({ status: 'failed', failureReason: 'task_enqueue_failed', updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    console.log('Broadcast task enqueue failed:', error?.message || error);
    throw new functions.https.HttpsError('internal', 'The scheduled broadcast could not be queued. Try again.');
  }
  return { ok: true, item: scheduledBroadcastSummary(ref.id, { title, body, audience, targetLabel, scheduledAtMs, revision, status: 'scheduled' }) };
});

exports.cancelScheduledBroadcast = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const owner = await assertOwner(context, payload);
  const scheduleId = assertBroadcastId(payload.scheduleId);
  const ref = db.collection('scheduledBroadcasts').doc(scheduleId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new functions.https.HttpsError('not-found', 'Scheduled broadcast was not found.');
    const row = snap.data() || {};
    if (String(row.ownerUid || '') !== owner.callerUid) throw new functions.https.HttpsError('permission-denied', 'This scheduled broadcast belongs to another owner.');
    if (String(row.status || '') === 'sent') throw new functions.https.HttpsError('failed-precondition', 'Sent broadcasts cannot be cancelled.');
    tx.set(ref, { status: 'cancelled', revision: Number(row.revision || 0) + 1, cancelledAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
  });
  return { ok: true };
});

exports.processScheduledBroadcastTask = functionsV1.tasks.taskQueue({
  retryConfig: { maxAttempts: 5, minBackoffSeconds: 30 },
  rateLimits: { maxConcurrentDispatches: 5 },
}).onDispatch(async (payload) => {
  const scheduleId = String(payload?.scheduleId || '').trim();
  const revision = Number(payload?.revision || 0);
  if (!scheduleId || !revision) return { skipped: 'invalid_task' };
  const scheduleRef = db.collection('scheduledBroadcasts').doc(scheduleId);
  const scheduleSnap = await scheduleRef.get();
  if (!scheduleSnap.exists) return { skipped: 'missing_schedule' };
  const row = scheduleSnap.data() || {};
  if (Number(row.revision || 0) !== revision) return { skipped: 'stale_revision' };
  if (String(row.status || '') === 'cancelled') return { skipped: 'cancelled' };
  if (String(row.status || '') === 'sent') return { skipped: 'already_sent' };
  if (!['scheduled', 'processing'].includes(String(row.status || ''))) return { skipped: 'inactive_status' };

  const owner = await resolveCurrentOwnerByUid(row.ownerUid);
  if (!owner) {
    await scheduleRef.set({ status: 'failed', failureReason: 'owner_not_authorized', updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    return { failed: 'owner_not_authorized' };
  }
  const audience = normalizeBroadcastAudience(row.audience);
  if (!audience) {
    await scheduleRef.set({ status: 'failed', failureReason: 'invalid_audience', updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    return { failed: 'invalid_audience' };
  }
  await scheduleRef.set({ status: 'processing', processingAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
  let resolved;
  try {
    resolved = freezeBroadcastRecipientBindings(await resolveBroadcastAudience({ db, audience, now: new Date() }));
  } catch (error) {
    if (!['broadcast-device-budget-exceeded', 'broadcast-binding-budget-exceeded'].includes(error?.code)) throw error;
    const failureReason = error.code === 'broadcast-device-budget-exceeded' ? 'device_read_budget_exceeded' : 'recipient_binding_budget_exceeded';
    // Fail visibly without creating a partial broadcast or clobbering a
    // cancellation / replacement that occurred while verifying recipients.
    const marked = await db.runTransaction(async (tx) => {
      const latest = await tx.get(scheduleRef);
      if (!latest.exists) return false;
      const current = latest.data() || {};
      if (Number(current.revision || 0) !== revision || current.status !== 'processing') return false;
      tx.set(scheduleRef, { status: 'failed', failureReason, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      return true;
    });
    return marked ? { failed: failureReason } : { skipped: 'stale_revision_or_status' };
  }
  if (!resolved.recipients.length) {
    await scheduleRef.set({ status: 'failed', failureReason: 'no_eligible_recipients', recipientCount: 0, excludedCount: resolved.excludedCount, excludedReasons: resolved.excludedReasons, context: resolved.context || null, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    return { failed: 'no_eligible_recipients' };
  }
  const title = String(row.title || '').trim();
  const body = String(row.body || '').trim();
  const targetLabel = resolved.targetLabel || String(row.targetLabel || 'Selected audience');
  const broadcastRef = db.collection('broadcasts').doc(scheduleId);
  const employeeIds = resolved.recipients.map((recipient) => normalizeEmployeeIdForSecurity(recipient.employeeId)).filter(Boolean);
  await broadcastRef.set({
    title, body, preview: body.length > 240 ? `${body.slice(0, 237)}...` : body,
    targetScope: null, targetLabel, audience: resolved.audience,
    recipientSnapshotVersion: 3, recipientEmployeeIds: employeeIds,
    verifiedPreviewUsed: false, scheduledBroadcast: true, scheduledAtMs: Number(row.scheduledAtMs || 0),
    sentByUid: owner.callerUid,
    sentByName: String(owner.data.fullName || owner.data.employeeName || owner.data.name || owner.id || '').trim(),
    recipientCount: resolved.recipients.length, excludedCount: resolved.excludedCount, excludedReasons: resolved.excludedReasons,
    context: resolved.context || null, status: 'sending', createdAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });
  const results = await Promise.all(resolved.recipients.map((employee) => createNotificationOnce({
    db, admin,
    eventKey: `broadcast:${scheduleId}:${employee.employeeId}`,
    recipientEmployeeId: employee.employeeId,
    type: 'broadcast', title, body, pushTitle: title, pushBody: body,
    entityType: 'broadcast', entityId: scheduleId, targetRoute: 'Alerts',
    data: { ...employee.binding, status: 'sent', targetScope: '', targetLabel, broadcastAudience: resolved.audience, broadcastId: scheduleId, relatedId: scheduleId, broadcastByUid: owner.callerUid, broadcastByName: String(owner.data.fullName || owner.data.employeeName || owner.data.name || owner.id || '').trim(), delivery: { inApp: true, push: true }, shouldPush: true },
  })));
  const quarantinedRecipientCount = results.filter(result => result.reason === 'recipient_unverified').length;
  await Promise.all([
    broadcastRef.set({ status: 'sent', quarantinedRecipientCount, createdNotificationCount: results.filter((result) => result.created).length, completedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true }),
    scheduleRef.set({ status: 'sent', quarantinedRecipientCount, targetLabel, audience: resolved.audience, context: resolved.context || null, recipientCount: resolved.recipients.length, excludedCount: resolved.excludedCount, excludedReasons: resolved.excludedReasons, sentAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true }),
  ]);
  return { ok: true, recipientCount: resolved.recipients.length, quarantinedRecipientCount };
});



exports.sendBroadcastNotification = onCall({ region: 'us-central1' }, async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const owner = await assertOwner(context, payload);

  const title = String(payload.title || "").trim();
  const body = String(payload.body || "").trim();

  if (!title || !body) {
    throw new functions.https.HttpsError("invalid-argument", "Title and body are required.");
  }

  if (title.length > 120 || body.length > 1000) {
    throw new functions.https.HttpsError("invalid-argument", "Title or body is too long.");
  }

  const requestedBroadcastId = String(payload.broadcastId || '').trim();
  if (requestedBroadcastId && !/^[A-Za-z0-9_-]{12,80}$/.test(requestedBroadcastId)) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid broadcast identifier.');
  }

  const previewToken = String(payload.previewToken || '').trim();
  let recipients = [];
  let audience = null;
  let targetScope = '';
  let targetLabel = '';
  let excludedCount = 0;
  let excludedReasons = {};
  let previewRef = null;
  let previewData = null;
  let broadcastRef = requestedBroadcastId ? db.collection('broadcasts').doc(requestedBroadcastId) : null;

  if (previewToken) {
    const broadcastId = assertBroadcastId(requestedBroadcastId);
    broadcastRef = db.collection('broadcasts').doc(broadcastId);
    previewRef = db.collection('broadcastRecipientPreviews').doc(broadcastId);
    const previewSnap = await previewRef.get();
    if (!previewSnap.exists) {
      // A successful v2 send deletes its temporary preview. If the client lost the
      // response and retries the exact same request, return the already-sent
      // broadcast instead of creating a false failure or resolving a new audience.
      const existingBroadcastSnap = await broadcastRef.get();
      const existingBroadcast = existingBroadcastSnap.exists ? existingBroadcastSnap.data() || {} : null;
      if (existingBroadcast
        && String(existingBroadcast.status || '') === 'sent'
        && existingBroadcast.verifiedPreviewUsed === true
        && Number(existingBroadcast.recipientSnapshotVersion || 0) === 2
        && String(existingBroadcast.sentByUid || '') === owner.callerUid
        && String(existingBroadcast.title || '').trim() === title
        && String(existingBroadcast.body || '').trim() === body) {
        return {
          ok: true,
          replayed: true,
          recipientCount: Math.max(0, Number(existingBroadcast.recipientCount) || 0),
          quarantinedRecipientCount: Math.max(0, Number(existingBroadcast.quarantinedRecipientCount) || 0),
          excludedCount: Math.max(0, Number(existingBroadcast.excludedCount) || 0),
          excludedReasons: existingBroadcast.excludedReasons && typeof existingBroadcast.excludedReasons === 'object'
            ? existingBroadcast.excludedReasons
            : {},
          broadcastId,
          targetScope: existingBroadcast.targetScope || null,
          targetLabel: String(existingBroadcast.targetLabel || 'Selected audience'),
          audience: existingBroadcast.audience && typeof existingBroadcast.audience === 'object' ? existingBroadcast.audience : null,
          recipientSnapshotVersion: 2,
        };
      }
      throw new functions.https.HttpsError('failed-precondition', 'Recipient preview is no longer available. Verify recipients again.');
    }
    previewData = previewSnap.data() || {};
    if (Number(previewData.version || 0) !== 2
      || String(previewData.status || '') !== 'verified'
      || String(previewData.ownerUid || '') !== owner.callerUid
      || String(previewData.previewToken || '') !== previewToken
      || String(previewData.broadcastId || '') !== broadcastId) {
      throw new functions.https.HttpsError('permission-denied', 'Recipient preview could not be verified for this broadcast.');
    }
    if (Number(previewData.expiresAtMs || 0) <= Date.now()) {
      throw new functions.https.HttpsError('failed-precondition', 'Recipient preview expired. Verify recipients again.');
    }
    if (String(previewData.messageHash || '') !== broadcastMessageHash(title, body)) {
      throw new functions.https.HttpsError('failed-precondition', 'Broadcast content changed after recipient verification. Verify recipients again.');
    }

    recipients = readFrozenBroadcastRecipients(previewData);
    if (recipients === null) {
      throw new functions.https.HttpsError('failed-precondition', 'Recipient identity proof is missing or expired. Verify recipients again.');
    }
    if (!recipients.length) {
      throw new functions.https.HttpsError('not-found', 'No eligible recipients were verified for this broadcast.');
    }

    audience = previewData.audience && typeof previewData.audience === 'object' ? previewData.audience : null;
    targetLabel = String(previewData.targetLabel || getBroadcastAudienceLabel(audience || {})).trim() || 'Selected audience';
    excludedCount = Math.max(0, Number(previewData.excludedCount) || 0);
    excludedReasons = previewData.excludedReasons && typeof previewData.excludedReasons === 'object' ? previewData.excludedReasons : {};
  } else {
    // Backward-compatible v1 send contract for installed clients that do not yet use a verified snapshot.
    targetScope = normalizeBroadcastTargetScope(payload.targetScope || "all");
    if (!targetScope) {
      throw new functions.https.HttpsError("invalid-argument", "Invalid broadcast target.");
    }
    const legacyAudience = await loadBroadcastAudience(targetScope);
    recipients = legacyAudience.recipients;
    excludedCount = legacyAudience.excludedCount;
    excludedReasons = legacyAudience.excludedReasons;
    targetLabel = getBroadcastTargetLabel(targetScope);
    if (!recipients.length) {
      throw new functions.https.HttpsError("not-found", `No eligible ${targetLabel.toLowerCase()} found.`);
    }
  }

  if (!broadcastRef) broadcastRef = db.collection("broadcasts").doc();
  const sentAt = admin.firestore.FieldValue.serverTimestamp();
  const preview = body.length > 240 ? `${body.slice(0, 237)}...` : body;
  const snapshotEmployeeIds = recipients.map((recipient) => normalizeEmployeeIdForSecurity(recipient.employeeId)).filter(Boolean);

  await broadcastRef.set({
    title,
    body,
    preview,
    targetScope: targetScope || null,
    targetLabel,
    audience: audience || null,
    recipientSnapshotVersion: previewToken ? 2 : 1,
    recipientEmployeeIds: previewToken ? snapshotEmployeeIds : null,
    verifiedPreviewUsed: !!previewToken,
    sentByUid: owner.callerUid,
    sentByName: String(owner.data.fullName || owner.data.employeeName || owner.data.name || owner.id || "").trim(),
    recipientCount: recipients.length,
    excludedCount,
    excludedReasons,
    createdAt: sentAt,
    status: "sending",
  }, { merge: true });

  const results = await Promise.all(recipients.map((employee) => createNotificationOnce({
    db,
    admin,
    eventKey: `broadcast:${broadcastRef.id}:${employee.employeeId}`,
    recipientEmployeeId: employee.employeeId,
    type: 'broadcast',
    title,
    body,
    pushTitle: title,
    pushBody: body,
    entityType: 'broadcast',
    entityId: broadcastRef.id,
    targetRoute: 'Alerts',
    data: {
      ...(previewToken ? employee.binding : {}),
      status: 'sent',
      targetScope: targetScope || '',
      targetLabel,
      broadcastAudience: audience || null,
      broadcastId: broadcastRef.id,
      relatedId: broadcastRef.id,
      broadcastByUid: owner.callerUid,
      broadcastByName: String(owner.data.fullName || owner.data.employeeName || owner.data.name || owner.id || '').trim(),
      delivery: { inApp: true, push: true },
      shouldPush: true,
    },
  })));

  const quarantinedRecipientCount = results.filter(result => result.reason === 'recipient_unverified').length;
  await broadcastRef.set({
    status: 'sent',
    quarantinedRecipientCount,
    createdNotificationCount: results.filter((result) => result.created).length,
    completedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  if (previewRef) {
    await previewRef.delete().catch((error) => console.log('Broadcast preview cleanup warning:', error?.message || error));
  }

  return {
    ok: true,
    recipientCount: recipients.length,
    quarantinedRecipientCount,
    excludedCount,
    excludedReasons,
    broadcastId: broadcastRef.id,
    targetScope: targetScope || null,
    targetLabel,
    audience: audience || null,
    recipientSnapshotVersion: previewToken ? 2 : 1,
  };
});

async function cleanupScheduleSyncFailureAlertsForUser(userId, limitInput = 200) {
  const limit = Math.min(Math.max(Number(limitInput || 200), 20), 500);
  const notificationsRef = db.collection("notifications");
  const snap = await notificationsRef
    .where("userId", "==", userId)
    .where("type", "==", "schedule_sync")
    .where("read", "==", false)
    .limit(limit)
    .get();

  let cleaned = 0;
  if (!snap.empty) {
    const writer = db.bulkWriter();
    snap.docs.forEach((doc) => {
      const row = doc.data() || {};
      const title = String(row.title || "").toLowerCase();
      const message = String(row.message || row.body || "").toLowerCase();
      const isFailure = title.includes("failed") || message.includes("deadline_exceeded") || message.includes("could not process");
      if (!isFailure) return;
      writer.set(doc.ref, {
        read: true,
        isRead: true,
        hiddenFromAlerts: true,
        archivedAt: admin.firestore.FieldValue.serverTimestamp(),
        cleanedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      cleaned++;
    });
    await writer.close();
  }

  const unreadSnap = await notificationsRef
    .where("userId", "==", userId)
    .where("read", "==", false)
    .get();

  await db.collection("notificationSummaries").doc(userId).set({
    unreadCount: unreadSnap.size,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  return { ok: true, cleaned, unreadCount: unreadSnap.size };
}

exports.clearScheduleSyncFailureAlerts = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const owner = await assertOwner(context, payload);
  const userId = String(owner.data.employeeId || owner.id || "").trim();
  if (!userId) {
    throw new functions.https.HttpsError("failed-precondition", "Owner employeeId is missing.");
  }
  return cleanupScheduleSyncFailureAlertsForUser(userId, payload.limit);
});

exports.clearScheduleSyncFailureAlertsHttp = onRequest(async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "POST required" });
    return;
  }
  try {
    const { data: settings } = await getOneDriveSyncSettings();
    const expectedSecret = String(settings.webhookSecret || "").trim();
    const suppliedSecret = getSyncSecretFromRequest(req);
    if (!expectedSecret || suppliedSecret !== expectedSecret) {
      res.status(403).json({ ok: false, error: "Invalid secret" });
      return;
    }
    const ownerId = String(settings.updatedBy || settings.lastRequestedBy || "").trim();
    if (!ownerId) {
      res.status(400).json({ ok: false, error: "Owner id not found in sync settings." });
      return;
    }
    const result = await cleanupScheduleSyncFailureAlertsForUser(ownerId, Number(req.body?.limit || 300));
    res.json(result);
  } catch (error) {
    console.log("clearScheduleSyncFailureAlertsHttp error:", error);
    res.status(500).json({ ok: false, error: String(error?.message || error) });
  }
});

async function sendExpoPushBatch(messages) {
  const response = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Accept-Encoding": "gzip, deflate",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(messages),
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* Malformed push response retains the null fallback; delivery status is still returned. */ }
  const tickets = Array.isArray(json?.data) ? json.data : json?.data ? [json.data] : [];
  return { ok: response.ok, status: response.status, tickets, error: String(json?.errors?.[0]?.message || '').slice(0, 200) };
}

async function fetchExpoPushReceipts(ticketIds) {
  const response = await fetch('https://exp.host/--/api/v2/push/getReceipts', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Accept-Encoding': 'gzip, deflate',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ids: ticketIds }),
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* Malformed push response retains the null fallback; delivery status is still returned. */ }
  return { ok: response.ok, status: response.status, receipts: json?.data || {}, error: String(json?.errors?.[0]?.message || '').slice(0, 200) };
}

function pushTokenHash(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

async function disableInvalidDeliveryTarget(target, employee, reason) {
  if (target.deviceId && target.deviceId !== 'legacy') {
    await db.collection('notificationDevices').doc(target.deviceId).set({
      enabled: false,
      registrationStatus: 'disabled',
      disabledAt: admin.firestore.FieldValue.serverTimestamp(),
      disabledReason: reason,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    return;
  }
  if (!employee?.ref) return;
  const expectedHash = pushTokenHash(target.token);
  await db.runTransaction(async (tx) => {
    const latest = await tx.get(employee.ref);
    if (!latest.exists) return;
    const row = latest.data() || {};
    const currentToken = String(row.pushToken || row.expoPushToken || '').trim();
    if (!currentToken || pushTokenHash(currentToken) !== expectedHash) return;
    tx.set(employee.ref, {
      pushToken: admin.firestore.FieldValue.delete(),
      expoPushToken: admin.firestore.FieldValue.delete(),
      pushTokenDisabledAt: admin.firestore.FieldValue.serverTimestamp(),
      pushTokenDisabledReason: reason,
    }, { merge: true });
  });
}

async function queueExpoReceipt(ticketId, notificationId, target, notification, r3Target = null) {
  if (!ticketId) return;
  const receiptRef = db.collection('pushDeliveryReceipts').doc(ticketId);
  const receiptData = {
    ticketId,
    notificationId,
    deviceId: r3Target ? r3Target.deviceId : target.deviceId,
    recipientEmployeeId: String(
      notification?.recipientEmployeeId || pickNotificationUserId(notification),
    ),
    recipientAuthUid: String(notification?.recipientAuthUid || ""),
    recipientEmployeeDocumentId: String(
      notification?.recipientEmployeeDocumentId || "",
    ),
    recipientEmployeeIdExact: String(notification?.recipientEmployeeIdExact || ""),
    recipientIdentitySchemaVersion: Number(
      notification?.recipientIdentitySchemaVersion || 1,
    ),
    tokenHash: r3Target ? r3Target.tokenHash : pushTokenHash(target.token),
    legacy: r3Target ? r3Target.legacy === true : target.legacy === true,
    status: 'pending',
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    nextCheckAt: admin.firestore.Timestamp.fromMillis(Date.now() + 15 * 60 * 1000),
    attemptCount: 0,
    lastErrorCode: null,
  };
  if (!r3Target) return receiptRef.set(receiptData, {merge:true});
  // R3 receipt replay must not reset an already completed Expo receipt.
  try { await receiptRef.create(receiptData); }
  catch (error) {
    if (!['6','already-exists','ALREADY_EXISTS'].includes(String(error?.code))) throw error;
    const prior = await receiptRef.get();
    if (!prior.exists || prior.data()?.notificationId !== notificationId
      || prior.data()?.recipientAuthUid !== String(notification?.recipientAuthUid || '')) {
      throw new Error('r3_receipt_id_collision');
    }
  }
}

async function countUnreadNotificationOnCreate(snap, notification, userId, title, body, employee) {
  const cleanUserId = String(userId || "").trim();
  if (!cleanUserId) return false;
  if (isSystemSyncNotification(notification)) return false;
  if (notification.isRead === true || notification.read === true) return false;

  const summaryRef = db.collection("notificationSummaries").doc(cleanUserId);
  await db.runTransaction(async (tx) => {
    const latest = await tx.get(snap.ref);
    if (!latest.exists) { const e = new Error('notification-identity-conflict'); e.code = 'notification-identity-conflict'; throw e; }
    const row = latest.data() || {};
    // Revalidate within this same transaction before normalizing aliases or
    // copying message content into a summary. A preflight match can race both
    // a message update and a protected employee UID reassignment.
    const recipient = employee?.ref ? await tx.get(employee.ref) : null;
    if (!recipient?.exists || !notificationPushBindingMatches(row, {
      id: recipient.id, ref: recipient.ref, data: recipient.data(),
    })) { const e = new Error('notification-identity-conflict'); e.code = 'notification-identity-conflict'; throw e; }
const uid = typeof row.recipientAuthUid === 'string' ? row.recipientAuthUid.trim() : '';
    if (!uid || uid.includes('/') || uid !== String(recipient.data().authUid || '').trim()) {
      const e = new Error('notification-identity-conflict'); e.code = 'notification-identity-conflict'; throw e;
    }
    const principalSnap = await tx.get(db.collection('employeeAccessPrincipals').doc(uid));
    const principal = principalSnap.exists ? principalSnap.data() : null;
    if (!require('./employeeDirectoryRead').principalHasCurrentAccess(principal,uid,Date.now())
      || String(principal.employeeDocumentId || '').trim() !== recipient.id) {
      const e = new Error('notification-identity-conflict'); e.code = 'notification-identity-conflict'; throw e;
    }
    if (row.summaryCounted === true) return;
    if (row.isRead === true || row.read === true) return;
    if (isSystemSyncNotification(row)) return;

    tx.set(summaryRef, {
      unreadCount: admin.firestore.FieldValue.increment(1),
      lastNotificationTitle: title,
      lastNotificationMessage: body,
      lastNotificationType: String(row.type || notification.type || "alert"),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    tx.set(snap.ref, {
      userId: cleanUserId,
      employeeId: String(row.employeeId || notification.employeeId || cleanUserId),
      recipientEmployeeId: String(row.recipientEmployeeId || notification.recipientEmployeeId || cleanUserId),
      body,
      targetType: String(row.targetType || row.type || notification.targetType || notification.type || "alert"),
      targetId: String(row.targetId || row.requestId || row.bookingId || row.swapId || ""),
      read: false,
      isRead: false,
      summaryCounted: true,
      summaryCountedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
  });

  return true;
}

function eventTypeLabel(eventType) {
  const labels = {
    sick_leave: "Sick Leave",
    emergency_leave: "Emergency Leave",
    annual_leave: "Annual Leave",
    death_leave: "Death Leave",
    accompany_leave: "Accompany Leave",
    absence: "Absence",
    code_change: "Code Change",
    early_leave: "Early Leave",
    late_coming: "Late Coming",
    overtime: "Overtime",
    time_owing: "Time Owing",
  };
  return labels[String(eventType || "").trim().toLowerCase()] || String(eventType || "Event").trim().replace(/_/g, " ");
}

const EVENT_LEAVE_TYPES = new Set(["sick_leave", "emergency_leave", "annual_leave", "death_leave", "accompany_leave"]);
const EVENT_FOLLOW_UP_TYPES = new Set(["sick_leave", "emergency_leave", "annual_leave", "death_leave", "accompany_leave", "absence", "code_change", "time_owing"]);
const EVENT_LINE_MANAGER_CLOSURE_TYPES = new Set(["early_leave", "late_coming"]);
const EVENT_SUPPORT_TYPES = new Set(["overtime", "time_owing"]);

function normalizeEventType(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeEventStatus(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeDateString(value) {
  const raw = String(value || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  if (value && typeof value.toDate === "function") {
    return toRiyadhIsoDate(value.toDate());
  }
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? "" : toRiyadhIsoDate(date);
}

function toRiyadhParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const get = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { year: get("year"), month: get("month"), day: get("day") };
}

function toRiyadhIsoDate(date = new Date()) {
  const { year, month, day } = toRiyadhParts(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addDaysIsoDate(isoDate, days) {
  const [year, month, day] = String(isoDate || "").split("-").map(Number);
  if (!year || !month || !day) return "";
  const utc = Date.UTC(year, month - 1, day + Number(days || 0), 9, 0, 0);
  return toRiyadhIsoDate(new Date(utc));
}

function eventAffectedDates(event) {
  const dates = Array.isArray(event.affectedDates)
    ? event.affectedDates.map(normalizeDateString).filter(Boolean)
    : [];
  const startDate = normalizeDateString(event.startDate || event.date);
  const endDate = normalizeDateString(event.endDate || event.startDate || event.date);
  if (!dates.length && startDate) {
    let current = startDate;
    const safeEnd = endDate || startDate;
    for (let guard = 0; current && current <= safeEnd && guard < 45; guard++) {
      dates.push(current);
      current = addDaysIsoDate(current, 1);
    }
  }
  return Array.from(new Set(dates));
}

function isEventTodayOrTomorrow(event) {
  const today = toRiyadhIsoDate();
  const tomorrow = addDaysIsoDate(today, 1);
  const dates = eventAffectedDates(event);
  return dates.includes(today) || dates.includes(tomorrow);
}

function eventRecipientId(value) {
  return normalizeEmployeeIdForSecurity(value);
}

function actorIdFromEvent(event, reason) {
  if (reason === "created") return eventRecipientId(event.createdBy || event.createdByEmployeeId || event.createdById);
  if (reason === "cancelled") return eventRecipientId(event.cancelledBy || event.updatedBy || event.createdBy || event.cancelledByEmployeeId);
  return eventRecipientId(event.updatedBy || event.createdBy || event.updatedByEmployeeId);
}

function shouldPushEventNotification({ event, recipientId, reason }) {
  const eventType = normalizeEventType(event.eventType);
  const recipient = eventRecipientId(recipientId);
  const actor = actorIdFromEvent(event, reason);
  if (!recipient || actor === recipient) return false;

  if (reason === "follow_up") return EVENT_FOLLOW_UP_TYPES.has(eventType);
  if (reason === "line_manager_closure") return EVENT_LINE_MANAGER_CLOSURE_TYPES.has(eventType);
  if (reason !== "created") return false;
  if (!isEventTodayOrTomorrow(event)) return false;

  return EVENT_LEAVE_TYPES.has(eventType) || EVENT_SUPPORT_TYPES.has(eventType) || eventType === "absence";
}

function eventNotificationDocId(eventId, recipientId, reason) {
  const dedupeKey = `event:${eventId}:${eventRecipientId(recipientId)}:${reason}`;
  return `event_${crypto.createHash("sha1").update(dedupeKey).digest("hex").slice(0, 32)}`;
}

async function createEventNotification({ eventId, event, recipientId, title, message, reason, priority = "normal", push = false, extra = {}, transaction = null }) {
  const cleanRecipientId = eventRecipientId(recipientId);
  if (!eventId || !cleanRecipientId) return "";

  const dedupeKey = `event:${eventId}:${cleanRecipientId}:${reason}`;
  const notificationRef = db.collection("notifications").doc(eventNotificationDocId(eventId, cleanRecipientId, reason));
  const contractFields = buildCanonicalNotificationFields({
    type: "event",
    recipientEmployeeId: cleanRecipientId,
    entityType: "event",
    entityId: eventId,
    targetRoute: "Events",
    data: { eventId, relatedId: eventId, shouldPush: push === true },
  });
  const writeNotification = async (tx) => {
    const existing = await tx.get(notificationRef);
    if (existing.exists) return false;
    let binding;
    try {
      binding = await resolveNotificationRecipientAuthority({ db, tx,
        recipientEmployeeId: cleanRecipientId, data: extra });
    } catch (error) {
      if (error?.code !== 'notification-recipient-unverified') throw error;
      console.warn('R3_EVENT_NOTIFICATION_QUARANTINED', error.reasonCode || 'unknown');
      return false;
    }
    tx.set(notificationRef, {
      userId: cleanRecipientId,
      employeeId: cleanRecipientId,
      recipientEmployeeId: cleanRecipientId,
      subtype: normalizeEventType(event.eventType),
      category: "event",
      eventId,
      ...extra,
      ...contractFields,
      ...binding,
      requestId: "",
      bookingId: "",
      swapId: "",
      title,
      message,
      body: message,
      status: normalizeEventStatus(event.status || ""),
      read: false,
      isRead: false,
      delivery: { inApp: true, push: push === true },
      shouldPush: push === true,
      priority,
      reason,
      dedupeKey,
      eventDate: normalizeDateString(event.startDate || event.date),
      eventShift: String(event.shift || "").trim().toLowerCase(),
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return true;
  };
  const created = transaction ? await writeNotification(transaction) : await db.runTransaction(writeNotification);

  return created ? notificationRef.id : "";
}

async function getEmployeeByEmployeeIdLoose(employeeId) {
  const clean = eventRecipientId(employeeId);
  if (!clean) return null;
  const direct = await db.collection("employees").doc(clean).get();
  if (direct.exists) return { id: direct.id, data: direct.data() || {} };
  const byEmployeeId = await db.collection("employees").where("employeeId", "==", clean).limit(1).get();
  if (!byEmployeeId.empty) {
    const doc = byEmployeeId.docs[0];
    return { id: doc.id, data: doc.data() || {} };
  }
  return null;
}

function normalizeTrainerAssignmentText(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

async function findOrienteeNotificationRecipient(assignment = {}) {
  const directId = eventRecipientId(
    assignment.orienteeEmployeeIdNormalized
    || assignment.orienteeEmployeeId
    || assignment.employeeIdNormalized
    || assignment.employeeId
  );
  if (directId) return directId;

  const orienteeName = normalizeTrainerAssignmentText(assignment.orienteeName).toLowerCase();
  if (orienteeName) {
    const byName = await db.collection("employees").where("name", "==", assignment.orienteeName).limit(1).get();
    if (!byName.empty) return eventRecipientId(byName.docs[0].id || byName.docs[0].data()?.employeeId);

    const byFullName = await db.collection("employees").where("fullName", "==", assignment.orienteeName).limit(1).get();
    if (!byFullName.empty) return eventRecipientId(byFullName.docs[0].id || byFullName.docs[0].data()?.employeeId);
  }

  return "";
}

exports.notifyOrienteeTrainerAssignmentChanged = functionsV1.firestore
  .document("orienteeManualAssignments/{assignmentId}")
  .onWrite(async (change, context) => {
    const after = change.after.exists ? (change.after.data() || {}) : null;
    if (!after || String(after.status || "active").toLowerCase() === "inactive") return null;

    const before = change.before.exists ? (change.before.data() || {}) : {};
    const priorityIds = after.educatorPriorityVersion === 1
      ? require('./eventTraineeCoverage').educatorSupersededCoverageEventIds(after) : null;
    const priority = !!priorityIds?.size;
    if (priority) {
      // Retried/out-of-order trigger deliveries must not announce an obsolete choice.
      const current = await db.collection("orienteeManualAssignments").doc(context.params.assignmentId).get();
      if (!current.exists || current.data()?.status !== 'active'
        || current.data()?.revision !== after.revision
        || current.data()?.lastClientRequestId !== after.lastClientRequestId) return null;
    }
    const beforeTrainerKey = normalizeTrainerAssignmentText(priority ? after.educatorPreviousTrainerEmployeeId
      : before.trainerEmployeeIdNormalized || before.trainerEmployeeId || before.trainerName).toLowerCase();
    const afterTrainerKey = normalizeTrainerAssignmentText(after.trainerEmployeeIdNormalized || after.trainerEmployeeId || after.trainerName).toLowerCase();
    if (!afterTrainerKey || beforeTrainerKey === afterTrainerKey) return null;
    const orienteeCode = normalizeTrainerAssignmentText(after.orienteeCode || after.shiftCode).toUpperCase();
    if (!orienteeCode.startsWith('O') && !(priority && /^9O[LRSH]/.test(orienteeCode))) return null;

    const recipientId = await findOrienteeNotificationRecipient(after);
    if (!recipientId) {
      console.log("Orientee preceptor notification skipped: no recipient", context.params.assignmentId);
      return null;
    }

    const recipient = await getEmployeeForPush(recipientId);
    if (!recipient || !isEligibleNotificationRecipient(recipient.data || {}, new Date())) return null;
    const newTrainerDisplayName = normalizeTrainerAssignmentText(after.trainerName || after.trainerEmployeeIdNormalized || after.trainerEmployeeId);
    if (!newTrainerDisplayName) return null;
    const message = `Your assigned preceptor has been changed to ${newTrainerDisplayName}.`;
    await createNotificationOnce({
      db,
      admin,
      eventKey: `trainer_updated:${recipientId}:${context.params.assignmentId}:${priority ? `${after.revision}:` : ''}${afterTrainerKey}`,
      recipientEmployeeId: recipientId,
      type: 'trainer_updated',
      title: 'Preceptor Updated',
      body: message,
      pushTitle: 'Preceptor Updated',
      pushBody: message,
      entityType: 'orientee_manual_assignment',
      entityId: context.params.assignmentId,
      targetRoute: 'Alerts',
      data: {
        traineeEmployeeId: recipientId,
        newTrainerEmployeeId: normalizeTrainerAssignmentText(after.trainerEmployeeIdNormalized || after.trainerEmployeeId),
        assignmentId: context.params.assignmentId,
        relatedId: context.params.assignmentId,
        category: 'orientee',
        delivery: { inApp: true, push: true },
        shouldPush: true,
        priority: 'normal',
        eventDate: normalizeDateString(after.date),
        orienteeCode,
        trainerName: newTrainerDisplayName,
      },
    });
    if (priority) {
      // Match the established Event coverage recipient pattern. Existing ordinary
      // manual assignments keep their historical trainee-only notification path.
      const date = normalizeDateString(after.date);
      const trainerIds = [
        { id: eventRecipientId(after.educatorPreviousTrainerEmployeeId), action: 'released' },
        { id: eventRecipientId(after.trainerEmployeeIdNormalized || after.trainerEmployeeId), action: 'assigned' },
      ];
      for (const target of trainerIds) {
        if (!target.id || target.id === recipientId) continue;
        const targetRecipient = await getEmployeeForPush(target.id);
        if (!targetRecipient || !isEligibleNotificationRecipient(targetRecipient.data || {}, new Date())) continue;
        const title = target.action === 'assigned' ? 'New Preceptor Assignment' : 'Preceptor Assignment Updated';
        const body = target.action === 'assigned'
          ? `You have a new orientee assignment for ${date}. Check your current assignments.`
          : `An orientee assignment for ${date} has changed. Check your current assignments.`;
        await createNotificationOnce({
          db, admin,
          eventKey: `trainer_updated:${target.id}:${context.params.assignmentId}:${after.revision}:${target.action}`,
          recipientEmployeeId: target.id, type: 'trainer_updated', title, body,
          pushTitle: title, pushBody: body,
          entityType: 'orientee_manual_assignment', entityId: context.params.assignmentId, targetRoute: 'Alerts',
          data: { assignmentId: context.params.assignmentId, relatedId: context.params.assignmentId,
            category: 'orientee', eventDate: date, delivery: { inApp: true, push: true }, shouldPush: true, priority: 'normal' },
        });
      }
    }
    return null;
  });

async function getLineManagerIdForEvent(event) {
  const direct = eventRecipientId(event.lineManagerId || event.lineManagerEmployeeId);
  if (direct) return direct;
  const employeeId = eventRecipientId(event.employeeId || event.employeeIdNormalized);
  const employee = await getEmployeeByEmployeeIdLoose(employeeId);
  return eventRecipientId(employee?.data?.lineManagerId || employee?.data?.lineManagerEmployeeId || "");
}

function eventTitleForReason(event, reason) {
  const label = String(event.eventTypeLabel || eventTypeLabel(event.eventType)).trim();
  if (reason === "created") return `${label} added`;
  if (reason === "cancelled") return `${label} cancelled`;
  if (reason === "updated") return `${label} updated`;
  if (reason === "follow_up") return `${label} follow-up due`;
  if (reason === "line_manager_closure") return `${label} ready to close`;
  if (reason === "orientee_unmatched") return "Orientee needs matching";
  return label;
}

function eventMessageForReason(event, reason) {
  const label = String(event.eventTypeLabel || eventTypeLabel(event.eventType)).trim();
  const name = String(event.employeeName || "Employee").trim();
  const startDate = normalizeDateString(event.startDate || event.date);
  const shift = String(event.shift || "").trim();
  const datePart = startDate ? ` on ${startDate}` : "";
  const shiftPart = shift ? ` (${shift})` : "";

  if (reason === "created") return `${label} was added for ${name}${datePart}${shiftPart}.`;
  if (reason === "cancelled") return `${label} for ${name}${datePart}${shiftPart} was cancelled.`;
  if (reason === "updated") return `${label} for ${name}${datePart}${shiftPart} was updated.`;
  if (reason === "follow_up") return `${label} for ${name}${datePart}${shiftPart} needs follow-up.`;
  if (reason === "line_manager_closure") return `${label} for ${name}${datePart}${shiftPart} is ready for Line Manager closure.`;
  if (reason === "orientee_unmatched") return `One or more orientees need preceptor review${datePart}${shiftPart}.`;
  return `${label} update for ${name}${datePart}${shiftPart}.`;
}



async function resolveEventRecipients(event, reason) {
  const recipients = new Map();
  const employeeId = eventRecipientId(event.employeeId || event.employeeIdNormalized);

  const addRecipient = (id) => {
    const clean = eventRecipientId(id);
    if (clean) recipients.set(clean, clean);
  };

  if (reason === "follow_up" || reason === "line_manager_closure") {
    addRecipient(await getLineManagerIdForEvent(event));
    return Array.from(recipients.values());
  }
  if (reason !== "created") return [];
  const recipientKind = classifyEventNotificationRecipient(event.eventType);
  if (recipientKind === "line_manager") {
    addRecipient(await getLineManagerIdForEvent(event));
  } else if (recipientKind === "employee") {
    addRecipient(employeeId);
  } else {
    return [];
  }

  return Array.from(recipients.values());
}











async function sendEventNotifications(eventId, event, reason, options = {}) {
  const recipients = await resolveEventRecipients(event, reason);
  if (!recipients.length) return [];
  const created = [];
  const title = options.title || eventTitleForReason(event, reason);
  const message = options.message || eventMessageForReason(event, reason);

  for (const recipientId of recipients) {
    const push = shouldPushEventNotification({ event, recipientId, reason });
    const notificationId = await createEventNotification({
      eventId,
      event,
      recipientId,
      title,
      message,
      reason,
      priority: options.priority || (push ? "high" : "normal"),
      push,
      extra: options.extra || {},
    });
    if (notificationId) created.push(notificationId);
  }
  return created;
}

// Reconciliation is awaited before normal Event notifications. Retry a failed
// delivery rather than silently losing a committed Acting source change.
// Both recipient transfer and notification creation use deterministic IDs.

async function notifyEventTraineeCoverageChanges(eventId, before, after) {
  const previous = coverageRowsFingerprint(before, ACTIVE_EVENT_STATUSES);
  const next = coverageRowsFingerprint(after, ACTIVE_EVENT_STATUSES);
  if (previous === next) return;
  // Retried/out-of-order Firestore deliveries must not message obsolete assignees.
  const currentSnapshot = await db.collection("shiftEvents").doc(eventId).get();
  if (!currentSnapshot.exists || coverageRowsFingerprint(currentSnapshot.data() || {}, ACTIVE_EVENT_STATUSES) !== next) return;
  const plans = buildEventTraineeCoverageNotificationPlan({ eventId, before, after, activeStatuses: ACTIVE_EVENT_STATUSES });
  const coverageByDocument = new Map();
  for (const plan of plans) {
    // No new query or listener: reuse the committed coverage point read and
    // consult the exact override assignment only when the server stored a pointer.
    if (plan.coverageDocumentId) {
      if (!coverageByDocument.has(plan.coverageDocumentId)) {
        const coverageSnap = await db.collection("traineeEventTrainerCoverage").doc(plan.coverageDocumentId).get();
        const state = coverageSnap.exists ? coverageSnap.data() || {} : {};
        let suppressed = false;
        const assignmentId = state.educatorPriorityAssignmentId;
        if (typeof assignmentId === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(assignmentId)) {
          const assignmentSnap = await db.collection("orienteeManualAssignments").doc(assignmentId).get();
          const assignment = assignmentSnap.exists ? assignmentSnap.data() || {} : {};
          suppressed = assignment.status === 'active' && assignment.date === state.date
            && assignment.orienteeKey === state.orienteeKey
            && canonicalEmployeeId(assignment.orienteeEmployeeIdNormalized || assignment.orienteeEmployeeId) === canonicalEmployeeId(state.traineeEmployeeId)
            && require('./eventTraineeCoverage').educatorSupersededCoverageEventIds(assignment)?.has(eventId) === true
            && !(Array.isArray(state.layers) && state.layers.some((layer) => layer?.sourceEventId === eventId
              && Number.isSafeInteger(layer.educatorAssignmentRevision) && layer.educatorAssignmentRevision === assignment.revision));
        }
        coverageByDocument.set(plan.coverageDocumentId, { state, suppressed });
      }
      const { state, suppressed } = coverageByDocument.get(plan.coverageDocumentId);
      if (suppressed) continue;
      // Ensure active coverage was actually persisted by the authoritative Event transaction.
      if (plan.action === "assigned" && !(Array.isArray(state.layers) && state.layers.some((layer) =>
        String(layer.sourceEventId || "") === eventId
        && String(layer.replacementTrainerEmployeeId || "") === plan.replacementTrainerEmployeeId))) {
        throw new Error("event_trainee_coverage_commit_not_visible");
      }
    }
    const result = await createNotificationOnce({
      db, admin,
      eventKey: plan.eventKey,
      recipientEmployeeId: plan.recipientEmployeeId,
      type: "trainer_updated",
      title: plan.title,
      body: plan.body,
      pushTitle: plan.title,
      pushBody: plan.body,
      entityType: "event",
      entityId: eventId,
      targetRoute: "Alerts",
      data: {
        eventId,
        relatedId: eventId,
        eventDate: plan.date,
        category: "orientee",
        coverageAction: plan.action,
        delivery: { inApp: true, push: true },
        shouldPush: true,
      },
    });
    if (result?.reason === "recipient_unverified") {
      console.warn("EVENT_TRAINEE_COVERAGE_NOTIFICATION_QUARANTINED", plan.action);
    }
  }
}

exports.syncEventNotificationsOnWrite = functionsV1
  .runWith({failurePolicy: true})
  .firestore.document("shiftEvents/{eventId}")
  .onWrite(async (change, context) => {
    const eventId = context.params.eventId;
    if (MANPOWER_OPERATIONAL_RELEASE_ENABLED) {
      await require('./manpowerRecipientHandoff').reconcileRecipients({db,admin,enabled:true});
    }
    if (!change.after.exists) return null;

    const before = change.before.exists ? (change.before.data() || {}) : null;
    const after = change.after.data() || {};
    if (!before) {
      const eventType = normalizeEventType(after.eventType);
      if (eventType && (EVENT_LEAVE_TYPES.has(eventType) || eventType === "absence" || EVENT_SUPPORT_TYPES.has(eventType))) {
        await sendEventNotifications(eventId, after, "created");
      }
    }
    await notifyEventTraineeCoverageChanges(eventId, before, after);
    return null;
  });

async function processEventLifecycleNotificationIntent(intentRef) {
  return db.runTransaction(async (tx) => {
    const intentSnapshot = await tx.get(intentRef);
    if (!intentSnapshot.exists) return "already_processed";
    const intent = intentSnapshot.data() || {};
    const followUp = intent.kind === "follow_up_due";
    const closure = intent.kind === "line_manager_closure_due";
    const validId = typeof intent.eventId === "string" && intent.eventId.length > 0 && !intent.eventId.includes('/') && intent.eventId !== '.' && intent.eventId !== '..' && Buffer.byteLength(intent.eventId, 'utf8') <= 1500;
    const valid = intent.schema === 1 && validId && Number.isSafeInteger(intent.revision) && intent.revision >= 2 && (followUp || closure)
      && typeof intent.eventCreateTime?.isEqual === "function" && typeof intent.automatedAt === "string"
      && intentRef.id === crypto.createHash('sha256').update(JSON.stringify([intent.eventId, intent.revision, intent.kind])).digest('hex');
    if (!valid) {
      tx.delete(intentRef);
      return "invalid_intent";
    }
    const current = await tx.get(db.collection('shiftEvents').doc(intent.eventId));
    const sealed = await tx.get(db.collection('shiftEventAdministrativeClosures').doc(intent.eventId));
    const event = current.data() || {};
    const expectedStatus = followUp ? "schedule_updated_pending_line_manager_followup" : "schedule_updated_pending_line_manager_closure";
    // Never replay a stale notification after the underlying Event has changed.
    // Re-resolve the recipient and binding from the current authority in this transaction.
    if (!current.exists || sealed.exists || !current.createTime.isEqual(intent.eventCreateTime) || event.operationalRevision !== intent.revision || event.status !== expectedStatus || event.lastAutomatedAction !== intent.kind || event.lastAutomatedAt !== intent.automatedAt) {
      tx.delete(intentRef);
      return "stale_intent";
    }
    let recipientId = eventRecipientId(event.lineManagerId || event.lineManagerEmployeeId);
    if (!recipientId) {
      // Preserve the established direct-document / employeeId fallback order.
      const employeeId = eventRecipientId(event.employeeId || event.employeeIdNormalized);
      if (employeeId) {
        const direct = await tx.get(db.collection('employees').doc(employeeId));
        const employee = direct.exists ? direct.data() : (await tx.get(db.collection('employees').where('employeeId', '==', employeeId).limit(1))).docs[0]?.data();
        recipientId = eventRecipientId(employee?.lineManagerId || employee?.lineManagerEmployeeId || '');
      }
    }
    if (!recipientId) {
      tx.delete(intentRef);
      return "no_recipient";
    }
    const reason = followUp ? "follow_up" : "line_manager_closure";
    const notificationId = await createEventNotification({
      eventId: intent.eventId, event, recipientId, reason,
      title: eventTitleForReason(event, reason), message: eventMessageForReason(event, reason),
      priority: "normal", push: shouldPushEventNotification({event, recipientId, reason}),
      extra: {lifecycleAction: intent.kind}, transaction: tx,
    });
    // The same transaction creates the deterministic notification (or applies
    // existing dedupe / fail-closed recipient policy) and consumes the intent.
    tx.delete(intentRef);
    return notificationId ? "created" : "deduped_or_quarantined";
  });
}

async function drainEventLifecycleNotifications() {
  const outbox = db.collection('shiftEventLifecycleNotificationOutbox');
  const ready = await outbox.where('nextAttemptAt', '<=', admin.firestore.Timestamp.now()).orderBy('nextAttemptAt', 'asc').limit(200).get();
  const counts = {};
  for (const item of ready.docs) {
    let outcome;
    try {
      outcome = await processEventLifecycleNotificationIntent(item.ref);
    } catch (error) {
      // A transient failure cannot consume the intent. Move it to the back of
      // the ready queue; compare-and-set avoids overwriting another worker.
      outcome = "retry_pending";
      try {
        await db.runTransaction(async (tx) => {
          const latest = await tx.get(item.ref);
          if (latest.exists && latest.updateTime.isEqual(item.updateTime)) {
            tx.update(item.ref, {nextAttemptAt: admin.firestore.Timestamp.fromMillis(Date.now() + 5 * 60 * 1000)});
          }
        });
      } catch (postponeError) {
        console.error('Event lifecycle notification retry deferral failed.', {code: String(postponeError?.code || 'unknown')});
      }
      console.error('Event lifecycle notification retained for retry.', {code: String(error?.code || 'unknown')});
    }
    counts[outcome] = (counts[outcome] || 0) + 1;
  }
  return counts;
}

exports.dailyEventFollowUpReminders = functionsV1.pubsub
  .schedule("10 7,10,19 * * *")
  .timeZone("Asia/Riyadh")
  .onRun(async () => {
    let transitions = [];
    let delivery = {};
    try {
      transitions = await processDueEventLifecycle({ admin, db, now: new Date(), limit: 200 });
    } finally {
      delivery = await drainEventLifecycleNotifications();
    }
    console.log("Event lifecycle automation complete.", {
      processed: transitions.length,
      followUps: transitions.filter((item) => item.kind === "follow_up_due").length,
      lineManagerClosures: transitions.filter((item) => item.kind === "line_manager_closure_due").length,
      codeChangesClosed: transitions.filter((item) => item.kind === "code_change_closed").length,
      delivery,
    });
    return null;
  });

function coverageArray(data, keys) {
  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  return [];
}

function coverageMemberCode(member) {
  return String(member?.shiftCode || member?.code || member?.scheduleAssignment || member?.assignment || "").trim().toUpperCase();
}

function coverageMemberEmployeeId(member) {
  return eventRecipientId(member?.employeeIdNormalized || member?.employeeId || member?.id || "");
}

function collectEducation9DStaff(coverageDocs) {
  const recipients = new Map();
  coverageDocs.forEach((coverage) => {
    const lists = [
      ...coverageArray(coverage, ["onDutyStaffDay", "dayStaff", "staffDay", "staff"]),
      ...coverageArray(coverage, ["onDutyStaffNight", "nightStaff", "staffNight"]),
      ...coverageArray(coverage, ["coverageStaff", "educationStaff"]),
    ];
    lists.forEach((member) => {
      const code = coverageMemberCode(member);
      const employeeId = coverageMemberEmployeeId(member);
      if (isEducation9DCode(code) && employeeId) {
        recipients.set(employeeId, {
          employeeId,
          employeeName: String(member?.employeeName || member?.name || "").trim(),
          code,
        });
      }
    });
  });
  return Array.from(recipients.values());
}

async function loadTodayCoverageDocs(date) {
  const ids = ["cc", "gc", "ambulatory", "admin"].map((type) => `${date}_${type}`);
  const docs = await Promise.all(ids.map((id) => db.collection("rosterDailyCoverage").doc(id).get()));
  return docs.filter((docSnap) => docSnap.exists).map((docSnap) => docSnap.data() || {});
}

async function loadOrienteeManualAssignmentsForDate(date) {
  const snapshot = await db.collection("orienteeManualAssignments").where("date", "==", date).limit(200).get();
  return snapshot.docs
    .map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) }))
    .filter((item) => String(item.status || "active").trim().toLowerCase() !== "inactive");
}

function educationReminderMessage(unassignedCount, unmatchedCount) {
  if (unassignedCount && unmatchedCount) {
    return `Education reminder: ${unassignedCount} unassigned and ${unmatchedCount} unmatched orientee${unassignedCount + unmatchedCount === 1 ? "" : "s"} need review today.`;
  }
  const count = unassignedCount || unmatchedCount;
  const label = unassignedCount ? "unassigned" : "unmatched";
  return `Education reminder: ${count} ${label} orientee${count === 1 ? "" : "s"} need review today.`;
}

async function createOrienteeEducationNotification({ recipientId, date, unmatchedCount, unassignedCount }) {
  const cleanRecipientId = eventRecipientId(recipientId);
  if (!cleanRecipientId) return { id: "", created: false };
  const dedupeKey = educationReminderDedupeKey(date, cleanRecipientId);
  const legacyDedupeKey = `orientee_education_matching:${date}:${cleanRecipientId}`;
  const notificationRef = db.collection("notifications").doc(`education_orientee_matching_${crypto.createHash("sha1").update(dedupeKey).digest("hex").slice(0, 32)}`);
  const legacyNotificationRef = db.collection("notifications").doc(`orientee_education_matching_${crypto.createHash("sha1").update(legacyDedupeKey).digest("hex").slice(0, 32)}`);
  const message = educationReminderMessage(unassignedCount, unmatchedCount);
  const contractFields = buildCanonicalNotificationFields({
    type: "orientee_matching",
    recipientEmployeeId: cleanRecipientId,
    entityType: "coverage",
    entityId: date,
    targetRoute: "Alerts",
    data: { relatedId: date, shouldPush: true },
  });
  const created = await db.runTransaction(async (tx) => {
    const existing = await tx.get(notificationRef);
    if (existing.exists) return false;
    const legacyExisting = await tx.get(legacyNotificationRef);
    if (legacyExisting.exists) return false;
    let binding;
    try {
      binding = await resolveNotificationRecipientAuthority({ db, tx,
        recipientEmployeeId: cleanRecipientId });
    } catch (error) {
      if (error?.code !== 'notification-recipient-unverified') throw error;
      console.warn('R3_EDUCATION_NOTIFICATION_QUARANTINED', error.reasonCode || 'unknown');
      return false;
    }
    tx.set(notificationRef, {
      userId: cleanRecipientId,
      employeeId: cleanRecipientId,
      recipientEmployeeId: cleanRecipientId,
      category: "orientee",
      ...contractFields,
      ...binding,
      title: "Orientee matching review",
      message,
      body: message,
      eventDate: date,
      read: false,
      isRead: false,
      shouldPush: true,
      delivery: { inApp: true, push: true },
      priority: "high",
      dedupeKey,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return true;
  });
  return { id: notificationRef.id, created };
}

function riyadhHour(date = new Date()) {
  const hour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', hour: '2-digit', hourCycle: 'h23' }).format(date);
  return Number(hour);
}

async function loadDailyClinicalReminderLocks(dateKey) {
  const snapshot = await db.collection('shiftEventOperationalLocks').where('date', '==', dateKey).limit(321).get();
  if (snapshot.size > 320) throw new Error(`Daily Clinical Progress reminder lock scope exceeded reviewed bound for ${dateKey}.`);
  return snapshot.docs.map((document) => ({ id: document.id, ...(document.data() || {}) }));
}

async function loadDailyClinicalTraineeEventsForDate(dateKey) {
  const snapshot = await db.collection('educatorHub').doc('traineeEvents').collection('events')
    .where('affectedDates', 'array-contains', dateKey).limit(321).get();
  if (snapshot.size > 320) throw new Error(`Daily Statistics and Evaluation event scope exceeded reviewed bound for ${dateKey}.`);
  return snapshot.docs
    .map((document) => ({ id: document.id, ...(document.data() || {}) }))
    .filter((event) => String(event?.status || 'active').trim().toLowerCase() === 'active');
}

function dailyClinicalReminderHasEvent(activeEvents, employeeId, directory) {
  const employeeKey = eventRecipientId(employeeId);
  const directoryId = String(directory?.id || '').trim().toLowerCase();
  const directoryData = directory?.data?.() || {};
  const directoryEmployeeKey = eventRecipientId(directoryData.orienteeId || employeeId);
  return (activeEvents || []).some((event) => {
    const eventEmployeeKey = eventRecipientId(event?.orienteeId);
    const eventDirectoryId = String(event?.directoryId || '').trim().toLowerCase();
    return (!!employeeKey && eventEmployeeKey === employeeKey)
      || (!!directoryEmployeeKey && eventEmployeeKey === directoryEmployeeKey)
      || (!!directoryId && eventDirectoryId === directoryId);
  });
}

function dailyClinicalReminderRequirement(row, clinicalDate) {
  const source = row?.sourceMember || row || {};
  const code = String(source?.orienteeCode || row?.shiftCode || source?.shiftCode || '').trim().toUpperCase();
  const selectedShift = String(row?.shift || source?.sourceShift || '').trim().toLowerCase();
  const resolved = resolveTargetContext(source, clinicalDate, selectedShift, row?.coverageArea || row?.category || '');
  const area = normalizeDailyClinicalArea(resolved?.targetArea || row?.coverageArea || row?.category || source?.targetArea || source?.sourceRosterType || source?.rosterType);
  const track = area === 'ambulatory' ? resolveDailyClinicalAmbulatoryTrack(code) : null;
  const template = getDailyClinicalTemplate(area, track?.id || '');
  if (!template || (area === 'ambulatory' && !track)) return null;
  return { dateKey: clinicalDate, area, trackId: track?.id || '', trackLabel: track?.label || '', code };
}

async function resolveDailyClinicalReminderDirectory(employeeId) {
  const cleanId = eventRecipientId(employeeId);
  if (!cleanId) return null;
  const direct = await db.collection('orienteeDirectory').doc(cleanId).get();
  if (direct.exists) return direct;
  const query = await db.collection('orienteeDirectory').where('orienteeId', '==', cleanId).limit(1).get();
  return query.empty ? null : query.docs[0];
}

async function runDailyClinicalProgressReminderSweep(scheduledAt = new Date()) {
  const hour = riyadhHour(scheduledAt);
  if (hour !== 6 && hour !== 18) throw new Error(`Unsupported Daily Clinical Progress reminder hour: ${hour}`);
  const runDate = toRiyadhIsoDate(scheduledAt);
  const clinicalDate = hour === 6 ? addDaysIsoDate(runDate, -1) : runDate;
  const slot = hour === 6 ? '06:00' : '18:00';
  const expectedShift = hour === 18 ? 'Day' : ''; // 06:00 rechecks every unresolved trainee from the completed clinical day.
  const [coverageDocs, locks, activeEvents] = await Promise.all([
    loadTodayCoverageDocs(clinicalDate),
    loadDailyClinicalReminderLocks(clinicalDate),
    loadDailyClinicalTraineeEventsForDate(clinicalDate),
  ]);
  if (!coverageDocs.length) return { slot, clinicalDate, candidates: 0, reminded: 0, skippedSubmitted: 0, skippedEvent: 0, skippedIneligible: 0 };

  const duty = applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), locks, canonicalEmployeeId);
  const candidateMap = new Map();
  for (const row of duty.trainees || []) {
    if (expectedShift && String(row?.shift || '').trim() !== expectedShift) continue;
    const id = eventRecipientId(row?.employeeId);
    if (id && !candidateMap.has(id)) candidateMap.set(id, row);
  }
  // Ambulatory OR can be represented on the staff surface in the current roster projection.
  for (const row of duty.staff || []) {
    const code = String(row?.shiftCode || '').trim().toUpperCase();
    const area = String(row?.coverageArea || row?.category || '').trim().toLowerCase();
    const id = eventRecipientId(row?.employeeId);
    if (id && code === 'OR' && area === 'ambulatory' && (!expectedShift || String(row?.shift || '').trim() === expectedShift) && !candidateMap.has(id)) candidateMap.set(id, row);
  }

  let reminded = 0;
  let skippedSubmitted = 0;
  let skippedEvent = 0;
  let skippedIneligible = 0;
  for (const [employeeId, row] of candidateMap.entries()) {
    const requirement = dailyClinicalReminderRequirement(row, clinicalDate);
    if (!requirement) { skippedIneligible += 1; continue; }
    const directory = await resolveDailyClinicalReminderDirectory(employeeId);
    if (!directory) { skippedIneligible += 1; continue; }
    const directoryData = directory.data() || {};
    if (directoryData.orienteeActive === false) { skippedIneligible += 1; continue; }
    if (dailyClinicalReminderHasEvent(activeEvents, employeeId, directory)) { skippedEvent += 1; continue; }
    const recordId = dailyClinicalProgressRecordId(directory.id, clinicalDate);
    const recordRef = db.collection('educatorHub').doc('dailyClinicalProgress')
      .collection('trainees').doc(dailyClinicalTraineeKey(directory.id))
      .collection('items').doc(recordId);
    const recordSnap = await recordRef.get();
    const status = recordSnap.exists ? String(recordSnap.data()?.status || '').trim().toLowerCase() : '';
    if (isDailyClinicalSubmittedStatus(status)) { skippedSubmitted += 1; continue; }
    const returned = status === 'returned_to_trainee';
    const title = 'Daily Statistics and Evaluation reminder';
    const body = returned
      ? 'Your Daily Statistics and Evaluation was returned for an update. Complete and resubmit it before check-out.'
      : 'Your Daily Statistics and Evaluation is still pending. Complete and submit it before check-out.';
    const result = await createNotificationOnce({
      db,
      admin,
      eventKey: `daily-progress:reminder:${clinicalDate}:${slot}:${employeeId}`,
      recipientEmployeeId: employeeId,
      type: 'daily_clinical_progress',
      title,
      body,
      pushTitle: title,
      pushBody: body,
      entityType: 'daily_clinical_progress',
      entityId: recordId,
      targetRoute: 'DailyClinicalProgress',
      data: {
        recordId,
        directoryId: directory.id,
        dateKey: clinicalDate,
        dailyClinicalAudience: 'trainee',
        reminderSlot: slot,
        progressStatus: status || 'not_started',
        area: requirement.area,
        trackId: requirement.trackId,
      },
    });
    if (result?.created) reminded += 1;
  }
  return { slot, clinicalDate, shiftScope: expectedShift || 'All', candidates: candidateMap.size, reminded, skippedSubmitted, skippedEvent, skippedIneligible };
}

function dailyClinicalEducatorSummaryRecipients(coverageDocs, locks) {
  const duty = applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), locks, canonicalEmployeeId);
  const recipients = new Map();
  for (const row of duty.staff || []) {
    const employeeId = eventRecipientId(row?.employeeId);
    const code = String(row?.shiftCode || '').trim().toUpperCase();
    if (!employeeId || !code) continue;
    if (isEducation9DCode(code) || (employeeId === '8994' && code.startsWith('9'))) {
      recipients.set(employeeId, { employeeId, code });
    }
  }
  return Array.from(recipients.values());
}

async function runDailyClinicalEducatorQueueSummary(scheduledAt = new Date()) {
  const dateKey = toRiyadhIsoDate(scheduledAt);
  const [coverageDocs, locks, rootSnap] = await Promise.all([
    loadTodayCoverageDocs(dateKey),
    loadDailyClinicalReminderLocks(dateKey),
    db.collection('educatorHub').doc('dailyClinicalProgress').get(),
  ]);
  const pendingEducator = Math.max(0, Number(rootSnap.data()?.pendingEducatorCount || 0));
  if (!pendingEducator) return { dateKey, pendingEducator: 0, recipients: 0, sent: 0 };
  if (!coverageDocs.length) return { dateKey, pendingEducator, recipients: 0, sent: 0 };

  const recipients = dailyClinicalEducatorSummaryRecipients(coverageDocs, locks);
  if (!recipients.length) return { dateKey, pendingEducator, recipients: 0, sent: 0 };

  const title = 'Daily Statistics and Evaluation';
  const body = pendingEducator === 1
    ? '1 evaluation is waiting for Educator review.'
    : `${pendingEducator} evaluations are waiting for Educator review.`;
  let sent = 0;
  for (const recipient of recipients) {
    const result = await createNotificationOnce({
      db,
      admin,
      eventKey: `daily-progress:educator-summary:${dateKey}:07:30:${recipient.employeeId}`,
      recipientEmployeeId: recipient.employeeId,
      type: 'daily_clinical_progress',
      title,
      body,
      pushTitle: title,
      pushBody: body,
      entityType: 'daily_clinical_progress',
      entityId: 'educator_queue',
      targetRoute: 'EducatorHub',
      data: {
        dateKey,
        dailyClinicalAudience: 'educator',
        pendingEducatorCount: pendingEducator,
        summarySlot: '07:30',
      },
    });
    if (result?.created) sent += 1;
  }
  return { dateKey, pendingEducator, recipients: recipients.length, sent };
}

exports.dailyOrienteeEducationMatchingReminder = functionsV1.pubsub
  .schedule("0 6,18 * * *")
  .timeZone("Asia/Riyadh")
  .onRun(async (context) => {
    const scheduledAt = context?.timestamp ? new Date(context.timestamp) : new Date();
    const progressResult = await runDailyClinicalProgressReminderSweep(scheduledAt);
    console.log('Daily Clinical Progress reminder sweep complete:', progressResult);
    if (riyadhHour(scheduledAt) !== 6) return null; // Legacy orientee-matching reminder remains 06:00 only.
    const today = toRiyadhIsoDate(scheduledAt);
    const coverageDocs = await loadTodayCoverageDocs(today);
    if (!coverageDocs.length) {
      console.log("dailyOrienteeEducationMatchingReminder skipped: no coverage docs", today);
      return null;
    }

    const orientees = collectEducationOrientees(coverageDocs, today);
    if (!orientees.length) {
      console.log("dailyOrienteeEducationMatchingReminder skipped: no Education orientees", today);
      return null;
    }

    const educationStaff = collectEducation9DStaff(coverageDocs);
    if (!educationStaff.length) {
      console.log("dailyOrienteeEducationMatchingReminder skipped: no 9D staff", today);
      return null;
    }

    const manualAssignments = await loadOrienteeManualAssignmentsForDate(today);
    const matching = evaluateEducationMatches({
      coverageDocs,
      manualAssignments,
      date: today,
      selectedShift: "day",
    });
    const needsReview = matching.unassigned + matching.unmatched;
    if (!needsReview) {
      console.log("dailyOrienteeEducationMatchingReminder skipped: no orientees need review", today);
      return null;
    }

    let sent = 0;
    for (const staff of educationStaff) {
      const notification = await createOrienteeEducationNotification({
        recipientId: staff.employeeId,
        date: today,
        unmatchedCount: matching.unmatched,
        unassignedCount: matching.unassigned,
      });
      if (notification.created) sent += 1;
    }
    console.log("dailyOrienteeEducationMatchingReminder sent:", sent, "date:", today);
    return null;
  });


exports.dailyPersonnelWorkflowNotifications = functionsV1.pubsub
  .schedule("30 7,8,11,13,14 * * *")
  .timeZone("Asia/Riyadh")
  .onRun(async (context) => {
    const scheduledAt = context?.timestamp ? new Date(context.timestamp) : new Date();
    if (riyadhHour(scheduledAt) === 7) {
      const result = await runDailyClinicalEducatorQueueSummary(scheduledAt);
      console.log("Daily Statistics and Evaluation Educator queue summary complete:", result);
      return null;
    }
    const result = await runDailyPersonnelNotifications({ db, admin, now: scheduledAt });
    console.log("dailyPersonnelWorkflowNotifications complete:", result);
    return null;
  });

exports.sendPushOnNotificationCreated = functionsV1.firestore.document("notifications/{id}")
  .onCreate(async (snap, context) => {
    const notification = snap.data() || {};
    const userId = pickNotificationUserId(notification);
    const title = String(notification.title || "DutySync").trim();
    const body = String(notification.message || notification.body || "You have a new notification.").trim();

    if (!userId) {
      console.log("Push skipped: notification has no userId", context.params.id);
      await snap.ref.set({
        pushStatus: "skipped_no_user",
        pushCheckedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return null;
    }

    if (isSystemSyncNotification(notification)) {
      await snap.ref.set({
        pushStatus: "skipped_sync_log",
        pushCheckedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return null;
    }

    // Build 136/137 still creates a small set of source-linked UID-less
    // Bookings/Requests notifications. This lane checks the business source,
    // unique account principal and current UID-owned devices. It does NOT
    // adopt those documents into UID-bound History or accept email aliases.
    const legacyAuthority = notification.recipientAuthUid == null && notification.r3TrustedOutbox !== true
      ? await require('./r3LegacyPushTransition').resolveLegacyLinkedRecipient({
        db, notification, canonicalEmployeeId, isValidExpoPushToken,
      }) : null;
    const employee = legacyAuthority?.employee || await getEmployeeForNotificationPush(notification);
    if (!employee) {
      console.log('Push skipped: unresolved or conflicting recipient identity');
      await snap.ref.set({pushStatus: 'skipped_identity_unverified',
        pushCheckedAt: admin.firestore.FieldValue.serverTimestamp()}, {merge: true});
      return null;
    }
    if (!legacyAuthority) {
      try { await countUnreadNotificationOnCreate(snap, notification, userId, title, body, employee); }
      catch (error) {
        if (error.code !== 'notification-identity-conflict') throw error;
        console.warn('Push skipped: recipient identity changed before summary commit.');
        return null;
      }
    }
    // UID-less documents are deliberately not added to trusted UID History or
    // unread summaries. Only a generic transport alert may be sent.

    const notificationType = String(notification.type || "").trim().toLowerCase();
    const delivery = notification.delivery && typeof notification.delivery === "object" ? notification.delivery : {};
    if (notificationType !== "event" && (notification.shouldPush === false || delivery.push === false)) {
      await snap.ref.set({
        pushStatus: "skipped_push_suppressed",
        pushCheckedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return null;
    }

    if (notificationType === "event") {
      if (notification.shouldPush !== true || delivery.push !== true) {
        await snap.ref.set({
          pushStatus: "skipped_event_suppressed",
          pushCheckedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        return null;
      }
    }

    const employeeData = employee.data || {};
    const eligibility = notificationEligibility(employeeData, new Date());
    if (!eligibility.eligible) {
      console.log("Push skipped: recipient ineligible", userId, eligibility.reason);
      await snap.ref.set({
        pushStatus: `skipped_${eligibility.reason}`,
        pushCheckedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return null;
    }

    const targets = legacyAuthority ? legacyAuthority.targets
      : await collectDeliveryTargets({ db, employee: employeeData, employeeDocId: employee.id });
    if (!targets.length) {
      console.log("Push skipped: no active notification device", userId);
      await snap.ref.set({
        pushStatus: "skipped_no_active_device",
        pushCheckedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      return null;
    }

    const payloadData = {
      notificationId: context.params.id,
      recipientEmployeeId: String(notification.recipientEmployeeId || userId),
      recipientAuthUid: String(notification.recipientAuthUid || ""),
      recipientEmployeeDocumentId: String(notification.recipientEmployeeDocumentId || ""),
      recipientEmployeeIdExact: String(notification.recipientEmployeeIdExact || ""),
      recipientIdentitySchemaVersion: String(notification.recipientIdentitySchemaVersion || "1"),
      type: String(notification.type || ""),
      eventType: String(notification.eventType || ""),
      entityType: String(notification.entityType || ""),
      entityId: String(notification.entityId || ""),
      targetRoute: String(notification.targetRoute || ""),
      targetType: String(notification.targetType || ""),
      targetId: String(notification.targetId || notification.requestId || notification.bookingId || notification.swapId || ""),
      relatedId: String(notification.relatedId || ""),
      eventId: String(notification.eventId || ""),
      requestId: String(notification.requestId || ""),
      bookingId: String(notification.bookingId || ""),
      swapId: String(notification.swapId || ""),
      activityId: String(notification.activityId || ""),
      sessionId: String(notification.sessionId || ""),
      // These are non-secret routing context fields. The legacy UID-less path
      // below deliberately continues to send only {type:'notification'}.
      recordId: String(notification.recordId || notification.data?.recordId || ""),
      dateKey: String(notification.dateKey || notification.data?.dateKey || ""),
      dailyClinicalAudience: String(notification.dailyClinicalAudience || notification.data?.dailyClinicalAudience || ""),
      directoryId: String(notification.directoryId || notification.data?.directoryId || ""),
      timeBalanceSubtype: String(notification.timeBalanceSubtype || notification.data?.timeBalanceSubtype || ""),
      timeBackRequestId: String(notification.timeBackRequestId || notification.data?.timeBackRequestId || ""),
      claimId: String(notification.claimId || notification.data?.claimId || ""),
      status: String(notification.status || ""),
      loadStatsDate: String(notification.loadStatsDate || ""),
      loadStatsShift: String(notification.loadStatsShift || ""),
      loadStatsGroup: String(notification.loadStatsGroup || ""),
      loadStatsReminderStage: String(notification.loadStatsReminderStage || ""),
      loadStatsReminderRun: String(notification.loadStatsReminderRun || ""),
      personnelNotificationKind: String(notification.personnelNotificationKind || ""),
      personnelLane: String(notification.personnelLane || ""),
      personnelRequirementKey: String(notification.personnelRequirementKey || ""),
      personnelSubmissionId: String(notification.personnelSubmissionId || ""),
      personnelSubmissionKind: String(notification.personnelSubmissionKind || ""),
      personnelFilter: String(notification.personnelFilter || ""),
      expiryDate: String(notification.expiryDate || ""),
      queueCount: String(notification.queueCount || ""),
      popupOnFirstAppEntry: notification.popupOnFirstAppEntry === true ? "true" : "false",
      manpowerService: String(notification.manpowerService || ""),
    };
    // Never put a UID-less legacy title/body, employee identifier, booking
    // details, or deep link on a lock screen. Device registration may predate
    // the current application session; the notification is generic by design.
    const pushContent = legacyAuthority
      ? {title:'DutySync',body:'You have a new notification.'}
      : pushContentForNotification(notification, title, body);
    const safePayloadData = legacyAuthority ? {type:'notification'} : payloadData;
    const messages = targets.map((target) => ({
      to: target.token,
      sound: 'default',
      title: pushContent.title,
      body: pushContent.body,
      data: safePayloadData,
      ...(notificationType === 'manpower_needed'
        ? {categoryId: notification.manpowerService === 'ambulatory_clinics'
          ? 'dutysync_manpower_clinics' : 'dutysync_manpower_numeric'} : {}),
    }));
    let result;
    let r3Targets = null;
    {
      const attempt = legacyAuthority
        ? await require('./r3LegacyPushTransition').sendLegacyPushOnce({db,admin,
          notificationId:context.params.id,notification,authority:{
            ...legacyAuthority,canonicalEmployeeId,
          },targets,send:() => sendExpoPushBatch(messages)})
        : notification.r3TrustedOutbox === true
          ? await require('./r3PushAttempt').sendR3PushOnce({db,admin,
            notificationId:context.params.id,notification,targets,send:() => sendExpoPushBatch(messages)})
          : await require('./r3PushAttempt').sendOrdinaryPushOnce({db,snap,notification,employee,targets,
            send:() => sendExpoPushBatch(messages),bindingMatches:notificationPushBindingMatches,
            eligible:row=>notificationEligibility(row,new Date()).eligible,isSystemSyncNotification,canonicalEmployeeId});
      if (attempt.unknown) {
        // Another invocation may still be sending. Only the sender itself
        // marks an ambiguous transport outcome; racing retries stay silent.
        if (!attempt.attempted) return null;
        await snap.ref.set({pushStatus:'unknown_no_auto_retry',
          pushCheckedAt:admin.firestore.FieldValue.serverTimestamp(),
          pushDeliveryMode:'at_most_once'}, {merge:true});
        return null;
      }
      if (!attempt.attempted && !attempt.resumed) return null;
      result = attempt.result;
      r3Targets = attempt.targets;
    }
    let queued = 0;
    let immediateFailures = 0;
    for (let index = 0; index < (r3Targets ? r3Targets.length : targets.length); index += 1) {
      const currentTarget = targets[index];
      const r3Target = r3Targets ? r3Targets[index] : null;
      const matchingCurrent = !r3Target || (currentTarget && pushTokenHash(currentTarget.token) === r3Target.tokenHash);
      // A replay uses the original non-secret receipt metadata. A newly
      // registered device must never inherit the old ticket or be disabled.
      const target = matchingCurrent ? currentTarget : {
        deviceId:r3Target.deviceId,legacy:r3Target.legacy,token:''};
      const ticket = result.tickets[index] || {};
      const errorCode = String(ticket?.details?.error || ticket?.message || '');
      if (ticket.status === 'ok' && ticket.id) {
        const receiptNotification = legacyAuthority
          ? {...notification,recipientAuthUid:legacyAuthority.uid,
             recipientEmployeeId:legacyAuthority.employeeId,
             recipientEmployeeDocumentId:legacyAuthority.employeeDocumentId}
          : notification;
        await queueExpoReceipt(ticket.id, context.params.id, target, receiptNotification,
          r3Targets ? r3Targets[index] : null);
        queued += 1;
      } else {
        immediateFailures += 1;
        if (errorCode === 'DeviceNotRegistered' && matchingCurrent) await disableInvalidDeliveryTarget(target, employee, 'DeviceNotRegistered');
        console.log('Expo push ticket failed:', maskPushToken(target.token), errorCode || `HTTP_${result.status}`);
      }
    }
    await snap.ref.set({
      pushStatus: result.ok && queued > 0 ? "ticketed" : "failed",
      pushHttpStatus: result.status,
      pushTargetCount: targets.length,
      pushReceiptQueuedCount: queued,
      pushImmediateFailureCount: immediateFailures,
      pushLastError: result.error || null,
      pushSentAt: admin.firestore.FieldValue.serverTimestamp(),
      ...(r3Targets ? {pushDeliveryMode:'at_most_once'} : {}),
    }, { merge: true });

    return null;
  });

// R3 has no AuthContext-to-user bridge or me-central2 Eventarc trigger.
// Callable ID-token validation atomically commits business data, protected
// outbox proof, and the UID-bound notification. Existing notification-created
// processor remains the only automatic Push event source.
exports.r3MutateClientWorkflow = require('firebase-functions/v2/https').onCall({
  region:'us-central1',memory:'256MiB',
}, createTrustedWorkflow({db,admin}));

async function disableReceiptDeliveryTarget(receipt, reason) {
  const deviceId = String(receipt.deviceId || '');
  if (deviceId && deviceId !== 'legacy') {
    // A receipt belongs to the device/token snapshot at ticket creation,
    // not to whoever now owns this device ID. Prevent cross-account disable.
    const ref = db.collection('notificationDevices').doc(deviceId);
    await db.runTransaction(async tx => {
      const current = await tx.get(ref);
      if (!current.exists) return;
      const device = current.data() || {};
      const expectedUid = String(receipt.recipientAuthUid || '').trim();
      if (!expectedUid || String(device.authUid || '').trim() !== expectedUid
        || !receipt.tokenHash || pushTokenHash(device.expoPushToken || '') !== receipt.tokenHash
        || (receipt.recipientEmployeeDocumentId
          && String(device.employeeDocId || '') !== receipt.recipientEmployeeDocumentId)) return;
      tx.set(ref, {
        enabled: false,
        registrationStatus: 'disabled',
        disabledAt: admin.firestore.FieldValue.serverTimestamp(),
        disabledReason: reason,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    return;
  }
  const employee = await getEmployeeForNotificationPush(receipt);
  if (!employee?.ref) return;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(employee.ref);
    if (!snap.exists) return;
    const row = snap.data() || {};
    const token = String(row.pushToken || row.expoPushToken || '').trim();
    if (!token || pushTokenHash(token) !== String(receipt.tokenHash || '')) return;
    tx.set(employee.ref, {
      pushToken: admin.firestore.FieldValue.delete(),
      expoPushToken: admin.firestore.FieldValue.delete(),
      pushTokenDisabledAt: admin.firestore.FieldValue.serverTimestamp(),
      pushTokenDisabledReason: reason,
    }, { merge: true });
  });
}

exports.processPushDeliveryReceipts = functionsV1.pubsub
  .schedule('*/30 * * * *')
  .timeZone('Asia/Riyadh')
  .onRun(async () => {
    const now = Date.now();
    const pendingSnap = await db.collection('pushDeliveryReceipts').where('status', '==', 'pending').limit(100).get();
    const due = pendingSnap.docs.filter((docSnap) => timestampMillisForFunction(docSnap.data()?.nextCheckAt) <= now);
    if (due.length) {
      const response = await fetchExpoPushReceipts(due.map((docSnap) => docSnap.id));
      const writer = db.bulkWriter();
      for (const docSnap of due) {
        const row = docSnap.data() || {};
        const receipt = response.receipts[docSnap.id];
        const attempts = Number(row.attemptCount || 0) + 1;
        if (receipt?.status === 'ok') {
          writer.set(docSnap.ref, {
            status: 'completed',
            completedAt: admin.firestore.FieldValue.serverTimestamp(),
            attemptCount: attempts,
            lastErrorCode: null,
          }, { merge: true });
          continue;
        }
        const errorCode = String(receipt?.details?.error || receipt?.message || response.error || (response.ok ? 'ReceiptPending' : `HTTP_${response.status}`));
        if (errorCode === 'DeviceNotRegistered') {
          await disableReceiptDeliveryTarget(row, 'DeviceNotRegistered');
          writer.set(docSnap.ref, {
            status: 'failed_permanent',
            completedAt: admin.firestore.FieldValue.serverTimestamp(),
            attemptCount: attempts,
            lastErrorCode: errorCode,
          }, { merge: true });
          continue;
        }
        const exhausted = attempts >= 5;
        writer.set(docSnap.ref, {
          status: exhausted ? 'failed' : 'pending',
          attemptCount: attempts,
          lastErrorCode: errorCode.slice(0, 120),
          nextCheckAt: exhausted ? null : admin.firestore.Timestamp.fromMillis(now + Math.min(6 * 60, 30 * Math.pow(2, attempts - 1)) * 60 * 1000),
          ...(exhausted ? { completedAt: admin.firestore.FieldValue.serverTimestamp() } : {}),
        }, { merge: true });
      }
      await writer.close();
    }

    const completedSnap = await db.collection('pushDeliveryReceipts').where('status', '==', 'completed').limit(100).get();
    const retentionCutoff = now - 7 * 24 * 60 * 60 * 1000;
    const cleanupWriter = db.bulkWriter();
    completedSnap.docs.forEach((docSnap) => {
      if (timestampMillisForFunction(docSnap.data()?.completedAt) < retentionCutoff) cleanupWriter.delete(docSnap.ref);
    });
    await cleanupWriter.close();
    return null;
  });

function timestampMillisForFunction(value) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  if (value && typeof value.toDate === 'function') return value.toDate().getTime();
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  const parsed = new Date(value || 0).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function getSyncSecretFromRequest(req) {
  return String(
    req.get("x-dutysync-secret") ||
    req.query?.secret ||
    req.body?.secret ||
    ""
  ).trim();
}

function normalizeRosterTypeKey(value) {
  const v = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (v === "personnel_file" || v === "personnel_files" || v === "personal_file" || v === "personal_files" || v === "pf" || v === "files") return "personnel_file";
  if (v === "staff_data" || v === "staff" || v === "staff_directory" || v === "staffdata") return STAFF_DATA_ROSTER_TYPE;
  if (v === "orientee_data" || v === "orientee" || v === "orientee_directory" || v === "orienteedata") return ORIENTEE_DATA_ROSTER_TYPE;
  if (v === "cc" || v === "critical_care" || v === "criticalcare") return "cc";
  if (v === "gc" || v === "general_care" || v === "generalcare") return "gc";
  if (v === "ambulatory" || v === "amb" || v === "ambulatory_ed_tech" || v === "ed" || v === "education") return "ambulatory";
  if (v === "admin" || v === "oncall" || v === "on_call" || v === "admin_on_call") return "admin";
  return "";
}

function decodeOneDriveFileName(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    return decodeURIComponent(raw);
  } catch  {
    return raw;
  }
}

function getBaseFileName(value) {
  const decoded = decodeOneDriveFileName(value);
  return decoded.split(/[\\/]/).pop().trim();
}

function normalizeClassificationFileName(value) {
  const base = getBaseFileName(value).replace(/\.[^.]+$/, "");
  const lower = base.toLowerCase();
  const compact = lower.replace(/[^a-z0-9]+/g, "");
  const words = lower.replace(/[^a-z0-9]+/g, " ").trim();
  return { base, lower, compact, words };
}

function classifyScheduleRosterTypeFromFileName(fileName) {
  const { lower, compact, words } = normalizeClassificationFileName(fileName);
  if (!compact) return "";

  if (compact.includes("criticalcare") || /(^|\s)cc(\s|$)/.test(words)) return "cc";
  if (compact.includes("generalcare") || /(^|\s)gc(\s|$)/.test(words)) return "gc";
  if (compact.includes("ambulatory") || /(^|\s)amb(\s|$)/.test(words) || compact.includes("education") || /(^|\s)ed(\s|$)/.test(words) || compact.includes("edtech")) return "ambulatory";
  if (compact.includes("admin") || compact.includes("oncall") || compact.includes("oncall".replace(/[^a-z0-9]+/g, "")) || lower.includes("on call")) return "admin";

  return normalizeRosterTypeKey(detectRosterType(fileName, ""));
}

function classifyOneDriveFile(input = {}) {
  const rawFileName = String(input.fileName || input.name || "").trim();
  const fileName = getBaseFileName(rawFileName);
  const hintedRosterType = normalizeRosterTypeKey(input.rosterTypeHint || input.rosterType || input.scheduleType || input.type || "");
  const normalized = normalizeClassificationFileName(fileName);

  let rosterType = "";
  let reason = "unsupported_file";
  let confidence = "unsupported";

  if (isStaffDataFileName(fileName) || normalized.compact.includes("staffdata") || normalized.compact.includes("staffdirectory")) {
    rosterType = STAFF_DATA_ROSTER_TYPE;
    reason = "filename_staff_data";
    confidence = "filename";
  } else if (isOrienteeDataFileName(fileName) || normalized.compact.includes("orienteedata") || normalized.compact.includes("orienteedirectory")) {
    rosterType = ORIENTEE_DATA_ROSTER_TYPE;
    reason = "filename_orientee_data";
    confidence = "filename";
  } else if (isPersonnelFileName(fileName) || normalized.compact.includes("personnelfile") || normalized.compact.includes("personnelfiles") || normalized.compact.includes("personalfile") || normalized.compact.includes("personalfiles")) {
    rosterType = PERSONNEL_FILE_ROSTER_TYPE;
    reason = "filename_personnel_file";
    confidence = "filename";
  } else {
    const scheduleRosterType = classifyScheduleRosterTypeFromFileName(fileName);
    if (scheduleRosterType) {
      rosterType = scheduleRosterType;
      reason = `filename_schedule_${scheduleRosterType}`;
      confidence = "filename";
    } else if (hintedRosterType) {
      rosterType = hintedRosterType;
      reason = `hint_${hintedRosterType}`;
      confidence = "hint";
    }
  }

  return {
    rosterType,
    fileName,
    rawFileName,
    hintedRosterType,
    reason,
    confidence,
    isDirectoryData: rosterType === STAFF_DATA_ROSTER_TYPE || rosterType === ORIENTEE_DATA_ROSTER_TYPE,
    isPersonnelFile: rosterType === PERSONNEL_FILE_ROSTER_TYPE,
    isSchedule: ["cc", "gc", "ambulatory", "admin"].includes(rosterType),
  };
}

function logOneDriveClassification(context, classification) {
  console.log("OneDrive file classification:", {
    context,
    rawFileName: classification.rawFileName || "",
    fileName: classification.fileName || "",
    hintedRosterType: classification.hintedRosterType || "",
    resolvedRosterType: classification.rosterType || "",
    reason: classification.reason || "",
    confidence: classification.confidence || "",
  });
}

function isSupportedOneDriveRosterType(rosterType) {
  return [
    PERSONNEL_FILE_ROSTER_TYPE,
    STAFF_DATA_ROSTER_TYPE,
    ORIENTEE_DATA_ROSTER_TYPE,
    "cc",
    "gc",
    "ambulatory",
    "admin",
  ].includes(normalizeRosterTypeKey(rosterType));
}

function normalizeRosterTypeList(value) {
  if (Array.isArray(value)) {
    return Array.from(new Set(value.map((v) => normalizeRosterTypeKey(v)).filter(Boolean)));
  }
  const one = normalizeRosterTypeKey(value);
  return one ? [one] : [];
}

function isDeadlineExceededError(error) {
  const msg = String(error?.message || error || "").toLowerCase();
  return msg.includes("deadline_exceeded") || msg.includes("deadline exceeded");
}

function isPersonnelFileImportPausedError(error) {
  return String(error?.code || "").toLowerCase() === "personnel_file_import_paused";
}

async function runImportWithRetry(params, attempts = 2) {
  let lastError = null;
  for (let i = 0; i < attempts; i++) {
    try {
      return await importScheduleFromBase64(params.ctx, params.payload);
    } catch (error) {
      lastError = error;
      if (!isDeadlineExceededError(error) || i >= attempts - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 800 * (i + 1)));
    }
  }
  throw lastError || new Error("Import failed");
}

async function importOneDriveSupportedFile({
  fileName,
  fileContentBase64,
  rosterType,
  source,
  uploadedByName,
  uploadedByEmployeeId,
  importId,
  onProgress,
}) {
  const classification = classifyOneDriveFile({ fileName, rosterTypeHint: rosterType });
  logOneDriveClassification(`import:${source || "unknown"}`, classification);

  if (!classification.rosterType || !isSupportedOneDriveRosterType(classification.rosterType)) {
    const error = new Error(`${classification.fileName || fileName || "Unknown file"}: unsupported DutySync import file.`);
    error.publicMessage = `${classification.fileName || fileName || "This file"}: file name is not supported. Use Staff Data, Orientee Data, Personnel Files, Admin, CC, GC, or Ambulatory schedule files.`;
    throw error;
  }

  const cleanFileName = classification.fileName || fileName;
  // Invalidating before any source write prevents an old READY index being used
  // while a new Roster/Directory import is only partially committed.
  const sourceGeneration=NEW_EVENT_SOURCE_PROVENANCE_CAPTURE_ENABLED
    ? await invalidateOnImport(db,{source,type:classification.rosterType}) : null;
  const payload = {
    fileName: cleanFileName,
    fileContentBase64,
    rosterTypeHint: classification.rosterType,
    source,
    uploadedByName,
    uploadedByEmployeeId,
    importId,
    onProgress,
  };

  let result;
  if (classification.rosterType === PERSONNEL_FILE_ROSTER_TYPE) {
    result=await importPersonnelFileFromBase64({ admin, db }, payload);
  } else if (classification.rosterType === STAFF_DATA_ROSTER_TYPE) {
    result=await importStaffDataFromBase64({ admin, db }, payload);
  } else if (classification.rosterType === ORIENTEE_DATA_ROSTER_TYPE) {
    result=await importOrienteeDataFromBase64({ admin, db }, payload);
  } else {
    result=await runImportWithRetry({ctx:{admin,db},payload},source==="google_drive"?1:source==="onedrive"?3:2);
  }
  return sourceGeneration == null ? result : { ...result, newEventSourceGeneration: sourceGeneration };
}

async function getOneDriveSyncSettings() {
  const ref = db.collection("settings").doc("oneDriveScheduleSync");
  const snap = await ref.get();
  return { ref, data: snap.exists ? snap.data() || {} : {} };
}

function getOneDriveQueueCollection() {
  return db.collection("oneDriveScheduleSyncQueue");
}

function getOneDriveBucket() {
  return storage.bucket("dutysync-onedrive-sync-440521834388");
}

function makeQueueStoragePath(fileName, rosterType, fileHash) {
  const cleanType = normalizeRosterTypeKey(rosterType) || "unknown";
  const cleanHash = String(fileHash || crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "file";
  const safeName = String(fileName || "schedule.xlsx").replace(/[^a-zA-Z0-9._-]/g, "_");
  return `oneDriveScheduleQueue/${Date.now()}_${cleanType}_${cleanHash}_${safeName}`;
}

async function uploadOneDrivePayloadToStorage({ fileName, rosterType, fileHash, contentHash, fileContentBase64 }) {
  const base64 = String(fileContentBase64 || "").trim();
  if (!base64) throw new Error("fileContentBase64 is required.");

  const buffer = Buffer.from(base64, "base64");
  const storagePath = makeQueueStoragePath(fileName, rosterType, fileHash);
  const file = getOneDriveBucket().file(storagePath);
  await file.save(buffer, {
    resumable: false,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    metadata: {
      metadata: {
        originalFileName: String(fileName || ""),
        rosterType: normalizeRosterTypeKey(rosterType),
        fileHash: String(fileHash || ""),
        contentHash: String(contentHash || ""),
      },
    },
  });
  return storagePath;
}

async function downloadOneDrivePayloadAsBase64(storagePath) {
  const [buffer] = await getOneDriveBucket().file(String(storagePath || "")).download();
  return buffer.toString("base64");
}

async function deleteOneDrivePayload(storagePath) {
  const cleanPath = String(storagePath || "").trim();
  if (!cleanPath) return;
  try {
    await getOneDriveBucket().file(cleanPath).delete();
  } catch (error) {
    console.log("deleteOneDrivePayload warning:", cleanPath, error?.message || error);
  }
}

async function updateOneDriveEvent(eventId, data) {
  const cleanId = String(eventId || "").trim();
  if (!cleanId) return;
  await db.collection("oneDriveScheduleSyncEvents").doc(cleanId).set(data, { merge: true });
}

async function findExistingQueuedOneDriveJob({ fileHash, contentHash, rosterType }) {
  const cleanHash = String(fileHash || "").trim();
  const cleanContentHash = String(contentHash || "").trim();
  const cleanRosterType = normalizeRosterTypeKey(rosterType);
  if ((!cleanHash && !cleanContentHash) || !cleanRosterType) return null;

  return findActiveOneDriveQueueMatch({
    fileHash: cleanHash,
    contentHash: cleanContentHash,
    rosterType: cleanRosterType,
    lookupActiveMatch: async ({ hashField, hashValue, rosterType: activeRosterType, status, limit }) => {
      const snap = await getOneDriveQueueCollection()
        .where(hashField, "==", hashValue)
        .where("rosterType", "==", activeRosterType)
        .where("status", "==", status)
        .limit(limit)
        .get();
      const match = snap.docs[0];
      return match ? { id: match.id, data: match.data() || {} } : null;
    },
  });
}

async function finalizeOneDriveImportSuccess({
  settingsRef,
  settingsSnapshot,
  eventId,
  fileName,
  fileHash,
  contentHash,
  rosterTypeHint,
  result,
}) {
  const hashByType = (settingsSnapshot?.lastFileHashByRosterType && typeof settingsSnapshot.lastFileHashByRosterType === "object")
    ? settingsSnapshot.lastFileHashByRosterType
    : {};
  const processedAtByType = (settingsSnapshot?.lastProcessedAtByRosterType && typeof settingsSnapshot.lastProcessedAtByRosterType === "object")
    ? settingsSnapshot.lastProcessedAtByRosterType
    : {};
  const importedRosterType = normalizeRosterTypeKey(result.rosterType || rosterTypeHint || "");
  const nextHashByType = { ...hashByType };
  const nextProcessedAtByType = { ...processedAtByType };

  if (importedRosterType) {
    nextHashByType[importedRosterType] = String(fileHash || "");
    nextProcessedAtByType[importedRosterType] = admin.firestore.FieldValue.serverTimestamp();
  }

  await updateOneDriveEvent(eventId, {
    status: "done",
    message: String(result?.message || "Import completed."),
    importedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    result,
  });

  await settingsRef.set({
    lastStatus: result.errorsCount > 0 || result.warningsCount > 0 ? "Imported with issues" : "Imported",
    lastMessage: result.message,
    lastFileName: String(fileName || ""),
    lastFileHash: String(fileHash || ""),
    lastFileHashByRosterType: nextHashByType,
    ...buildOneDriveContentBaselinePatch(importedRosterType, contentHash),
    lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
    lastProcessedAt: admin.firestore.FieldValue.serverTimestamp(),
    lastProcessedAtByRosterType: nextProcessedAtByType,
    lastWebhookEventId: String(eventId || ""),
    currentFileName: "",
    currentRosterType: importedRosterType,
    lastImportResult: result,
    lastIssueErrors: Array.isArray(result.issueErrors) ? result.issueErrors : [],
    lastIssueWarnings: Array.isArray(result.issueWarnings) ? result.issueWarnings : [],
    forceSyncPending: false,
    forceSyncRequestedAt: null,
    forceSyncRequestedBy: "",
    forceSyncRequestedByName: "",
    forceSyncRosterTypes: [],
    pendingRosterTypes: [],
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });
}

async function finalizeOneDriveImportFailure({
  settingsRef,
  syncOwnerId,
  eventId,
  fileName,
  fileHash,
  rosterType,
  error,
  retryScheduled = false,
  progress = null,
}) {
  const message = normalizeSyncFailureMessage(error);
  const status = retryScheduled ? "Retry queued" : "Import failed";
  const currentPhase = String(progress?.currentPhase || error?.importPhase || "unknown");
  const processedWrites = Number(progress?.processedWrites || error?.processedWrites || 0);
  const failedWrites = Number(progress?.failedWrites || error?.failedWrites || 1);
  const errorCode = String(error?.code || error?.details || "import_failed").slice(0, 120);

  await updateOneDriveEvent(eventId, {
    status: retryScheduled ? "retry_queued" : "failed",
    message,
    currentPhase,
    processedWrites,
    failedWrites,
    errorCode,
    safeErrorMessage: message,
    failedAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  await settingsRef.set({
    lastStatus: status,
    lastMessage: retryScheduled
      ? "The import timed out. DutySync queued an automatic retry."
      : message,
    lastFileName: String(fileName || ""),
    lastFileHash: String(fileHash || ""),
    lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
    lastProcessedAt: admin.firestore.FieldValue.serverTimestamp(),
    lastWebhookEventId: String(eventId || ""),
    currentFileName: "",
    currentRosterType: normalizeRosterTypeKey(rosterType) || "",
    currentPhase,
    processedWrites,
    failedWrites,
    errorCode,
    safeErrorMessage: message,
    forceSyncPending: false,
    forceSyncRequestedAt: null,
    forceSyncRequestedBy: "",
    forceSyncRequestedByName: "",
    forceSyncRosterTypes: [],
    pendingRosterTypes: [],
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  if (!retryScheduled) {
    await createNotificationForUserIfNotRecentDuplicate(
      syncOwnerId,
      "Schedule sync failed",
      message.slice(0, 300),
      {
        type: "schedule_sync",
        targetType: "schedule_sync",
        targetId: String(eventId || ""),
      }
    );
  }
}

function importPhaseMessage(rosterType, progress) {
  const label = String(normalizeRosterTypeKey(rosterType) || "schedule").toUpperCase();
  const phase = String(progress?.currentPhase || "processing");
  const processedWrites = Number(progress?.processedWrites || 0);
  const phaseLabels = {
    parsing: "Parsing workbook",
    validating: "Validating schedule",
    writingSchedules: "Writing employee schedules",
    buildingCoverage: "Building coverage",
    buildingIndexes: "Building schedule indexes",
    buildingSwapIndexes: "Building swap indexes",
    buildingOnCall: "Building on-call schedule",
    cleaningStaleSchedules: "Cleaning stale schedule records",
    activating: "Activating schedule",
    completed: "Import completed",
  };
  const base = phaseLabels[phase] || "Processing schedule";
  return `${label}: ${base}${processedWrites > 0 ? ` (${processedWrites} writes completed)` : ""}.`;
}

function normalizeImportProgress(progress) {
  const normalized = {
    currentPhase: String(progress?.currentPhase || "processing"),
  };
  const numericFields = [
    "totalSourceRows",
    "normalizedEmployees",
    "unchangedDocuments",
    "createdDocuments",
    "updatedDocuments",
    "deletedDocuments",
    "staleDocuments",
    "processedWrites",
    "failedWrites",
    "phaseBatchesCommitted",
    "phaseEstimatedBytesCommitted",
    "elapsedMs",
  ];
  numericFields.forEach((field) => {
    const value = Number(progress?.[field]);
    if (Number.isFinite(value) && value >= 0) normalized[field] = value;
  });
  return normalized;
}

function makeRosterImportId(rosterType, contentHash) {
  const cleanType = normalizeRosterTypeKey(rosterType) || "schedule";
  const cleanHash = String(contentHash || "").replace(/[^a-fA-F0-9]/g, "").toLowerCase();
  return `${cleanType}_${cleanHash.slice(0, 24) || crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
}

async function processOneDriveQueueJob(jobRef, jobData) {
  const jobId = jobRef.id;
  const classification = classifyOneDriveFile({
    fileName: jobData.originalFileName || jobData.fileName || "",
    rosterTypeHint: jobData.rosterType || "",
  });
  logOneDriveClassification('queue_job', classification);
  const fileName = classification.fileName || fallbackWebhookFileName(jobData.originalFileName || jobData.fileName, jobData.rosterType);
  const rosterType = classification.rosterType || normalizeRosterTypeKey(jobData.rosterType);
  const fileHash = String(jobData.fileHash || "").trim();
  const storagePath = String(jobData.storagePath || "").trim();
  const eventId = String(jobData.eventId || "").trim();
  const attemptsSoFar = Number(jobData.attempts || 0);
  const forceSync = jobData.forceSync === true;
  const nextAttemptAt = jobData.nextAttemptAt;
  const nextAttemptDate = typeof nextAttemptAt?.toDate === "function" ? nextAttemptAt.toDate() : null;

  if (nextAttemptDate && nextAttemptDate.getTime() > Date.now()) {
    return { processed: false, reason: "waiting_backoff" };
  }

  if (!rosterType || !isSupportedOneDriveRosterType(rosterType)) {
    const message = "Queued file is unsupported and was skipped before import.";
    await jobRef.set({
      status: "skipped",
      error: message,
      lastError: message,
      finishedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    await updateOneDriveEvent(eventId, {
      status: "skipped",
      message,
      finishedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return { processed: true, status: "skipped", reason: "unsupported_file" };
  }

  const { ref: settingsRef, data: settings } = await getOneDriveSyncSettings();
  const syncOwnerId = String(settings.updatedBy || settings.lastRequestedBy || "").trim();
  const { acquired, settings: lockedSettings } = await acquireOneDriveImportLease({
    db,
    admin,
    settingsRef,
    jobId,
    fileName,
    rosterType,
    eventId,
  });

  if (!acquired) {
    return { processed: false, reason: "lock_active" };
  }

  let lastImportProgress = { currentPhase: "downloading", processedWrites: 0, failedWrites: 0 };
  let scheduleActivated = false;
  const reportImportProgress = async (progress) => {
    lastImportProgress = {
      ...lastImportProgress,
      ...normalizeImportProgress(progress),
    };
    const message = importPhaseMessage(rosterType, lastImportProgress);
    const progressPatch = {
      ...lastImportProgress,
      status: lastImportProgress.currentPhase === "completed" ? "done" : "importing",
      message,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    await Promise.all([
      jobRef.set(progressPatch, { merge: true }),
      updateOneDriveEvent(eventId, progressPatch),
      settingsRef.set({
        lastStatus: lastImportProgress.currentPhase === "completed" ? "Imported" : "Importing",
        lastMessage: message,
        currentPhase: lastImportProgress.currentPhase,
        processedWrites: Number(lastImportProgress.processedWrites || 0),
        failedWrites: Number(lastImportProgress.failedWrites || 0),
        importLockUntil: admin.firestore.Timestamp.fromMillis(Date.now() + 12 * 60 * 1000),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true }),
    ]);
  };

  try {
    await reportImportProgress({ currentPhase: "downloading" });
    const fileContentBase64 = await downloadOneDrivePayloadAsBase64(storagePath);
    const contentHash = hashOneDriveWorkbookContent(fileContentBase64);
    const effectiveSettings = lockedSettings || settings;

    const matchesProcessed = matchesProcessedOneDriveFile(effectiveSettings, rosterType, fileHash, contentHash);
    const certificationRequired = !forceSync && matchesProcessed
      && await needsOneDriveCertificationImport({db, rosterType});
    const importDecision = decideOneDriveQueueImport({
      forceSync: forceSync || certificationRequired,
      matchesProcessed,
    });
    if (!importDecision.shouldImport) {
      const message = "Workbook content matches the last processed version. Skipped before roster reads.";

      await Promise.all([
        jobRef.set({
          status: "skipped",
          skipReason: "unchanged_content",
          contentHash,
          forceSync,
          finishedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          storagePath: "",
        }, { merge: true }),
        updateOneDriveEvent(eventId, {
          status: "unchanged_skipped",
          message,
          contentHash,
          forceSync,
          finishedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }),
        settingsRef.set({
          lastStatus: "No changes",
          lastMessage: message,
          lastFileName: fileName,
          lastFileHash: fileHash,
          ...buildOneDriveContentBaselinePatch(rosterType, contentHash),
          currentFileName: "",
          currentRosterType: rosterType,
          lastProcessedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true }),
      ]);

      await deleteOneDrivePayload(storagePath);
      return { processed: true, status: "skipped", reason: "unchanged_content" };
    }

    await jobRef.set({
      status: "importing",
      attempts: attemptsSoFar + 1,
      contentHash,
      forceSync,
      startedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    await updateOneDriveEvent(eventId, {
      status: "importing",
      message: "Queued file is now importing.",
      startedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const result = await importOneDriveSupportedFile({
      fileName,
      fileContentBase64,
      rosterType,
      source: "onedrive",
      importId: makeRosterImportId(rosterType, contentHash),
      onProgress: reportImportProgress,
    });
    scheduleActivated = true;

    await finalizeOneDriveImportSuccess({
      settingsRef,
      settingsSnapshot: lockedSettings || settings,
      eventId,
      fileName,
      fileHash,
      contentHash,
      rosterTypeHint: rosterType,
      result,
    });

    // Import success is not a certificate. It is one trusted receipt; the
    // publisher independently reads back all six imports and all roster areas.
    if (NEW_EVENT_SOURCE_PROVENANCE_CAPTURE_ENABLED && result.newEventSourceGeneration) {
      // OneDrive import success is independent of new-Event source certification.
      // A concurrent import or changed directory keeps the new search closed,
      // but must not reclassify a valid, already-completed original import as failed.
      try {
        await recordTrustedImport({db,source:'onedrive',type:rosterType,
          contentHash,result,importId:makeRosterImportId(rosterType,contentHash),
          sourceWorkbookSha256:require('node:crypto').createHash('sha256')
            .update(Buffer.from(fileContentBase64,'base64')).digest('hex'),
          sourceGeneration:result.newEventSourceGeneration});
        const sealKey=keyFromEnv('DUTYSYNC_NEW_EVENT_IMPORT_SEAL_KEY');
        if (sealKey) await createTrustedIndexOrchestrator({db,sealKey}).certifyAndPublish();
      } catch(error) {
        console.warn('New Event index unavailable until trusted source review.',
          String(error?.code||'source_not_certified').slice(0,80));
      }
    }

    await jobRef.set({
      status: "done",
      contentHash,
      finishedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      storagePath: "",
      resultSummary: {
        rosterType: result.rosterType || result.importKind || rosterType,
        employeesCount: result.employeesCount,
        errorsCount: result.errorsCount,
        warningsCount: result.warningsCount,
        message: result.message,
      },
    }, { merge: true });

    await deleteOneDrivePayload(storagePath);
    return { processed: true, status: "done" };
  } catch (caught) {
    const error = caught instanceof Error ? caught : new Error(String(caught || "Schedule import failed."));
    if (isPersonnelFileImportPausedError(error)) {
      const message = String(error.publicMessage || error.message || "Personnel File import is paused.");
      await Promise.all([
        jobRef.set({
          status: "skipped",
          skipReason: "personnel_file_import_paused",
          finishedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          storagePath: "",
        }, { merge: true }),
        updateOneDriveEvent(eventId, {
          status: "skipped",
          message,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }),
      ]);
      await deleteOneDrivePayload(storagePath);
      return { processed: true, status: "skipped", reason: "personnel_file_import_paused" };
    }
    error.importPhase = lastImportProgress.currentPhase;
    error.processedWrites = Number(lastImportProgress.processedWrites || 0);
    error.failedWrites = Math.max(1, Number(lastImportProgress.failedWrites || 0));
    if (!error.publicMessage) {
      const safeDetail = error.safeMessage ? ` ${String(error.safeMessage).trim()}` : "";
      error.publicMessage = scheduleActivated
        ? `${String(rosterType || "Schedule").toUpperCase()} schedule data was activated, but final import status could not be completed.${safeDetail} Retry will reconcile the status without duplicate schedule documents.`
        : `${String(rosterType || "Schedule").toUpperCase()} import failed during ${lastImportProgress.currentPhase} after ${error.processedWrites} writes.${safeDetail} The active schedule pointer was not changed; retry will resume safely.`;
    }
    console.error("[roster-import-failed]", {
      jobId,
      rosterType,
      phase: lastImportProgress.currentPhase,
      scheduleActivated,
      processedWrites: error.processedWrites,
      code: error?.code || "",
      message: error?.message || String(error),
      stack: error?.stack || "",
    });
    const shouldRetry = isDeadlineExceededError(error) && attemptsSoFar + 1 < 3;

    if (shouldRetry) {
      await jobRef.set({
        status: "queued",
        attempts: attemptsSoFar + 1,
        nextAttemptAt: admin.firestore.Timestamp.fromMillis(Date.now() + 5 * 60 * 1000),
        lastError: normalizeSyncFailureMessage(error),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });

      await finalizeOneDriveImportFailure({
        settingsRef,
        syncOwnerId,
        eventId,
        fileName,
        fileHash,
        rosterType,
        error,
        retryScheduled: true,
        progress: lastImportProgress,
      });
      return { processed: true, status: "retry_queued" };
    }

    await jobRef.set({
      status: "failed",
      attempts: attemptsSoFar + 1,
      lastError: normalizeSyncFailureMessage(error),
      finishedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    await finalizeOneDriveImportFailure({
      settingsRef,
      syncOwnerId,
      eventId,
      fileName,
      fileHash,
      rosterType,
      error,
      retryScheduled: false,
      progress: lastImportProgress,
    });

    await deleteOneDrivePayload(storagePath);
    return { processed: true, status: "failed" };
  } finally {
    await releaseOneDriveImportLease({ db, admin, settingsRef, jobId });
  }
}

exports.requestOneDriveScheduleSync = functions.https.onCall(async (requestOrData, responseOrContext) => {
  const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
  const owner = await assertOwner(context, payload);
  const employeeId = String(payload.requestedByEmployeeId || owner.data.employeeId || owner.id || "").trim();
  const requestedByName = String(payload.requestedByName || owner.data.fullName || owner.data.employeeName || owner.data.name || employeeId || "").trim();
  const forceSync = payload.forceSync !== false;
  const rosterTypes = normalizeRosterTypeList(payload.rosterTypes || payload.rosterType);

  const { ref, data: settings } = await getOneDriveSyncSettings();
  if (settings.enabled !== true) {
    throw new functions.https.HttpsError("failed-precondition", "OneDrive sync is not enabled.");
  }

  await ref.set({
    lastStatus: forceSync ? "Force sync requested" : "Sync requested",
    lastMessage: forceSync
      ? "Owner requested a force sync. The next webhook can bypass cooldown once."
      : "Waiting for Power Automate or backend worker to send the latest OneDrive files.",
    lastRequestedAt: admin.firestore.FieldValue.serverTimestamp(),
    lastRequestedBy: employeeId,
    lastRequestedByName: requestedByName,
    forceSyncPending: forceSync,
    forceSyncRequestedAt: forceSync ? admin.firestore.FieldValue.serverTimestamp() : null,
    forceSyncRequestedBy: forceSync ? employeeId : "",
    forceSyncRequestedByName: forceSync ? requestedByName : "",
    forceSyncRosterTypes: forceSync ? rosterTypes : [],
    pendingRosterTypes: rosterTypes,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  await db.collection("oneDriveScheduleSyncRequests").add({
    status: forceSync ? "force_requested" : "requested",
    requestedBy: employeeId,
    requestedByName,
    forceSync,
    rosterTypes,
    folderUrl: String(settings.folderUrl || ""),
    folderName: String(settings.folderName || ""),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  return { ok: true, rosterTypes };
});


// Only the canonical server-controlled state selects a coordinated route.
let scheduleCutoverDispatch;
function scheduleCutoverBridge() {
  if (!scheduleCutoverDispatch) {
    const {createCutoverEntrypointBridge} = require('./cutoverEntrypointBridge.cjs');
    scheduleCutoverDispatch = createCutoverEntrypointBridge({
      db,
      httpsError: (code, message) => new functions.https.HttpsError(code, message),
      loadRuntime: require('./scheduleCutoverRuntimeBindings.cjs').createRuntimeLoader({
        db, admin, classify: classifyOneDriveFile, hashWorkbook: hashOneDriveWorkbookContent,
        roster: require('./rosterSync'), staff: require('./staffDirectorySync'),
        personnel: require('./personnelFileSync'), lease: require('./rosterImportLease'),
        principalHasCurrentAccess: require('./employeeDirectoryRead').principalHasCurrentAccess,
        normalizeRole, extractOneDrivePayloadFiles, xlsx: require('xlsx'),
        periodDates: require('./newEventOfficialPeriod').assertOfficialPeriodDates,
        driveRead: require('./coordinatedGoogleDriveIntake.cjs').runtimeRead,
        canonicalDriveFolderId: require('./coordinatedGoogleDriveIntake.cjs').folderFor('cc'),
        readPrivateDriveWriterToken: require('./driveWriterTokenReader.cjs').createDriveWriterTokenReader({
          googleAuth: new (require('google-auth-library').GoogleAuth)({
            scopes: ['https://www.googleapis.com/auth/cloud-platform'],
          }),
        }),
        bucketFor: name => admin.storage().bucket(name),
        readPowerAutomateSnapshot: require('./powerAutomateTransport.cjs').createPowerAutomateTransport({
          googleAuth: new (require('google-auth-library').GoogleAuth)(),
        }),
        readGraphToken: require('./graphTokenReader.cjs').createGraphTokenReader({
          googleAuth: new (require('google-auth-library').GoogleAuth)({
            scopes: ['https://www.googleapis.com/auth/cloud-platform'],
          }),
        }),
      }),
    });
  }
  return scheduleCutoverDispatch;
}

exports.importScheduleManually = functionsV1
  .runWith({ timeoutSeconds: 540, memory: '1GB' })
  .https.onCall(async (data, context) => {
    const payload = data && data.data ? data.data : data || {};
    const uploader = await assertRosterUploader(context, payload);

    const fileName = String(payload.fileName || '').trim();
    const fileContentBase64 = String(payload.fileContentBase64 || '').trim();
    const rosterTypeHint = String(payload.rosterTypeHint || payload.rosterType || '').trim();

    if (!fileName || !fileContentBase64) {
      throw new functions.https.HttpsError('invalid-argument', 'File name and file content are required.');
    }

    const versioned = await scheduleCutoverBridge().manual(uploader, () =>
      require('./scheduleCutoverRouteSupport.cjs').decodeManualUpload(
        uploader, payload, fileName, fileContentBase64, rosterTypeHint, functions.https.HttpsError
      ));
    if (versioned !== null) return { coordinatorContract: 'v1', result: versioned };

    const manualClassification = classifyOneDriveFile({ fileName, rosterTypeHint });
    logOneDriveClassification('manual_upload', manualClassification);
    const manualRosterType = manualClassification.rosterType;

    if (!manualRosterType || !isSupportedOneDriveRosterType(manualRosterType)) {
      throw new functions.https.HttpsError(
        'invalid-argument',
        `${manualClassification.fileName || fileName}: file name is not supported. Use Staff Data, Orientee Data, Personnel Files, Admin, CC, GC, or Ambulatory schedule files.`
      );
    }

    const uploadedByName = String(
      uploader.data.fullName ||
      uploader.data.employeeName ||
      uploader.data.name ||
      uploader.data.email ||
      uploader.id ||
      'Manual Upload'
    ).trim();
    const uploadedByEmployeeId = String(uploader.data.employeeId || uploader.id || '').trim();
    const eventRef = db.collection('oneDriveScheduleSyncEvents').doc();
    const manualJobId = `manual_${eventRef.id}`;
    let manualSettingsRef = null;
    let manualLeaseAcquired = false;

    try {
      await eventRef.set({
        fileName,
        rosterType: manualRosterType,
        source: 'manual_upload',
        status: 'queued',
        message: 'Manual upload received. Import is queued.',
        uploadedByName,
        uploadedByEmployeeId,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });

      const manualSettings = await getOneDriveSyncSettings();
      manualSettingsRef = manualSettings.ref;
      const lease = await acquireOneDriveImportLease({
        db,
        admin,
        settingsRef: manualSettingsRef,
        jobId: manualJobId,
        fileName,
        rosterType: manualRosterType,
        eventId: eventRef.id,
      });
      if (!lease.acquired) {
        throw new functions.https.HttpsError(
          "aborted",
          "Another schedule import is active. Try again after it finishes."
        );
      }
      manualLeaseAcquired = true;

      await eventRef.set({
        status: 'importing',
        message: 'Manual upload is importing.',
        startedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });

      const result = await importOneDriveSupportedFile({
        fileName,
        fileContentBase64,
        rosterType: manualRosterType || rosterTypeHint,
        source: 'manual_upload',
        uploadedByName,
        uploadedByEmployeeId,
        importId: makeRosterImportId(
          manualRosterType,
          hashOneDriveWorkbookContent(fileContentBase64)
        ),
        onProgress: async (progress) => {
          const normalizedProgress = normalizeImportProgress(progress);
          await eventRef.set({
            ...normalizedProgress,
            status: normalizedProgress.currentPhase === "completed" ? "done" : "importing",
            message: importPhaseMessage(manualRosterType, normalizedProgress),
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          }, { merge: true });
        },
      });

      await eventRef.set({
        rosterType: normalizeRosterTypeKey(result?.rosterType || manualRosterType || rosterTypeHint || ''),
        status: 'done',
        message: String(result?.message || 'Import completed.'),
        result,
        importedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });

      return {
        ok: true,
        result,
      };
    } catch (error) {
      const personnelImportPaused = isPersonnelFileImportPausedError(error);
      await eventRef.set({
        rosterType: manualRosterType,
        status: personnelImportPaused ? 'skipped' : 'failed',
        message: normalizeSyncFailureMessage(error),
        ...(personnelImportPaused
          ? { skipReason: 'personnel_file_import_paused', skippedAt: admin.firestore.FieldValue.serverTimestamp() }
          : { failedAt: admin.firestore.FieldValue.serverTimestamp() }),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      console.log('importScheduleManually error:', error?.message || error);
      if (error instanceof functions.https.HttpsError) throw error;
      if (personnelImportPaused) {
        throw new functions.https.HttpsError('failed-precondition', normalizeSyncFailureMessage(error));
      }
      throw new functions.https.HttpsError(
        'internal',
        normalizeSyncFailureMessage(error)
      );
    } finally {
      if (manualLeaseAcquired && manualSettingsRef) {
        await releaseOneDriveImportLease({
          db,
          admin,
          settingsRef: manualSettingsRef,
          jobId: manualJobId,
        });
      }
    }
  });

function pickOneDriveFileName(body) {
  const files = Array.isArray(body?.files) ? body.files : [];
  return String(
    body?.fileName ||
    body?.name ||
    body?.file?.name ||
    body?.file?.fileName ||
    body?.filePath ||
    body?.path ||
    body?.["{FilenameWithExtension}"] ||
    body?.["File name with extension"] ||
    (typeof body?.file === "string" ? body.file : "") ||
    (files[0] && (files[0].fileName || files[0].name || files[0].path)) ||
    ""
  ).trim();
}

function pickOneDriveFileContent(body) {
  const files = Array.isArray(body?.files) ? body.files : [];
  return (
    body?.fileContentBase64 ||
    body?.contentBase64 ||
    body?.base64 ||
    body?.fileContent ||
    body?.content ||
    body?.file?.fileContentBase64 ||
    body?.file?.contentBase64 ||
    (files[0] && (files[0].fileContentBase64 || files[0].contentBase64 || files[0].content)) ||
    ""
  );
}

function extractOneDrivePayloadFiles(body) {
  const files = Array.isArray(body?.files) ? body.files : [];
  const candidates = files.map((file) => ({
    fileName: String(file?.fileName || file?.name || file?.path || file?.["{FilenameWithExtension}"] || "").trim(),
    fileContentBase64: file?.fileContentBase64 || file?.contentBase64 || file?.base64 || file?.fileContent || file?.content || "",
    fileHash: String(file?.fileHash || file?.hash || "").trim(),
    rosterType: String(file?.rosterType || file?.scheduleType || file?.type || "").trim(),
  })).filter((file) => file.fileName || file.fileContentBase64);

  const singleName = pickOneDriveFileName(body);
  const singleContent = pickOneDriveFileContent(body);
  if (singleName || singleContent) {
    candidates.unshift({
      fileName: singleName,
      fileContentBase64: singleContent,
      fileHash: String(body?.fileHash || body?.hash || "").trim(),
      rosterType: String(body?.rosterType || body?.scheduleType || body?.type || "").trim(),
    });
  }

  const seen = new Set();
  return candidates.filter((file) => {
    const key = `${file.fileName}|${String(file.fileContentBase64 || "").slice(0, 24)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function pickOneDrivePayloadFile(body) {
  const candidates = extractOneDrivePayloadFiles(body);
  if (!candidates.length) return { fileName: "", fileContentBase64: "", fileHash: "" };
  const personnel = candidates.find((file) => isPersonnelFileName(file.fileName) && String(file.fileContentBase64 || "").trim());
  return personnel || candidates[0];
}



function isOneDriveHealthCheckPayload(body, fileName, fileContentBase64) {
  const content = String(fileContentBase64 || "").trim();
  if (content) return false;
  const name = String(fileName || "").trim().toLowerCase();
  const marker = String(body?.event || body?.eventType || body?.type || "").trim().toLowerCase();
  const explicitFlag = body?.healthCheck === true || body?.isHealthCheck === true;
  return explicitFlag ||
    marker.includes("health") ||
    marker.includes("heartbeat") ||
    name.includes("health") ||
    name.includes("heartbeat") ||
    name.includes("ping");
}

function normalizeSyncFailureMessage(error) {
  if (error?.publicMessage) return String(error.publicMessage).slice(0, 300);
  if (error?.safeMessage) return String(error.safeMessage).slice(0, 300);
  const raw = String(error?.message || "Could not process OneDrive webhook");
  const lower = raw.toLowerCase();
  if (
    lower.includes("invalid-personnel-file") ||
    lower.includes("personnel file import failed") ||
    lower.includes("diagnostics:") ||
    lower.includes("normalizedheaders") ||
    lower.includes("first5rowspreview") ||
    lower.includes("detectedcolumns") ||
    lower.includes("could not find kfmc id") ||
    lower.includes("expiry date headers")
  ) {
    return PERSONNEL_FILE_INVALID_MESSAGE;
  }
  if (lower.includes("deadline_exceeded") || lower.includes("deadline exceeded")) {
    return "Sync timed out while processing a large schedule. DutySync will retry on the next cycle. If this repeats, use per-roster sync (CC/GC/Ambulatory/Admin) instead of full sync.";
  }
  return raw.slice(0, 900);
}

function fallbackWebhookFileName(fileName, rosterType) {
  const clean = String(fileName || "").trim();
  if (clean) return clean;
  if (normalizeRosterTypeKey(rosterType) === "personnel_file") return "Personnel File.xlsx";
  if (normalizeRosterTypeKey(rosterType) === STAFF_DATA_ROSTER_TYPE) return "Staff Data.xlsx";
  if (normalizeRosterTypeKey(rosterType) === ORIENTEE_DATA_ROSTER_TYPE) return "Orientee Data.xlsx";
  const type = String(rosterType || "unknown").toUpperCase();
  return `${type}-schedule.xlsx`;
}

exports.oneDriveScheduleWebhook = onRequest({ timeoutSeconds: 300, memory: "512MiB" }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "POST required" });
    return;
  }

  let syncOwnerId = "";

  try {
    const { ref, data: settings } = await getOneDriveSyncSettings();
    syncOwnerId = String(settings.updatedBy || settings.lastRequestedBy || "").trim();
    const expectedSecret = String(settings.webhookSecret || "").trim();
    const suppliedSecret = getSyncSecretFromRequest(req);

    if (!expectedSecret || suppliedSecret !== expectedSecret) {
      res.status(403).json({ ok: false, error: "Invalid secret" });
      return;
    }

    if (settings.enabled !== true) {
      await ref.set({
        lastStatus: "Paused",
        lastMessage: "Webhook received, but OneDrive sync is paused.",
        lastWebhookAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      res.status(409).json({ ok: false, error: "Sync paused" });
      return;
    }

    const body = req.body || {};
    const payloadFiles = extractOneDrivePayloadFiles(body);
    if (Array.isArray(body.files) && body.files.length > 1 && payloadFiles.length > 1) {
      const forceSync = settings.forceSyncPending === true || String(body.forceSync || "").toLowerCase() === "true";
      const forcedRosterTypes = normalizeRosterTypeList(settings.forceSyncRosterTypes);
      const seenAttempts = new Set();
      const queuedJobs = [];
      const skippedFiles = [];
      const learnedContentHashByType = {};

      for (const payload of payloadFiles) {
        const rawFileName = String(payload.fileName || "").trim();
        const fileContentBase64 = payload.fileContentBase64 || "";
        const classification = classifyOneDriveFile({
          fileName: rawFileName,
          rosterTypeHint: payload.rosterType || body.rosterType || "",
        });
        logOneDriveClassification('webhook_multiple', classification);
        const rosterType = classification.rosterType;
        const fileName = classification.fileName || rawFileName || "Unknown file";

        if (isOneDriveHealthCheckPayload(body, rawFileName, fileContentBase64)) {
          skippedFiles.push({ fileName, rosterType, reason: "healthcheck" });
          continue;
        }

        if (!rawFileName) {
          skippedFiles.push({ fileName: "Unknown file", rosterType: "", reason: "missing_file_name" });
          continue;
        }

        if (!rosterType || !isSupportedOneDriveRosterType(rosterType)) {
          skippedFiles.push({ fileName, rosterType: "", reason: "unsupported_file" });
          continue;
        }

        const fileHash = String(payload.fileHash || hashBase64Content(fileContentBase64)).trim();
        const contentHash = hashOneDriveWorkbookContent(fileContentBase64);
        const attemptKey = `${rosterType}|${contentHash || fileHash}`;
        if (seenAttempts.has(attemptKey)) {
          skippedFiles.push({ fileName, rosterType, reason: "duplicate_in_payload" });
          continue;
        }
        seenAttempts.add(attemptKey);

        const isForceForThisRoster = forceSync && (!forcedRosterTypes.length || forcedRosterTypes.includes(rosterType));
        const isTypedDirectoryOrPersonnel = isPersonnelRosterType(rosterType) || isDirectoryDataRosterType(rosterType);
        const isDuplicateFile = Boolean(fileContentBase64 && matchesProcessedOneDriveFile(
          settings,
          rosterType,
          fileHash,
          contentHash,
          !isTypedDirectoryOrPersonnel,
        ));

        const typedSkip = getOneDrivePersonnelSkip(settings, rosterType, fileHash, contentHash, isForceForThisRoster)
          || getOneDriveDirectoryDataSkip(settings, rosterType, fileHash, contentHash, isForceForThisRoster);
        if (typedSkip) {
          if (contentHash && shouldPersistOneDriveContentBaselineForSkip(typedSkip.reason)) {
            learnedContentHashByType[rosterType] = contentHash;
          }
          skippedFiles.push({
            fileName,
            rosterType,
            reason: typedSkip.reason,
            status: typedSkip.status,
            statusLabel: typedSkip.statusLabel,
            message: typedSkip.message,
          });
          continue;
        }

        const certificationRequired = isDuplicateFile && !isForceForThisRoster
          && await needsOneDriveCertificationImport({db, rosterType});
        if (isDuplicateFile && !isForceForThisRoster && !certificationRequired) {
          if (contentHash) {
            learnedContentHashByType[rosterType] = contentHash;
          }
          skippedFiles.push({ fileName, rosterType, reason: "unchanged" });
          continue;
        }

        if (fileContentBase64 && (contentHash || fileHash) && !isForceForThisRoster) {
          const queuedMatch = await findExistingQueuedOneDriveJob({ fileHash, contentHash, rosterType });
          if (queuedMatch) {
            skippedFiles.push({ fileName, rosterType, reason: "already_queued", queueJobId: queuedMatch.id });
            continue;
          }
        }

        const eventRef = await db.collection("oneDriveScheduleSyncEvents").add({
          fileName,
          originalFileName: rawFileName || fileName,
          rosterType,
          fileHash,
          contentHash,
          fileCount: payloadFiles.length,
          source: "power_automate",
          status: fileContentBase64 ? "received" : "received_without_content",
          message: fileContentBase64
            ? "File content received. Added to DutySync import queue."
            : "Webhook received. Send fileContentBase64 from Power Automate to enable automatic import.",
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        if (!fileContentBase64) {
          skippedFiles.push({ fileName, rosterType, reason: "missing_content", eventId: eventRef.id });
          continue;
        }

        const storagePath = await uploadOneDrivePayloadToStorage({
          fileName,
          rosterType,
          fileHash,
          contentHash,
          fileContentBase64,
        });

        const queueRef = await getOneDriveQueueCollection().add({
          eventId: eventRef.id,
          fileName,
          originalFileName: rawFileName || fileName,
          rosterType,
          fileHash,
          contentHash,
          forceSync: isForceForThisRoster,
          storagePath,
          status: "queued",
          attempts: 0,
          source: "power_automate",
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });

        await eventRef.set({
          status: "queued",
          queueJobId: queueRef.id,
          message: "File content received. Added to DutySync import queue.",
          forceSync: isForceForThisRoster,
        }, { merge: true });

        queuedJobs.push({ eventId: eventRef.id, queueJobId: queueRef.id, fileName, rosterType });
      }

      const latestSkippedWithMessage = [...skippedFiles].reverse().find((item) => item && item.message);

      await ref.set({
        lastStatus: queuedJobs.length ? "Queued" : (latestSkippedWithMessage?.statusLabel || "No changes"),
        lastMessage: queuedJobs.length
          ? `${queuedJobs.length} file(s) added to the DutySync import queue.`
          : (latestSkippedWithMessage?.message || "Webhook received, but no supported changed files needed import."),
        lastFileName: queuedJobs[queuedJobs.length - 1]?.fileName || skippedFiles[skippedFiles.length - 1]?.fileName || "",
        lastWebhookAt: admin.firestore.FieldValue.serverTimestamp(),
        lastWebhookEventId: queuedJobs[queuedJobs.length - 1]?.eventId || "",
        currentFileName: queuedJobs[queuedJobs.length - 1]?.fileName || "",
        currentRosterType: queuedJobs[queuedJobs.length - 1]?.rosterType || "",
        pendingRosterTypes: queuedJobs.map((job) => job.rosterType),
        ...(Object.keys(learnedContentHashByType).length
          ? { lastContentHashByRosterType: learnedContentHashByType }
          : {}),
        forceSyncPending: forceSync ? false : settings.forceSyncPending === true,
        forceSyncRequestedAt: forceSync ? null : (settings.forceSyncRequestedAt || null),
        forceSyncRequestedBy: forceSync ? "" : String(settings.forceSyncRequestedBy || ""),
        forceSyncRequestedByName: forceSync ? "" : String(settings.forceSyncRequestedByName || ""),
        forceSyncRosterTypes: forceSync ? [] : normalizeRosterTypeList(settings.forceSyncRosterTypes),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });

      res.json({
        ok: true,
        status: queuedJobs.length ? "queued_multiple" : "skipped_multiple",
        queuedCount: queuedJobs.length,
        queuedJobs,
        skippedFiles,
      });
      return;
    }

    const payloadFile = pickOneDrivePayloadFile(body);
    const rawFileName = payloadFile.fileName || pickOneDriveFileName(body);
    const fileContentBase64 = payloadFile.fileContentBase64 || pickOneDriveFileContent(body);
    const classification = classifyOneDriveFile({
      fileName: rawFileName,
      rosterTypeHint: payloadFile.rosterType || body.rosterType || "",
    });
    logOneDriveClassification('webhook_single', classification);
    const rosterType = classification.rosterType;
    const fileName = classification.fileName || rawFileName || "Unknown file";
    if (isOneDriveHealthCheckPayload(body, rawFileName, fileContentBase64)) {
      await ref.set({
        lastStatus: "Ready",
        lastMessage: "Connection heartbeat received.",
        lastWebhookAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      res.json({ ok: true, status: "healthcheck_skipped" });
      return;
    }

    if (!rawFileName) {
      await ref.set({
        lastStatus: "Missing file name",
        lastMessage: "Webhook received file content without a file name. Update Power Automate to send fileName / FilenameWithExtension.",
        lastFileName: "Unknown file",
        lastWebhookAt: admin.firestore.FieldValue.serverTimestamp(),
        lastWebhookEventId: "",
        currentFileName: "",
        currentRosterType: "",
        pendingRosterTypes: [],
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      res.json({ ok: true, status: "missing_file_name", skippedFiles: [{ fileName: "Unknown file", reason: "missing_file_name" }] });
      return;
    }

    if (!rosterType || !isSupportedOneDriveRosterType(rosterType)) {
      await ref.set({
        lastStatus: "Unsupported file",
        lastMessage: "Webhook received, but the file name is not supported by DutySync OneDrive sync.",
        lastFileName: fileName,
        lastWebhookAt: admin.firestore.FieldValue.serverTimestamp(),
        lastWebhookEventId: "",
        currentFileName: "",
        currentRosterType: "",
        pendingRosterTypes: [],
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      res.json({ ok: true, status: "unsupported_file", skippedFiles: [{ fileName, reason: "unsupported_file" }] });
      return;
    }
    const fileHash = String(payloadFile.fileHash || body.fileHash || body.hash || hashBase64Content(fileContentBase64)).trim();
    const contentHash = hashOneDriveWorkbookContent(fileContentBase64);
    const files = Array.isArray(body.files) ? body.files : [];
    const forceSync = settings.forceSyncPending === true || String(body.forceSync || "").toLowerCase() === "true";
    const forcedRosterTypes = normalizeRosterTypeList(settings.forceSyncRosterTypes);
    const isForceForThisRoster = forceSync && (!forcedRosterTypes.length || (rosterType && forcedRosterTypes.includes(rosterType)));
    const processedAtByType = (settings.lastProcessedAtByRosterType && typeof settings.lastProcessedAtByRosterType === "object")
      ? settings.lastProcessedAtByRosterType
      : {};
    const cooldownKey = rosterType || "unknown";
    const isTypedDirectoryOrPersonnel = isPersonnelRosterType(rosterType) || isDirectoryDataRosterType(rosterType);
    const lastProcessedAtForType = processedAtByType[cooldownKey] || settings.lastProcessedAt || null;
    const isDuplicateFile = Boolean(fileContentBase64 && matchesProcessedOneDriveFile(
      settings,
      rosterType,
      fileHash,
      contentHash,
      !isTypedDirectoryOrPersonnel,
    ));

    const typedSkip = getOneDrivePersonnelSkip(settings, rosterType, fileHash, contentHash, isForceForThisRoster)
      || getOneDriveDirectoryDataSkip(settings, rosterType, fileHash, contentHash, isForceForThisRoster);
    if (fileContentBase64 && typedSkip) {
      const contentBaselinePatch = shouldPersistOneDriveContentBaselineForSkip(typedSkip.reason)
        ? buildOneDriveContentBaselinePatch(rosterType, contentHash)
        : {};
      await ref.set({
        lastStatus: typedSkip.statusLabel,
        lastMessage: typedSkip.message,
        lastFileName: fileName,
        lastFileHash: fileHash,
        ...contentBaselinePatch,
        lastWebhookAt: admin.firestore.FieldValue.serverTimestamp(),
        lastWebhookEventId: "",
        forceSyncPending: isForceForThisRoster ? false : settings.forceSyncPending === true,
        forceSyncRequestedAt: isForceForThisRoster ? null : (settings.forceSyncRequestedAt || null),
        forceSyncRequestedBy: isForceForThisRoster ? "" : String(settings.forceSyncRequestedBy || ""),
        forceSyncRequestedByName: isForceForThisRoster ? "" : String(settings.forceSyncRequestedByName || ""),
        forceSyncRosterTypes: isForceForThisRoster ? [] : normalizeRosterTypeList(settings.forceSyncRosterTypes),
        pendingRosterTypes: isForceForThisRoster ? [] : normalizeRosterTypeList(settings.pendingRosterTypes),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      res.json({
        ok: true,
        status: typedSkip.status,
        forced: isForceForThisRoster,
      });
      return;
    }

    const certificationRequired = fileContentBase64 && fileHash && isDuplicateFile && !isForceForThisRoster
      && await needsOneDriveCertificationImport({db, rosterType});
    if (fileContentBase64 && fileHash && isDuplicateFile && !isForceForThisRoster && !certificationRequired) {
      await ref.set({
        lastStatus: "No changes",
        lastMessage: isForceForThisRoster
          ? "Sync Now checked the latest file. It matches the last processed version, so DutySync skipped duplicate writes."
          : "The incoming file matches the last processed version. Skipping duplicate writes.",
        lastFileName: fileName,
        lastFileHash: fileHash,
        ...buildOneDriveContentBaselinePatch(rosterType, contentHash),
        lastWebhookAt: admin.firestore.FieldValue.serverTimestamp(),
        lastWebhookEventId: "",
        forceSyncPending: isForceForThisRoster ? false : settings.forceSyncPending === true,
        forceSyncRequestedAt: isForceForThisRoster ? null : (settings.forceSyncRequestedAt || null),
        forceSyncRequestedBy: isForceForThisRoster ? "" : String(settings.forceSyncRequestedBy || ""),
        forceSyncRequestedByName: isForceForThisRoster ? "" : String(settings.forceSyncRequestedByName || ""),
        forceSyncRosterTypes: isForceForThisRoster ? [] : normalizeRosterTypeList(settings.forceSyncRosterTypes),
        pendingRosterTypes: isForceForThisRoster ? [] : normalizeRosterTypeList(settings.pendingRosterTypes),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      res.json({
        ok: true,
        status: isForceForThisRoster ? "force_unchanged_skipped" : "unchanged_skipped",
        forced: isForceForThisRoster,
      });
      return;
    }

    if (fileContentBase64 && (contentHash || fileHash) && !isForceForThisRoster) {
      const queuedMatch = await findExistingQueuedOneDriveJob({ fileHash, contentHash, rosterType });
      if (queuedMatch) {
        await ref.set({
          lastStatus: "Queued",
          lastMessage: "This file is already waiting in the DutySync import queue.",
          lastFileName: fileName,
          lastFileHash: fileHash,
          lastContentHash: contentHash,
          lastWebhookAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        res.json({ ok: true, status: "already_queued", queueJobId: queuedMatch.id });
        return;
      }
    }

    if (!fileContentBase64 && !isForceForThisRoster && isWithinHours(lastProcessedAtForType, 2)) {
      await ref.set({
        lastStatus: "Cooldown skipped",
        lastMessage: "A schedule sync was already processed recently. Skipping this webhook to reduce duplicate writes.",
        lastFileName: fileName,
        lastFileHash: fileHash,
        lastWebhookAt: admin.firestore.FieldValue.serverTimestamp(),
        lastWebhookEventId: "",
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      res.json({ ok: true, status: "cooldown_skipped" });
      return;
    }

    const eventRef = await db.collection("oneDriveScheduleSyncEvents").add({
      fileName,
      originalFileName: rawFileName || fileName,
      rosterType,
      fileHash,
      contentHash,
      fileCount: files.length,
      source: "power_automate",
      status: fileContentBase64 ? "received" : "received_without_content",
      message: fileContentBase64
        ? "File content received. Added to DutySync import queue."
        : "Webhook received. Send fileContentBase64 from Power Automate to enable automatic import.",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await ref.set({
      lastStatus: fileContentBase64 ? "Queued" : "Webhook received",
      lastMessage: fileContentBase64
        ? "File received. DutySync will import it from the queue."
        : "OneDrive webhook is connected. Configure Power Automate to send file content.",
      lastFileName: fileName,
      lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
      lastWebhookEventId: eventRef.id,
      currentFileName: fileContentBase64 ? fileName : "",
      currentRosterType: fileContentBase64 ? (rosterType || "") : "",
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    if (!fileContentBase64) {
      await ref.set({
        lastStatus: "Webhook received",
        lastMessage: "OneDrive webhook is connected. Configure Power Automate to send file content.",
        lastFileName: fileName,
        lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        lastWebhookEventId: eventRef.id,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });

      res.json({ ok: true, eventId: eventRef.id, status: "received_without_content" });
      return;
    }

    const storagePath = await uploadOneDrivePayloadToStorage({
      fileName,
      rosterType,
      fileHash,
      contentHash,
      fileContentBase64,
    });

    const queueRef = await getOneDriveQueueCollection().add({
      eventId: eventRef.id,
      fileName,
      originalFileName: rawFileName || fileName,
      rosterType,
      fileHash,
      contentHash,
      forceSync: isForceForThisRoster,
      storagePath,
      status: "queued",
      attempts: 0,
      source: "power_automate",
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    await eventRef.set({
      status: "queued",
      queueJobId: queueRef.id,
      message: isForceForThisRoster
        ? "Sync Now file received. DutySync is importing it immediately."
        : "File content received. Added to DutySync import queue.",
      forceSync: isForceForThisRoster,
    }, { merge: true });

    if (isForceForThisRoster) {
      await ref.set({
        lastStatus: "Importing",
        lastMessage: "Sync Now file received. Importing immediately.",
        currentFileName: fileName,
        currentRosterType: rosterType || "",
        lastWebhookEventId: eventRef.id,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });

      const directResult = await processOneDriveQueueJob(queueRef, {
        eventId: eventRef.id,
        fileName,
        originalFileName: rawFileName || fileName,
        rosterType,
        fileHash,
        contentHash,
        forceSync: isForceForThisRoster,
        storagePath,
        status: "queued",
        attempts: 0,
        source: "power_automate",
      });

      if (directResult.processed) {
        res.json({
          ok: true,
          eventId: eventRef.id,
          queueJobId: queueRef.id,
          status: directResult.status === "done" ? "processed_now" : directResult.status,
          forced: true,
        });
        return;
      }

      const queuedAfterForceMessage = "Sync Now file was received, but another import is active. DutySync will process it from the queue.";
      await Promise.all([
        ref.set({
          lastStatus: "Queued",
          lastMessage: queuedAfterForceMessage,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true }),
        eventRef.set({
          status: "queued",
          message: queuedAfterForceMessage,
          forceSync: true,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true }),
      ]);

      res.json({
        ok: true,
        eventId: eventRef.id,
        queueJobId: queueRef.id,
        status: "queued_after_force",
        reason: directResult.reason || "not_processed",
        forced: true,
      });
      return;
    }

    res.json({ ok: true, eventId: eventRef.id, queueJobId: queueRef.id, status: "queued" });
    return;
  } catch (error) {
    console.log("oneDriveScheduleWebhook error:", error);
    try {
      const { ref } = await getOneDriveSyncSettings();
      await ref.set({
        lastStatus: "Import failed",
        lastMessage: normalizeSyncFailureMessage(error),
        lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        lastProcessedAt: admin.firestore.FieldValue.serverTimestamp(),
        forceSyncPending: false,
        forceSyncRequestedAt: null,
        forceSyncRequestedBy: "",
        forceSyncRequestedByName: "",
        forceSyncRosterTypes: [],
        pendingRosterTypes: [],
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      await createNotificationForUserIfNotRecentDuplicate(
        syncOwnerId,
        "Schedule sync failed",
        normalizeSyncFailureMessage(error).slice(0, 300),
        {
          type: "schedule_sync",
          targetType: "schedule_sync",
          targetId: "",
        }
      );
    } catch (statusError) {
      console.log("oneDriveScheduleWebhook status update error:", statusError);
    }
    res.status(500).json({ ok: false, error: "Could not process OneDrive webhook" });
  }
});

async function failStaleOneDriveImportingJobs() {
  const staleAfterMs = 8 * 60 * 1000;
  const now = Date.now();
  const snap = await getOneDriveQueueCollection().where("status", "==", "importing").limit(50).get();
  if (snap.empty) return 0;
  const settingsRef = db.collection("settings").doc("oneDriveScheduleSync");
  const failedCount = await db.runTransaction(async transaction => {
    const settings = (await transaction.get(settingsRef)).data() || {};
    const owner = String(settings.importLockJobId || "").trim();
    const expiry = typeof settings.importLockUntil?.toMillis === "function" ? settings.importLockUntil.toMillis() : 0;
    const ownerActive = !!owner && expiry > now;
    const current = await Promise.all(snap.docs.map(doc => transaction.get(doc.ref)));
    let count = 0, ownedStale = false, latestFileName = "", latestRosterType = "";
    for (const doc of current) {
      const data = doc.data() || {};
      if (!doc.exists || data.status !== "importing") continue;
      const startedAt = typeof data.startedAt?.toMillis === "function" ? data.startedAt.toMillis() : typeof data.updatedAt?.toMillis === "function" ? data.updatedAt.toMillis() : typeof data.createdAt?.toMillis === "function" ? data.createdAt.toMillis() : 0;
      if (!startedAt || now - startedAt < staleAfterMs || (ownerActive && doc.id === owner)) continue;
      const fileName = String(data.fileName || ""), rosterType = String(data.rosterType || ""), eventId = String(data.eventId || "");
      const message = "Import timed out or got stuck. DutySync marked it as failed automatically. Please retry this roster sync.";
      latestFileName = fileName; latestRosterType = rosterType; count++;
      if (doc.id === owner) ownedStale = true;
      transaction.set(doc.ref, {status:"failed",error:message,lastError:message,failedAt:admin.firestore.FieldValue.serverTimestamp(),finishedAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()}, {merge:true});
      if (eventId) transaction.set(db.collection("oneDriveScheduleSyncEvents").doc(eventId), {status:"failed",message,failedAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()}, {merge:true});
    }
    // Never clear another import's lock or pending Force Sync state. All reads
    // and the conditional cleanup share the same transaction as lease acquisition.
    if (count && !ownerActive && (!owner || ownedStale)) transaction.set(settingsRef, {
      lastStatus:"Import failed", lastMessage:latestFileName?`${latestFileName}: import timed out or got stuck. Please retry this roster sync.`:"A schedule import timed out or got stuck. Please retry the sync.",
      lastFileName:latestFileName,currentFileName:"",currentRosterType:latestRosterType,
      importLockJobId:"",importLockUntil:null,forceSyncPending:false,updatedAt:admin.firestore.FieldValue.serverTimestamp(),lastSyncAt:admin.firestore.FieldValue.serverTimestamp(),lastProcessedAt:admin.firestore.FieldValue.serverTimestamp(),
    },{merge:true});
    return count;
  });
  if(failedCount)console.log(`Marked ${failedCount} stale OneDrive importing job(s) as failed.`);
  return failedCount;
}
exports.processOneDriveScheduleSyncQueue = functionsV1
  .runWith({ timeoutSeconds: 300, memory: "1GB" })
  .pubsub
  .schedule('0 8-16/2 * * *').timeZone('Asia/Riyadh')
  .onRun(async () => {
    await failStaleOneDriveImportingJobs();
    const snap = await getOneDriveQueueCollection()
      .where("status", "==", "queued")
      .limit(12)
      .get();

    if (snap.empty) return null;

    const jobs = snap.docs
      .map((docSnap) => ({ ref: docSnap.ref, data: docSnap.data() || {} }))
      .sort((a, b) => {
        const aMs = typeof a.data.createdAt?.toDate === "function" ? a.data.createdAt.toDate().getTime() : 0;
        const bMs = typeof b.data.createdAt?.toDate === "function" ? b.data.createdAt.toDate().getTime() : 0;
        return aMs - bMs;
      });

    let importsAttempted = 0;
    for (const job of jobs) {
      const result = await processOneDriveQueueJob(job.ref, job.data);
      if (result.processed && result.reason !== "unchanged_content" && result.reason !== "unsupported_file") {
        importsAttempted += 1;
      }
      if (importsAttempted >= 4) break;
    }

    return null;
  });

// Google Drive: third transport into the existing server roster importer.
// Disabled at runtime unless explicitly enabled at release; no app credentials.
const googleDriveSchedule = require('./googleDriveScheduleSync').createGoogleDriveScheduleSync({
  recordImportReceipt: async (payload) => { if (NEW_EVENT_SOURCE_PROVENANCE_CAPTURE_ENABLED) return recordTrustedImport({ ...payload, db }); },

  db, admin,
  classify: classifyOneDriveFile,
  dispatch: importOneDriveSupportedFile,
  hashWorkbook: hashOneDriveWorkbookContent,
  matchProcessed: matchesProcessedOneDriveFile,
  decideImport: decideOneDriveQueueImport,
  makeImportId: makeRosterImportId,
  acquireLease: acquireOneDriveImportLease,
  releaseLease: releaseOneDriveImportLease,
  notify: (ownerId,type,code) => createNotificationForUserIfNotRecentDuplicate(ownerId, "Schedule sync failed", `Google Drive ${type}: ${code}`, {type:"schedule_sync",targetType:"schedule_sync",targetId:`google_${type}`}),
});
exports.googleDriveScheduleSyncApi = onCall({timeoutSeconds:540,memory:'1GiB',concurrency:1,maxInstances:1}, async request => {
  const payload=request.data||{};
  if(payload.viewAsPreview)throw new functions.https.HttpsError('permission-denied','View As cannot sync schedules.');
  const owner=await assertOwner(request,payload);
  const uid=String(owner.callerUid||'');
  if(!uid||uid.includes('/')||String(owner.data.authUid||'')!==uid)throw new functions.https.HttpsError('permission-denied','Owner account binding required.');
  const principal=(await db.collection('employeeAccessPrincipals').doc(uid).get()).data();
  if(!principalHasCurrentAccess(principal,uid)||String(principal.employeeDocumentId||'')!==owner.id||normalizeRole(principal.role)!=='owner')throw new functions.https.HttpsError('permission-denied','Current Owner access required.');
  try{
    if(payload.action==='status')return await googleDriveSchedule.status();
    if(payload.action==='configure'&&typeof payload.autoEnabled==='boolean')return await googleDriveSchedule.configure(payload.autoEnabled,String(owner.data.employeeId||owner.id));
    if(payload.action==='sync'&&typeof payload.type==='string'&&typeof payload.force==='boolean')return await googleDriveSchedule.sync({type:payload.type,force:payload.force,uploadedByName:'Google Drive Sync',uploadedByEmployeeId:String(owner.data.employeeId||owner.id)});
    throw new functions.https.HttpsError('invalid-argument','Invalid Google Drive request.');
  }catch(e){
    if(e instanceof functions.https.HttpsError)throw e;
    const code=String(e?.message||'');
    if(code==='SYNC_DISABLED')throw new functions.https.HttpsError('failed-precondition','Google Drive is not enabled on the server.');
    if(code==='ONE_DRIVE_AUTO_ACTIVE')throw new functions.https.HttpsError('failed-precondition','OneDrive automatic sync is enabled. Disable it before enabling Google Drive automatic sync.');
    throw new functions.https.HttpsError('failed-precondition','Google Drive request could not be completed.');
  }
});
exports.processGoogleDriveScheduleSync = onSchedule({schedule:'0 8-16/2 * * *',timeZone:'Asia/Riyadh',timeoutSeconds:540,memory:'1GiB',maxInstances:1,concurrency:1,retryCount:0},async()=>{await googleDriveSchedule.scheduled();});

// B138 isolated release export allowlist.
{const allow=new Set(["activateEmployeeAccount","activatePlanBaselineDraft","adjustTimeBalance","archiveAdvertisement","assignEducationalParticipants","backfillEmployeeAccessPrincipals","bookEducationalSession","cancelEducationalBooking","cancelEducationalEnrollment","cancelEducationalSession","cancelScheduledBroadcast","cancelTimeBackRequest","certifyNewEventEmployeeSearchIndex","checkInEducationalSession","claimCurrentDeviceAccountBinding","clearScheduleSyncFailureAlerts","clearScheduleSyncFailureAlertsHttp","closeStartedSwapRequests","commitLegacyTimeBalanceMigration","completeCoverageClaim","completeTimeBackRequest","confirmCoverageSchedulePlacement","createCoverageOpportunity","createSwapRequest","dailyEventFollowUpReminders","dailyOrienteeEducationMatchingReminder","dailyPersonnelWorkflowNotifications","decideCoverageClaim","decideEducationalAttendanceRequest","decideTimeBackRequest","deleteEducationalActivityDraft","deleteEmployeeAccount","deleteMyAccount","disableCurrentNotificationDevice","educationalAutoEnrollmentTask","educationalMandatoryAnnouncementTask","educationalSessionReminderTask","educatorHubApi","educatorSummativeApi","endEducationalSession","finalizeSwapDecision","getEducationalSessionQr","getManpowerFeatureAvailability","getMyNotificationHistory","getNotificationHealth","getSwapAutoApprovalSettings","importScheduleManually","issueManpowerNeededAt1300","listScheduledBroadcasts","loadAppControl","loadAvailableEducationalSessions","loadEducationTimeBalanceSettings","loadEducationalActivityBundle","loadEducationalActivityReport","loadEducationalNotRegisteredEmployees","loadEducationalOperationalOverview","loadEducationalSessionOperations","loadManagedEducationalActivities","loadMyEducationalBookings","loadMyTimeBalance","loadOperationsPulseReadModel","loadPlanBaselineControl","loadSpeakerEducationalActivities","loadStatsReminder0400","loadStatsReminder0645","loadStatsReminder1600","loadStatsReminder1845","loadTimeBackOptions","loadTimeBalanceHomeSummary","loadTimeBalanceManagement","manpowerOfficialCalendarApi","markNotificationRead","markTimeBackScheduled","mutateEmployeeDirectory","mutateLoadStatsShift","mutateManpowerVacationBooking","mutateShiftEventOperational","oneDriveScheduleWebhook","pauseAdvertisement","personnelFileControlApi","previewAppControlImpact","previewBroadcastRecipients","previewLegacyTimeBalanceMigration","processDailyClinicalProgressTimeoutTask","processOneDriveScheduleSyncQueue","processPushDeliveryReceipts","processScheduledBroadcastTask","processTraineeAttendanceAutoCheckoutTask","publishAdvertisement","publishAppControlPolicy","publishEducationalActivity","r3MutateClientWorkflow","rcaChallengesApi","readDashboardEventCoverage","readEducation9DCoverage","readEmployeeDirectory","readShiftEventAdministrativeClosures","reconcileDailyClinicalProgressTimeouts","regenerateEducationalSessionQr","registerEducationalCourse","registerKnownAppRelease","registerNotificationDevice","requestCoverageClaim","requestOneDriveScheduleSync","requestTimeBack","resetEmployeeTemporaryPassword","respondToSwap","resumeAdvertisement","reviewAccessRequest","rollbackAdvertisement","rollbackAppControlPolicy","saveAdvertisementDraft","saveAppControlDraft","saveEducationTimeBalanceSettings","saveEducationalActivityDraft","saveOperationsCapacityPeriod","saveTimeBalancePolicy","scheduleBroadcastNotification","searchNewEventEmployees","searchTimeBalanceEmployees","sendBroadcastNotification","sendEducationalMandatoryAnnouncement","setEducationalAttendanceOpen","setNotificationDeviceEnabled","setSwapAutoApprovalEnabled","stageEducationalSessionReminders","stagePlanBaselineOverride","startEducationalSession","submitAccessRequest","submitEducationalAttendanceRequest","submitManpowerNeededResponse","technicalSupportApi","traineeAttendanceApi","updateAdsSettings","updateCoverageOpportunity","updateEducationalActivityStatus","updateEducationalManualAttendance","updatePublishedEducationalActivity","validateActingSupervisorAccess","validateAppControlDraft","withdrawEducationalAttendanceRequest"]);for(const n of allow){if(typeof module.exports[n]!=='function')throw new Error('MISSING_RELEASE_EXPORT:'+n);}for(const n of Object.keys(module.exports)){if(!allow.has(n))delete module.exports[n];}}
