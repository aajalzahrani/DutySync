'use strict';
const { createRosterOperationScope } = require('./rosterOperationScope.cjs');

const crypto = require('crypto');
const { assessmentScheduleRef, createAssessmentPlan, verifyAssessmentPlan, resolveSubmissionSchedule } = require('./educationTimingPolicy');
const { TEMPLATE_VERSION, RATINGS, CRITERIA, calculateScore, percentageFromLegacy } = require('./educatorSummativeTemplateV1');
const {
  buildDutyRosterSnapshot,
  applyOperationalLocksToDutySnapshot,
  buildDutyContextForTrainee,
  collectEducation9DIdsFromDutySnapshot,
  resolveAccessDecision,
} = require('./educatorHub');
const { trainerReviewProjectionId, trainerReviewItemRef, writeTrainerReviewProjection } = require('./traineeReviewProjection');

const ROOT_COLLECTION = 'educatorHub';
const ROOT_DOCUMENT = 'training';
const QUEUE_LIMIT = 80;
const RECENT_FINALIZED_LIMIT = 30;
const MY_LIST_LIMIT = 20;
const DASHBOARD_LIMIT = 100;
const MAX_TEXT = 4000;
const PRECEPTOR_SEARCH_LIMIT = 20;
const MAX_REVIEW_HISTORY = 20;
const MAX_CRITERION_COMMENT = 200;

const DUTY_OPERATIONAL_LOCK_LIMIT = 320;

const SUMMATIVE_NOTIFICATIONS_ENABLED = true;
const STATUS = Object.freeze({
  PENDING_TRAINEE: 'pending_trainee_review',
  PENDING_FINAL: 'pending_final_approval',
  REVIEW_REQUESTED: 'review_requested',
  FINALIZED: 'finalized',
  REJECTED: 'rejected',
  DELETED: 'deleted',
});
const LEVELS = new Set(['beginner', 'intermediate', 'advanced']);
const DECISIONS = new Set(['accept', 'request_review']);
const RIYADH_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Riyadh', calendar: 'gregory', numberingSystem: 'latn',
  year: 'numeric', month: '2-digit', day: '2-digit',
});

function clean(value, max = 500) { return String(value == null ? '' : value).trim().replace(/\s+/g, ' ').slice(0, max); }
function cleanLong(value, max = MAX_TEXT) { return String(value == null ? '' : value).trim().slice(0, max); }
function cleanEmail(value) { return clean(value, 320).toLowerCase(); }
function normalizeRole(value) { return clean(value, 80).toLowerCase().replace(/[\s-]+/g, '_'); }
function normalizeEmployeeId(value, canonicalEmployeeId) {
  try { return canonicalEmployeeId(value); } catch { return clean(value, 120).replace(/^0+/, ''); }
}
function riyadhDateKey(now = new Date()) {
  const parts = RIYADH_FORMATTER.formatToParts(now);
  const values = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function stableTraineeKey(directoryId) {
  return crypto.createHash('sha256').update(clean(directoryId, 250).toLowerCase()).digest('hex').slice(0, 32);
}
function deterministicEvaluationId(uid, requestId) {
  return `sum_${crypto.createHash('sha256').update(`${clean(uid, 200)}|${clean(requestId, 180)}`).digest('hex').slice(0, 30)}`;
}
function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
function fingerprint(value) { return crypto.createHash('sha256').update(stableJson(value)).digest('hex'); }
function isIsoDate(value) { return /^\d{4}-\d{2}-\d{2}$/.test(clean(value, 20)); }
function finiteNumber(value, min, max, label) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw Object.assign(new Error(`${label} is invalid.`), { validationCode: 'invalid-number' });
  return n;
}
function roundScore(value) { return Math.round(Number(value || 0) * 100) / 100; }
function safeStatusLabel(status) {
  if (status === STATUS.PENDING_TRAINEE) return 'Awaiting Orientee';
  if (status === STATUS.PENDING_FINAL) return 'Final Approval';
  if (status === STATUS.REVIEW_REQUESTED) return 'Review Requested';
  if (status === STATUS.FINALIZED) return 'Approved';
  if (status === STATUS.REJECTED) return 'Rejected';
  if (status === STATUS.DELETED) return 'Deleted';
  return 'Evaluation';
}
function statusCounterField(status) {
  if (status === STATUS.PENDING_TRAINEE) return 'pendingTraineeReviewCount';
  if (status === STATUS.PENDING_FINAL) return 'pendingFinalApprovalCount';
  if (status === STATUS.REVIEW_REQUESTED) return 'reviewRequestedCount';
  if (status === STATUS.FINALIZED) return 'finalizedCount';
  if (status === STATUS.REJECTED) return 'rejectedCount';
  return '';
}
function nextOverview(current, fromStatus, toStatus) {
  const next = {
    pendingTraineeReviewCount: Math.max(0, Number(current?.pendingTraineeReviewCount || 0)),
    pendingFinalApprovalCount: Math.max(0, Number(current?.pendingFinalApprovalCount || 0)),
    reviewRequestedCount: Math.max(0, Number(current?.reviewRequestedCount || 0)),
    finalizedCount: Math.max(0, Number(current?.finalizedCount || 0)),
    rejectedCount: Math.max(0, Number(current?.rejectedCount || 0)),
    totalEvaluations: Math.max(0, Number(current?.totalEvaluations || 0)),
  };
  const fromField = statusCounterField(fromStatus);
  const toField = statusCounterField(toStatus);
  if (fromField) next[fromField] = Math.max(0, next[fromField] - 1);
  if (toField) next[toField] += 1;
  if (!fromStatus && toStatus) next.totalEvaluations += 1;
  return next;
}
function nextTraineeSummary(current, canonical, fromStatus, toStatus) {
  const counters = nextOverview(current || {}, fromStatus, toStatus);
  return {
    traineeKey: canonical.traineeKey,
    directoryId: canonical.directoryId,
    traineeName: canonical.traineeName,
    orienteeId: canonical.orienteeId,
    totalEvaluations: counters.totalEvaluations,
    pendingTraineeReviewCount: counters.pendingTraineeReviewCount,
    pendingFinalApprovalCount: counters.pendingFinalApprovalCount,
    reviewRequestedCount: counters.reviewRequestedCount,
    finalizedCount: counters.finalizedCount,
    rejectedCount: counters.rejectedCount,
    latestEvaluationDateKey: canonical.dateKey || clean(current?.latestEvaluationDateKey, 20),
    latestEvaluationUpdatedAtMs: Number(canonical.updatedAtMs || current?.latestEvaluationUpdatedAtMs || 0),
  };
}

function validateResponses(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const responses = {};
  for (const id of CRITERIA) {
    const rating = clean(source[id], 40).toLowerCase();
    if (!RATINGS.includes(rating)) throw Object.assign(new Error(`Rating is required for ${id}.`), { validationCode: 'rating-required' });
    responses[id] = rating;
  }
  if (Object.keys(source).some((id) => !CRITERIA.includes(id))) throw Object.assign(new Error('Evaluation contains an unsupported criterion.'), { validationCode: 'unknown-criterion' });
  return responses;
}
function validateCriterionComments(raw, responses) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const comments = {};
  if (Object.keys(source).some((id) => !CRITERIA.includes(id))) throw Object.assign(new Error('Evaluation contains a comment for an unsupported criterion.'), { validationCode: 'unknown-comment-criterion' });
  for (const id of CRITERIA) {
    const value = String(source[id] == null ? '' : source[id]).trim();
    if (value.length > MAX_CRITERION_COMMENT) throw Object.assign(new Error(`Comment for ${id} cannot exceed ${MAX_CRITERION_COMMENT} characters.`), { validationCode: 'comment-too-long' });
    const rating = responses[id];
    if ((rating === 'below_average' || rating === 'unacceptable') && !value) {
      throw Object.assign(new Error(`Comment is required for ${id}.`), { validationCode: 'low-rating-comment-required' });
    }
    if (value) comments[id] = value;
  }
  return comments;
}
function validateLevel(value) {
  const level = clean(value, 40).toLowerCase();
  if (!LEVELS.has(level)) throw Object.assign(new Error('Evaluation level is required.'), { validationCode: 'invalid-level' });
  return level;
}
function monthsBetweenIso(startIso, endIso) {
  const start = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean(startIso, 20));
  const end = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean(endIso, 20));
  if (!start || !end) return 0;
  let months = ((Number(end[1]) - Number(start[1])) * 12) + (Number(end[2]) - Number(start[2]));
  if (Number(end[3]) < Number(start[3])) months -= 1;
  return Math.max(0, Math.min(240, months));
}
function validateEvaluationDate(value, actorTodayDateKey) {
  const dateKey = clean(value, 20);
  if (!isIsoDate(dateKey)) throw Object.assign(new Error('Evaluation date is required.'), { validationCode: 'invalid-date' });
  if (dateKey > actorTodayDateKey) throw Object.assign(new Error('Evaluation date cannot be in the future.'), { validationCode: 'future-date' });
  return dateKey;
}
function validateContext(payload, actorTodayDateKey) {
  const dateKey = validateEvaluationDate(payload?.dateKey, actorTodayDateKey);
  const workloadHandled = finiteNumber(payload?.workloadHandled ?? 0, 0, 999, 'Workload handled');
  const workloadTotal = finiteNumber(payload?.workloadTotal ?? 0, 0, 999, 'Workload total');
  if (workloadTotal > 0 && workloadHandled > workloadTotal) throw Object.assign(new Error('Workload handled cannot exceed workload total.'), { validationCode: 'invalid-workload' });
  return {
    dateKey,
    shift: clean(payload?.shift, 80),
    section: clean(payload?.section, 120),
    category: clean(payload?.category, 120),
    unit: clean(payload?.unit, 120),
    preceptorEmployeeId: clean(payload?.preceptorEmployeeId, 120),
    workloadHandled,
    workloadTotal,
    workloadPercent: workloadTotal > 0 ? Math.round((workloadHandled / workloadTotal) * 100) : 0,
    totalMonths: finiteNumber(payload?.totalMonths ?? 0, 0, 240, 'Total months'),
    level: validateLevel(payload?.level),
  };
}
function validateNotes(payload) {
  return {
    educatorNoteAssignment: cleanLong(payload?.educatorNoteAssignment),
    preceptorRecommendations: cleanLong(payload?.preceptorRecommendations),
    precepteeRecommendations: cleanLong(payload?.precepteeRecommendations),
  };
}
function scoreDto(score) {
  return {
    totalPoints: Number(score.totalPoints || 0),
    ratedCount: Number(score.ratedCount || 0),
    averageScore: roundScore(score.averageScore),
    percentageScore: roundScore(percentageFromLegacy(score)),
    sections: Object.fromEntries(Object.entries(score.sections || {}).map(([id, value]) => [id, {
      totalPoints: Number(value.totalPoints || 0),
      ratedCount: Number(value.ratedCount || 0),
      averageScore: roundScore(value.averageScore),
      percentageScore: roundScore(percentageFromLegacy(value)),
    }])),
  };
}
function safeReviewEntry(entry) {
  return {
    round: Math.max(1, Number(entry?.round || 1)),
    traineeDecision: 'request_review',
    traineeReflection: cleanLong(entry?.traineeReflection, MAX_TEXT),
    traineeRespondedAtMs: Number(entry?.traineeRespondedAtMs || 0),
    resolution: clean(entry?.resolution, 60),
    evaluatorResponse: cleanLong(entry?.evaluatorResponse, MAX_TEXT),
    resolvedAtMs: Number(entry?.resolvedAtMs || 0),
    resolvedByEmployeeId: clean(entry?.resolvedByEmployeeId, 120),
    resolvedByName: clean(entry?.resolvedByName, 250),
    previousResponses: validateStoredResponses(entry?.previousResponses),
    previousCriterionComments: safeStoredCriterionComments(entry?.previousCriterionComments),
    previousEducatorNoteAssignment: cleanLong(entry?.previousEducatorNoteAssignment, MAX_TEXT),
    previousPreceptorRecommendations: cleanLong(entry?.previousPreceptorRecommendations, MAX_TEXT),
    previousPrecepteeRecommendations: cleanLong(entry?.previousPrecepteeRecommendations, MAX_TEXT),
  };
}
function validateStoredResponses(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return Object.fromEntries(CRITERIA
    .map((id) => [id, clean(source[id], 40).toLowerCase()])
    .filter(([, rating]) => RATINGS.includes(rating)));
}
function safeStoredCriterionComments(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return Object.fromEntries(CRITERIA
    .map((id) => [id, String(source[id] == null ? '' : source[id]).trim().slice(0, MAX_CRITERION_COMMENT)])
    .filter(([, comment]) => !!comment));
}
function reviewHistoryWithResolution(current, actor, resolution, evaluatorResponse, nowMs) {
  const history = Array.isArray(current?.reviewHistory) ? current.reviewHistory.slice(-MAX_REVIEW_HISTORY + 1) : [];
  if (current?.traineeDecision !== 'request_review' || !current?.traineeReflection) return history;
  history.push(safeReviewEntry({
    round: Number(current.reviewRound || history.length + 1),
    traineeDecision: 'request_review',
    traineeReflection: current.traineeReflection,
    traineeRespondedAtMs: current.traineeRespondedAtMs,
    resolution,
    evaluatorResponse,
    resolvedAtMs: nowMs,
    resolvedByEmployeeId: actor.employeeId,
    resolvedByName: actor.name,
    previousResponses: current.responses,
    previousCriterionComments: current.criterionComments,
    previousEducatorNoteAssignment: current.educatorNoteAssignment,
    previousPreceptorRecommendations: current.preceptorRecommendations,
    previousPrecepteeRecommendations: current.precepteeRecommendations,
  }));
  return history;
}

function safeOrienteeRecord(canonical) {
  return {
    id: canonical.id,
    templateVersion: canonical.templateVersion,
    status: canonical.status,
    statusLabel: safeStatusLabel(canonical.status),
    directoryId: canonical.directoryId,
    traineeName: canonical.traineeName,
    orienteeId: canonical.orienteeId,
    dateKey: canonical.dateKey,
    level: canonical.level,
    shift: canonical.shift,
    section: canonical.section,
    category: canonical.category,
    unit: canonical.unit,
    workloadHandled: canonical.workloadHandled,
    workloadTotal: canonical.workloadTotal,
    workloadPercent: canonical.workloadPercent,
    totalMonths: canonical.totalMonths,
    evaluatorName: canonical.evaluatorName,
    preceptorName: canonical.preceptorName,
    responses: canonical.responses,
    criterionComments: safeStoredCriterionComments(canonical.criterionComments),
    educatorNoteAssignment: canonical.educatorNoteAssignment,
    preceptorRecommendations: canonical.preceptorRecommendations,
    precepteeRecommendations: canonical.precepteeRecommendations,
    traineeDecision: canonical.traineeDecision || '',
    traineeReflection: canonical.traineeReflection || '',
    traineeRespondedAtMs: Number(canonical.traineeRespondedAtMs || 0),
    submittedAtMs: Number(canonical.submittedAtMs || 0),
    updatedAtMs: Number(canonical.updatedAtMs || 0),
    finalizedAtMs: Number(canonical.finalizedAtMs || 0),
    finalizedByName: clean(canonical.finalizedByName, 250),
    finalizedWithOpenReview: canonical.finalizedWithOpenReview === true,
    reviewHistory: Array.isArray(canonical.reviewHistory) ? canonical.reviewHistory.slice(-MAX_REVIEW_HISTORY).map(safeReviewEntry) : [],
    lastReviewResponse: cleanLong(canonical.lastReviewResponse, MAX_TEXT),
    lastReviewRespondedAtMs: Number(canonical.lastReviewRespondedAtMs || 0),
    lastReviewRespondedByName: clean(canonical.lastReviewRespondedByName, 250),
    rejectedAtMs: Number(canonical.rejectedAtMs || 0),
    rejectedByName: clean(canonical.rejectedByName, 250),
    rejectionReason: cleanLong(canonical.rejectionReason, MAX_TEXT),
  };
}
function centerRecord(canonical) {
  return {
    id: canonical.id,
    directoryId: canonical.directoryId,
    traineeKey: canonical.traineeKey,
    traineeName: canonical.traineeName,
    orienteeId: canonical.orienteeId,
    dateKey: canonical.dateKey,
    level: canonical.level,
    status: canonical.status,
    statusLabel: safeStatusLabel(canonical.status),
    evaluatorEmployeeId: canonical.evaluatorEmployeeId,
    evaluatorName: canonical.evaluatorName,
    averageScore: Number(canonical.score?.averageScore || 0),
    percentageScore: roundScore(percentageFromLegacy(canonical.score || {})),
    traineeDecision: canonical.traineeDecision || '',
    finalizedWithOpenReview: canonical.finalizedWithOpenReview === true,
    rejectionReason: cleanLong(canonical.rejectionReason, 500),
    updatedAtMs: Number(canonical.updatedAtMs || 0),
  };
}
function fullEducatorRecord(canonical) {
  return { ...canonical, score: scoreDto(canonical.score || calculateScore(canonical.responses || {})), statusLabel: safeStatusLabel(canonical.status) };
}
function summaryDto(raw) {
  const totalPoints = Number(raw?.totalPoints || 0);
  const ratedCount = Number(raw?.ratedCount || 0);
  return {
    traineeKey: clean(raw?.traineeKey, 100),
    directoryId: clean(raw?.directoryId, 250),
    traineeName: clean(raw?.traineeName, 250),
    orienteeId: clean(raw?.orienteeId, 120),
    level: clean(raw?.level, 40),
    finalizedCount: Math.max(0, Number(raw?.finalizedCount || 0)),
    totalPoints,
    ratedCount,
    averageScore: ratedCount ? roundScore(totalPoints / ratedCount) : 0,
    percentageScore: roundScore(percentageFromLegacy(raw || {})),
    latestScore: roundScore(raw?.latestScore || 0),
    previousScore: roundScore(raw?.previousScore || 0),
    latestScorePercent: roundScore(percentageFromLegacy({ averageScore: raw?.latestScore || 0 })),
    previousScorePercent: roundScore(percentageFromLegacy({ averageScore: raw?.previousScore || 0 })),
    latestEvaluationAtMs: Number(raw?.latestEvaluationAtMs || 0),
    sections: raw?.sections || {},
  };
}

function workflowDashboardDto(raw, performance) {
  return {
    traineeKey: clean(raw?.traineeKey, 100),
    directoryId: clean(raw?.directoryId, 250),
    traineeName: clean(raw?.traineeName, 250),
    orienteeId: clean(raw?.orienteeId, 120),
    totalEvaluations: Math.max(0, Number(raw?.totalEvaluations || 0)),
    pendingTraineeReviewCount: Math.max(0, Number(raw?.pendingTraineeReviewCount || 0)),
    pendingFinalApprovalCount: Math.max(0, Number(raw?.pendingFinalApprovalCount || 0)),
    reviewRequestedCount: Math.max(0, Number(raw?.reviewRequestedCount || 0)),
    finalizedCount: Math.max(0, Number(raw?.finalizedCount || 0)),
    rejectedCount: Math.max(0, Number(raw?.rejectedCount || 0)),
    latestEvaluationDateKey: clean(raw?.latestEvaluationDateKey, 20),
    latestEvaluationUpdatedAtMs: Number(raw?.latestEvaluationUpdatedAtMs || 0),
    performance: performance || null,
  };
}

const ORIENTEE_PERFORMANCE_KEYS = new Set([
  'score', 'averageScore', 'percentage', 'percentageScore', 'scorePercent', 'totalPoints', 'ratedCount', 'sections',
  'rank', 'ranking', 'percentile', 'cohortAverage', 'latestScore', 'previousScore', 'latestScorePercent', 'previousScorePercent',
]);
function sanitizeOrienteeDto(value) {
  if (Array.isArray(value)) return value.map(sanitizeOrienteeDto);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !ORIENTEE_PERFORMANCE_KEYS.has(key))
    .map(([key, nested]) => [key, sanitizeOrienteeDto(nested)]));
}
function mergeSummary(current, canonical) {
  const score = canonical.score || calculateScore(canonical.responses || {});
  const sections = { ...(current?.sections || {}) };
  for (const [id, section] of Object.entries(score.sections || {})) {
    const previous = sections[id] || { totalPoints: 0, ratedCount: 0 };
    sections[id] = {
      totalPoints: Number(previous.totalPoints || 0) + Number(section.totalPoints || 0),
      ratedCount: Number(previous.ratedCount || 0) + Number(section.ratedCount || 0),
    };
  }
  const next = {
    traineeKey: canonical.traineeKey,
    directoryId: canonical.directoryId,
    traineeName: canonical.traineeName,
    orienteeId: canonical.orienteeId,
    level: canonical.level,
    finalizedCount: Number(current?.finalizedCount || 0) + 1,
    totalPoints: Number(current?.totalPoints || 0) + Number(score.totalPoints || 0),
    ratedCount: Number(current?.ratedCount || 0) + Number(score.ratedCount || 0),
    previousScore: Number(current?.latestScore || 0),
    latestScore: Number(score.averageScore || 0),
    latestEvaluationAtMs: Number(canonical.finalizedAtMs || canonical.updatedAtMs || 0),
    sections,
  };
  return { ...next, averageScore: next.ratedCount ? next.totalPoints / next.ratedCount : 0 };
}

function summaryAfterFinalizedDelete(current, canonical, remainingFinalized) {
  const score = canonical.score || calculateScore(canonical.responses || {});
  if (!current || Number(current.finalizedCount || 0) < 1) throw new Error('Finalized summary is missing or inconsistent.');
  if (Number(current.totalPoints || 0) < Number(score.totalPoints || 0) || Number(current.ratedCount || 0) < Number(score.ratedCount || 0)) {
    throw new Error('Finalized summary totals are inconsistent.');
  }
  const sections = { ...(current.sections || {}) };
  for (const [id, section] of Object.entries(score.sections || {})) {
    const previous = sections[id] || { totalPoints: 0, ratedCount: 0 };
    const totalPoints = Number(previous.totalPoints || 0) - Number(section.totalPoints || 0);
    const ratedCount = Number(previous.ratedCount || 0) - Number(section.ratedCount || 0);
    if (totalPoints < 0 || ratedCount < 0) throw new Error(`Finalized section summary is inconsistent for ${id}.`);
    sections[id] = { totalPoints, ratedCount };
  }
  const finalizedCount = Number(current.finalizedCount || 0) - 1;
  const totalPoints = Number(current.totalPoints || 0) - Number(score.totalPoints || 0);
  const ratedCount = Number(current.ratedCount || 0) - Number(score.ratedCount || 0);
  if (finalizedCount <= 0) return null;
  const latest = remainingFinalized[0] || null;
  const previous = remainingFinalized[1] || null;
  const latestScore = latest ? calculateScore(latest.responses || {}).averageScore : 0;
  const previousScore = previous ? calculateScore(previous.responses || {}).averageScore : 0;
  return {
    ...current,
    traineeKey: canonical.traineeKey,
    directoryId: canonical.directoryId,
    traineeName: canonical.traineeName,
    orienteeId: canonical.orienteeId,
    finalizedCount,
    totalPoints,
    ratedCount,
    averageScore: ratedCount ? totalPoints / ratedCount : 0,
    level: clean(latest?.level || canonical.level, 40),
    latestScore,
    previousScore,
    latestEvaluationAtMs: Number(latest?.finalizedAtMs || latest?.updatedAtMs || 0),
    sections,
  };
}

function createEducatorSummativeCallable({ handler, normalizeCallableInvocation }) {
  if (typeof handler !== 'function' || typeof normalizeCallableInvocation !== 'function') throw new Error('Summative callable requires handler and invocation normalizer.');
  return async function educatorSummativeCallable(requestOrData, responseOrContext) {
    const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
    return handler(payload || {}, context || {});
  };
}

function createEducatorSummativeHandler({ db, HttpsError, canonicalEmployeeId, evaluateEmployeeAccess, isEducation9DCode, now = () => new Date(), createNotification, verifyEducatorHubAccess }) {
  if (!db || typeof HttpsError !== 'function') throw new Error('Summative backend requires Firestore and HttpsError.');
  const rosterScope = createRosterOperationScope({ db, unavailable: () => new HttpsError(
    'aborted', 'The official roster changed during this Education operation.',
  ) });
  const root = () => db.collection(ROOT_COLLECTION).doc(ROOT_DOCUMENT);
  const evaluations = () => root().collection('summativeEvaluations');
  const queue = () => root().collection('evaluationQueue');
  const recentFinalized = () => root().collection('recentFinalized');
  const summaries = () => root().collection('summativeSummaries');
  const trainees = () => root().collection('trainees');
  const overviewRef = () => root().collection('meta').doc('overview');
  const orienteeRecordRef = (traineeKey, evaluationId) => trainees().doc(traineeKey).collection('summativeEvaluations').doc(evaluationId);

  function validationError(error) {
    if (error instanceof HttpsError) return error;
    return new HttpsError('invalid-argument', clean(error?.message || 'Invalid evaluation.', 400));
  }

  function isHubAdmin(actor) { return actor.role === 'owner' || actor.employeeId === '8994'; }
  function canManageEvaluation(actor, item) { return isHubAdmin(actor) || clean(item?.evaluatorEmployeeId, 120) === actor.employeeId; }
  function canFinalizeEvaluation(actor, item) {
    if (!canManageEvaluation(actor, item)) return false;
    if (item?.status === STATUS.PENDING_FINAL) return true;
    if (item?.status !== STATUS.REVIEW_REQUESTED) return false;
    if (isHubAdmin(actor)) return true;
    const history = Array.isArray(item?.reviewHistory) ? item.reviewHistory : [];
    return Number(item?.reviewRound || 0) >= 2 && history.length > 0;
  }
  async function notifySummative({ eventKey, recipientEmployeeId, title, body, evaluationId, status }) {
    if (!SUMMATIVE_NOTIFICATIONS_ENABLED) {
      console.info('Summative notification suppressed (test mode):', clean(eventKey, 220), clean(status, 80));
      return { created: false, reason: 'summative_test_mode' };
    }
    const recipient = clean(recipientEmployeeId, 120);
    if (!recipient) return { created: false, reason: 'missing_recipient' };
    try {
      let writer = createNotification;
      if (typeof writer !== 'function') {
        const { createNotificationOnce } = require('./notificationReliability');
        const admin = require('firebase-admin');
        writer = (input) => createNotificationOnce({ db, admin, ...input });
      }
      return await writer({
        eventKey,
        recipientEmployeeId: recipient,
        type: 'management',
        title,
        body,
        pushTitle: title,
        pushBody: body,
        entityType: 'summative_evaluation',
        entityId: evaluationId,
        targetRoute: 'Alerts',
        data: { summativeEvaluationId: evaluationId, relatedId: evaluationId, status, category: 'summative_evaluation', delivery: { inApp: true, push: true }, shouldPush: true },
      });
    } catch (error) {
      console.error('Summative notification failed:', clean(error?.message || error, 300));
      return { created: false, reason: 'notification_failed' };
    }
  }

  async function loadActor(context) {
    const uid = clean(context?.auth?.uid, 200);
    if (!uid) throw new HttpsError('unauthenticated', 'Sign in is required.');
    let snapshot = await db.collection('employees').where('authUid', '==', uid).limit(1).get();
    const tokenEmail = cleanEmail(context?.auth?.token?.email);
    if (snapshot.empty && tokenEmail) snapshot = await db.collection('employees').where('email', '==', tokenEmail).limit(1).get();
    if (snapshot.empty) throw new HttpsError('permission-denied', 'Employee profile is not linked to this account.');
    const document = snapshot.docs[0];
    const data = document.data() || {};
    const todayDateKey = riyadhDateKey(now());
    if (evaluateEmployeeAccess && !evaluateEmployeeAccess(data, todayDateKey).allowed) throw new HttpsError('permission-denied', 'This employee account is not currently active.');
    return {
      uid,
      id: document.id,
      data,
      role: normalizeRole(data.role),
      employeeId: normalizeEmployeeId(data.employeeIdNormalized || data.employeeId || document.id, canonicalEmployeeId),
      name: clean(data.fullName || data.employeeName || data.name || document.id, 250),
      email: cleanEmail(data.email || data.workEmail || data.staffProfile?.email || tokenEmail),
      todayDateKey,
    };
  }

  async function resolveViewAsActor(realActor, preview) {
    if (!isHubAdmin(realActor)) throw new HttpsError('permission-denied', 'Educator Hub administrator access is required for orientee preview.');
    if (clean(preview?.mode, 40) !== 'employee') throw new HttpsError('failed-precondition', 'Summative View As requires a specific employee.');
    const documentId = clean(preview?.employeeDocumentId, 250);
    if (!documentId) throw new HttpsError('invalid-argument', 'Preview employee is required.');
    const document = await db.collection('employees').doc(documentId).get();
    if (!document.exists) throw new HttpsError('not-found', 'Preview employee was not found.');
    const data = document.data() || {};
    const todayDateKey = riyadhDateKey(now());
    if (evaluateEmployeeAccess && !evaluateEmployeeAccess(data, todayDateKey).allowed) throw new HttpsError('permission-denied', 'Preview employee is not currently active.');
    return {
      uid: realActor.uid,
      id: document.id,
      data,
      role: normalizeRole(data.role),
      employeeId: normalizeEmployeeId(data.employeeIdNormalized || data.employeeId || document.id, canonicalEmployeeId),
      name: clean(data.fullName || data.employeeName || data.name || document.id, 250),
      email: cleanEmail(data.email || data.workEmail || data.staffProfile?.email),
      todayDateKey,
      viewAsPreview: true,
    };
  }

  async function loadCoverage(dateKey) {
    const ids = ['cc', 'gc', 'ambulatory', 'admin'].map((type) => `${dateKey}_${type}`);
    const coverage = await rosterScope.read('rosterDailyCoverage');
    const docs = await Promise.all(ids.map((id) => coverage.doc(id).get()));
    return docs.map((doc, index) => ({ id: ids[index], ...(doc.exists ? (doc.data() || {}) : {}) }));
  }

  async function authorizeEducator(actor, context) {
    if (isHubAdmin(actor)) return { ...actor, accessReason: actor.role === 'owner' ? 'owner' : 'employee_8994', coverageDocs: null, operationalLocks: null };
    const [coverageDocs, operationalLocks] = await Promise.all([
      loadCoverage(actor.todayDateKey),
      loadDutyOperationalLocks(actor.todayDateKey),
    ]);
    const effectiveDutySnapshot = applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), operationalLocks, canonicalEmployeeId);
    const ids = collectEducation9DIdsFromDutySnapshot(effectiveDutySnapshot, canonicalEmployeeId, isEducation9DCode);
    const decision = resolveAccessDecision({ actorRole: actor.role, actorEmployeeId: actor.employeeId, education9DIds: ids });
    if (!decision.allowed) {
      const day = new Date(`${actor.todayDateKey}T00:00:00Z`).getUTCDay();
      if ((day === 5 || day === 6) && typeof verifyEducatorHubAccess === 'function') {
        const hub = await verifyEducatorHubAccess(context);
        if (hub?.allowed === true && hub.weekendEducationEligibility?.eligible === true) return { ...actor, accessReason: hub.reason, coverageDocs, operationalLocks };
      }
      throw new HttpsError('permission-denied', 'Educator Hub access is required.');
    }
    return { ...actor, accessReason: decision.reason, coverageDocs, operationalLocks };
  }

  async function getCoverageForEducator(actor, dateKey = actor.todayDateKey) {
    if (dateKey === actor.todayDateKey && Array.isArray(actor.coverageDocs)) return actor.coverageDocs;
    return loadCoverage(dateKey);
  }

  function orienteeFromDocument(document, requireActive = true) {
    if (!document?.exists) throw new HttpsError('not-found', 'Orientee was not found.');
    const data = document.data() || {};
    if (requireActive && data.orienteeActive === false) throw new HttpsError('failed-precondition', 'This orientee is not active.');
    const profile = data.orienteeProfile || {};
    return {
      directoryId: document.id,
      displayName: clean(data.displayName || data.fullName || data.employeeName || profile.displayName || profile.fullName || document.id, 250),
      orienteeId: clean(data.orienteeId || profile.orienteeId || document.id, 120),
      kfmcEmail: cleanEmail(data.kfmcEmail || data.email || profile.kfmcEmail || profile.email),
      level: clean(data.level || profile.level, 80),
      startDate: clean(data.startDate || profile.startDate, 20).slice(0, 10),
      finishDate: clean(data.finishDate || profile.finishDate, 20).slice(0, 10),
    };
  }

  async function getOrientee(directoryId) {
    const id = clean(directoryId, 250);
    if (!id) throw new HttpsError('invalid-argument', 'Orientee is required.');
    return orienteeFromDocument(await db.collection('orienteeDirectory').doc(id).get(), true);
  }

  async function resolveOwnTrainee(actor) {
    const refPath = clean(actor.data?.orienteeProfileRef, 350);
    const candidateIds = [];
    if (/^orienteeDirectory\/[A-Za-z0-9_-]+$/.test(refPath)) candidateIds.push(refPath.split('/')[1]);
    if (actor.employeeId) candidateIds.push(actor.employeeId);
    for (const id of Array.from(new Set(candidateIds))) {
      const document = await db.collection('orienteeDirectory').doc(id).get();
      if (document.exists) return { trainee: orienteeFromDocument(document, false), traineeKey: stableTraineeKey(document.id) };
    }
    if (actor.employeeId) {
      const snap = await db.collection('orienteeDirectory').where('orienteeId', '==', actor.employeeId).limit(1).get();
      if (!snap.empty) {
        const document = snap.docs[0];
        return { trainee: orienteeFromDocument(document, false), traineeKey: stableTraineeKey(document.id) };
      }
    }
    throw new HttpsError('not-found', 'Your orientee profile could not be resolved.');
  }

  function assertOrienteeActor(actor) {
    const effective = normalizeRole(actor.data?.effectivePersonType);
    if (actor.role !== 'orientee' && effective !== 'orientee') throw new HttpsError('permission-denied', 'My Evaluations is available to orientees only.');
  }

  async function loadDutyOperationalLocks(dateKey) {
    const snapshot = await db.collection('shiftEventOperationalLocks')
      .where('date', '==', dateKey)
      .limit(DUTY_OPERATIONAL_LOCK_LIMIT + 1)
      .get();
    if (snapshot.size > DUTY_OPERATIONAL_LOCK_LIMIT) throw new HttpsError('resource-exhausted', 'Operational duty projection exceeded the reviewed safety bound.');
    return snapshot.docs
      .map((document) => ({ id: document.id, ...(document.data() || {}) }))
      .filter((lock) => clean(lock?.kind, 40).toLowerCase() === 'employee');
  }

  async function loadDutyContextForDate(actor, trainee, dateKey) {
    const coveragePromise = getCoverageForEducator(actor, dateKey);
    const locksPromise = dateKey === actor.todayDateKey && Array.isArray(actor.operationalLocks)
      ? Promise.resolve(actor.operationalLocks)
      : loadDutyOperationalLocks(dateKey);
    const [coverageDocs, locks] = await Promise.all([coveragePromise, locksPromise]);
    const snapshot = applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), locks, canonicalEmployeeId);
    return buildDutyContextForTrainee(snapshot, [trainee.orienteeId, trainee.directoryId, trainee.kfmcEmail], dateKey);
  }

  async function handleDutyContext(payload, actor) {
    let dateKey;
    try { dateKey = validateEvaluationDate(payload?.dateKey, actor.todayDateKey); }
    catch (error) { throw validationError(error); }
    const trainee = await getOrientee(payload?.directoryId);
    return { context: await loadDutyContextForDate(actor, trainee, dateKey) };
  }

  function staffOption(document) {
    const data = document?.data?.() || {};
    return {
      employeeDocumentId: document?.id || '',
      employeeId: normalizeEmployeeId(data.employeeIdNormalized || data.employeeId || document?.id, canonicalEmployeeId),
      displayName: clean(data.fullName || data.employeeName || data.name || document?.id, 250),
      email: cleanEmail(data.email || data.workEmail || data.staffProfile?.email),
      role: normalizeRole(data.role),
    };
  }

  async function handlePreceptorSearch(payload) {
    const queryText = clean(payload?.query, 120);
    if (queryText.length < 2) return { items: [] };
    const token = queryText.toLowerCase().replace(/[^a-z0-9@._-]+/g, ' ').trim().split(/\s+/)[0];
    const documents = new Map();
    const direct = await db.collection('employees').doc(queryText).get();
    if (direct.exists) documents.set(direct.id, direct);
    if (token) {
      const snap = await db.collection('employees').where('staffSearchTokens', 'array-contains', token).limit(PRECEPTOR_SEARCH_LIMIT).get();
      snap.docs.forEach((doc) => documents.set(doc.id, doc));
    }
    const items = [];
    for (const document of documents.values()) {
      const data = document.data() || {};
      if (evaluateEmployeeAccess && !evaluateEmployeeAccess(data, riyadhDateKey(now())).allowed) continue;
      const option = staffOption(document);
      if (!option.employeeId) continue;
      items.push(option);
      if (items.length >= PRECEPTOR_SEARCH_LIMIT) break;
    }
    return { items };
  }

  async function assertDutyContext(actor, trainee, requested, payload) {
    const context = await loadDutyContextForDate(actor, trainee, requested.dateKey);
    const checks = [
      ['shift', context.shiftOptions || []], ['section', context.sectionOptions || []],
      ['category', context.categoryOptions || []], ['unit', context.unitOptions || []],
    ];
    for (const [field, options] of checks) {
      const value = clean(requested[field], 120);
      if (value && !options.includes(value)) throw new HttpsError('invalid-argument', `${field} must come from the selected date roster context.`);
    }
    let preceptor = null;
    if (requested.preceptorEmployeeId) {
      preceptor = (context.preceptorCandidates || []).find((item) => clean(item.employeeId, 120).toLowerCase() === requested.preceptorEmployeeId.toLowerCase()) || null;
      if (!preceptor) {
        const documentId = clean(payload?.preceptorEmployeeDocumentId, 250);
        if (!documentId) throw new HttpsError('invalid-argument', 'Select the preceptor from DutySync staff search.');
        const document = await db.collection('employees').doc(documentId).get();
        if (!document.exists) throw new HttpsError('not-found', 'Selected preceptor was not found.');
        const data = document.data() || {};
        if (evaluateEmployeeAccess && !evaluateEmployeeAccess(data, actor.todayDateKey).allowed) throw new HttpsError('failed-precondition', 'Selected preceptor is not currently active.');
        const option = staffOption(document);
        if (option.employeeId.toLowerCase() !== requested.preceptorEmployeeId.toLowerCase()) throw new HttpsError('invalid-argument', 'Selected preceptor identity changed. Search again.');
        if (option.employeeId.toLowerCase() === clean(trainee.orienteeId, 120).toLowerCase()) throw new HttpsError('invalid-argument', 'Orientee cannot be selected as their own preceptor.');
        preceptor = option;
      }
    }
    if (!preceptor) throw new HttpsError('invalid-argument', 'Select a valid preceptor for this evaluation.');
    return { context, preceptor };
  }

  async function handleCenter(actor) {
    const [overview, queueSnap, recentSnap] = await Promise.all([
      overviewRef().get(),
      queue().orderBy('updatedAtMs', 'desc').limit(QUEUE_LIMIT).get(),
      recentFinalized().orderBy('updatedAtMs', 'desc').limit(RECENT_FINALIZED_LIMIT).get(),
    ]);
    return {
      overview: { pendingTraineeReviewCount: 0, pendingFinalApprovalCount: 0, reviewRequestedCount: 0, finalizedCount: 0, rejectedCount: 0, totalEvaluations: 0, ...(overview.exists ? overview.data() : {}) },
      queue: queueSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      recentFinalized: recentSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      accessReason: actor.accessReason,
    };
  }

  async function handleDashboard() {
    const [overview, traineeSnap, performanceSnap] = await Promise.all([
      overviewRef().get(),
      trainees().orderBy('latestEvaluationUpdatedAtMs', 'desc').limit(DASHBOARD_LIMIT).get(),
      summaries().orderBy('latestEvaluationAtMs', 'desc').limit(DASHBOARD_LIMIT).get(),
    ]);
    const performanceByKey = new Map(performanceSnap.docs.map((doc) => [doc.id, summaryDto(doc.data() || {})]));
    return {
      overview: { pendingTraineeReviewCount: 0, pendingFinalApprovalCount: 0, reviewRequestedCount: 0, finalizedCount: 0, rejectedCount: 0, totalEvaluations: 0, ...(overview.exists ? overview.data() : {}) },
      trainees: traineeSnap.docs
        .map((doc) => workflowDashboardDto(doc.data() || {}, performanceByKey.get(doc.id) || null))
        .filter((item) => item.totalEvaluations > 0),
    };
  }

  async function handleEducatorDetails(payload, actor) {
    const evaluationId = clean(payload?.evaluationId, 160);
    if (!evaluationId) throw new HttpsError('invalid-argument', 'Evaluation is required.');
    const snap = await evaluations().doc(evaluationId).get();
    if (!snap.exists) throw new HttpsError('not-found', 'Evaluation was not found.');
    const item = { id: snap.id, ...(snap.data() || {}) };
    const manager = canManageEvaluation(actor, item);
    const admin = isHubAdmin(actor);
    return {
      item: fullEducatorRecord(item),
      canFinalize: canFinalizeEvaluation(actor, item),
      canRevise: manager && item.status === STATUS.REVIEW_REQUESTED,
      canMaintain: manager && item.status === STATUS.REVIEW_REQUESTED,
      canReject: admin && [STATUS.PENDING_TRAINEE, STATUS.PENDING_FINAL, STATUS.REVIEW_REQUESTED].includes(item.status),
      canDelete: admin && item.status !== STATUS.DELETED,
      isHubAdmin: admin,
    };
  }

  async function handlePlanSummativeDate(payload, actor) {
    const trainee = await getOrientee(payload?.directoryId);
    const plannedDateKey = clean(payload?.plannedDateKey, 20);
    if (!isIsoDate(plannedDateKey) || (trainee.startDate && plannedDateKey < trainee.startDate) ||
        (trainee.finishDate && plannedDateKey > trainee.finishDate)) {
      throw new HttpsError('invalid-argument', 'Scheduled date must be within the orientee training period.');
    }
    const firebaseAdmin = require('firebase-admin');
    return createAssessmentPlan({ db, kind: 'summative', directoryId: trainee.directoryId, plannedDateKey, actor, firestore: firebaseAdmin.firestore });
  }

  async function handleSubmit(payload, actor) {
    let context, notes, responses, criterionComments;
    try {
      context = validateContext(payload, actor.todayDateKey);
      notes = validateNotes(payload);
      responses = validateResponses(payload?.responses);
      criterionComments = validateCriterionComments(payload?.criterionComments, responses);
    }
    catch (error) { throw validationError(error); }
    const requestId = clean(payload?.clientRequestId, 180);
    if (!requestId) throw new HttpsError('invalid-argument', 'Request ID is required.');
    const trainee = await getOrientee(payload?.directoryId);
    const scheduleMode = resolveSubmissionSchedule(payload, 'summative', context.dateKey, actor.todayDateKey);
    if (!scheduleMode.allowed) throw new HttpsError('failed-precondition', scheduleMode.reason);
    const scheduleRef = scheduleMode.mode === 'scheduled' ? assessmentScheduleRef(db, scheduleMode.scheduleId) : null;
    const planSnap = scheduleRef ? await scheduleRef.get() : null;
    if (scheduleRef && (!planSnap.exists || !verifyAssessmentPlan(planSnap.data(), { kind: 'summative', directoryId: trainee.directoryId, actualDateKey: context.dateKey, todayDateKey: actor.todayDateKey }))) {
      throw new HttpsError('failed-precondition', 'Summative date must be within two days of the confirmed scheduled date.');
    }
    context = { ...context, totalMonths: monthsBetweenIso(trainee.startDate, context.dateKey) };
    const { preceptor } = await assertDutyContext(actor, trainee, context, payload);
    const traineeKey = stableTraineeKey(trainee.directoryId);
    const score = calculateScore(responses);
    if (!score.ratedCount) throw new HttpsError('invalid-argument', 'At least one evaluation point must be rated.');
    const evaluationId = deterministicEvaluationId(actor.uid, requestId);
    const nowMs = Date.now();
    const canonical = {
      id: evaluationId,
      schemaVersion: 1,
      templateVersion: TEMPLATE_VERSION,
      status: STATUS.PENDING_TRAINEE,
      directoryId: trainee.directoryId,
      traineeKey,
      traineeName: trainee.displayName,
      orienteeId: trainee.orienteeId,
      precepteeEmail: trainee.kfmcEmail,
      ...(scheduleRef ? { plannedDateKey: clean(planSnap.data()?.plannedDateKey, 20), scheduleId: scheduleRef.id } : {}),
      evaluatorEmployeeId: actor.employeeId,
      evaluatorName: actor.name,
      evaluatorEmail: actor.email,
      accessReason: actor.accessReason,
      preceptorEmployeeDocumentId: preceptor?.employeeDocumentId || clean(payload?.preceptorEmployeeDocumentId, 250),
      preceptorEmployeeId: preceptor?.employeeId || '',
      preceptorName: preceptor?.displayName || '',
      preceptorEmail: preceptor?.email || '',
      ...context,
      ...notes,
      responses,
      criterionComments,
      score,
      traineeDecision: '', traineeReflection: '', traineeRespondedAtMs: 0,
      reviewRound: 0, reviewHistory: [], lastReviewResponse: '', lastReviewRespondedAtMs: 0, lastReviewRespondedByName: '',
      revisionCount: 0, submittedAtMs: nowMs, updatedAtMs: nowMs, finalizedAtMs: 0,
      clientRequestId: requestId,
    };
    canonical.requestFingerprint = fingerprint({ ...canonical, submittedAtMs: 0, updatedAtMs: 0 });
    let duplicate = false;
    await rosterScope.runTransaction(async (tx) => {
      const ref = evaluations().doc(evaluationId);
      const [existing, verifiedPlan] = await Promise.all([tx.get(ref), scheduleRef ? tx.get(scheduleRef) : Promise.resolve(null)]);
      if (scheduleRef && (!verifiedPlan.exists || !verifyAssessmentPlan(verifiedPlan.data(), { kind: 'summative', directoryId: trainee.directoryId, actualDateKey: context.dateKey, todayDateKey: actor.todayDateKey }))) throw new HttpsError('failed-precondition', 'Scheduled Summative date changed; refresh and retry.');
      if (existing.exists) {
        if (clean(existing.data()?.requestFingerprint, 100) !== canonical.requestFingerprint) throw new HttpsError('already-exists', 'Request ID has already been used for another evaluation.');
        duplicate = true;
        return;
      }
      const overview = await tx.get(overviewRef());
      const traineeSummaryRef = trainees().doc(traineeKey);
      const traineeSummary = await tx.get(traineeSummaryRef);
      tx.set(ref, canonical);
      tx.set(queue().doc(evaluationId), centerRecord(canonical));
      tx.set(orienteeRecordRef(traineeKey, evaluationId), safeOrienteeRecord(canonical));
      tx.set(traineeSummaryRef, { ...nextTraineeSummary(traineeSummary.exists ? traineeSummary.data() : {}, canonical, '', STATUS.PENDING_TRAINEE), updatedAtMs: nowMs }, { merge: true });
      tx.set(overviewRef(), { ...nextOverview(overview.exists ? overview.data() : {}, '', STATUS.PENDING_TRAINEE), updatedAtMs: nowMs }, { merge: true });
      writeTrainerReviewProjection({
        transaction: tx, db, trainerEmployeeId: normalizeEmployeeId(canonical.preceptorEmployeeId, canonicalEmployeeId), reviewType: 'summative', sourceId: evaluationId,
        directoryId: trainee.directoryId, traineeName: trainee.displayName, orienteeId: trainee.orienteeId,
        finishDate: trainee.finishDate, dateKey: canonical.dateKey, evaluatorName: actor.name, createdAtMs: nowMs,
      });
    });
    if (!duplicate) await notifySummative({ eventKey: `summative:${evaluationId}:submitted`, recipientEmployeeId: trainee.orienteeId, title: 'New evaluation received', body: 'A Summative Evaluation is ready for your review.', evaluationId, status: STATUS.PENDING_TRAINEE });
    return { ok: true, evaluationId, duplicate };
  }

  async function handleMySummary(actor) {
    assertOrienteeActor(actor);
    const { trainee, traineeKey } = await resolveOwnTrainee(actor);
    const summary = await trainees().doc(traineeKey).get();
    const data = summary.exists ? (summary.data() || {}) : {};
    return {
      summary: {
        traineeName: trainee.displayName,
        totalEvaluations: Math.max(0, Number(data.totalEvaluations || 0)),
        pendingTraineeReviewCount: Math.max(0, Number(data.pendingTraineeReviewCount || 0)),
        pendingFinalApprovalCount: Math.max(0, Number(data.pendingFinalApprovalCount || 0)),
        reviewRequestedCount: Math.max(0, Number(data.reviewRequestedCount || 0)),
        finalizedCount: Math.max(0, Number(data.finalizedCount || 0)),
        rejectedCount: Math.max(0, Number(data.rejectedCount || 0)),
        latestEvaluationDateKey: clean(data.latestEvaluationDateKey, 20),
      },
    };
  }

  async function handleMyList(actor) {
    assertOrienteeActor(actor);
    const { traineeKey } = await resolveOwnTrainee(actor);
    const snap = await trainees().doc(traineeKey).collection('summativeEvaluations').orderBy('updatedAtMs', 'desc').limit(MY_LIST_LIMIT).get();
    return { items: snap.docs.map((doc) => sanitizeOrienteeDto({ id: doc.id, ...doc.data() })) };
  }

  async function handleMyDetails(payload, actor) {
    assertOrienteeActor(actor);
    const { traineeKey } = await resolveOwnTrainee(actor);
    const id = clean(payload?.evaluationId, 160);
    const snap = await orienteeRecordRef(traineeKey, id).get();
    if (!snap.exists) throw new HttpsError('not-found', 'Evaluation was not found.');
    return { item: sanitizeOrienteeDto({ id: snap.id, ...(snap.data() || {}) }) };
  }

  async function handleRespond(payload, actor) {
    assertOrienteeActor(actor);
    const { traineeKey } = await resolveOwnTrainee(actor);
    const id = clean(payload?.evaluationId, 160);
    const decision = clean(payload?.decision, 40).toLowerCase();
    const reflection = cleanLong(payload?.reflection, MAX_TEXT);
    if (!DECISIONS.has(decision)) throw new HttpsError('invalid-argument', 'Select Accept Evaluation or Request Review.');
    if (reflection.length < 20) throw new HttpsError('invalid-argument', 'Reflection is required.');
    const nowMs = Date.now();
    let evaluatorEmployeeId = '';

    let notificationRound = 0;
    await rosterScope.runTransaction(async (tx) => {
      const ref = evaluations().doc(id);
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'Evaluation was not found.');
      const current = { id: snap.id, ...(snap.data() || {}) };
      if (current.traineeKey !== traineeKey) throw new HttpsError('permission-denied', 'This evaluation belongs to another orientee.');
      if (current.status !== STATUS.PENDING_TRAINEE) throw new HttpsError('failed-precondition', 'This evaluation is no longer awaiting your response.');
      const nextStatus = decision === 'accept' ? STATUS.PENDING_FINAL : STATUS.REVIEW_REQUESTED;
      evaluatorEmployeeId = clean(current.evaluatorEmployeeId, 120); clean(current.evaluatorName, 250);
      const next = { ...current, status: nextStatus, traineeDecision: decision, traineeReflection: reflection, traineeRespondedAtMs: nowMs, reviewRound: decision === 'request_review' ? Number(current.reviewRound || 0) + 1 : Number(current.reviewRound || 0), updatedAtMs: nowMs };
      notificationRound = Number(next.reviewRound || 0);
      const overview = await tx.get(overviewRef());
      const traineeSummaryRef = trainees().doc(traineeKey);
      const traineeSummary = await tx.get(traineeSummaryRef);
      tx.set(ref, next);
      tx.set(queue().doc(id), centerRecord(next));
      tx.set(orienteeRecordRef(traineeKey, id), safeOrienteeRecord(next));
      tx.set(traineeSummaryRef, { ...nextTraineeSummary(traineeSummary.exists ? traineeSummary.data() : {}, next, STATUS.PENDING_TRAINEE, nextStatus), updatedAtMs: nowMs }, { merge: true });
      tx.set(overviewRef(), { ...nextOverview(overview.exists ? overview.data() : {}, STATUS.PENDING_TRAINEE, nextStatus), updatedAtMs: nowMs }, { merge: true });
    });
    const nextStatus = decision === 'accept' ? STATUS.PENDING_FINAL : STATUS.REVIEW_REQUESTED;
    const title = decision === 'accept' ? 'Orientee accepted evaluation' : 'Orientee requested review';
    const body = decision === 'accept' ? 'The orientee accepted the Summative Evaluation. Final approval is ready.' : 'The orientee requested a review and added a reflection.';
    const traineeTitle = decision === 'accept' ? 'Response submitted' : 'Review request submitted';
    const traineeBody = decision === 'accept' ? 'Your response was submitted. The evaluation is awaiting final approval.' : 'Your review request was submitted. Your educator has been notified.';
    await Promise.all([
      notifySummative({ eventKey: `summative:${id}:trainee:${decision}:round:${notificationRound}:educator`, recipientEmployeeId: evaluatorEmployeeId, title, body, evaluationId: id, status: nextStatus }),
      notifySummative({ eventKey: `summative:${id}:trainee:${decision}:round:${notificationRound}:trainee`, recipientEmployeeId: actor.employeeId, title: traineeTitle, body: traineeBody, evaluationId: id, status: nextStatus }),
    ]);
    return { ok: true, status: nextStatus };
  }

  async function handleRevise(payload, actor) {
    const id = clean(payload?.evaluationId, 160);
    const snap = await evaluations().doc(id).get();
    if (!snap.exists) throw new HttpsError('not-found', 'Evaluation was not found.');
    const existing = { id: snap.id, ...(snap.data() || {}) };
    if (existing.status !== STATUS.REVIEW_REQUESTED) throw new HttpsError('failed-precondition', 'Only a review-requested evaluation can be revised.');
    if (!canManageEvaluation(actor, existing)) throw new HttpsError('permission-denied', 'Only the original evaluator or Educator Hub administrator can revise this evaluation.');
    let responses, notes, criterionComments;
    try {
      responses = validateResponses(payload?.responses);
      criterionComments = validateCriterionComments(payload?.criterionComments, responses);
      notes = validateNotes(payload);
    }
    catch (error) { throw validationError(error); }
    const score = calculateScore(responses);
    if (!score.ratedCount) throw new HttpsError('invalid-argument', 'At least one evaluation point must be rated.');
    const nowMs = Date.now();
    await rosterScope.runTransaction(async (tx) => {
      const ref = evaluations().doc(id);
      const freshSnap = await tx.get(ref);
      if (!freshSnap.exists) throw new HttpsError('not-found', 'Evaluation was not found.');
      const current = { id: freshSnap.id, ...(freshSnap.data() || {}) };
      if (current.status !== STATUS.REVIEW_REQUESTED) throw new HttpsError('failed-precondition', 'Evaluation status changed.');
      if (!canManageEvaluation(actor, current)) throw new HttpsError('permission-denied', 'Evaluation ownership changed.');
      const reviewHistory = reviewHistoryWithResolution(current, actor, 'revised', cleanLong(payload?.reviewResponse, MAX_TEXT), nowMs);
      const revisionNotes = {
        educatorNoteAssignment: Object.prototype.hasOwnProperty.call(payload || {}, 'educatorNoteAssignment')
          ? notes.educatorNoteAssignment
          : cleanLong(current.educatorNoteAssignment, MAX_TEXT),
        preceptorRecommendations: Object.prototype.hasOwnProperty.call(payload || {}, 'preceptorRecommendations')
          ? notes.preceptorRecommendations
          : cleanLong(current.preceptorRecommendations, MAX_TEXT),
        precepteeRecommendations: Object.prototype.hasOwnProperty.call(payload || {}, 'precepteeRecommendations')
          ? notes.precepteeRecommendations
          : cleanLong(current.precepteeRecommendations, MAX_TEXT),
      };
      const next = { ...current, ...revisionNotes, responses, criterionComments, score, status: STATUS.PENDING_TRAINEE, reviewHistory, lastReviewResponse: cleanLong(payload?.reviewResponse, MAX_TEXT), lastReviewRespondedAtMs: nowMs, lastReviewRespondedByName: actor.name, traineeDecision: '', traineeReflection: '', traineeRespondedAtMs: 0, revisionCount: Number(current.revisionCount || 0) + 1, revisedAtMs: nowMs, revisedByEmployeeId: actor.employeeId, updatedAtMs: nowMs };
      const overview = await tx.get(overviewRef());
      const traineeSummaryRef = trainees().doc(current.traineeKey);
      const traineeSummary = await tx.get(traineeSummaryRef);
      tx.set(ref, next);
      tx.set(queue().doc(id), centerRecord(next));
      tx.set(orienteeRecordRef(current.traineeKey, id), safeOrienteeRecord(next));
      tx.set(traineeSummaryRef, { ...nextTraineeSummary(traineeSummary.exists ? traineeSummary.data() : {}, next, STATUS.REVIEW_REQUESTED, STATUS.PENDING_TRAINEE), updatedAtMs: nowMs }, { merge: true });
      tx.set(overviewRef(), { ...nextOverview(overview.exists ? overview.data() : {}, STATUS.REVIEW_REQUESTED, STATUS.PENDING_TRAINEE), updatedAtMs: nowMs }, { merge: true });
    });
    await notifySummative({ eventKey: `summative:${id}:revised:round:${Number(existing.reviewRound || 0)}`, recipientEmployeeId: existing.orienteeId, title: 'Evaluation updated', body: 'Your Summative Evaluation was updated. Please review it again.', evaluationId: id, status: STATUS.PENDING_TRAINEE });
    return { ok: true, status: STATUS.PENDING_TRAINEE };
  }

  async function handleMaintain(payload, actor) {
    const id = clean(payload?.evaluationId, 160);
    const response = cleanLong(payload?.response, MAX_TEXT);
    if (response.length < 10) throw new HttpsError('invalid-argument', 'A response to the orientee review is required.');
    const nowMs = Date.now(); let orienteeId = ''; let notificationRound = 0;
    await rosterScope.runTransaction(async (tx) => {
      const ref = evaluations().doc(id); const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'Evaluation was not found.');
      const current = { id: snap.id, ...(snap.data() || {}) };
      if (current.status !== STATUS.REVIEW_REQUESTED) throw new HttpsError('failed-precondition', 'Evaluation is not awaiting review resolution.');
      if (!canManageEvaluation(actor, current)) throw new HttpsError('permission-denied', 'Only the original evaluator or Educator Hub administrator can resolve this review.');
      orienteeId = current.orienteeId; notificationRound = Number(current.reviewRound || 0);
      const reviewHistory = reviewHistoryWithResolution(current, actor, 'maintained', response, nowMs);
      const next = { ...current, status: STATUS.PENDING_TRAINEE, reviewHistory, lastReviewResponse: response, lastReviewRespondedAtMs: nowMs, lastReviewRespondedByName: actor.name, traineeDecision: '', traineeReflection: '', traineeRespondedAtMs: 0, updatedAtMs: nowMs };
      const overview = await tx.get(overviewRef()); const traineeSummaryRef = trainees().doc(current.traineeKey); const traineeSummary = await tx.get(traineeSummaryRef);
      tx.set(ref, next); tx.set(queue().doc(id), centerRecord(next)); tx.set(orienteeRecordRef(current.traineeKey, id), safeOrienteeRecord(next));
      tx.set(traineeSummaryRef, { ...nextTraineeSummary(traineeSummary.exists ? traineeSummary.data() : {}, next, STATUS.REVIEW_REQUESTED, STATUS.PENDING_TRAINEE), updatedAtMs: nowMs }, { merge: true });
      tx.set(overviewRef(), { ...nextOverview(overview.exists ? overview.data() : {}, STATUS.REVIEW_REQUESTED, STATUS.PENDING_TRAINEE), updatedAtMs: nowMs }, { merge: true });
    });
    await notifySummative({ eventKey: `summative:${id}:maintained:round:${notificationRound}`, recipientEmployeeId: orienteeId, title: 'Review completed', body: 'Your evaluator responded to your review request. Please review the response.', evaluationId: id, status: STATUS.PENDING_TRAINEE });
    return { ok: true, status: STATUS.PENDING_TRAINEE };
  }

  async function handleFinalize(payload, actor) {
    const id = clean(payload?.evaluationId, 160);
    const nowMs = Date.now(); let orienteeId = ''; let fromStatus = ''; let evaluatorEmployeeId = '';
    await rosterScope.runTransaction(async (tx) => {
      const ref = evaluations().doc(id); const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'Evaluation was not found.');
      const current = { id: snap.id, ...(snap.data() || {}) };
      if (![STATUS.PENDING_FINAL, STATUS.REVIEW_REQUESTED].includes(current.status)) throw new HttpsError('failed-precondition', 'Evaluation is not ready for final approval.');
      if (!canManageEvaluation(actor, current)) throw new HttpsError('permission-denied', 'Only the original evaluator or Educator Hub administrator can finalize this evaluation.');
      if (!canFinalizeEvaluation(actor, current)) throw new HttpsError('failed-precondition', 'Resolve the first orientee review before final approval. Final override becomes available if the orientee requests review again.');
      fromStatus = current.status; orienteeId = current.orienteeId; evaluatorEmployeeId = current.evaluatorEmployeeId;
      const overview = await tx.get(overviewRef()); const summaryRef = summaries().doc(current.traineeKey); const traineeSummaryRef = trainees().doc(current.traineeKey);
      const summarySnap = await tx.get(summaryRef); const traineeSummary = await tx.get(traineeSummaryRef);
      const reviewHistory = current.status === STATUS.REVIEW_REQUESTED ? reviewHistoryWithResolution(current, actor, 'finalized_override', cleanLong(payload?.response, MAX_TEXT), nowMs) : (current.reviewHistory || []);
      const next = { ...current, status: STATUS.FINALIZED, reviewHistory, finalizedWithOpenReview: current.status === STATUS.REVIEW_REQUESTED, finalizedAtMs: nowMs, finalizedByEmployeeId: actor.employeeId, finalizedByName: actor.name, updatedAtMs: nowMs };
      const merged = mergeSummary(summarySnap.exists ? summarySnap.data() : {}, next);
      tx.set(ref, next); tx.delete(queue().doc(id)); tx.set(recentFinalized().doc(id), centerRecord(next)); tx.set(orienteeRecordRef(current.traineeKey, id), safeOrienteeRecord(next));
      tx.set(traineeSummaryRef, { ...nextTraineeSummary(traineeSummary.exists ? traineeSummary.data() : {}, next, fromStatus, STATUS.FINALIZED), updatedAtMs: nowMs }, { merge: true });
      tx.set(summaryRef, { ...merged, updatedAtMs: nowMs }, { merge: true });
      tx.set(overviewRef(), { ...nextOverview(overview.exists ? overview.data() : {}, fromStatus, STATUS.FINALIZED), updatedAtMs: nowMs }, { merge: true });
    });
    await notifySummative({ eventKey: `summative:${id}:finalized`, recipientEmployeeId: orienteeId, title: 'Evaluation approved', body: 'Your Summative Evaluation has been finalized.', evaluationId: id, status: STATUS.FINALIZED });
    if (isHubAdmin(actor) && evaluatorEmployeeId && evaluatorEmployeeId !== actor.employeeId) await notifySummative({ eventKey: `summative:${id}:finalized-admin:${actor.employeeId}`, recipientEmployeeId: evaluatorEmployeeId, title: 'Evaluation finalized', body: 'An Educator Hub administrator finalized an evaluation you submitted.', evaluationId: id, status: STATUS.FINALIZED });
    return { ok: true, status: STATUS.FINALIZED };
  }

  async function handleReject(payload, actor) {
    if (!isHubAdmin(actor)) throw new HttpsError('permission-denied', 'Only Owner or employee 8994 can reject evaluations.');
    const id = clean(payload?.evaluationId, 160); const reason = cleanLong(payload?.reason, MAX_TEXT);
    if (reason.length < 10) throw new HttpsError('invalid-argument', 'Rejection reason is required.');
    const nowMs = Date.now(); let orienteeId = '';
    await rosterScope.runTransaction(async (tx) => {
      const ref = evaluations().doc(id); const snap = await tx.get(ref); if (!snap.exists) throw new HttpsError('not-found', 'Evaluation was not found.');
      const current = { id: snap.id, ...(snap.data() || {}) };
      if (![STATUS.PENDING_TRAINEE, STATUS.PENDING_FINAL, STATUS.REVIEW_REQUESTED].includes(current.status)) throw new HttpsError('failed-precondition', 'This evaluation cannot be rejected in its current state.');
      orienteeId = current.orienteeId; const fromStatus = current.status;
      const reviewHistory = current.status === STATUS.REVIEW_REQUESTED ? reviewHistoryWithResolution(current, actor, 'rejected', reason, nowMs) : (current.reviewHistory || []);
      const next = { ...current, status: STATUS.REJECTED, reviewHistory, rejectedAtMs: nowMs, rejectedByEmployeeId: actor.employeeId, rejectedByName: actor.name, rejectionReason: reason, updatedAtMs: nowMs };
      const overview = await tx.get(overviewRef()); const traineeSummaryRef = trainees().doc(current.traineeKey); const traineeSummary = await tx.get(traineeSummaryRef);
      tx.set(ref, next); tx.delete(queue().doc(id)); tx.set(recentFinalized().doc(id), centerRecord(next)); tx.set(orienteeRecordRef(current.traineeKey, id), safeOrienteeRecord(next));
      tx.set(traineeSummaryRef, { ...nextTraineeSummary(traineeSummary.exists ? traineeSummary.data() : {}, next, fromStatus, STATUS.REJECTED), updatedAtMs: nowMs }, { merge: true });
      tx.set(overviewRef(), { ...nextOverview(overview.exists ? overview.data() : {}, fromStatus, STATUS.REJECTED), updatedAtMs: nowMs }, { merge: true });
    });
    await notifySummative({ eventKey: `summative:${id}:rejected`, recipientEmployeeId: orienteeId, title: 'Evaluation status updated', body: 'A Summative Evaluation was rejected by Educator Hub administration.', evaluationId: id, status: STATUS.REJECTED });
    return { ok: true, status: STATUS.REJECTED };
  }

  async function handleDelete(payload, actor) {
    if (!isHubAdmin(actor)) throw new HttpsError('permission-denied', 'Only Owner or employee 8994 can delete evaluations.');
    const id = clean(payload?.evaluationId, 160); const reason = cleanLong(payload?.reason, MAX_TEXT);
    if (reason.length < 10) throw new HttpsError('invalid-argument', 'Delete reason is required.');
    const nowMs = Date.now();
    await rosterScope.runTransaction(async (tx) => {
      const ref = evaluations().doc(id);
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'Evaluation was not found.');
      const current = { id: snap.id, ...(snap.data() || {}) };
      if (current.status === STATUS.DELETED) throw new HttpsError('failed-precondition', 'This evaluation is already deleted.');

      const traineeSummaryRef = trainees().doc(current.traineeKey);
      const summaryRef = summaries().doc(current.traineeKey);
      const orienteeCollection = trainees().doc(current.traineeKey).collection('summativeEvaluations');
      const recentFinalizedQuery = orienteeCollection.orderBy('finalizedAtMs', 'desc').limit(3);
      const recentUpdatedQuery = orienteeCollection.orderBy('updatedAtMs', 'desc').limit(3);
      const [overviewSnap, traineeSummarySnap, summarySnap, recentFinalizedSnap, recentUpdatedSnap] = await Promise.all([
        tx.get(overviewRef()),
        tx.get(traineeSummaryRef),
        tx.get(summaryRef),
        tx.get(recentFinalizedQuery),
        tx.get(recentUpdatedQuery),
      ]);

      const overview = nextOverview(overviewSnap.exists ? overviewSnap.data() : {}, current.status, '');
      overview.totalEvaluations = Math.max(0, overview.totalEvaluations - 1);
      const traineeSummary = nextTraineeSummary(traineeSummarySnap.exists ? traineeSummarySnap.data() : {}, current, current.status, '');
      traineeSummary.totalEvaluations = Math.max(0, traineeSummary.totalEvaluations - 1);
      const latestRemaining = recentUpdatedSnap.docs
        .map((document) => ({ id: document.id, ...(document.data() || {}) }))
        .find((item) => item.id !== id && item.status !== STATUS.DELETED) || null;
      traineeSummary.latestEvaluationDateKey = clean(latestRemaining?.dateKey, 20);
      traineeSummary.latestEvaluationUpdatedAtMs = Number(latestRemaining?.updatedAtMs || 0);

      if (current.status === STATUS.FINALIZED) {
        if (!summarySnap.exists) throw new HttpsError('failed-precondition', 'Finalized performance summary is missing. Delete was not applied.');
        let nextPerformance;
        try {
          const remainingFinalized = recentFinalizedSnap.docs
            .map((document) => ({ id: document.id, ...(document.data() || {}) }))
            .filter((item) => item.id !== id && item.status === STATUS.FINALIZED && Number(item.finalizedAtMs || 0) > 0)
            .slice(0, 2);
          nextPerformance = summaryAfterFinalizedDelete(summarySnap.data() || {}, current, remainingFinalized);
        } catch (error) {
          throw new HttpsError('failed-precondition', clean(error?.message || 'Finalized performance summary is inconsistent.', 300));
        }
        if (nextPerformance) tx.set(summaryRef, { ...nextPerformance, updatedAtMs: nowMs }, { merge: false });
        else tx.delete(summaryRef);
      }

      const next = { ...current, status: STATUS.DELETED, deletedAtMs: nowMs, deletedByEmployeeId: actor.employeeId, deletedByName: actor.name, deleteReason: reason, updatedAtMs: nowMs };
      tx.set(ref, next);
      tx.delete(queue().doc(id));
      tx.delete(recentFinalized().doc(id));
      tx.delete(orienteeRecordRef(current.traineeKey, id));
      const trainerProjectionRef = trainerReviewItemRef(
        db,
        normalizeEmployeeId(current.preceptorEmployeeId, canonicalEmployeeId),
        trainerReviewProjectionId('summative', id),
      );
      if (trainerProjectionRef) tx.delete(trainerProjectionRef);
      tx.set(traineeSummaryRef, { ...traineeSummary, updatedAtMs: nowMs }, { merge: true });
      tx.set(overviewRef(), { ...overview, updatedAtMs: nowMs }, { merge: true });
    });
    return { ok: true, status: STATUS.DELETED };
  }

  async function educatorSummativeHandler(payload = {}, context = {}) {
    const action = clean(payload?.action, 80).toLowerCase();
    const realActor = await loadActor(context || {});
    const viewAsPreview = payload?.viewAsPreview || null;
    if (viewAsPreview) {
      if (!['my_summary', 'my_list', 'my_details'].includes(action)) throw new HttpsError('failed-precondition', 'Summative View As is read-only.');
      const previewActor = await resolveViewAsActor(realActor, viewAsPreview);
      if (action === 'my_summary') return handleMySummary(previewActor);
      if (action === 'my_list') return handleMyList(previewActor);
      return handleMyDetails(payload, previewActor);
    }
    if (['my_summary', 'my_list', 'my_details', 'respond'].includes(action)) {
      if (action === 'my_summary') return handleMySummary(realActor);
      if (action === 'my_list') return handleMyList(realActor);
      if (action === 'my_details') return handleMyDetails(payload, realActor);
      return handleRespond(payload, realActor);
    }
    const educator = await authorizeEducator(realActor, context);
    if (action === 'duty_context') return handleDutyContext(payload, educator);
    if (action === 'plan_date') return handlePlanSummativeDate(payload, educator);
    if (action === 'preceptor_search') return handlePreceptorSearch(payload, educator);
    if (action === 'center') return handleCenter(educator);
    if (action === 'dashboard') return handleDashboard(educator);
    if (action === 'educator_history') {
      const directoryId = clean(payload?.directoryId, 250);
      if (!directoryId) throw new HttpsError('invalid-argument', 'Orientee is required.');
      orienteeFromDocument(await db.collection('orienteeDirectory').doc(directoryId).get(), false);
      const snap = await evaluations().where('directoryId', '==', directoryId).limit(501).get();
      if (snap.size > 500) throw new HttpsError('resource-exhausted', 'This orientee has too many evaluations. Contact Education.');
      return { items: snap.docs.map(doc => centerRecord({ ...(doc.data() || {}), id: doc.id })).sort((a,b) => b.dateKey.localeCompare(a.dateKey) || b.updatedAtMs - a.updatedAtMs) };
    }
    if (action === 'details') return handleEducatorDetails(payload, educator);
    if (action === 'submit') return handleSubmit(payload, educator);
    if (action === 'revise') return handleRevise(payload, educator);
    if (action === 'maintain') return handleMaintain(payload, educator);
    if (action === 'finalize') return handleFinalize(payload, educator);
    if (action === 'reject') return handleReject(payload, educator);
    if (action === 'delete') return handleDelete(payload, educator);
    throw new HttpsError('invalid-argument', 'Unsupported Summative Evaluation action.');
  }
  return (payload, context) => rosterScope.run(() => educatorSummativeHandler(payload, context));
}

module.exports = {
  ROOT_COLLECTION,
  ROOT_DOCUMENT,
  STATUS,
  stableTraineeKey,
  deterministicEvaluationId,
  calculateScore,
  validateResponses,
  validateCriterionComments,
  percentageFromLegacy,
  validateEvaluationDate,
  monthsBetweenIso,
  safeOrienteeRecord,
  sanitizeOrienteeDto,
  mergeSummary,
  summaryAfterFinalizedDelete,
  workflowDashboardDto,
  nextOverview,
  nextTraineeSummary,
  createEducatorSummativeCallable,
  createEducatorSummativeHandler,
};
