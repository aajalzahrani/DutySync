'use strict';

const crypto = require('crypto');
const {createEducationDutyReads} = require('./sharedEducationDutyReads.cjs');
const { loadEducationCoverageSnapshot } = require('./educationCoverageRead');
const {
  IDENTITY_SYNC_VERSION,
  normalizeEmail: normalizeIdentityEmail,
  normalizeName: normalizeIdentityName,
  resolveImportedRole,
  resolveSourceAccess,
} = require('./employeeIdentity');
const { findUniqueTrainerMatch, resolveTargetContext, trainerMatchesShift } = require('./orienteeMatching');
const { EDUCATION_WEEKEND_MIN_9D_DAYS, educationWeekendWorkweekDateKeys, isOrienteeCode, resolveOrienteeTrainerTarget } = require('./shared/domain/scheduleCodes');
const { assessmentScheduleId, assessmentScheduleRef, createAssessmentPlan, verifyAssessmentPlan, canonicalShiftEnd, firstEntryLate, resolveSubmissionSchedule } = require('./educationTimingPolicy');
const viewAsConfig = require('./shared/viewAsConfig.json');
const { TRAINER_REVIEW_LIST_LIMIT, stableTrainerKey, trainerItemsRef, trainerReviewItemRef, trainerReviewProjectionId, writeTrainerReviewProjection } = require('./traineeReviewProjection');
const {
  TEMPLATE_VERSION,
  DOMAIN_ITEMS,
  ALL_ITEM_ID_SET,
} = require('./educatorHubTemplateV1');
const {
  TEMPLATE_VERSION: DAILY_PROGRESS_TEMPLATE_VERSION,
  MIN_NOTE_CHARACTERS: DAILY_PROGRESS_MIN_NOTE_CHARACTERS,
  MAX_NOTE_CHARACTERS: DAILY_PROGRESS_MAX_NOTE_CHARACTERS,
  COMMON_EDUCATION_ITEMS: DAILY_PROGRESS_EDUCATION_ITEMS,
  EVALUATION_DOMAINS: DAILY_PROGRESS_EVALUATION_DOMAINS,
  TEMPLATES: DAILY_PROGRESS_TEMPLATES,
  getDailyClinicalTemplate,
  normalizeDailyClinicalArea,
  normalizeDailyClinicalCode,
  resolveAmbulatoryTrack: resolveDailyProgressAmbulatoryTrack,
  getAmbulatoryTrack: getDailyProgressAmbulatoryTrack,
  templateItemIds: dailyProgressTemplateItemIds,
  allTemplateItems: dailyProgressAllTemplateItems,
  isPerformanceRating: isDailyProgressRating,
  ratingPoint: dailyProgressRatingPoint,
  dailyClinicalProgressRecordId,
} = require('./shared/domain/dailyClinicalProgress');
const {
  DAILY_PROGRESS_TIMELINE_LIMIT,
  workflowSnapshot: dailyProgressWorkflowSnapshot,
  buildTimelineEvent: buildDailyProgressTimelineEvent,
  isLowRating: isDailyProgressLowRating,
  deadlineForStatus: dailyProgressDeadlineForStatus,
  autoProcessTargetStatus: dailyProgressAutoProcessTargetStatus,
} = require('./dailyClinicalProgressWorkflow');

const HUB_ROOT_COLLECTION = 'educatorHub';
const HUB_ROOT_DOCUMENT = 'spotChecks';
const RECENT_LIMIT = 20;
const SEARCH_LIMIT = 25;
const ON_DUTY_TRAINEE_LIMIT = 30;
const HISTORY_LIMIT = 10;
const MAX_TEXT = 4000;
const PRIVILEGED_EMPLOYEE_ID = '8994';
const DUTY_CONTEXT_VERSION = 1;
const MY_SPOT_LIST_LIMIT = 40;
const SPOT_WORKFLOW_VERSION = 2;
const SPOT_PROGRESS_LIMIT = 80;
const SPOT_DELETE_REBUILD_LIMIT = 500;
const TRAINEE_EVENT_LIST_LIMIT = 500;
const TRAINEE_EVENT_DAY_LIMIT = 200;
const TRAINEE_EVENT_MAX_DAYS = 120;
const TRAINEE_EVENT_MAX_REPORT_PERIODS = 8;
const TRAINEE_EVENT_MAX_REPORT_DAYS = 366;
const TRAINEE_EVENT_OVERVIEW_TRAINEE_LIMIT = 500;
const TRAINEE_EVENT_OVERVIEW_EVENT_LIMIT = 5000;
const TRAINEE_EVENT_TYPES = Object.freeze({
  sick_leave: 'Sick Leave', emergency_leave: 'Emergency Leave', death_leave: 'Death Leave', absence: 'Absence',
  code_change: 'Code Change', early_leave: 'Early Leave', late_coming: 'Late Coming',
});
const TRAINEE_EVENT_UNAVAILABLE_TYPES = new Set(['sick_leave','emergency_leave','death_leave','absence']);
const TRAINEE_EVENT_SUPPORT_TYPES = new Set();
const TRAINEE_EVENT_TIMING_TYPES = new Set(['early_leave','late_coming']);
const ACTIVE_OPERATIONAL_EVENT_STATUSES = new Set([
  'pending_operation_review',
  'approved_schedule_pending_update',
  'pending_line_manager_approval',
  'line_manager_approved',
  'schedule_updated_pending_line_manager_followup',
  'schedule_updated_pending_operation_closure',
  'schedule_updated_pending_line_manager_closure',
  'line_manager_followup_completed',
  'operation_closed',
  'line_manager_closed',
]);
const UNAVAILABLE_OPERATIONAL_EVENT_TYPES = new Set(['sick_leave', 'emergency_leave', 'annual_leave', 'death_leave', 'accompany_leave', 'absence']);
const SUPPORT_OPERATIONAL_EVENT_TYPES = new Set(['overtime', 'time_owing']);

const DUTY_OPERATIONAL_LOCK_LIMIT = 320;
const SPOT_LEVELS = new Set(['beginner', 'intermediate', 'advanced']);
const SPOT_STATUS = Object.freeze({
  PENDING_TRAINEE: 'pending_trainee_review',
  PENDING_FINAL: 'pending_final_approval',
  FINALIZED: 'finalized',
});
const DAILY_PROGRESS_STATUS = Object.freeze({
  DRAFT: 'draft',
  RETURNED_TRAINEE: 'returned_to_trainee',
  PENDING_TRAINER: 'pending_trainer',
  RETURNED_TRAINER: 'returned_to_trainer',
  PENDING_EDUCATOR: 'pending_educator',
  FINALIZED: 'finalized',
});
const DAILY_PROGRESS_RECORD_LIMIT = 240;
const DAILY_PROGRESS_QUEUE_LIMIT = 120;
const TRAINER_HISTORY_ORIENTEE_LIMIT = 40;
const DAILY_PROGRESS_SCHEMA_VERSION = 2;
const DAILY_PROGRESS_DELETE_TIMELINE_LIMIT = DAILY_PROGRESS_TIMELINE_LIMIT;

// BEGIN EDUCATION QUALITY REPORT HELPERS v1.0.0 (pure contracts)
const EDUCATION_QUALITY_FIELDS = Object.freeze(['assignmentQuality', 'statisticsAccuracy', 'preceptorComments']);
const EDUCATION_QUALITY_NOT_ASSESSED = 'not_assessed';
const EDUCATION_REPORT_ACTIVE_LIMIT = 500;
const EDUCATION_REPORT_PER_SOURCE_LIMIT = 500;
const EDUCATION_REPORT_TOTAL_LIMIT = 5000;
const EDUCATION_REPORT_MAX_DAYS = 366;

function validateEducationQualityReview(input, HttpsError, allowNotAssessed = true) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpsError('invalid-argument', 'Preceptor Quality Review is required for final approval.');
  }
  const ratings = {};
  for (const field of EDUCATION_QUALITY_FIELDS) {
    const value = input[field];
    if (value !== 1 && value !== 2 && !(allowNotAssessed && value === EDUCATION_QUALITY_NOT_ASSESSED)) {
      throw new HttpsError('invalid-argument', `Select a Preceptor Quality Review rating for ${field}.`);
    }
    ratings[field] = value;
  }
  const rawFeedback = String(input.feedback ?? '').trim();
  if (rawFeedback.length > 500) throw new HttpsError('invalid-argument', 'Preceptor improvement feedback must be 500 characters or fewer.');
  if (Object.values(ratings).includes(1) && !rawFeedback) {
    throw new HttpsError('invalid-argument', 'Improvement feedback is required when a rating is one star.');
  }
  return { ratings, feedback: rawFeedback, schemaVersion: allowNotAssessed ? 1 : 2 };
}

function aggregateEducationQualityEvidence(evidence, activeOrientees) {
  const output = { preceptor: [], orientee: [], educator: [] };
  const groups = { preceptor: new Map(), orientee: new Map(), educator: new Map() };
  function ensure(kind, id, name) {
    if (!id) return null;
    const target = groups[kind];
    if (!target.has(id)) target.set(id, {
      id, name: name || id, spotChecks: 0, finalizedSpotChecks: 0,
      dailyStatistics: 0, finalizedDailyStatistics: 0, qualityReviews: 0, historicalQualityReviews: 0,
      lateProcessing: { autoProcessed: 0, justified: 0, unjustified: 0, notRecorded: 0, technicalMissed: 0, missed: 0, unclassified: 0 },
      people: new Set(), educators: new Set(), preceptors: new Set(),
      quality: Object.fromEntries(EDUCATION_QUALITY_FIELDS.map((field) => [field, { met: 0, needsImprovement: 0, notAssessed: 0, rated: 0 }])),
    });
    return target.get(id);
  }
  for (const trainee of activeOrientees) ensure('orientee', trainee.directoryId, trainee.displayName);
  for (const item of evidence) {
    for (const [kind, id, name] of [
      ['preceptor', item.preceptorEmployeeId, item.preceptorName],
      ['orientee', item.directoryId, item.orienteeName],
      ['educator', item.educatorEmployeeId, item.educatorName],
    ]) {
      const row = ensure(kind, id, name);
      if (!row) continue;
      if (item.type === 'spot_check') { row.spotChecks++; if (item.status === 'finalized') row.finalizedSpotChecks++; }
      if (item.type === 'daily_statistics') { row.dailyStatistics++; if (item.status === 'finalized') row.finalizedDailyStatistics++; }
      if (item.directoryId) row.people.add(item.directoryId);
      if (item.educatorEmployeeId) row.educators.add(item.educatorEmployeeId);
      if (item.preceptorEmployeeId) row.preceptors.add(item.preceptorEmployeeId);
      if (item.type === 'daily_statistics' && item.preceptorAutoProcessed === true) {
        row.lateProcessing.autoProcessed++;
        const lateDecision = item.latePreceptorProcessing?.decision;
        if (lateDecision === 'justified') row.lateProcessing.justified++;
        else if (lateDecision === 'unjustified') {
          row.lateProcessing.unjustified++;
          if (item.latePreceptorProcessing.classification === 'technical_missed') row.lateProcessing.technicalMissed++;
          else if (item.latePreceptorProcessing.classification === 'missed') row.lateProcessing.missed++;
          else row.lateProcessing.unclassified++;
        }
        else row.lateProcessing.notRecorded++;
      }
      if (item.quality && item.type === 'daily_statistics' && item.status === 'finalized') {
        row.qualityReviews++;
        if (item.qualitySchemaVersion === 1) { row.historicalQualityReviews++; continue; }
        for (const field of EDUCATION_QUALITY_FIELDS) {
          const rating = item.quality[field];
          if (rating === 2) { row.quality[field].met++; row.quality[field].rated++; }
          else if (rating === 1) { row.quality[field].needsImprovement++; row.quality[field].rated++; }
          else if (rating === EDUCATION_QUALITY_NOT_ASSESSED) row.quality[field].notAssessed++;
        }
      }
    }
  }
  for (const kind of ['preceptor','orientee','educator']) {
    output[kind] = Array.from(groups[kind].values()).map((row) => ({
      id: row.id, name: row.name, spotChecks: row.spotChecks, finalizedSpotChecks: row.finalizedSpotChecks,
      dailyStatistics: row.dailyStatistics, finalizedDailyStatistics: row.finalizedDailyStatistics,
      qualityReviews: row.qualityReviews, historicalQualityReviews: row.historicalQualityReviews,
      lateProcessing: row.lateProcessing, orienteeCount: row.people.size, educatorCount: row.educators.size,
      preceptorCount: row.preceptors.size,
      quality: Object.fromEntries(EDUCATION_QUALITY_FIELDS.map((field) => [field, {
        ...row.quality[field], rate: row.quality[field].rated > 0 ? Math.round(100 * row.quality[field].met / row.quality[field].rated) : null,
      }])),
    })).sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }
  return output;
}


// Current auto-forwarding is narrow: only the latest, real system transition
// may bypass an absent Preceptor action. Historical lateness NEVER bypasses it.
function wasPreceptorAutoForwarded(record) {
  return record?.requiresTrainer === true &&
    record?.status === DAILY_PROGRESS_STATUS.PENDING_EDUCATOR &&
    record?.lastActionType === 'system_timeout_transition' &&
    Number(record?.lastActionAtMs || 0) > 0;
}

function hadPreceptorAutoForwarded(record) {
  return record?.requiresTrainer === true &&
    record?.status === DAILY_PROGRESS_STATUS.PENDING_EDUCATOR &&
    (Number(record?.preceptorAutoProcessedAtMs || 0) > 0 || wasPreceptorAutoForwarded(record));
}

function validateLatePreceptorProcessing(input, HttpsError, currentContract = false) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      !['justified','unjustified'].includes(input.decision)) {
    throw new HttpsError('invalid-argument', 'Select the late Preceptor processing decision.');
  }
  const comment = String(input.comment ?? '').trim();
  if ((!currentContract && !comment) || comment.length > 500) {
    throw new HttpsError('invalid-argument', currentContract ? 'Keep the optional comment within 500 characters.' : 'A comment of 1 to 500 characters is required for late Preceptor processing.');
  }
  if (!currentContract) return { decision: input.decision, comment, schemaVersion: 1 };
  const classification = String(input.classification ?? '').trim();
  if (input.decision === 'unjustified' ? !['technical_missed', 'missed'].includes(classification) : !!classification) {
    throw new HttpsError('invalid-argument', 'Select the applicable late processing category.');
  }
  return { decision: input.decision, comment, classification: classification || null, schemaVersion: 2 };
}

// Versioned approval contracts allow already-released clients to finish their work
// while the new UI enforces a complete, server-validated quality review.
// Legacy approvals are distinctly recorded as unassessed, never assigned fabricated scores.
const DAILY_PROGRESS_EDUCATOR_LEGACY_ACTION = 'daily_progress_educator_decide';
const DAILY_PROGRESS_EDUCATOR_QUALITY_ACTION = 'daily_progress_educator_decide_v2';
const DAILY_PROGRESS_EDUCATOR_MONITOR_ACTION = 'daily_progress_educator_decide_v3';
const DAILY_PROGRESS_EDUCATOR_MONITOR_V4_ACTION = 'daily_progress_educator_decide_v4';
function resolveEducationQualityApprovalContract(action, payload, requiresPreceptor, decision, HttpsError, autoProcessed = false) {
  const isLegacy = action === DAILY_PROGRESS_EDUCATOR_LEGACY_ACTION;
  const isQualityV2 = action === DAILY_PROGRESS_EDUCATOR_QUALITY_ACTION;
  const isMonitoringV3 = action === DAILY_PROGRESS_EDUCATOR_MONITOR_ACTION;
  const isMonitoringV4 = action === DAILY_PROGRESS_EDUCATOR_MONITOR_V4_ACTION;
  if (!isLegacy && !isQualityV2 && !isMonitoringV3 && !isMonitoringV4) throw new HttpsError('invalid-argument', 'Unsupported Educator approval contract.');
  const provided = payload?.preceptorQuality != null;
  const lateProvided = payload?.latePreceptorProcessing != null;
  if (!requiresPreceptor || decision !== 'approve') {
    if (provided || lateProvided) throw new HttpsError('invalid-argument', 'Preceptor monitoring is for final approval on Preceptor-routed records only.');
    return { review: null, lateReview: null, state: null, contractVersion: isMonitoringV4 ? 4 : isMonitoringV3 ? 3 : (isQualityV2 ? 2 : 1) };
  }
  if (!isMonitoringV3 && !isMonitoringV4 && lateProvided) {
    throw new HttpsError('invalid-argument', 'The current Preceptor monitoring action is required.');
  }
  if (isLegacy) {
    if (provided) throw new HttpsError('invalid-argument', 'Use the current Preceptor Quality Review approval action.');
    return { review: null, lateReview: null, state: 'legacy_unrated', contractVersion: 1 };
  }
  if (isQualityV2) {
    return { review: validateEducationQualityReview(payload?.preceptorQuality, HttpsError),
      lateReview: null, state: 'assessed', contractVersion: 2 };
  }
  if (autoProcessed && !lateProvided) {
    throw new HttpsError('invalid-argument', 'Late Preceptor Processing review is required for this record.');
  }
  if (!autoProcessed && lateProvided) {
    throw new HttpsError('invalid-argument', 'Late Preceptor Processing is not applicable to this record.');
  }
  return {
    review: validateEducationQualityReview(payload?.preceptorQuality, HttpsError, false),
    lateReview: autoProcessed ? validateLatePreceptorProcessing(payload.latePreceptorProcessing, HttpsError, isMonitoringV4) : null,
    state: 'assessed', contractVersion: isMonitoringV4 ? 4 : 3,
  };
}

function aggregateMonthlyPreceptorMonitoring(rows) {
  const seen = new Set();
  const manualSeen = new Set();
  const groups = new Map();
  // Prefer canonical assessments over external assessments for the same
  // Orientee/date. Suppressed standalone entries remain visible as a log.
  const sorted = [...rows].sort((a, b) => Number(a.source === 'standalone_manual') - Number(b.source === 'standalone_manual'));
  for (const row of sorted) {
    const key = JSON.stringify([row.directoryId, row.recordId]);
    if (!row.directoryId || !row.recordId || !row.preceptorEmployeeId) continue;
    const standalone = row.source === 'standalone_manual';
    if (standalone && manualSeen.has(key)) continue;
    const excluded = standalone && (row.superseded === true || seen.has(key));
    const counterOnly = standalone && row.schemaVersion === 2 && ['missed','technical_missed'].includes(row.monitoringKind);
    const rating = row.ratings || {};
    // Historical unclassified quality must not be reinterpreted as performance.
    const valid = row.schemaVersion === 2 && EDUCATION_QUALITY_FIELDS.every(field => [1, 2].includes(rating[field]));
    if ((!standalone && seen.has(key)) || (!valid && !counterOnly)) continue;
    if (standalone) manualSeen.add(key);
    if (!excluded) seen.add(key);
    const group = groups.get(row.preceptorEmployeeId) || { preceptorEmployeeId: row.preceptorEmployeeId, preceptorName: row.preceptorName || row.preceptorEmployeeId,
      totalEvaluations: 0, validAssignments: 0, invalidAssignments: 0, justifiedEvaluations: 0, invalidEvaluations: 0,
      invalidStatistics: 0, missedEvaluations: 0, technicalMissedEvaluations: 0, unclassifiedLate: 0, justifiedLate: 0, entries: [] };
    if (!excluded && !counterOnly) {
      group.totalEvaluations++;
      group.validAssignments += Number(rating.assignmentQuality === 2);
      group.invalidAssignments += Number(rating.assignmentQuality === 1);
      group.justifiedEvaluations += Number(rating.preceptorComments === 2);
      group.invalidEvaluations += Number(rating.preceptorComments === 1);
      group.invalidStatistics += Number(rating.statisticsAccuracy === 1);
    }
    if (!excluded && counterOnly) {
      group.missedEvaluations += Number(row.monitoringKind === 'missed');
      group.technicalMissedEvaluations += Number(row.monitoringKind === 'technical_missed');
    }
    const late = !standalone && row.preceptorAutoProcessedAtMs > 0 ? row.latePreceptorProcessing : null;
    if (!excluded && !standalone) {
      if (row.preceptorAutoProcessedAtMs > 0 && !late?.decision) group.unclassifiedLate++;
      if (late?.decision === 'justified') group.justifiedLate++;
      if (late?.decision === 'unjustified') {
        if (late.classification === 'technical_missed') group.technicalMissedEvaluations++;
        else if (late.classification === 'missed') group.missedEvaluations++;
        else group.unclassifiedLate++;
      }
    }
    group.entries.push({ dateKey: row.dateKey, directoryId: row.directoryId, recordId: row.recordId,
      orienteeName: row.orienteeName, educatorName: row.educatorName, ratings: rating,
      feedback: row.feedback || '', latePreceptorProcessing: late || null,
      source: standalone ? 'standalone_manual' : row.source === 'manual' ? 'manual' : 'automatic',
      monitoringKind: counterOnly ? row.monitoringKind : 'evaluation', counted: !excluded,
      manualNote: row.manualNote || '' });
    groups.set(row.preceptorEmployeeId, group);
  }
  return Array.from(groups.values()).map(group => {
    const score = group.validAssignments + group.justifiedEvaluations;
    const maximum = group.totalEvaluations * 2;
    return { ...group, score, maximum, percentage: maximum ? score / maximum * 100 : null,
      entries: group.entries.sort((a, b) => b.dateKey.localeCompare(a.dateKey) || a.source.localeCompare(b.source)) };
  }).sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1) || a.preceptorName.localeCompare(b.preceptorName) || a.preceptorEmployeeId.localeCompare(b.preceptorEmployeeId));
}

// END EDUCATION QUALITY REPORT HELPERS v1.0.0


function clean(value, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

function cleanEmail(value) {
  return clean(value, 320).toLowerCase();
}

const VIEW_AS_OWNER_EMAIL = cleanEmail(viewAsConfig.ownerEmail);
const VIEW_AS_READ_ACTIONS = new Set(['education_coverage','access','home','recent','search_orientee','duty_context','trainee','history','details','my_spot_list','my_spot_details','trainer_reviews_home','trainer_reviews_list','trainer_review_details','trainer_review_history','trainee_event_home','trainee_event_list','trainee_event_day_status','trainee_event_form_context','trainee_event_report','trainee_event_overview_report','daily_progress_home','daily_progress_dashboard','daily_progress_search','daily_progress_profile','daily_progress_educator_record']);

function clampInteger(value, minimum, maximum, fallback = 0) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.round(parsed)));
}

function isValidIsoDate(value) {
  const match = clean(value, 20).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function stableTraineeKey(directoryId) {
  const raw = clean(directoryId, 300);
  if (!raw) return '';
  return `t_${crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 40)}`;
}

function traineeEventImpactKind(eventType) {
  const type = clean(eventType, 80).toLowerCase();
  if (TRAINEE_EVENT_UNAVAILABLE_TYPES.has(type)) return 'unavailable';
  if (type === 'code_change') return 'code_change';
  if (TRAINEE_EVENT_TIMING_TYPES.has(type)) return 'timing';
  if (TRAINEE_EVENT_SUPPORT_TYPES.has(type)) return 'support';
  return 'other';
}

function addIsoDays(dateKey, offset) {
  if (!isValidIsoDate(dateKey)) return '';
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + Number(offset || 0)));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function isoDateDiffDays(startDate, endDate) {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) return -1;
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  return Math.round((end - start) / 86400000);
}

function elapsedTrainingMonths(startDate, asOfDate) {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(asOfDate) || startDate > asOfDate) return 0;
  const [startYear, startMonth, startDay] = startDate.split('-').map(Number);
  const [endYear, endMonth, endDay] = asOfDate.split('-').map(Number);
  let months = (endYear - startYear) * 12 + (endMonth - startMonth);
  if (endDay < startDay) months -= 1;
  return clampInteger(months, 0, 240, 0);
}

function enumerateIsoDates(startDate, endDate, maximum = TRAINEE_EVENT_MAX_DAYS) {
  const diff = isoDateDiffDays(startDate, endDate);
  if (diff < 0 || diff + 1 > maximum) return [];
  return Array.from({ length: diff + 1 }, (_, index) => addIsoDays(startDate, index));
}

function deterministicTraineeEventId(actorUid, clientRequestId) {
  const raw = `${clean(actorUid, 200)}|${clean(clientRequestId, 200)}`;
  return `te_${crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 40)}`;
}

function traineeEventCodeSuggestions(currentCode, sourceArea, sourceShift) {
  const code = clean(currentCode, 80).toUpperCase().replace(/\s+/g, '');
  const suggestions = new Set(code ? [code] : []);
  if (!code || !isOrienteeCode(code)) return Array.from(suggestions);
  const resolved = resolveOrienteeTrainerTarget({ orienteeCode: code, sourceRosterType: sourceArea, sourceShift });
  const number = clean(resolved?.trainerNumber, 20);
  if (number) {
    [`O${number}`, `OC${number}`, `OG${number}`, `ONC${number}`, `ONG${number}`].forEach((value) => suggestions.add(value));
  }
  return Array.from(suggestions).slice(0, 8);
}

function traineeEventDto(id, raw) {
  return {
    id: clean(id, 120),
    directoryId: clean(raw?.directoryId, 300),
    stableKey: clean(raw?.stableKey, 120),
    orienteeId: clean(raw?.orienteeId, 120),
    traineeName: clean(raw?.traineeName, 250),
    traineeEmail: cleanEmail(raw?.traineeEmail),
    eventType: clean(raw?.eventType, 80).toLowerCase(),
    eventTypeLabel: clean(raw?.eventTypeLabel, 120),
    impactKind: clean(raw?.impactKind, 40),
    status: clean(raw?.status, 40).toLowerCase() || 'active',
    startDate: clean(raw?.startDate, 20),
    endDate: clean(raw?.endDate, 20),
    durationDays: Math.max(1, Number(raw?.durationDays || 1)),
    affectedDates: Array.isArray(raw?.affectedDates) ? raw.affectedDates.map((value) => clean(value, 20)).filter(Boolean) : [],
    originalShiftCode: clean(raw?.originalShiftCode, 80),
    newShiftCode: clean(raw?.newShiftCode, 80),
    shift: clean(raw?.shift, 40),
    newShift: clean(raw?.newShift, 40).toLowerCase(),
    area: clean(raw?.area, 80),
    code: clean(raw?.code, 80),
    hours: Math.max(0, Number(raw?.hours || 0)),
    lateMinutes: clean(raw?.eventType, 80).toLowerCase() === 'late_coming' ? Math.max(0, Math.round(Number(raw?.lateMinutes ?? Number(raw?.hours || 0) * 60) || 0)) : 0,
    reason: clean(raw?.reason, MAX_TEXT),
    notes: clean(raw?.notes, MAX_TEXT),
    createdAtMs: Math.max(0, Number(raw?.createdAtMs || 0)),
    createdByEmployeeId: clean(raw?.createdByEmployeeId, 120),
    createdByName: clean(raw?.createdByName, 250),
    updatedAtMs: Math.max(0, Number(raw?.updatedAtMs || 0)),
    updatedByEmployeeId: clean(raw?.updatedByEmployeeId, 120),
    updatedByName: clean(raw?.updatedByName, 250),
    cancelledAtMs: Math.max(0, Number(raw?.cancelledAtMs || 0)),
    cancelledByName: clean(raw?.cancelledByName, 250),
    revision: Math.max(1, Number(raw?.revision || 1)),
  };
}

function traineeEventMatchesIdentity(raw, values, canonicalEmployeeId) {
  const wanted = new Set((values || []).map((value) => clean(value, 320).toLowerCase()).filter(Boolean));
  const canonicalWanted = new Set((values || []).map((value) => normalizeEmployeeId(value, canonicalEmployeeId)).filter(Boolean));
  if (wanted.has(clean(raw?.directoryId, 300).toLowerCase())) return true;
  if (wanted.has(cleanEmail(raw?.traineeEmail))) return true;
  const eventOrienteeId = normalizeEmployeeId(raw?.orienteeId, canonicalEmployeeId);
  return !!eventOrienteeId && canonicalWanted.has(eventOrienteeId);
}

function primaryTraineeEvent(items) {
  const priority = { unavailable: 4, code_change: 3, timing: 2, support: 1, other: 0 };
  return [...(items || [])].sort((left, right) => {
    const leftPriority = priority[clean(left?.impactKind, 40)] || 0;
    const rightPriority = priority[clean(right?.impactKind, 40)] || 0;
    return rightPriority - leftPriority || Number(right?.updatedAtMs || right?.createdAtMs || 0) - Number(left?.updatedAtMs || left?.createdAtMs || 0);
  })[0] || null;
}

function applyTraineeEventsToDutySnapshot(snapshot, events, canonicalEmployeeId) {
  const trainees = (snapshot?.trainees || []).map((row) => {
    const matching = (events || []).filter((event) => event?.status === 'active' && traineeEventMatchesIdentity(event, [row?.employeeId, ...(row?.identities || []), row?.email], canonicalEmployeeId));
    const activeEvent = primaryTraineeEvent(matching);
    if (!activeEvent) return row;
    if (activeEvent.impactKind !== 'code_change' || !activeEvent.newShiftCode) return { ...row, activeTraineeEvent: activeEvent };
    const effectiveShift = ['day', 'night'].includes(clean(activeEvent.newShift, 40).toLowerCase())
      ? clean(activeEvent.newShift, 40).toLowerCase()
      : clean(row?.shift, 40).toLowerCase();
    return {
      ...row,
      shift: effectiveShift || row?.shift,
      shiftCode: activeEvent.newShiftCode,
      activeTraineeEvent: activeEvent,
      sourceMember: {
        ...(row?.sourceMember || {}),
        orienteeCode: activeEvent.newShiftCode,
        shiftCode: activeEvent.newShiftCode,
        code: activeEvent.newShiftCode,
        ...(effectiveShift ? { shift: effectiveShift, sourceShift: effectiveShift } : {}),
      },
    };
  });
  return { ...(snapshot || {}), trainees };
}

function deterministicSpotCheckId(actorUid, clientRequestId) {
  const raw = `${clean(actorUid, 200)}|${clean(clientRequestId, 200)}`;
  return `sc_${crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 40)}`;
}

function historySortKey(submittedAtMs, spotCheckId) {
  const timestamp = String(Math.max(0, Math.trunc(Number(submittedAtMs) || 0))).padStart(13, '0');
  return `${timestamp}_${clean(spotCheckId, 120)}`;
}

function stableObject(value) {
  if (Array.isArray(value)) return value.map(stableObject);
  if (!value || typeof value !== 'object') return value;
  return Object.keys(value).sort().reduce((result, key) => {
    result[key] = stableObject(value[key]);
    return result;
  }, {});
}

function submitFingerprint(validated, payload) {
  const canonical = stableObject({
    templateVersion: TEMPLATE_VERSION,
    directoryId: validated.directoryId,
    dateKey: validated.dateKey,
    scheduleId: clean(payload?.scheduleId, 60),
    shift: clean(payload?.shift, 100),
    section: clean(payload?.section, 150),
    category: clean(payload?.category, 150),
    unit: clean(payload?.unit, 200),
    preceptorEmployeeId: clean(payload?.preceptorEmployeeId, 120),
    preceptorName: clean(payload?.preceptorName, 250),
    preceptorEmail: cleanEmail(payload?.preceptorEmail),
    workflowVersion: validated.workflowVersion,
    workloadHandled: validated.workloadHandled,
    workloadTotal: validated.workloadTotal,
    totalMonths: validated.totalMonths,
    level: validated.level,
    responses: validated.responses,
    additionalObservedActivity: clean(payload?.additionalObservedActivity, MAX_TEXT),
    educatorComments: clean(payload?.educatorComments, MAX_TEXT),
    assignments: clean(payload?.assignments, MAX_TEXT),
    preceptorRecommendations: clean(payload?.preceptorRecommendations, MAX_TEXT),
    precepteeReflectionStatus: clean(payload?.precepteeReflectionStatus, MAX_TEXT),
    decision: validated.decision,
  });
  return crypto.createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

function normalizeEmployeeId(value, canonicalEmployeeId) {
  try {
    return canonicalEmployeeId(value);
  } catch {
    return '';
  }
}

function toMs(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return Number(value.toMillis()) || 0;
  if (typeof value === 'number') return Number(value) || 0;
  if (value.seconds) return Number(value.seconds) * 1000;
  return Number(Date.parse(value)) || 0;
}

function orienteeDtoFromData(directoryId, data = {}) {
  const profile = data.orienteeProfile || {};
  return {
    directoryId: clean(directoryId, 300),
    displayName: clean(data.displayName || profile.displayName || profile.emailDisplayName, 250),
    orienteeId: clean(data.orienteeId || profile.orienteeId || directoryId, 120),
    gender: clean(data.gender || profile.gender, 40),
    phoneNumber: clean(data.phoneNumber || profile.phoneNumber, 80),
    kfmcEmail: cleanEmail(data.kfmcEmail || profile.kfmcEmail || profile.email),
    level: clean(data.level || profile.level, 120),
    startDate: clean(data.startDate || profile.startDate, 20),
    finishDate: clean(data.finishDate || profile.finishDate, 20),
    orienteeActive: data.orienteeActive !== false,
    assignedEducatorEmployeeId: clean(data.assignedEducatorEmployeeId, 120),
    assignedEducatorName: clean(data.assignedEducatorName, 250),
    assignedEducatorAssignedAtMs: Math.max(0, Number(data.assignedEducatorAssignedAtMs || 0)),
    profileAuthority: clean(data.profileAuthority, 80),
    profileAuthorityVersion: Math.max(0, Number(data.profileAuthorityVersion || 0)),
    profileRevision: Math.max(0, Number(data.profileRevision || 0)),
    profileUpdatedAtMs: Math.max(0, Number(data.profileUpdatedAtMs || 0)),
  };
}

function toOrienteeDto(document) {
  return orienteeDtoFromData(document?.id, document?.data?.() || {});
}

function coverageMemberCode(member) {
  return clean(member?.shiftCode || member?.code || member?.scheduleAssignment || member?.assignment, 80).toUpperCase();
}

function coverageMemberEmployeeId(member, canonicalEmployeeId) {
  return normalizeEmployeeId(member?.employeeIdNormalized || member?.employeeId || member?.id, canonicalEmployeeId);
}

function coverageArray(coverage, keys) {
  for (const key of keys) {
    if (Array.isArray(coverage?.[key])) return coverage[key];
  }
  return [];
}

function collectEducation9DIds(coverageDocs, canonicalEmployeeId, isEducation9DCode) {
  const ids = new Set();
  (coverageDocs || []).forEach((coverage) => {
    const lists = [
      ...coverageArray(coverage, ['onDutyStaffDay', 'dayStaff', 'staffDay', 'staff']),
      ...coverageArray(coverage, ['onDutyStaffNight', 'nightStaff', 'staffNight']),
      ...coverageArray(coverage, ['coverageStaff', 'educationStaff']),
    ];
    lists.forEach((member) => {
      if (!isEducation9DCode(coverageMemberCode(member))) return;
      const id = coverageMemberEmployeeId(member, canonicalEmployeeId);
      if (id) ids.add(id);
    });
  });
  return ids;
}

function coverageAreaKey(coverage) {
  const id = clean(coverage?.id, 120).toLowerCase();
  const match = id.match(/_(cc|gc|ambulatory|admin)$/);
  return match ? match[1] : clean(coverage?.rosterType || coverage?.area, 80).toLowerCase();
}

function coverageAreaLabel(areaKey) {
  const normalized = clean(areaKey, 80).toLowerCase();
  if (normalized === 'cc') return 'Critical Care';
  if (normalized === 'gc') return 'General Care';
  if (normalized === 'ambulatory') return 'Ambulatory';
  if (normalized === 'admin') return 'Admin';
  return clean(areaKey, 80);
}

function dutyIdentityCandidates(member) {
  return Array.from(new Set([
    member?.orienteeId,
    member?.employeeIdNormalized,
    member?.employeeId,
    member?.staffId,
    member?.badgeNumber,
    member?.id,
    member?.kfmcEmail,
    member?.email,
    member?.workEmail,
  ].map((value) => clean(value, 320).toLowerCase()).filter(Boolean)));
}

function dutyPrimaryIdentity(member) {
  return clean(
    member?.orienteeId
      || member?.employeeIdNormalized
      || member?.employeeId
      || member?.staffId
      || member?.badgeNumber
      || member?.id,
    120,
  );
}

function dutyDisplayName(member) {
  return clean(member?.orienteeName || member?.traineeName || member?.fullName || member?.employeeName || member?.displayName || member?.name, 250);
}

function dutyEmail(member) {
  return cleanEmail(member?.kfmcEmail || member?.email || member?.workEmail || member?.staffProfile?.email);
}

function normalizeDutyShift(value) {
  const normalized = clean(value, 80).toLowerCase();
  if (normalized === 'night' || normalized === 'night shift') return 'Night';
  if (normalized === 'day' || normalized === 'day shift') return 'Day';
  return '';
}

function shiftFromStaffCode(member) {
  const code = coverageMemberCode(member);
  if (/^N/.test(code)) return 'Night';
  if (/^D/.test(code) || /^9D\d+$/.test(code)) return 'Day';
  return '';
}

function orienteeDutyShift(member) {
  const explicit = normalizeDutyShift(member?.sourceShift || member?.shift || member?.selectedShift);
  if (explicit) return explicit;
  const target = normalizeDutyShift(member?.targetShift);
  if (target) return target;
  const code = coverageMemberCode(member) || clean(member?.orienteeCode, 80).toUpperCase();
  if (/^(ONC|ONG|OCN|OGN)/.test(code)) return 'Night';
  if (/^(OC|OG)/.test(code) || /^9O(?:L|R|S|H)/.test(code)) return 'Day';
  return '';
}

function explicitPreceptor(member) {
  const nested = member?.preceptor && typeof member.preceptor === 'object'
    ? member.preceptor
    : member?.trainer && typeof member.trainer === 'object'
      ? member.trainer
      : {};
  return {
    employeeId: clean(member?.preceptorEmployeeId || member?.trainerEmployeeId || member?.preceptorId || member?.trainerId || nested?.employeeIdNormalized || nested?.employeeId || nested?.id, 120),
    displayName: clean(member?.preceptorName || member?.trainerName || nested?.fullName || nested?.employeeName || nested?.name, 250),
    email: cleanEmail(member?.preceptorEmail || member?.trainerEmail || nested?.email || nested?.workEmail),
  };
}

function dutySection(member, coverage) {
  const explicit = clean(member?.section || member?.service || member?.department, 150);
  if (explicit) return explicit;
  const area = clean(member?.targetArea || member?.sourceRosterType || member?.rosterType || coverageAreaKey(coverage), 80);
  return coverageAreaLabel(area);
}

function dutyUnit(member) {
  const explicit = clean(member?.unit || member?.location || member?.subArea || member?.bedArea, 200);
  if (explicit) return explicit;
  const area = clean(member?.area, 200);
  if (!area) return '';
  const normalized = area.toLowerCase().replace(/[ _-]+/g, '');
  if (['cc', 'criticalcare', 'gc', 'generalcare', 'ambulatory', 'admin', 'education'].includes(normalized)) return '';
  return area;
}

function orienteeRowsForCoverage(coverage) {
  const canonical = coverageArray(coverage, ['orienteeStaff']);
  const legacy = coverageArray(coverage, ['coverageStaff'])
    .filter((member) => isOrienteeCode(member?.orienteeCode || coverageMemberCode(member)));
  return [...canonical, ...legacy].map((member) => {
    const employeeId = dutyPrimaryIdentity(member);
    const preceptor = explicitPreceptor(member);
    return {
      employeeId,
      identities: dutyIdentityCandidates(member),
      displayName: dutyDisplayName(member) || employeeId,
      email: dutyEmail(member),
      shift: orienteeDutyShift(member),
      section: dutySection(member, coverage),
      category: clean(member?.targetCategory || member?.category || member?.assignmentCategory || member?.coverageCategory, 150),
      unit: dutyUnit(member),
      shiftCode: clean(member?.orienteeCode || coverageMemberCode(member), 80),
      preceptorEmployeeId: preceptor.employeeId,
      preceptorName: preceptor.displayName,
      preceptorEmail: preceptor.email,
      sourceMember: member,
      coverageArea: coverageAreaKey(coverage),
    };
  }).filter((row) => row.employeeId);
}

function staffRowsForCoverage(coverage) {
  const rows = [];
  const append = (members, forcedShift) => {
    (members || []).forEach((member) => {
      if (isOrienteeCode(member?.orienteeCode || coverageMemberCode(member))) return;
      const employeeId = dutyPrimaryIdentity(member);
      if (!employeeId) return;
      rows.push({
        employeeId,
        identities: dutyIdentityCandidates(member),
        displayName: dutyDisplayName(member) || employeeId,
        email: dutyEmail(member),
        shift: forcedShift || normalizeDutyShift(member?.shift || member?.sourceShift || member?.selectedShift) || shiftFromStaffCode(member),
        section: dutySection(member, coverage),
        category: clean(member?.category || member?.assignmentCategory || member?.coverageCategory, 150),
        unit: dutyUnit(member),
        shiftCode: coverageMemberCode(member),
        sourceMember: member,
        coverageArea: coverageAreaKey(coverage),
      });
    });
  };
  append(coverageArray(coverage, ['onDutyStaffDay']), 'Day');
  append(coverageArray(coverage, ['onDutyStaffNight']), 'Night');
  append(coverageArray(coverage, ['coverageStaff']), '');
  append(coverageArray(coverage, ['allShiftStaff']), '');
  return rows;
}

function uniqueStrings(values) {
  return Array.from(new Set((values || []).map((value) => clean(value, 200)).filter(Boolean)));
}

function dedupeRows(rows) {
  const map = new Map();
  (rows || []).forEach((row) => {
    const identity = clean(row?.employeeId, 120).toLowerCase();
    if (!identity) return;
    const key = [identity, clean(row?.shift, 80), clean(row?.section, 150), clean(row?.unit, 200)].join('|');
    if (!map.has(key)) map.set(key, row);
  });
  return Array.from(map.values());
}

function buildDutyRosterSnapshot(coverageDocs) {
  return {
    trainees: dedupeRows((coverageDocs || []).flatMap(orienteeRowsForCoverage)),
    staff: dedupeRows((coverageDocs || []).flatMap(staffRowsForCoverage)),
  };
}

function operationalLockShift(value) {
  const shift = clean(value, 40).toLowerCase();
  if (shift === 'night' || shift === 'n') return 'Night';
  if (shift === 'day' || shift === 'd') return 'Day';
  return '';
}

function operationalLockArea(value) {
  const area = clean(value, 80).toLowerCase();
  if (area === 'critical_care') return 'cc';
  if (area === 'general_care') return 'gc';
  if (area === 'clinic') return 'ambulatory';
  return area;
}

function applyOperationalLocksToDutySnapshot(snapshot, locks, canonicalEmployeeId) {
  let staff = Array.isArray(snapshot?.staff) ? snapshot.staff.map((row) => ({ ...row })) : [];
  const trainees = Array.isArray(snapshot?.trainees) ? snapshot.trainees.map((row) => ({ ...row })) : [];
  const normalizedLocks = (locks || [])
    .filter((lock) => clean(lock?.kind, 40).toLowerCase() === 'employee')
    .map((lock) => ({
      employeeId: normalizeEmployeeId(lock?.employeeIdNormalized, canonicalEmployeeId),
      shift: operationalLockShift(lock?.shift),
      reservedCode: clean(lock?.reservedCode, 80).toUpperCase(),
      reservedGroup: operationalLockArea(lock?.reservedGroup),
      removeEventId: clean(lock?.removeEventId, 180),
      conflicted: lock?.conflicted === true,
    }))
    .filter((lock) => lock.employeeId && lock.shift);

  for (const lock of normalizedLocks) {
    const index = staff.findIndex((row) => {
      const rowId = normalizeEmployeeId(row?.employeeId, canonicalEmployeeId);
      return rowId && rowId === lock.employeeId && clean(row?.shift, 40) === lock.shift;
    });
    if (index < 0) continue; // Never synthesize a trainer identity from a lock alone.
    if (lock.conflicted || lock.removeEventId || !lock.reservedCode) {
      staff.splice(index, 1); // Fail closed for unavailable/conflicted operational state.
      continue;
    }
    const current = staff[index];
    const nextArea = lock.reservedGroup || current.coverageArea || current.category;
    const sourceMember = {
      ...(current.sourceMember || {}),
      employeeId: current.employeeId,
      employeeIdNormalized: current.employeeId,
      shift: lock.shift.toLowerCase(),
      sourceShift: lock.shift.toLowerCase(),
      area: nextArea,
      category: nextArea,
      rosterType: nextArea,
      sourceRosterType: nextArea,
      shiftCode: lock.reservedCode,
      code: lock.reservedCode,
    };
    staff[index] = {
      ...current,
      shift: lock.shift,
      section: nextArea ? coverageAreaLabel(nextArea) : current.section,
      category: nextArea || current.category,
      shiftCode: lock.reservedCode,
      coverageArea: nextArea || current.coverageArea,
      sourceMember,
    };
  }
  return { trainees, staff: dedupeRows(staff) };
}

function collectEducation9DIdsFromDutySnapshot(snapshot, canonicalEmployeeId, isEducation9DCode) {
  const ids = new Set();
  (snapshot?.staff || []).forEach((row) => {
    if (!isEducation9DCode(clean(row?.shiftCode, 80))) return;
    const id = normalizeEmployeeId(row?.employeeId, canonicalEmployeeId);
    if (id) ids.add(id);
  });
  return ids;
}

function isRiyadhWeekendDate(dateKey) {
  if (!isValidIsoDate(dateKey)) return false;
  const day = new Date(`${dateKey}T12:00:00+03:00`).getUTCDay();
  return day === 5 || day === 6;
}

function operationalEventMillis(value) {
  if (!value) return 0;
  if (typeof value?.toMillis === 'function') return Number(value.toMillis()) || 0;
  if (typeof value?.seconds === 'number') return Number(value.seconds) * 1000;
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function operationalEventIdentity(value) {
  return clean(value, 160).toLowerCase().replace(/\s+/g, '');
}

function operationalEventApplies(event, dateKey) {
  const status = clean(event?.status, 100).toLowerCase();
  if (!ACTIVE_OPERATIONAL_EVENT_STATUSES.has(status)) return false;
  const affectedDates = Array.isArray(event?.affectedDates) ? event.affectedDates.map((item) => clean(item, 20)) : [];
  if (affectedDates.includes(dateKey)) return true;
  const startDate = clean(event?.startDate, 20);
  const endDate = clean(event?.endDate || startDate, 20);
  return !!startDate && !!endDate && startDate <= dateKey && endDate >= dateKey;
}

function operationalEventShift(event) {
  const shift = clean(event?.shift, 40).toLowerCase();
  if (shift === 'night' || shift === 'n') return 'Night';
  if (shift === 'day' || shift === 'd') return 'Day';
  return '';
}

function operationalEventArea(value) {
  const area = clean(value, 100).toLowerCase();
  if (area === 'critical_care') return 'cc';
  if (area === 'general_care') return 'gc';
  if (area === 'clinic') return 'ambulatory';
  if (['cctt_bronch', 'cctt bronch', 'cctt+bronch', 'cctt + bronch'].includes(area)) return 'er';
  return area;
}

function operationalEventMatchesRow(row, event) {
  const eventId = operationalEventIdentity(event?.employeeIdNormalized || event?.employeeId);
  const rowIds = normalizeIdentityList([row?.employeeId, ...(row?.identities || []), row?.email]);
  if (eventId && rowIds.some((value) => operationalEventIdentity(value) === eventId)) return true;
  if (eventId) return false;
  const originalCode = clean(event?.originalShiftCode, 80).toUpperCase();
  return !!originalCode && clean(row?.shiftCode, 80).toUpperCase() === originalCode;
}

function operationalEventSequence(event) {
  const value = Number(event?.codeChangeSequence);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function orderedOperationalEvents(events) {
  return [...(events || [])].sort((left, right) => {
    const leftUnavailable = UNAVAILABLE_OPERATIONAL_EVENT_TYPES.has(clean(left?.eventType, 80).toLowerCase()) ? 1 : 0;
    const rightUnavailable = UNAVAILABLE_OPERATIONAL_EVENT_TYPES.has(clean(right?.eventType, 80).toLowerCase()) ? 1 : 0;
    if (leftUnavailable !== rightUnavailable) return leftUnavailable - rightUnavailable;
    if (clean(left?.eventType, 80).toLowerCase() === 'code_change' && clean(right?.eventType, 80).toLowerCase() === 'code_change') {
      const leftSequence = operationalEventSequence(left);
      const rightSequence = operationalEventSequence(right);
      if (leftSequence && rightSequence && leftSequence !== rightSequence) return leftSequence - rightSequence;
      if (leftSequence && !rightSequence) return 1;
      if (!leftSequence && rightSequence) return -1;
    }
    return operationalEventMillis(left?.createdAt) - operationalEventMillis(right?.createdAt)
      || clean(left?.id, 160).localeCompare(clean(right?.id, 160), 'en');
  });
}

function applyOperationalEventsToDutySnapshot(snapshot, events, dateKey) {
  let staff = Array.isArray(snapshot?.staff) ? snapshot.staff.map((row) => ({ ...row })) : [];
  const trainees = Array.isArray(snapshot?.trainees) ? snapshot.trainees.map((row) => ({ ...row })) : [];
  const consumedUnavailable = new Set();

  orderedOperationalEvents(events).forEach((event) => {
    if (!operationalEventApplies(event, dateKey)) return;
    const eventType = clean(event?.eventType, 80).toLowerCase();
    const shift = operationalEventShift(event);
    if (!shift && (eventType === 'code_change' || SUPPORT_OPERATIONAL_EVENT_TYPES.has(eventType))) return;

    if (UNAVAILABLE_OPERATIONAL_EVENT_TYPES.has(eventType)) {
      const eventId = operationalEventIdentity(event?.employeeIdNormalized || event?.employeeId) || clean(event?.originalShiftCode || event?.id, 160).toLowerCase();
      const key = `${dateKey}|${shift || 'any'}|${eventId}`;
      if (consumedUnavailable.has(key)) return;
      consumedUnavailable.add(key);
      let removed = false;
      staff = staff.filter((row) => {
        if (removed || !operationalEventMatchesRow(row, event)) return true;
        if (shift && clean(row?.shift, 40) && clean(row.shift, 40) !== shift) return true;
        removed = true;
        return false;
      });
      return;
    }

    if (eventType === 'code_change') {
      const index = staff.findIndex((row) => operationalEventMatchesRow(row, event));
      if (index < 0) return;
      const current = staff[index];
      const nextCode = clean(event?.newShiftCode || event?.code || current.shiftCode, 80).toUpperCase();
      const nextArea = operationalEventArea(event?.area || current.coverageArea || current.category);
      const sourceMember = {
        ...(current.sourceMember || {}),
        employeeId: current.employeeId,
        employeeIdNormalized: current.employeeId,
        shift: shift ? shift.toLowerCase() : clean(current?.sourceMember?.shift, 40),
        sourceShift: shift ? shift.toLowerCase() : clean(current?.sourceMember?.sourceShift, 40),
        area: nextArea || current?.sourceMember?.area,
        category: nextArea || current?.sourceMember?.category,
        shiftCode: nextCode,
        code: nextCode,
      };
      staff[index] = {
        ...current,
        shift: shift || current.shift,
        section: nextArea ? coverageAreaLabel(nextArea) : current.section,
        category: nextArea || current.category,
        shiftCode: nextCode,
        coverageArea: nextArea || current.coverageArea,
        sourceMember,
      };
      return;
    }

    if (SUPPORT_OPERATIONAL_EVENT_TYPES.has(eventType)) {
      const employeeId = clean(event?.employeeIdNormalized || event?.employeeId, 120);
      if (!employeeId || staff.some((row) => operationalEventMatchesRow(row, event))) return;
      const nextArea = operationalEventArea(event?.area);
      const nextCode = clean(event?.code || event?.newShiftCode || event?.eventTypeLabel, 80).toUpperCase();
      const sourceMember = {
        employeeId,
        employeeIdNormalized: employeeId,
        employeeName: clean(event?.employeeName || employeeId, 250),
        shift: shift.toLowerCase(),
        sourceShift: shift.toLowerCase(),
        area: nextArea,
        category: nextArea,
        shiftCode: nextCode,
        code: nextCode,
      };
      staff.push({
        employeeId,
        identities: dutyIdentityCandidates(sourceMember),
        displayName: sourceMember.employeeName,
        email: '',
        shift,
        section: nextArea ? coverageAreaLabel(nextArea) : '',
        category: nextArea,
        unit: '',
        shiftCode: nextCode,
        sourceMember,
        coverageArea: nextArea,
      });
    }
  });

  return { trainees: dedupeRows(trainees), staff: dedupeRows(staff) };
}

function normalizeIdentityList(values) {
  return Array.from(new Set((Array.isArray(values) ? values : [values])
    .map((value) => clean(value, 320).toLowerCase())
    .filter(Boolean)));
}

function rowMatchesIdentities(row, identities) {
  const wanted = normalizeIdentityList(identities);
  if (!wanted.length) return false;
  const rowIds = normalizeIdentityList([row?.employeeId, ...(row?.identities || []), row?.email]);
  return wanted.some((value) => rowIds.includes(value));
}

function publicDutyStaff(row) {
  return {
    employeeId: clean(row?.employeeId, 120),
    displayName: clean(row?.displayName, 250),
    email: cleanEmail(row?.email),
    shift: clean(row?.shift, 80),
    section: clean(row?.section, 150),
    category: clean(row?.category, 150),
    coverageArea: clean(row?.coverageArea, 80),
    unit: clean(row?.unit, 200),
    shiftCode: clean(row?.shiftCode, 80),
  };
}

function preceptorScore(row, preferred) {
  let score = 0;
  if (preferred?.shift && row?.shift === preferred.shift) score += 8;
  if (preferred?.section && row?.section === preferred.section) score += 4;
  if (preferred?.unit && row?.unit === preferred.unit) score += 2;
  if (row?.email) score += 1;
  return score;
}

function buildDutyContextForTrainee(snapshot, identities, dateKey) {
  const traineeRows = Array.isArray(snapshot?.trainees) ? snapshot.trainees : [];
  const staffRows = Array.isArray(snapshot?.staff) ? snapshot.staff : [];
  const wanted = normalizeIdentityList(identities);
  const matches = traineeRows.filter((row) => rowMatchesIdentities(row, wanted));
  const preferred = matches[0] || null;
  const shiftOptions = uniqueStrings(matches.map((row) => row.shift));
  const sectionOptions = uniqueStrings(matches.map((row) => row.section));
  const categoryOptions = uniqueStrings(matches.map((row) => row.category));
  const unitOptions = uniqueStrings(matches.map((row) => row.unit));
  const preceptorCandidates = staffRows
    .filter((row) => !rowMatchesIdentities(row, wanted))
    .slice()
    .sort((left, right) => {
      const score = preceptorScore(right, preferred) - preceptorScore(left, preferred);
      if (score) return score;
      return clean(left?.displayName || left?.employeeId, 250).localeCompare(clean(right?.displayName || right?.employeeId, 250), 'en');
    });
  // Resolve against the full effective roster before limiting the visible picker.
  const explicitPreceptorId = clean(preferred?.preceptorEmployeeId, 120);
  const canonicalContext = preferred?.sourceMember
    ? resolveTargetContext(preferred.sourceMember, dateKey, clean(preferred.shift, 80).toLowerCase() || 'day', preferred.coverageArea || '')
    : null;
  const canonicalPreceptor = canonicalContext
    ? findUniqueTrainerMatch(
        preceptorCandidates.map((row) => row?.sourceMember).filter(Boolean),
        preferred.sourceMember,
        canonicalContext.targetArea,
        canonicalContext.targetShift,
      )
    : null;
  const canonicalPreceptorId = dutyPrimaryIdentity(canonicalPreceptor).toLowerCase();
  const selectedSourceRow = explicitPreceptorId
    ? preceptorCandidates.find((row) => clean(row?.employeeId, 120).toLowerCase() === explicitPreceptorId.toLowerCase())
    : canonicalPreceptor
      ? preceptorCandidates.find((row) => row?.sourceMember === canonicalPreceptor)
        || preceptorCandidates.find((row) => clean(row?.employeeId, 120).toLowerCase() === canonicalPreceptorId)
      : null;
  const selectedPreceptor = selectedSourceRow ? publicDutyStaff(selectedSourceRow) : null;
  const dedupedCandidates = [];
  const seen = new Set();
  for (const row of preceptorCandidates) {
    const key = clean(row?.employeeId, 120).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    dedupedCandidates.push(publicDutyStaff(row));
    if (dedupedCandidates.length >= 40) break;
  }
  const exposedCandidates = selectedPreceptor && !seen.has(selectedPreceptor.employeeId.toLowerCase())
    ? [selectedPreceptor, ...dedupedCandidates.slice(0, 39)]
    : dedupedCandidates;
  return {
    dateKey: clean(dateKey, 20),
    matched: matches.length > 0,
    // Server-derived end of the actual trainee roster duty, never the 48-hour action timer.
    shiftDue: preferred ? canonicalShiftEnd({ dateKey, shiftCode: preferred.shiftCode, shift: preferred.shift, sourceMember: preferred.sourceMember, rosterType: preferred.coverageArea }) : { dueAtMs: 0, source: '' },
    shift: clean(preferred?.shift, 80),
    shiftCode: clean(preferred?.shiftCode, 80),
    section: clean(preferred?.section, 150),
    category: clean(preferred?.category, 150),
    unit: clean(preferred?.unit, 200),
    shiftOptions,
    sectionOptions,
    categoryOptions,
    unitOptions,
    preceptorCandidates: exposedCandidates.map((row) => ({
      employeeId: row.employeeId, displayName: row.displayName, email: row.email, shift: row.shift,
      section: row.section, category: row.category, coverageArea: row.coverageArea,
      unit: row.unit, shiftCode: row.shiftCode,
    })),
    preceptorEmployeeId: selectedPreceptor?.employeeId || '',
    expectedTrainerCode: clean(canonicalContext?.derivedTargetTrainerCode, 80),
    targetArea: clean(canonicalContext?.targetArea, 80),
    targetShift: clean(canonicalContext?.targetShift, 80),
    trainerMatchStatus: canonicalPreceptorId ? 'matched' : canonicalContext?.derivedTargetTrainerCode ? 'unmatched' : 'unassigned',
  };
}

function buildOnDutyTraineeOptions(snapshot, dateKey) {
  const rows = Array.isArray(snapshot?.trainees) ? snapshot.trainees : [];
  const result = [];
  const seen = new Set();
  for (const row of rows) {
    const identity = clean(row?.employeeId, 120);
    const key = identity.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const identities = [identity, ...(row?.identities || []), row?.email];
    result.push({
      rosterIdentity: identity,
      displayName: clean(row?.displayName || identity, 250),
      email: cleanEmail(row?.email),
      shiftCode: clean(row?.shiftCode, 80),
      dutyContext: buildDutyContextForTrainee(snapshot, identities, dateKey),
    });
    if (result.length >= ON_DUTY_TRAINEE_LIMIT) break;
  }
  return result;
}

function resolveControlledDutyChoice({ value, options, preferred, strict, fieldLabel, HttpsError }) {
  const selected = clean(value, 200);
  const allowed = uniqueStrings(Array.isArray(options) ? options : []);
  if (!selected) return '';
  if (allowed.includes(selected)) return selected;
  if (strict) throw new HttpsError('invalid-argument', `${fieldLabel} must match today's roster options.`);

  // Backward compatibility for already-published V1 clients that submitted free-text duty fields.
  // Prefer a server-derived roster value whenever one is available. If the trainee has no
  // authoritative same-day roster match, keep the legacy value rather than breaking an old client.
  const trustedPreferred = clean(preferred, 200);
  if (trustedPreferred && allowed.includes(trustedPreferred)) return trustedPreferred;
  if (allowed.length === 1) return allowed[0];
  if (!allowed.length) return selected;
  return '';
}

function resolveAccessDecision({ actorRole, actorEmployeeId, education9DIds }) {
  if (actorRole === 'owner') return { allowed: true, reason: 'owner' };
  if (actorEmployeeId === PRIVILEGED_EMPLOYEE_ID) return { allowed: true, reason: 'employee_8994' };
  if (education9DIds?.has(actorEmployeeId)) return { allowed: true, reason: 'education_9d' };
  return { allowed: false, reason: 'not_authorized' };
}

function sanitizeResponses(source) {
  const input = source && typeof source === 'object' ? source : {};
  const result = {};
  Object.entries(input).forEach(([itemId, raw]) => {
    if (!ALL_ITEM_ID_SET.has(itemId)) return;
    const state = clean(raw?.state, 20).toLowerCase();
    if (state !== 'done' && state !== 'review') return;
    result[itemId] = {
      state,
      note: state === 'review' ? clean(raw?.note, 500) : '',
    };
  });
  return result;
}

function buildDomainCoverage(latestItemStates) {
  const result = {};
  Object.entries(DOMAIN_ITEMS).forEach(([domainId, itemIds]) => {
    const observed = itemIds.filter((itemId) => latestItemStates[itemId]).length;
    result[domainId] = {
      observed,
      total: itemIds.length,
      percent: itemIds.length ? Math.round((observed / itemIds.length) * 100) : 0,
    };
  });
  return result;
}

function appendTrend(source, next, limit = 8) {
  const rows = Array.isArray(source) ? source.filter((item) => item && typeof item === 'object') : [];
  return [...rows, next].slice(-limit);
}

function buildNextSummaryState({ current = {}, responses, dateKey, spotCheckId, observedAtMs, workloadPercent }) {
  const latestItemStates = { ...(current.latestItemStates || {}) };
  Object.entries(responses).forEach(([itemId, response]) => {
    latestItemStates[itemId] = {
      state: response.state,
      note: response.note || '',
      dateKey,
      spotCheckId,
      observedAtMs,
    };
  });
  const observedItemCount = Object.keys(latestItemStates).length;
  const needsReviewCount = Object.values(latestItemStates).filter((item) => item?.state === 'review').length;
  const domainCoverage = buildDomainCoverage(latestItemStates);
  const coveragePercent = ALL_ITEM_ID_SET.size ? Math.round((observedItemCount / ALL_ITEM_ID_SET.size) * 100) : 0;
  return {
    latestItemStates,
    observedItemCount,
    needsReviewCount,
    domainCoverage,
    coveragePercent,
    recentNeedsReviewTrend: appendTrend(current.recentNeedsReviewTrend, { dateKey, value: needsReviewCount }),
    recentWorkloadTrend: appendTrend(current.recentWorkloadTrend, { dateKey, value: workloadPercent }),
  };
}

function normalizeSpotStatus(raw) {
  const status = clean(raw?.status, 60).toLowerCase();
  if (status === SPOT_STATUS.PENDING_TRAINEE || status === SPOT_STATUS.PENDING_FINAL || status === SPOT_STATUS.FINALIZED) return status;
  return SPOT_STATUS.FINALIZED;
}

function spotStatusLabel(status) {
  if (status === SPOT_STATUS.PENDING_TRAINEE) return 'Awaiting Orientee';
  if (status === SPOT_STATUS.PENDING_FINAL) return 'Final Approval';
  if (status === SPOT_STATUS.FINALIZED) return 'Approved';
  return 'Spot Check';
}

function spotWorkflowCounterState(current) {
  return {
    workflowV2SpotCheckCount: Math.max(0, Number(current?.workflowV2SpotCheckCount || 0)),
    pendingTraineeReviewCount: Math.max(0, Number(current?.pendingTraineeReviewCount || 0)),
    pendingFinalApprovalCount: Math.max(0, Number(current?.pendingFinalApprovalCount || 0)),
    finalizedCount: Math.max(0, Number(current?.finalizedCount || 0)),
  };
}

function nextSpotWorkflowCounterState(current, fromStatus, toStatus) {
  const next = spotWorkflowCounterState(current || {});
  const field = (status) => status === SPOT_STATUS.PENDING_TRAINEE
    ? 'pendingTraineeReviewCount'
    : status === SPOT_STATUS.PENDING_FINAL
      ? 'pendingFinalApprovalCount'
      : status === SPOT_STATUS.FINALIZED
        ? 'finalizedCount'
        : '';
  const fromField = field(fromStatus);
  const toField = field(toStatus);
  if (fromField) next[fromField] = Math.max(0, next[fromField] - 1);
  if (toField) next[toField] += 1;
  if (!fromStatus && toStatus) next.workflowV2SpotCheckCount += 1;
  return next;
}

function latestSpotWorkflowPatch(current, spotCheckId, dateKey, status, updatedAtMs, force = false) {
  const currentId = clean(current?.latestSpotCheckId, 120);
  if (!force && currentId && currentId !== clean(spotCheckId, 120)) return {};
  return {
    latestSpotCheckId: clean(spotCheckId, 120),
    latestSpotCheckDateKey: clean(dateKey || current?.latestSpotCheckDateKey, 20),
    latestSpotCheckStatus: clean(status, 60),
    latestSpotCheckUpdatedAtMs: Math.max(0, Number(updatedAtMs || 0)),
  };
}

function rebuildSpotDerivedStateAfterDelete(currentParent, remainingRecords) {
  const records = (Array.isArray(remainingRecords) ? remainingRecords : [])
    .map((entry) => ({ id: clean(entry?.id, 120), raw: entry?.raw || {} }))
    .filter((entry) => entry.id)
    .sort((left, right) => {
      const leftKey = clean(left.raw?.historySortKey, 180) || historySortKey(left.raw?.submittedAtMs || toMs(left.raw?.submittedAt), left.id);
      const rightKey = clean(right.raw?.historySortKey, 180) || historySortKey(right.raw?.submittedAtMs || toMs(right.raw?.submittedAt), right.id);
      return leftKey.localeCompare(rightKey);
    });

  let legacy = {
    observedItemCount: 0,
    needsReviewCount: 0,
    domainCoverage: {},
    coveragePercent: 0,
    latestItemStates: {},
    recentNeedsReviewTrend: [],
    recentWorkloadTrend: [],
  };
  const workflow = { workflowV2SpotCheckCount: 0, pendingTraineeReviewCount: 0, pendingFinalApprovalCount: 0, finalizedCount: 0 };
  let latestWorkflow = null;
  let latestAny = null;

  for (const entry of records) {
    const raw = entry.raw || {};
    latestAny = entry;
    if (Number(raw.workflowVersion || 0) >= SPOT_WORKFLOW_VERSION) {
      const status = clean(raw.status, 60).toLowerCase();
      if (![SPOT_STATUS.PENDING_TRAINEE, SPOT_STATUS.PENDING_FINAL, SPOT_STATUS.FINALIZED].includes(status)) {
        throw new Error(`Unsupported Spot Check workflow status during delete rebuild: ${status || 'missing'}`);
      }
      workflow.workflowV2SpotCheckCount += 1;
      if (status === SPOT_STATUS.PENDING_TRAINEE) workflow.pendingTraineeReviewCount += 1;
      else if (status === SPOT_STATUS.PENDING_FINAL) workflow.pendingFinalApprovalCount += 1;
      else workflow.finalizedCount += 1;
      latestWorkflow = entry;
      continue;
    }

    const submittedAtMs = Number(raw.submittedAtMs || toMs(raw.submittedAt)) || 0;
    const workloadTotal = clampInteger(raw.workloadTotal, 0, 1000, 0);
    const workloadHandled = clampInteger(raw.workloadHandled, 0, 1000, 0);
    const workloadPercent = workloadTotal > 0 ? Math.round((Math.min(workloadHandled, workloadTotal) / workloadTotal) * 100) : 0;
    legacy = {
      ...legacy,
      ...buildNextSummaryState({
        current: legacy,
        responses: sanitizeResponses(raw.responses),
        dateKey: clean(raw.dateKey, 20),
        spotCheckId: entry.id,
        observedAtMs: submittedAtMs,
        workloadPercent,
      }),
    };
  }

  const latestWorkflowRaw = latestWorkflow?.raw || {};
  const latestAnyRaw = latestAny?.raw || {};
  const latestAnyMs = latestAny ? (Number(latestAnyRaw.submittedAtMs || toMs(latestAnyRaw.submittedAt)) || 0) : 0;
  return {
    spotCheckCount: records.length,
    ...workflow,
    latestSpotCheckId: latestWorkflow?.id || '',
    latestSpotCheckDateKey: latestWorkflow ? clean(latestWorkflowRaw.dateKey, 20) : '',
    latestSpotCheckStatus: latestWorkflow ? clean(latestWorkflowRaw.status, 60).toLowerCase() : '',
    latestSpotCheckUpdatedAtMs: latestWorkflow ? Math.max(0, Number(latestWorkflowRaw.updatedAtMs || latestWorkflowRaw.submittedAtMs || toMs(latestWorkflowRaw.submittedAt)) || 0) : 0,
    lastSpotCheckAtMs: latestAnyMs,
    ...legacy,
  };
}

function isSpotHubAdmin(actor) {
  return actor?.role === 'owner' || actor?.employeeId === PRIVILEGED_EMPLOYEE_ID;
}

function canFinalizeSpot(actor, raw) {
  return normalizeSpotStatus(raw) === SPOT_STATUS.PENDING_FINAL
    && (isSpotHubAdmin(actor) || (!!actor?.employeeId && clean(raw?.educatorEmployeeId, 120) === actor.employeeId));
}

function safeSpotOrienteeRecord(id, raw) {
  const status = normalizeSpotStatus(raw);
  return {
    id,
    status,
    statusLabel: spotStatusLabel(status),
    dateKey: clean(raw?.dateKey, 20),
    shift: clean(raw?.shift, 100),
    section: clean(raw?.section, 150),
    category: clean(raw?.category, 150),
    unit: clean(raw?.unit, 200),
    totalMonths: clampInteger(raw?.totalMonths, 0, 240, 0),
    level: SPOT_LEVELS.has(clean(raw?.level, 40).toLowerCase()) ? clean(raw?.level, 40).toLowerCase() : '',
    educatorName: clean(raw?.educatorName, 250),
    preceptorEmployeeId: clean(raw?.preceptorEmployeeId, 120),
    preceptorName: clean(raw?.preceptorName, 250),
    educatorComments: clean(raw?.educatorComments, MAX_TEXT),
    preceptorRecommendations: clean(raw?.preceptorRecommendations, MAX_TEXT),
    precepteeRecommendations: clean(raw?.precepteeReflectionStatus, MAX_TEXT),
    traineeComment: clean(raw?.traineeComment, MAX_TEXT),
    traineeAcknowledgedAtMs: Number(raw?.traineeAcknowledgedAtMs || 0),
    submittedAtMs: Number(raw?.submittedAtMs || toMs(raw?.submittedAt)) || 0,
    updatedAtMs: Number(raw?.updatedAtMs || raw?.submittedAtMs || toMs(raw?.submittedAt)) || 0,
    finalizedAtMs: Number(raw?.finalizedAtMs || 0),
    finalizedByName: clean(raw?.finalizedByName, 250),
  };
}

function spotCheckSummary(id, raw) {
  const status = normalizeSpotStatus(raw);
  return {
    id,
    workflowVersion: Number(raw?.workflowVersion || 0),
    status,
    statusLabel: spotStatusLabel(status),
    dateKey: clean(raw?.dateKey, 20),
    shift: clean(raw?.shift, 100),
    section: clean(raw?.section, 150),
    category: clean(raw?.category, 150),
    unit: clean(raw?.unit, 200),
    totalMonths: clampInteger(raw?.totalMonths, 0, 240, 0),
    level: SPOT_LEVELS.has(clean(raw?.level, 40).toLowerCase()) ? clean(raw?.level, 40).toLowerCase() : '',
    workloadHandled: clampInteger(raw?.workloadHandled, 0, 1000, 0),
    workloadTotal: clampInteger(raw?.workloadTotal, 0, 1000, 0),
    workloadPercent: clampInteger(raw?.workloadPercent, 0, 100, 0),
    doneCount: clampInteger(raw?.doneCount, 0, 1000, 0),
    reviewCount: clampInteger(raw?.reviewCount, 0, 1000, 0),
    decision: raw?.decision === 'rejected' ? 'rejected' : 'approved',
    educatorName: clean(raw?.educatorName, 250),
    preceptorEmployeeId: clean(raw?.preceptorEmployeeId, 120),
    preceptorName: clean(raw?.preceptorName, 250),
    preceptorEmail: cleanEmail(raw?.preceptorEmail),
    traineeComment: clean(raw?.traineeComment, MAX_TEXT),
    traineeAcknowledgedAtMs: Number(raw?.traineeAcknowledgedAtMs || 0),
    finalizedAtMs: Number(raw?.finalizedAtMs || 0),
    finalizedByName: clean(raw?.finalizedByName, 250),
    submittedAtMs: Number(raw?.submittedAtMs || toMs(raw?.submittedAt)) || 0,
    updatedAtMs: Number(raw?.updatedAtMs || raw?.submittedAtMs || toMs(raw?.submittedAt)) || 0,
  };
}

function summaryDto(document) {
  const data = document?.data?.() || {};
  return {
    directoryId: clean(data.directoryId, 300),
    stableKey: clean(document?.id, 100),
    displayName: clean(data.displayName, 250),
    orienteeId: clean(data.orienteeId, 120),
    kfmcEmail: cleanEmail(data.kfmcEmail),
    level: clean(data.level, 120),
    startDate: clean(data.startDate, 20),
    finishDate: clean(data.finishDate, 20),
    spotCheckCount: clampInteger(data.spotCheckCount, 0, 100000, 0),
    workflowV2SpotCheckCount: clampInteger(data.workflowV2SpotCheckCount, 0, 100000, 0),
    pendingTraineeReviewCount: clampInteger(data.pendingTraineeReviewCount, 0, 100000, 0),
    pendingFinalApprovalCount: clampInteger(data.pendingFinalApprovalCount, 0, 100000, 0),
    finalizedCount: clampInteger(data.finalizedCount, 0, 100000, 0),
    latestSpotCheckId: clean(data.latestSpotCheckId, 120),
    latestSpotCheckDateKey: clean(data.latestSpotCheckDateKey, 20),
    latestSpotCheckStatus: clean(data.latestSpotCheckStatus, 60),
    latestSpotCheckUpdatedAtMs: Number(data.latestSpotCheckUpdatedAtMs || 0),
    lastSpotCheckAtMs: Number(data.lastSpotCheckAtMs || toMs(data.lastSpotCheckAt)) || 0,
    observedItemCount: clampInteger(data.observedItemCount, 0, 1000, 0),
    needsReviewCount: clampInteger(data.needsReviewCount, 0, 1000, 0),
    coveragePercent: clampInteger(data.coveragePercent, 0, 100, 0),
    domainCoverage: data.domainCoverage || {},
    latestItemStates: data.latestItemStates || {},
    recentNeedsReviewTrend: Array.isArray(data.recentNeedsReviewTrend) ? data.recentNeedsReviewTrend : [],
    recentWorkloadTrend: Array.isArray(data.recentWorkloadTrend) ? data.recentWorkloadTrend : [],
  };
}

function detailsDto(id, raw) {
  return {
    ...spotCheckSummary(id, raw),
    workflowVersion: Number(raw?.workflowVersion || 0),
    templateVersion: Number(raw?.templateVersion || 0),
    precepteeEmail: cleanEmail(raw?.precepteeEmail),
    educatorEmail: cleanEmail(raw?.educatorEmail),
    responses: sanitizeResponses(raw?.responses),
    additionalObservedActivity: clean(raw?.additionalObservedActivity, MAX_TEXT),
    educatorComments: clean(raw?.educatorComments, MAX_TEXT),
    assignments: clean(raw?.assignments, MAX_TEXT),
    preceptorRecommendations: clean(raw?.preceptorRecommendations, MAX_TEXT),
    precepteeReflectionStatus: clean(raw?.precepteeReflectionStatus, MAX_TEXT),
    traineeComment: clean(raw?.traineeComment, MAX_TEXT),
    traineeAcknowledgedAtMs: Number(raw?.traineeAcknowledgedAtMs || 0),
    finalizedAtMs: Number(raw?.finalizedAtMs || 0),
    finalizedByEmployeeId: clean(raw?.finalizedByEmployeeId, 120),
    finalizedByName: clean(raw?.finalizedByName, 250),
  };
}

function createEducatorHubCallable({ handler, normalizeCallableInvocation }) {
  if (typeof handler !== 'function' || typeof normalizeCallableInvocation !== 'function') {
    throw new Error('Educator Hub callable requires its handler and invocation normalizer.');
  }
  return async function educatorHubCallable(requestOrData, responseOrContext) {
    const { payload, context } = normalizeCallableInvocation(requestOrData, responseOrContext);
    return handler(payload, context);
  };
}

function createEducatorHubHandler({
  educationDutyReadsFactory = createEducationDutyReads,
  admin,
  db,
  HttpsError,
  canonicalEmployeeId,
  normalizeRole,
  evaluateEmployeeAccess,
  todayIsoRiyadh,
  isEducation9DCode,
  createNotification,
  scheduleDailyProgressTimeoutTask,
  loadEffectivePreceptorAuthority,
  assertEffectivePreceptorAuthority,
}) {
  if (typeof HttpsError !== 'function') throw new Error('Educator Hub requires the production HttpsError constructor.');

  // Keep Daily Progress validation scoped to the production callable error type.
  // The legacy top-level helpers predate dependency injection and cannot safely
  // reference HttpsError in strict Node runtimes.
  function dailyProgressOptionalNote(value, label = 'Note') {
    const text = String(value ?? '').trim();
    if (text.length > DAILY_PROGRESS_MAX_NOTE_CHARACTERS) throw new HttpsError('invalid-argument', `${label} must be no more than ${DAILY_PROGRESS_MAX_NOTE_CHARACTERS} characters.`);
    return text;
  }

  function dailyProgressRequiredNote(value, label = 'Note') {
    const text = dailyProgressOptionalNote(value, label);
    if (text.length < DAILY_PROGRESS_MIN_NOTE_CHARACTERS) throw new HttpsError('invalid-argument', `${label} must be at least ${DAILY_PROGRESS_MIN_NOTE_CHARACTERS} characters.`);
    return text;
  }

  const ORIENTEE_PROFILE_AUTHORITY = 'dutysync_app';
  const ORIENTEE_PROFILE_AUTHORITY_VERSION = 1;
  const ORIENTEE_ALLOWED_GENDERS = new Set(['Male', 'Female']);
  const ORIENTEE_ALLOWED_LEVELS = new Set(['Beginner', 'Intermediate', 'Advance']);

  function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object || {}, key);
  }

  function normalizeSaudiMobile(value) {
    const raw = clean(value, 80).replace(/[\s()-]/g, '');
    let normalized = raw;
    if (/^009665\d{8}$/.test(raw)) normalized = `+${raw.slice(2)}`;
    else if (/^9665\d{8}$/.test(raw)) normalized = `+${raw}`;
    else if (/^05\d{8}$/.test(raw)) normalized = `+966${raw.slice(1)}`;
    else if (/^5\d{8}$/.test(raw)) normalized = `+966${raw}`;
    if (!/^\+9665\d{8}$/.test(normalized)) {
      throw new HttpsError('invalid-argument', 'Enter a valid Saudi mobile number.');
    }
    return normalized;
  }

  function orienteeSearchTokens(values) {
    const tokens = new Set();
    const add = (value) => {
      const raw = normalizeIdentityName(value).toLowerCase();
      if (!raw) return;
      const compact = raw.replace(/\s+/g, '');
      [raw, compact].forEach((token) => {
        if (!token || token.length < 2) return;
        tokens.add(token);
        if (token.length <= 32) {
          for (let index = 2; index <= Math.min(token.length, 16); index += 1) tokens.add(token.slice(0, index));
        }
      });
      raw.split(/[^a-z0-9@.+]+/i).filter(Boolean).forEach((part) => {
        if (part.length < 2) return;
        tokens.add(part);
        for (let index = 2; index <= Math.min(part.length, 16); index += 1) tokens.add(part.slice(0, index));
      });
    };
    (values || []).forEach(add);
    return Array.from(tokens).slice(0, 120);
  }

  function orienteeProfileHash(profile) {
    return crypto.createHash('sha256').update(JSON.stringify(profile), 'utf8').digest('hex');
  }

  function normalizeAppOrienteeId(value) {
    const normalized = normalizeEmployeeId(value, canonicalEmployeeId);
    if (!normalized || !/^A\d+$/.test(normalized)) {
      throw new HttpsError('invalid-argument', 'Orientee ID must start with A followed by digits only.');
    }
    return normalized;
  }

  function normalizeOrienteeProfileInput(payload, options = {}) {
    const displayName = normalizeIdentityName(payload?.displayName).slice(0, 250);
    if (!displayName) throw new HttpsError('invalid-argument', 'Full Name is required.');

    const gender = clean(payload?.gender, 20);
    if (!ORIENTEE_ALLOWED_GENDERS.has(gender)) throw new HttpsError('invalid-argument', 'Gender must be Male or Female.');

    const level = clean(payload?.level, 40);
    if (!ORIENTEE_ALLOWED_LEVELS.has(level)) throw new HttpsError('invalid-argument', 'Level must be Beginner, Intermediate, or Advance.');

    const startDate = clean(payload?.startDate, 20);
    const finishDate = clean(payload?.finishDate, 20);
    if (!isValidIsoDate(startDate) || !isValidIsoDate(finishDate)) throw new HttpsError('invalid-argument', 'Valid Start Date and Finish Date are required.');
    if (finishDate < startDate) throw new HttpsError('invalid-argument', 'Finish Date cannot be before Start Date.');

    const kfmcEmail = normalizeIdentityEmail(payload?.kfmcEmail);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(kfmcEmail)) throw new HttpsError('invalid-argument', 'Enter a valid KFMC email address.');
    const previousEmail = normalizeIdentityEmail(options.previousEmail);
    const unchangedLegacyEmail = options.allowUnchangedLegacyEmail === true && previousEmail && previousEmail === kfmcEmail;
    if (!unchangedLegacyEmail && !kfmcEmail.endsWith('@kfmc.med.sa')) {
      throw new HttpsError('invalid-argument', 'New or changed Orientee email must use @kfmc.med.sa.');
    }

    const phoneNumber = normalizeSaudiMobile(payload?.phoneNumber);
    const orienteeActive = startDate <= options.todayDateKey && finishDate >= options.todayDateKey;

    return { displayName, gender, level, phoneNumber, kfmcEmail, startDate, finishDate, orienteeActive };
  }

  function alignOrienteeManualOverrides(previous, profile) {
    const overrides = previous?.manualOverrides && typeof previous.manualOverrides === 'object' ? { ...previous.manualOverrides } : {};
    if (hasOwn(overrides, 'fullName')) overrides.fullName = profile.displayName;
    if (hasOwn(overrides, 'email')) overrides.email = profile.kfmcEmail;
    if (hasOwn(overrides, 'startDate')) overrides.startDate = profile.startDate;
    if (hasOwn(overrides, 'finishDate')) overrides.finishDate = profile.finishDate;
    return overrides;
  }

  function buildOrienteeEmployeeMirror(previousValue, directoryId, orienteeId, profile, todayDateKey, nowMs) {
    const previous = previousValue || {};
    const manualOverrides = alignOrienteeManualOverrides(previous, profile);
    const orienteeProfileSummary = {
      displayName: profile.displayName,
      phoneNumber: profile.phoneNumber,
      kfmcEmail: profile.kfmcEmail,
      startDate: profile.startDate,
      finishDate: profile.finishDate,
      level: profile.level,
    };
    const source = resolveSourceAccess({
      staffProfile: previous.staffProfile || null,
      orienteeProfileSummary,
      manualOverrides,
      todayIso: todayDateKey,
    });
    const staffPreferred = source.staffSourceActive && previous.staffProfile;
    const effectiveName = normalizeIdentityName(
      hasOwn(manualOverrides, 'fullName')
        ? manualOverrides.fullName
        : staffPreferred
          ? previous.staffProfile?.displayName
          : profile.displayName
    );
    const effectiveEmail = normalizeIdentityEmail(
      hasOwn(manualOverrides, 'email')
        ? manualOverrides.email
        : staffPreferred
          ? previous.staffProfile?.email
          : profile.kfmcEmail
    );
    const profileHash = orienteeProfileHash({ orienteeId, ...profile });
    return {
      employeeId: orienteeId,
      employeeIdNormalized: orienteeId,
      employeeIdRaw: orienteeId,
      email: effectiveEmail,
      fullName: effectiveName,
      employeeName: effectiveName,
      role: resolveImportedRole(previous.role, 'orientee', source.staffSourceActive),
      staffActive: source.effectiveAccessActive,
      staffSourceActive: source.staffSourceActive,
      orienteeSourceActive: source.orienteeSourceActive,
      effectivePersonType: source.effectivePersonType,
      effectiveAccessStartDate: source.effectiveAccessStartDate,
      effectiveAccessEndDate: source.effectiveAccessEndDate,
      effectiveAccessActive: source.effectiveAccessActive,
      manualOverrides,
      identitySyncVersion: IDENTITY_SYNC_VERSION,
      orienteeProfileRef: `orienteeDirectory/${directoryId}`,
      orienteeProfileSummary,
      profileAuthority: ORIENTEE_PROFILE_AUTHORITY,
      profileAuthorityVersion: ORIENTEE_PROFILE_AUTHORITY_VERSION,
      orienteeProfileHash: profileHash,
      orienteeProfileUpdatedAtMs: nowMs,
    };
  }

  function orienteeClaimRef(kind, value) {
    const digest = crypto.createHash('sha256').update(`${kind}:${String(value || '')}`, 'utf8').digest('hex');
    return db.collection('orienteeDirectoryClaims').doc(`${kind}_${digest}`);
  }

  async function resolveUniqueEmployeeMirror(orienteeId) {
    const [exact, normalized, raw] = await Promise.all([
      db.collection('employees').doc(orienteeId).get(),
      db.collection('employees').where('employeeIdNormalized', '==', orienteeId).limit(3).get(),
      db.collection('employees').where('employeeId', '==', orienteeId).limit(3).get(),
    ]);
    const docs = new Map();
    if (exact.exists) docs.set(exact.id, exact);
    normalized.docs.forEach((document) => docs.set(document.id, document));
    raw.docs.forEach((document) => docs.set(document.id, document));
    if (docs.size > 1) throw new HttpsError('failed-precondition', 'Multiple employee identities match this Orientee ID. No change was applied.');
    return Array.from(docs.values())[0] || null;
  }

  async function assertOrienteeIdentityAvailable(orienteeId) {
    const [exact, normalized, raw, employee] = await Promise.all([
      db.collection('orienteeDirectory').doc(orienteeId).get(),
      db.collection('orienteeDirectory').where('orienteeIdNormalized', '==', orienteeId).limit(2).get(),
      db.collection('orienteeDirectory').where('orienteeId', '==', orienteeId).limit(2).get(),
      resolveUniqueEmployeeMirror(orienteeId),
    ]);
    const directoryIds = new Set();
    if (exact.exists) directoryIds.add(exact.id);
    normalized.docs.forEach((document) => directoryIds.add(document.id));
    raw.docs.forEach((document) => directoryIds.add(document.id));
    if (directoryIds.size || employee) throw new HttpsError('already-exists', 'This Orientee ID already exists or is already reserved by an employee identity.');
  }

  async function assertOrienteeEmailAvailable(email, { ignoreDirectoryId = '', ignoreEmployeeDocumentId = '', allowedAuthUid = '' } = {}) {
    const [directoryMatches, legacyDirectoryMatches, employeeMatches, orienteeMirrorMatches, staffProfileMatches] = await Promise.all([
      db.collection('orienteeDirectory').where('kfmcEmail', '==', email).limit(5).get(),
      db.collection('orienteeDirectory').where('orienteeProfile.kfmcEmail', '==', email).limit(5).get(),
      db.collection('employees').where('email', '==', email).limit(5).get(),
      db.collection('employees').where('orienteeProfileSummary.kfmcEmail', '==', email).limit(5).get(),
      db.collection('employees').where('staffProfile.email', '==', email).limit(5).get(),
    ]);
    const directoryConflict = [...directoryMatches.docs, ...legacyDirectoryMatches.docs]
      .find((document) => document.id !== ignoreDirectoryId);
    const employeeConflict = [...employeeMatches.docs, ...orienteeMirrorMatches.docs, ...staffProfileMatches.docs]
      .find((document) => document.id !== ignoreEmployeeDocumentId);
    if (directoryConflict || employeeConflict) throw new HttpsError('already-exists', 'This email is already linked to another DutySync identity.');
    let authUser = null;
    try {
      authUser = await admin.auth().getUserByEmail(email);
    } catch (error) {
      const code = clean(error?.code, 100).toLowerCase();
      if (code && code !== 'auth/user-not-found') throw new HttpsError('internal', 'Could not verify sign-in email uniqueness. No change was applied.');
    }
    if (authUser && (!allowedAuthUid || authUser.uid !== allowedAuthUid)) {
      throw new HttpsError('already-exists', 'This email is already linked to another sign-in account.');
    }
  }

  function orienteeProfileAuditSnapshot(orienteeId, profile) {
    return {
      orienteeId,
      displayName: profile.displayName,
      gender: profile.gender,
      level: profile.level,
      phoneNumber: profile.phoneNumber,
      kfmcEmail: profile.kfmcEmail,
      startDate: profile.startDate,
      finishDate: profile.finishDate,
      orienteeActive: profile.orienteeActive,
    };
  }

  function changedOrienteeProfileFields(before, after) {
    return Object.keys(after).filter((key) => JSON.stringify(before?.[key] ?? null) !== JSON.stringify(after?.[key] ?? null));
  }

  const hubRoot = () => db.collection(HUB_ROOT_COLLECTION).doc(HUB_ROOT_DOCUMENT);
  const trainees = () => hubRoot().collection('trainees');
  const traineeRef = (directoryId) => trainees().doc(stableTraineeKey(directoryId));
  const traineeEventsRoot = () => db.collection(HUB_ROOT_COLLECTION).doc('traineeEvents');
  const traineeEvents = () => traineeEventsRoot().collection('events');
  const traineeEventAudits = () => traineeEventsRoot().collection('audits');
  const traineeEventLocks = () => traineeEventsRoot().collection('locks');

  const dailyProgressRoot = () => db.collection(HUB_ROOT_COLLECTION).doc('dailyClinicalProgress');
  const dailyProgressTraineeRoot = (directoryId) => dailyProgressRoot().collection('trainees').doc(stableTraineeKey(directoryId));
  const dailyProgressItems = (directoryId) => dailyProgressTraineeRoot(directoryId).collection('items');
  const dailyProgressRecordRef = (directoryId, recordId) => dailyProgressItems(directoryId).doc(clean(recordId, 120));
  const dailyProgressTrainerQueue = (trainerEmployeeId) => dailyProgressRoot().collection('trainerQueues').doc(stableTrainerKey(trainerEmployeeId)).collection('items');
  const dailyProgressEducatorQueue = () => dailyProgressRoot().collection('educatorQueue');
  const dailyProgressTimeoutQueue = () => dailyProgressRoot().collection('timeouts');
  const dailyProgressTimeline = (directoryId, recordId) => dailyProgressRecordRef(directoryId, recordId).collection('timeline');
  const dailyProgressDeletedItems = (directoryId) => dailyProgressTraineeRoot(directoryId).collection('deletedItems');
  const educationQualityReviews = () => db.collection('educatorHub').doc('qualityReports').collection('records');
  const educationQualityReviewRef = (directoryId, recordId) => educationQualityReviews().doc(`q_${crypto.createHash('sha256').update(`${clean(directoryId, 300)}|${clean(recordId, 120)}`).digest('hex').slice(0, 40)}`);
  const dailyProgressApprovalContractRef = (directoryId, recordId) => dailyProgressRoot()
    .collection('approvalContracts').doc(educationQualityReviewRef(directoryId, recordId).id);

  // This collection is covered by the server-only educatorHub Rules boundary.
  // No callable accepts policy/provenance fields, and no old record is grandfathered
  // from a caller's action, version, timestamps, or absence of quality data.
  async function readDailyProgressApprovalContract(transaction, recordSnap, directoryId, recordId) {
    const ref = dailyProgressApprovalContractRef(directoryId, recordId);
    const policySnap = await transaction.get(ref);
    const policy = policySnap.exists ? policySnap.data() : null;
    const raw = recordSnap.data() || {};
    const validVersion = (value) => Number.isInteger(value) && value >= 1 && value <= 4;
    const historical = policy?.source === 'reviewed_historical_import';
    // Owner-reviewed current revalidation is a NEW, explicitly documented v3
    // decision. It never claims to reconstruct original historical deployment
    // provenance, and is never created through a client callable.
    const ownerRevalidated = policy?.source === 'reviewed_owner_revalidation';
    let verifiedOwnerRevalidation = false;
    if (ownerRevalidated && /^[a-f0-9]{64}$/i.test(policy.evidenceSha256 || '')) {
      const evidenceSnap = await transaction.get(dailyProgressRoot().collection('approvalContractEvidence').doc(policy.evidenceSha256));
      const evidence = evidenceSnap.exists ? evidenceSnap.data() : null;
      verifiedOwnerRevalidation = !Object.prototype.hasOwnProperty.call(raw, 'approvalContractNonce') &&
        !!evidence && evidence.schemaVersion === 1 && evidence.state === 'reviewed' &&
        evidence.kind === 'owner_current_revalidation' &&
        evidence.directoryId === directoryId && evidence.recordId === recordId &&
        evidence.orienteeId === raw.orienteeId && evidence.dateKey === raw.dateKey &&
        evidence.createdAtMs === raw.createdAtMs &&
        evidence.recordCreateTimeSeconds === recordSnap.createTime?.seconds &&
        evidence.recordCreateTimeNanos === recordSnap.createTime?.nanoseconds &&
        evidence.contractVersion === 3 && policy.initialVersion === 3 &&
        Number.isInteger(evidence.reviewedRevision) && evidence.reviewedRevision >= 1 &&
        evidence.reviewedRevision <= Number(raw.revision || 0) &&
        typeof evidence.reviewReference === 'string' && evidence.reviewReference.length >= 12 &&
        /^[a-f0-9]{64}$/i.test(evidence.reviewerAccountSha256 || '') &&
        /^[a-f0-9]{64}$/i.test(evidence.snapshotSha256 || '');
    }
    let verifiedHistoricalEvidence = false;
    if (historical && /^[a-f0-9]{64}$/i.test(policy.evidenceSha256 || '')) {
      const evidenceSnap = await transaction.get(dailyProgressRoot().collection('approvalContractEvidence').doc(policy.evidenceSha256));
      const evidence = evidenceSnap.exists ? evidenceSnap.data() : null;
      verifiedHistoricalEvidence = !raw.approvalContractNonce && !!evidence && evidence.schemaVersion === 1 && evidence.state === 'reviewed' &&
        evidence.directoryId === directoryId && evidence.recordId === recordId &&
        evidence.orienteeId === raw.orienteeId && evidence.dateKey === raw.dateKey &&
        evidence.createdAtMs === raw.createdAtMs && evidence.contractVersion === policy.initialVersion &&
        evidence.recordCreateTimeSeconds === recordSnap.createTime?.seconds &&
        evidence.recordCreateTimeNanos === recordSnap.createTime?.nanoseconds &&
        /^[a-f0-9]{64}$/i.test(evidence.releaseSourceSha256 || '') &&
        /^[a-f0-9]{64}$/i.test(evidence.snapshotSha256 || '');
    }
    const bindingMatches = historical
      ? verifiedHistoricalEvidence
      : ownerRevalidated
        ? verifiedOwnerRevalidation
        : policy?.source === 'server_assessment_creation' && policy.initialVersion === 3 &&
          typeof raw.approvalContractNonce === 'string' && raw.approvalContractNonce.length >= 32 &&
          policy.assessmentNonce === raw.approvalContractNonce;
    const savedVersion = raw.preceptorQualityContractVersion;
    if (!policy || policy.schemaVersion !== 1 || policy.directoryId !== directoryId || policy.recordId !== recordId ||
        policy.state !== 'active' || !bindingMatches || !validVersion(policy.initialVersion) ||
        !validVersion(policy.minimumVersion) || policy.minimumVersion < policy.initialVersion ||
        !Number.isInteger(policy.revision) || policy.revision < 1 ||
        (savedVersion != null && (!validVersion(savedVersion) || savedVersion > policy.minimumVersion))) {
      throw new HttpsError('failed-precondition', 'The assessment approval contract requires verified server provenance.');
    }
    return { ref, policy };
  }

  function dailyProgressRecordId(directoryId, dateKey) {
    return dailyClinicalProgressRecordId(clean(directoryId, 300), clean(dateKey, 20));
  }

  function dailyProgressStatusCounterField(status) {
    const value = clean(status, 40);
    if (value === DAILY_PROGRESS_STATUS.DRAFT) return 'draftCount';
    if (value === DAILY_PROGRESS_STATUS.RETURNED_TRAINEE) return 'returnedToTraineeCount';
    if (value === DAILY_PROGRESS_STATUS.PENDING_TRAINER) return 'pendingTrainerCount';
    if (value === DAILY_PROGRESS_STATUS.RETURNED_TRAINER) return 'returnedToTrainerCount';
    if (value === DAILY_PROGRESS_STATUS.PENDING_EDUCATOR) return 'pendingEducatorCount';
    if (value === DAILY_PROGRESS_STATUS.FINALIZED) return 'finalizedCount';
    return '';
  }

  function applyDailyProgressSummaryTransition(transaction, fromStatus, toStatus, isCreate = false) {
    const patch = { updatedAtMs: Date.now(), updatedAt: admin.firestore.FieldValue.serverTimestamp() };
    if (isCreate) patch.totalRecords = admin.firestore.FieldValue.increment(1);
    const fromField = dailyProgressStatusCounterField(fromStatus);
    const toField = dailyProgressStatusCounterField(toStatus);
    if (fromField && fromField !== toField) patch[fromField] = admin.firestore.FieldValue.increment(-1);
    if (toField && fromField !== toField) patch[toField] = admin.firestore.FieldValue.increment(1);
    transaction.set(dailyProgressRoot(), patch, { merge: true });
  }

  function dailyProgressTimelineEventId(revision, action, atMs) {
    return `evt_${String(Math.max(1, Number(revision || 1))).padStart(6, '0')}_${clean(action, 50).replace(/[^a-z0-9_-]+/gi, '_')}_${Math.max(0, Number(atMs || Date.now()))}`;
  }

  function appendDailyProgressTimeline(transaction, { directoryId, recordId, rawBefore, current, next, action, actionLabel, actorRole, actorEmployeeId = '', actorName = '', returnReason = '', systemReason = '', atMs }) {
    const storedBaseline = rawBefore?.lastWorkflowSnapshot && typeof rawBefore.lastWorkflowSnapshot === 'object' ? rawBefore.lastWorkflowSnapshot : null;
    const beforeSnapshot = storedBaseline || dailyProgressWorkflowSnapshot(current);
    const afterSnapshot = dailyProgressWorkflowSnapshot(next);
    const eventId = dailyProgressTimelineEventId(next.revision, action, atMs);
    const event = buildDailyProgressTimelineEvent({
      id: eventId, action, actionLabel, actorRole, actorEmployeeId, actorName,
      statusFrom: current?.status || '', statusTo: next?.status || current?.status || '', atMs, revision: next?.revision || current?.revision || 1,
      returnReason, systemReason, baselineAvailable: !!storedBaseline || clean(action, 80) === 'entry_started', beforeSnapshot, afterSnapshot, record: next,
    });
    transaction.set(dailyProgressTimeline(directoryId, recordId).doc(eventId), event, { merge: false });
    return { lastWorkflowSnapshot: afterSnapshot, timelineEvent: event };
  }

  async function loadDailyProgressTimeline(directoryId, recordId) {
    const snapshot = await dailyProgressTimeline(directoryId, recordId).orderBy('atMs', 'desc').limit(DAILY_PROGRESS_TIMELINE_LIMIT).get();
    return snapshot.docs.map((document) => dailyProgressTimelineEventDto({ id: document.id, ...(document.data() || {}) })).sort((a, b) => a.atMs - b.atMs || a.revision - b.revision);
  }

  function dailyProgressTimeoutRef(recordId) {
    return dailyProgressTimeoutQueue().doc(clean(recordId, 120));
  }

  function applyDailyProgressTimeout(transaction, record, nextStatus, nextRevision, nowMs) {
    const dueAtMs = dailyProgressDeadlineForStatus(nextStatus, nowMs);
    const timeoutRef = dailyProgressTimeoutRef(record.id);
    if (dueAtMs > 0) {
      transaction.set(timeoutRef, {
        schemaVersion: 1, recordId: record.id, directoryId: record.directoryId, dueAtMs, expectedStatus: nextStatus, expectedRevision: nextRevision,
        requiresTrainer: record.requiresTrainer !== false, orienteeId: record.orienteeId, trainerEmployeeId: record.trainerEmployeeId || '', updatedAtMs: nowMs,
      }, { merge: false });
    } else {
      transaction.delete(timeoutRef);
    }
    return dueAtMs;
  }

  async function scheduleDailyProgressTimeoutAfterCommit(task) {
    if (!task?.recordId || !task?.directoryId || !task?.dueAtMs || typeof scheduleDailyProgressTimeoutTask !== 'function') return;
    try {
      await scheduleDailyProgressTimeoutTask(task);
    } catch (error) {
      console.error('Daily Clinical Progress timeout enqueue failed; reconciler will recover:', clean(error?.message || error, 400));
    }
  }

  function dailyProgressQueueProjection(record, status, nowMs, traineeFinishDate = '') {
    return {
      schemaVersion: 2, recordId: record.id, directoryId: record.directoryId, orienteeId: record.orienteeId, traineeName: record.traineeName, traineeFinishDate: clean(traineeFinishDate, 20),
      dateKey: record.dateKey, area: record.area, areaLabel: dailyProgressDisplayLabel(record.area, record.trackId), trackId: record.trackId, trackLabel: record.trackLabel,
      requiresTrainer: record.requiresTrainer !== false, trainerEmployeeId: record.trainerEmployeeId || '', trainerName: record.trainerName || '',
      assignedEducatorEmployeeId: record.assignedEducatorEmployeeId || '', assignedEducatorName: record.assignedEducatorName || '', status, updatedAtMs: nowMs, actionDueAtMs: Math.max(0, Number(record.actionDueAtMs || 0)),
    };
  }

  function dailyProgressUnitForId(area, trackId, id) {
    const clinical = dailyProgressAllTemplateItems(area, trackId).find((entry) => entry.id === id);
    if (clinical) return clean(clinical.unit || 'count', 40).toLowerCase();
    const education = DAILY_PROGRESS_EDUCATION_ITEMS.find((entry) => entry.id === id);
    return clean(education?.unit || 'count', 40).toLowerCase();
  }

  function sanitizeDailyNumericMap(input, allowedIds, area = '', trackId = '') {
    const allowed = new Set(allowedIds || []);
    const result = {};
    const raw = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    for (const [key, value] of Object.entries(raw)) {
      if (!allowed.has(key)) continue;
      const number = Number(value);
      if (!Number.isFinite(number)) continue;
      const unit = dailyProgressUnitForId(area, trackId, key);
      const rounded = unit === 'count' ? Math.round(number) : Math.round(number * 10) / 10;
      result[key] = Math.min(99999, Math.max(0, rounded));
    }
    return result;
  }

  function effectiveDailyProgressStatistics(record) {
    const reported = record?.statistics && typeof record.statistics === 'object' ? record.statistics : {};
    const verified = record?.requiresTrainer === false
      ? (record?.educatorVerifiedStatistics && typeof record.educatorVerifiedStatistics === 'object' ? record.educatorVerifiedStatistics : {})
      : (record?.trainerVerifiedStatistics && typeof record.trainerVerifiedStatistics === 'object' ? record.trainerVerifiedStatistics : {});
    return { ...reported, ...verified };
  }

  function sanitizeDailyRatings(input) {
    const allowedDomains = new Set(DAILY_PROGRESS_EVALUATION_DOMAINS.map((entry) => entry.id));
    const result = {};
    const raw = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    for (const [key, value] of Object.entries(raw)) {
      const rating = clean(value, 40).toLowerCase();
      if (allowedDomains.has(key) && isDailyProgressRating(rating)) result[key] = rating;
    }
    return result;
  }

  function sanitizeDailyCriterionComments(input, ratings, { requireLowRatings = false } = {}) {
    const allowedDomains = new Set(DAILY_PROGRESS_EVALUATION_DOMAINS.map((entry) => entry.id));
    const result = {};
    const raw = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    for (const [key, value] of Object.entries(raw)) {
      if (!allowedDomains.has(key)) continue;
      const note = dailyProgressOptionalNote(value, `${key} comment`);
      if (note) result[key] = note;
    }
    if (requireLowRatings) {
      for (const domain of DAILY_PROGRESS_EVALUATION_DOMAINS) {
        if (!isDailyProgressLowRating(ratings?.[domain.id])) continue;
        result[domain.id] = dailyProgressRequiredNote(raw?.[domain.id], `${domain.label} comment`);
      }
    }
    return result;
  }

  function dailyProgressAssignedEducatorFields(raw) {
    return {
      assignedEducatorEmployeeId: clean(raw?.assignedEducatorEmployeeId, 120),
      assignedEducatorName: clean(raw?.assignedEducatorName, 250),
      assignedEducatorAssignedAtMs: Math.max(0, Number(raw?.assignedEducatorAssignedAtMs || 0)),
    };
  }

  function dailyProgressTimelineEventDto(raw) {
    return {
      id: clean(raw?.id, 160), action: clean(raw?.action, 80), actionLabel: clean(raw?.actionLabel, 160), actorRole: clean(raw?.actorRole, 40),
      actorEmployeeId: clean(raw?.actorEmployeeId, 120), actorName: clean(raw?.actorName, 250), statusFrom: clean(raw?.statusFrom, 40), statusTo: clean(raw?.statusTo, 40),
      atMs: Math.max(0, Number(raw?.atMs || 0)), revision: Math.max(1, Number(raw?.revision || 1)), returnReason: clean(raw?.returnReason, DAILY_PROGRESS_MAX_NOTE_CHARACTERS),
      systemReason: clean(raw?.systemReason, DAILY_PROGRESS_MAX_NOTE_CHARACTERS), changeSummary: Array.isArray(raw?.changeSummary) ? raw.changeSummary.map((value) => clean(value, 300)).filter(Boolean).slice(0, 4) : [],
      changes: Array.isArray(raw?.changes) ? raw.changes.slice(0, 120).map((change) => ({ key: clean(change?.key, 180), label: clean(change?.label, 300), section: clean(change?.section, 120), before: clean(change?.before, 600), after: clean(change?.after, 600), kind: clean(change?.kind, 40) || 'value' })) : [],
      baselineAvailable: raw?.baselineAvailable !== false,
    };
  }

  function dailyProgressRecordDto(id, raw) {
    const area = normalizeDailyClinicalArea(raw?.area);
    return {
      id: clean(id, 120), schemaVersion: Number(raw?.schemaVersion || DAILY_PROGRESS_SCHEMA_VERSION), templateVersion: Number(raw?.templateVersion || DAILY_PROGRESS_TEMPLATE_VERSION),
      area, sourceForm: clean(raw?.sourceForm || DAILY_PROGRESS_TEMPLATES[area]?.sourceForm, 200), status: clean(raw?.status, 40) || DAILY_PROGRESS_STATUS.DRAFT,
      trackId: clean(raw?.trackId, 80), trackLabel: clean(raw?.trackLabel, 120), requiresTrainer: raw?.requiresTrainer !== false, trainerScheduleCode: clean(raw?.trainerScheduleCode, 80),
      directoryId: clean(raw?.directoryId, 300), orienteeId: clean(raw?.orienteeId, 120), traineeName: clean(raw?.traineeName, 250), traineeEmail: cleanEmail(raw?.traineeEmail), traineeLevel: clean(raw?.traineeLevel, 120),
      dateKey: clean(raw?.dateKey, 20), shiftCode: clean(raw?.shiftCode, 80), shift: clean(raw?.shift, 80), section: clean(raw?.section, 150), category: clean(raw?.category, 150), unit: clean(raw?.unit, 200),
      trainerEmployeeId: clean(raw?.trainerEmployeeId, 120), trainerName: clean(raw?.trainerName, 250), trainerEmail: cleanEmail(raw?.trainerEmail),
      ...dailyProgressAssignedEducatorFields(raw),
      statistics: raw?.statistics && typeof raw.statistics === 'object' ? raw.statistics : {}, trainerVerifiedStatistics: raw?.trainerVerifiedStatistics && typeof raw.trainerVerifiedStatistics === 'object' ? raw.trainerVerifiedStatistics : {}, educatorVerifiedStatistics: raw?.educatorVerifiedStatistics && typeof raw.educatorVerifiedStatistics === 'object' ? raw.educatorVerifiedStatistics : {},
      education: raw?.education && typeof raw.education === 'object' ? raw.education : {}, observationOnly: raw?.observationOnly === true,
      shiftSatisfaction: Math.max(0, Math.min(5, Number(raw?.shiftSatisfaction || 0))), traineeReflection: clean(raw?.traineeReflection, DAILY_PROGRESS_MAX_NOTE_CHARACTERS),
      trainerRatings: sanitizeDailyRatings(raw?.trainerRatings), trainerCriterionComments: sanitizeDailyCriterionComments(raw?.trainerCriterionComments, raw?.trainerRatings), educatorRatings: sanitizeDailyRatings(raw?.educatorRatings), educatorCriterionComments: sanitizeDailyCriterionComments(raw?.educatorCriterionComments, raw?.educatorRatings), preceptorComment: clean(raw?.preceptorComment, DAILY_PROGRESS_MAX_NOTE_CHARACTERS), assignment: clean(raw?.assignment, DAILY_PROGRESS_MAX_NOTE_CHARACTERS),
      trainerReturnReason: clean(raw?.trainerReturnReason, DAILY_PROGRESS_MAX_NOTE_CHARACTERS), educatorComment: clean(raw?.educatorComment, DAILY_PROGRESS_MAX_NOTE_CHARACTERS), educatorReturnReason: clean(raw?.educatorReturnReason, DAILY_PROGRESS_MAX_NOTE_CHARACTERS),
      preceptorAutoProcessed: hadPreceptorAutoForwarded(raw),
      preceptorAutoProcessedAtMs: Math.max(0, Number(raw?.preceptorAutoProcessedAtMs || 0)),
      // Preserve immutable first submission separately from the legacy latest timestamp.
      firstTraineeSubmittedAtMs: Math.max(0, Number(raw?.firstTraineeSubmittedAtMs || 0)),
      lastTraineeResubmittedAtMs: Math.max(0, Number(raw?.lastTraineeResubmittedAtMs || 0)),
      // No deadline is inferred from the 48-hour Preceptor action timer.
      traineeSubmissionDueAtMs: Math.max(0, Number(raw?.traineeSubmissionDueAtMs || 0)),
      traineeSubmissionDueSource: clean(raw?.traineeSubmissionDueSource, 60),
      // Historical first submission survives every Return/Resubmit/Approval.
      lateEntry: firstEntryLate(raw) === true,
      lateEntryVerified: firstEntryLate(raw) !== null,
      actionDueAtMs: Math.max(0, Number(raw?.actionDueAtMs || 0)), lastActionAtMs: Math.max(0, Number(raw?.lastActionAtMs || raw?.updatedAtMs || 0)), lastActionByName: clean(raw?.lastActionByName, 250), lastActionType: clean(raw?.lastActionType, 80), timeline: Array.isArray(raw?.timeline) ? raw.timeline.map(dailyProgressTimelineEventDto) : [],
      revision: Math.max(1, Number(raw?.revision || 1)), createdAtMs: Math.max(0, Number(raw?.createdAtMs || 0)), updatedAtMs: Math.max(0, Number(raw?.updatedAtMs || 0)),
      traineeSubmittedAtMs: Math.max(0, Number(raw?.traineeSubmittedAtMs || 0)), trainerApprovedAtMs: Math.max(0, Number(raw?.trainerApprovedAtMs || 0)), trainerReturnedAtMs: Math.max(0, Number(raw?.trainerReturnedAtMs || 0)),
      educatorApprovedAtMs: Math.max(0, Number(raw?.educatorApprovedAtMs || 0)), finalizedAtMs: Math.max(0, Number(raw?.finalizedAtMs || 0)), finalizedByName: clean(raw?.finalizedByName, 250),
    };
  }

  function dailyProgressQueueDto(document) {
    const raw = document?.data?.() || {};
    const area = normalizeDailyClinicalArea(raw.area);
    return {
      id: clean(document?.id, 120), directoryId: clean(raw.directoryId, 300), orienteeId: clean(raw.orienteeId, 120), traineeName: clean(raw.traineeName, 250),
      dateKey: clean(raw.dateKey, 20), area, areaLabel: clean(raw.areaLabel || DAILY_PROGRESS_TEMPLATES[area]?.displayLabel, 120), trackId: clean(raw.trackId, 80), trackLabel: clean(raw.trackLabel, 120),
      requiresTrainer: raw.requiresTrainer !== false, trainerEmployeeId: clean(raw.trainerEmployeeId, 120), trainerName: clean(raw.trainerName, 250),
      assignedEducatorEmployeeId: clean(raw.assignedEducatorEmployeeId, 120), assignedEducatorName: clean(raw.assignedEducatorName, 250), status: clean(raw.status, 40), updatedAtMs: Number(raw.updatedAtMs || raw.createdAtMs || 0), actionDueAtMs: Number(raw.actionDueAtMs || 0),
    };
  }

  function dailyProgressTrainerListDto(document) {
    const raw = document?.data?.() || {};
    return {
      id: clean(document?.id, 120), reviewType: 'daily_clinical_progress', sourceId: clean(raw.recordId || document?.id, 120), directoryId: clean(raw.directoryId, 300), traineeName: clean(raw.traineeName, 250),
      orienteeId: clean(raw.orienteeId, 120), traineeFinishDate: clean(raw.traineeFinishDate, 20), dateKey: clean(raw.dateKey, 20), evaluatorName: clean(raw.trainerName, 250),
      dailyClinicalTrackLabel: clean(raw.trackLabel, 120), createdAtMs: Number(raw.createdAtMs || 0), expiresAtMs: 0, viewedAtMs: Number(raw.viewedAtMs || 0),
    };
  }

  function dailyProgressDisplayLabel(area, trackId = '') {
    const normalized = normalizeDailyClinicalArea(area);
    if (normalized === 'ambulatory') {
      const track = getDailyProgressAmbulatoryTrack(trackId);
      return track ? `Ambulatory · ${track.label}` : 'Ambulatory';
    }
    return DAILY_PROGRESS_TEMPLATES[normalized]?.displayLabel || normalized;
  }

  function dailyProgressContextFromDuty(trainee, dutyContext) {
    const area = normalizeDailyClinicalArea(dutyContext?.targetArea || dutyContext?.coverageArea || dutyContext?.category || dutyContext?.section);
    const shiftCode = clean(dutyContext?.shiftCode, 80).toUpperCase();
    const track = area === 'ambulatory' ? resolveDailyProgressAmbulatoryTrack(shiftCode) : null;
    const template = getDailyClinicalTemplate(area, track?.id || '');
    const requiresTrainer = area === 'ambulatory' ? track?.requiresTrainer === true : !!template;
    const trainerScheduleCode = area === 'ambulatory' ? clean(track?.trainerScheduleCode, 80) : clean(dutyContext?.expectedTrainerCode, 80);
    const trainerId = clean(dutyContext?.preceptorEmployeeId, 120);
    const trainer = (dutyContext?.preceptorCandidates || []).find((entry) => clean(entry?.employeeId, 120).toLowerCase() === trainerId.toLowerCase()) || null;
    const matched = dutyContext?.matched === true;
    const expectedAmbulatoryTrainerCode = area === 'ambulatory' && requiresTrainer
      ? clean(track?.trainerScheduleCode, 80).toUpperCase() : '';
    const selectedTrainerCode = clean(trainer?.shiftCode, 80).toUpperCase();
    // A specialty category (for example RTA/PFT) is not the roster's clinical area.
    // Verify the trusted effective-roster coverage area first, falling back to the
    // legacy category only when no coverage area is available. A conflicting known
    // clinical category remains fail-closed, including for manual assignments.
    const effectiveTrainerArea = normalizeDailyClinicalArea(trainer?.coverageArea);
    const clinicalTrainerCategory = normalizeDailyClinicalArea(trainer?.category);
    const legacyTrainerArea = normalizeDailyClinicalArea(trainer?.category || trainer?.section);
    const selectedTrainerArea = effectiveTrainerArea || legacyTrainerArea;
    const selectedTrainerAreaConsistent = !effectiveTrainerArea || !clinicalTrainerCategory
      || effectiveTrainerArea === clinicalTrainerCategory;
    // Manual assignment is not proof of a matching 9P/9DA duty. Check the selected
    // effective-roster person, code, area and canonical day shift before Submit.
    const ambulatoryTrainerVerified = !expectedAmbulatoryTrainerCode || (
      !!trainer && selectedTrainerCode === expectedAmbulatoryTrainerCode
      && selectedTrainerArea === 'ambulatory' && selectedTrainerAreaConsistent
      && trainerMatchesShift(trainer, 'day')
    );
    const trainerMatched = clean(dutyContext?.trainerMatchStatus, 40) === 'matched'
      && !!trainerId && ambulatoryTrainerVerified;
    let reason = '';
    if (!matched) reason = 'No orientee duty assignment was found for today.';
    else if (!template) reason = "Today's assignment does not require Daily Statistics and Evaluation.";
    else if (area === 'ambulatory' && !track) reason = "Today's Ambulatory assignment is not available for Daily Statistics and Evaluation.";
    const eligible = matched && !!template && (area !== 'ambulatory' || !!track);
    return {
      dateKey: clean(dutyContext?.dateKey, 20), eligible, reason, area: template ? area : '',
      traineeSubmissionDueAtMs: Math.max(0, Number((dutyContext?.shiftDue?.dueAtMs || canonicalShiftEnd({ dateKey: dutyContext?.dateKey, shiftCode: dutyContext?.shiftCode, shift: dutyContext?.shift }).dueAtMs) || 0)),
      traineeSubmissionDueSource: clean(dutyContext?.shiftDue?.source || (canonicalShiftEnd({ dateKey: dutyContext?.dateKey, shiftCode: dutyContext?.shiftCode, shift: dutyContext?.shift }).source), 60), areaLabel: template ? dailyProgressDisplayLabel(area, track?.id || '') : '',
      trackId: track?.id || '', trackLabel: track?.label || '', requiresTrainer, trainerScheduleCode,
      shiftCode, shift: clean(dutyContext?.shift, 80), section: clean(dutyContext?.section, 150), category: clean(dutyContext?.category, 150), unit: clean(dutyContext?.unit, 200),
      trainerEmployeeId: requiresTrainer ? trainerId : '', trainerName: requiresTrainer ? clean(trainer?.displayName, 250) : '', trainerEmail: requiresTrainer ? cleanEmail(trainer?.email) : '',
      trainerMatchStatus: requiresTrainer ? (trainerMatched ? 'matched' : clean(dutyContext?.trainerMatchStatus, 40) === 'unassigned' ? 'unassigned' : 'unmatched') : 'not_required',
      assignedEducatorEmployeeId: clean(trainee?.assignedEducatorEmployeeId, 120), assignedEducatorName: clean(trainee?.assignedEducatorName, 250),
      assignedEducatorAssignedAtMs: Math.max(0, Number(trainee?.assignedEducatorAssignedAtMs || 0)), traineeName: trainee?.displayName || '',
    };
  }

  function dailyProgressLegacyRtaDraft(record) {
    return !!record && record.area === 'ambulatory' && record.trackId === 'rta'
      && /^9OR[A-Z0-9]*$/.test(normalizeDailyClinicalCode(record.shiftCode))
      && record.requiresTrainer === false
      && [DAILY_PROGRESS_STATUS.DRAFT, DAILY_PROGRESS_STATUS.RETURNED_TRAINEE].includes(record.status);
  }

  function dailyProgressEditableRtaView(record, context) {
    if (!dailyProgressLegacyRtaDraft(record)) return record;
    // Read-only presentation compatibility for pre-existing editable RTA drafts.
    // Only Submit commits the Preceptor route after checking today's effective 9DA duty.
    return {
      ...record, requiresTrainer: true, trainerScheduleCode: '9DA',
      trainerEmployeeId: clean(context ? context.trainerEmployeeId : record.trainerEmployeeId, 120),
      trainerName: clean(context ? context.trainerName : record.trainerName, 250),
      trainerEmail: cleanEmail(context ? context.trainerEmail : record.trainerEmail),
    };
  }

  function ambulatoryOrDutyContext(snapshot, identities, dateKey) {
    const wanted = normalizeIdentityList(identities);
    const row = (snapshot?.staff || []).find((candidate) => rowMatchesIdentities(candidate, wanted)
      && clean(candidate?.shiftCode, 80).toUpperCase() === 'OR'
      && clean(candidate?.coverageArea || candidate?.category, 80).toLowerCase() === 'ambulatory');
    if (!row) return null;
    return {
      dateKey: clean(dateKey, 20), matched: true, shift: clean(row.shift, 80), shiftCode: 'OR', section: clean(row.section || 'Ambulatory', 150),
      category: clean(row.category || 'ambulatory', 150), unit: clean(row.unit, 200), shiftOptions: [clean(row.shift, 80)].filter(Boolean), sectionOptions: [clean(row.section, 150)].filter(Boolean),
      categoryOptions: [clean(row.category, 150)].filter(Boolean), unitOptions: [clean(row.unit, 200)].filter(Boolean), preceptorCandidates: [], preceptorEmployeeId: '',
      expectedTrainerCode: '', targetArea: 'ambulatory', targetShift: clean(row.shift, 80).toLowerCase(), trainerMatchStatus: 'unassigned', coverageArea: 'ambulatory',
    };
  }

  async function resolveOwnDailyProgressContext(actor, requestedDateKey = '', options = {}) {
    const { trainee } = await resolveOwnTrainee(actor);
    const dateKey = clean(requestedDateKey, 20) || actor.todayDateKey;
    if (!isValidIsoDate(dateKey)) throw new HttpsError('invalid-argument', 'Daily Statistics and Evaluation date is invalid.');
    const allowed = new Set([actor.todayDateKey, addIsoDays(actor.todayDateKey, -1)]);
    if (!allowed.has(dateKey) && options.allowExistingReturned !== true) throw new HttpsError('failed-precondition', 'Daily Statistics and Evaluation can only be opened for today or the immediately preceding clinical day.');
    // The event-adjusted effective duty is the source of a trainee's real shift end.
    // Do not infer a due time from a stale imported roster when an approved event
    // has changed the assignment for this clinical date.
    const [rawSnapshot, activeEvents] = await Promise.all([
      operationalDutySnapshot(actor, dateKey), loadActiveTraineeEventsForDate(dateKey),
    ]);
    const snapshot = applyTraineeEventsToDutySnapshot(rawSnapshot, activeEvents, canonicalEmployeeId);
    const identities = [trainee.directoryId, trainee.orienteeId, trainee.kfmcEmail, actor.employeeId, actor.email];
    let dutyContext = buildDutyContextForTrainee(snapshot, identities, dateKey);
    if (!dutyContext.matched) dutyContext = ambulatoryOrDutyContext(snapshot, identities, dateKey) || dutyContext;

    const initial = dailyProgressContextFromDuty(trainee, dutyContext);
    let effectiveRelationship = null;
    if (initial.requiresTrainer) {
      const authority = await readEffectivePreceptorAuthority(dateKey);
      effectiveRelationship = uniqueEffectiveRelationship(authority, trainee.orienteeId || actor.employeeId);
      dutyContext = applyEffectivePreceptor(dutyContext, effectiveRelationship);
    }
    return { trainee, dutyContext, dateKey, context: dailyProgressContextFromDuty(trainee, dutyContext), effectiveRelationship };
  }

  async function readEffectivePreceptorAuthority(dateKey) {
    if (typeof loadEffectivePreceptorAuthority !== 'function') throw new HttpsError('failed-precondition', 'The current Preceptor assignment is unavailable. Please refresh.');
    return loadEffectivePreceptorAuthority(dateKey);
  }

  function uniqueEffectiveRelationship(authority, orienteeId) {
    const id = normalizeEmployeeId(orienteeId, canonicalEmployeeId);
    const matches = (authority?.relationships || []).filter(row => id && normalizeEmployeeId(row.traineeEmployeeId, canonicalEmployeeId) === id);
    // Do not guess when duplicate duty identities exist.
    return matches.length === 1 ? matches[0] : null;
  }

  function applyEffectivePreceptor(dutyContext, relationship) {
    const trainer = relationship?.trainer;
    const trainerId = normalizeEmployeeId(relationship?.trainerEmployeeId, canonicalEmployeeId);
    const targetArea = normalizeDailyClinicalArea(dutyContext?.targetArea || dutyContext?.coverageArea || dutyContext?.category);
    const effectiveArea = normalizeDailyClinicalArea(relationship?.context?.targetArea);
    const targetShift = clean(dutyContext?.targetShift || dutyContext?.shift, 80).toLowerCase();
    const effectiveShift = clean(relationship?.context?.targetShift, 80).toLowerCase();
    const matches = !!(relationship && trainer && trainerId && relationship.attendanceExpected !== false &&
      relationship.status !== 'TRAINER_REASSIGNMENT_REQUIRED' && targetArea && targetArea === effectiveArea && targetShift && targetShift === effectiveShift);
    return { ...dutyContext, preceptorEmployeeId: matches ? trainerId : '',
      preceptorCandidates: matches ? [{ employeeId: trainerId,
        displayName: clean(trainer.employeeName || trainer.fullName || trainer.displayName || trainer.name || trainerId, 250),
        email: cleanEmail(trainer.email || trainer.kfmcEmail), shift: clean(trainer.shift, 80),
        section: clean(trainer.section, 150), category: clean(trainer.category, 150),
        coverageArea: clean(trainer.rosterType || trainer.coverageArea || trainer.area || trainer.category, 80),
        unit: clean(trainer.unit, 200), shiftCode: clean(trainer.shiftCode, 80),
      }] : [], trainerMatchStatus: matches ? 'matched' : 'unassigned',
    };
  }

  async function notifyDailyProgress({ eventKey, recipientEmployeeId, title, body, recordId, directoryId, status, audience = 'trainee', dateKey = '' }) {
    const recipient = clean(recipientEmployeeId, 120);
    if (!recipient) return { created: false, reason: 'missing_recipient' };
    try {
      let writer = createNotification;
      if (typeof writer !== 'function') {
        const { createNotificationOnce } = require('./notificationReliability');
        writer = (input) => createNotificationOnce({ db, admin, ...input });
      }
      return await writer({
        eventKey, recipientEmployeeId: recipient, type: 'daily_clinical_progress', title, body, pushTitle: title, pushBody: body,
        entityType: 'daily_clinical_progress', entityId: recordId, targetRoute: audience === 'trainer' ? 'MyEvaluationDetails' : audience === 'educator' ? 'EducatorHub' : 'DailyClinicalProgress',
        data: { recordId, directoryId, relatedId: recordId, status, dateKey, dailyClinicalAudience: audience, category: 'daily_clinical_progress', delivery: { inApp: true, push: true }, shouldPush: true },
      });
    } catch (error) {
      console.error('Daily Clinical Progress notification failed:', clean(error?.message || error, 300));
      return { created: false, reason: 'notification_failed' };
    }
  }

  async function readDailyProgressRecord(directoryId, recordId) {
    const ref = dailyProgressRecordRef(directoryId, recordId);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Daily Statistics and Evaluation was not found.');
    const [timeline] = await Promise.all([loadDailyProgressTimeline(directoryId, recordId)]);
    return { ref, snap, record: dailyProgressRecordDto(snap.id, { ...(snap.data() || {}), timeline }) };
  }

  async function handleDailyProgressOwnHistory(payload, actor) {
    const { trainee } = await resolveOwnTrainee(actor);
    const month = clean(payload?.month || actor.todayDateKey.slice(0, 7), 7);
    const startDate = `${month}-01`;
    if (!/^\d{4}-\d{2}$/.test(month) || !isValidIsoDate(startDate) || startDate > actor.todayDateKey) throw new HttpsError('invalid-argument', 'Select a valid month.');
    const nextMonth = new Date(`${startDate}T00:00:00Z`);
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
    const snap = await dailyProgressItems(trainee.directoryId).where('dateKey', '>=', startDate).where('dateKey', '<', nextMonth.toISOString().slice(0, 10)).limit(32).get();
    if (snap.size > 31) throw new HttpsError('failed-precondition', 'The month contains duplicate entries. Contact Education.');
    const items = snap.docs.map(document => dailyProgressRecordDto(document.id, document.data() || {}))
      .filter(record => record.directoryId === trainee.directoryId && record.status !== DAILY_PROGRESS_STATUS.DRAFT)
      .map(record => ({ id: record.id, dateKey: record.dateKey, status: record.status, trainerName: record.trainerName, trainerEmployeeId: record.trainerEmployeeId, trackLabel: record.trackLabel, area: record.area }))
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
    return { month, items };
  }

  async function handleDailyProgressHome(payload, actor) {
    const { trainee } = await resolveOwnTrainee(actor);
    const requested = clean(payload?.dateKey, 20);
    // Read existing submissions without requiring a current duty or creating an entry.
    if (requested && isValidIsoDate(requested) && requested <= actor.todayDateKey) {
      const existing = await dailyProgressRecordRef(trainee.directoryId, dailyProgressRecordId(trainee.directoryId, requested)).get();
      if (existing.exists) {
        const record = dailyProgressRecordDto(existing.id, existing.data() || {});
        if (record.directoryId === trainee.directoryId && ![DAILY_PROGRESS_STATUS.DRAFT, DAILY_PROGRESS_STATUS.RETURNED_TRAINEE].includes(record.status)) {
          const timeline = await loadDailyProgressTimeline(trainee.directoryId, existing.id);
          return { todayDateKey: actor.todayDateKey, context: { dateKey: requested, eligible: false, reason: '', area: record.area,
            areaLabel: dailyProgressDisplayLabel(record.area, record.trackId), trackId: record.trackId, trackLabel: record.trackLabel,
            requiresTrainer: record.requiresTrainer, trainerScheduleCode: record.trainerScheduleCode, shiftCode: record.shiftCode,
            shift: record.shift, section: record.section, category: record.category, unit: record.unit,
            trainerEmployeeId: record.trainerEmployeeId, trainerName: record.trainerName, trainerEmail: '',
            trainerMatchStatus: record.requiresTrainer ? 'matched' : 'not_required', assignedEducatorEmployeeId: record.assignedEducatorEmployeeId,
            assignedEducatorName: record.assignedEducatorName, assignedEducatorAssignedAtMs: record.assignedEducatorAssignedAtMs,
            traineeName: record.traineeName }, record: { ...record, timeline } };
        }
        if (record.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINEE) {
          const resolved = await resolveOwnDailyProgressContext(actor, requested, { allowExistingReturned: true });
          const timeline = await loadDailyProgressTimeline(trainee.directoryId, existing.id);
          return { todayDateKey: actor.todayDateKey, context: resolved.context, record: dailyProgressEditableRtaView({ ...record, timeline }, resolved.context) };
        }
      }
    }
    if (!payload?.dateKey) {
      const rootSnap = await dailyProgressTraineeRoot(trainee.directoryId).get();
      const latestId = clean(rootSnap.data()?.latestRecordId, 120);
      if (latestId) {
        const latestSnap = await dailyProgressRecordRef(trainee.directoryId, latestId).get();
        if (latestSnap.exists) {
          const latest = dailyProgressRecordDto(latestSnap.id, latestSnap.data() || {});
          if (latest.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINEE) {
            const resolved = await resolveOwnDailyProgressContext(actor, latest.dateKey, { allowExistingReturned: true });
            const timeline = await loadDailyProgressTimeline(trainee.directoryId, latestSnap.id);
            return { todayDateKey: actor.todayDateKey, context: resolved.context, record: dailyProgressEditableRtaView({ ...latest, timeline }, resolved.context) };
          }
        }
      }
    }
    const { context, dateKey } = await resolveOwnDailyProgressContext(actor, payload?.dateKey);
    const todayId = dailyProgressRecordId(trainee.directoryId, dateKey);
    const todaySnap = await dailyProgressRecordRef(trainee.directoryId, todayId).get();
    if (todaySnap.exists) {
      const timeline = await loadDailyProgressTimeline(trainee.directoryId, todaySnap.id);
      return { todayDateKey: dateKey, context, record: dailyProgressEditableRtaView(dailyProgressRecordDto(todaySnap.id, { ...(todaySnap.data() || {}), timeline }), context) };
    }
    const rootSnap = await dailyProgressTraineeRoot(trainee.directoryId).get();
    const latestId = clean(rootSnap.data()?.latestRecordId, 120);
    if (latestId) {
      const latestSnap = await dailyProgressRecordRef(trainee.directoryId, latestId).get();
      if (latestSnap.exists) {
        const latest = dailyProgressRecordDto(latestSnap.id, latestSnap.data() || {});
        if (latest.status !== DAILY_PROGRESS_STATUS.FINALIZED && !context.eligible && !payload?.dateKey) {
          const timeline = await loadDailyProgressTimeline(trainee.directoryId, latestSnap.id);
          return { todayDateKey: dateKey, context, record: { ...latest, timeline } };
        }
      }
    }
    return { todayDateKey: dateKey, context, record: null };
  }

  async function handleDailyProgressOpen(payload, actor) {
    const requestedDateKey = clean(payload?.dateKey, 20);
    const { trainee } = await resolveOwnTrainee(actor);
    if (requestedDateKey) {
      const requestedRecordId = dailyProgressRecordId(trainee.directoryId, requestedDateKey);
      const requestedExisting = await dailyProgressRecordRef(trainee.directoryId, requestedRecordId).get();
      if (requestedExisting.exists && clean(requestedExisting.data()?.status, 40) === DAILY_PROGRESS_STATUS.RETURNED_TRAINEE) {
        const resolved = await resolveOwnDailyProgressContext(actor, requestedDateKey, { allowExistingReturned: true });
        const timeline = await loadDailyProgressTimeline(trainee.directoryId, requestedExisting.id);
        return { record: dailyProgressEditableRtaView(dailyProgressRecordDto(requestedExisting.id, { ...(requestedExisting.data() || {}), timeline }), resolved.context), context: resolved.context };
      }
    }
    const { context, dateKey } = await resolveOwnDailyProgressContext(actor, requestedDateKey);
    const recordId = dailyProgressRecordId(trainee.directoryId, dateKey);
    const ref = dailyProgressRecordRef(trainee.directoryId, recordId);
    const existing = await ref.get();
    if (existing.exists) {
      const timeline = await loadDailyProgressTimeline(trainee.directoryId, existing.id);
      return { record: dailyProgressEditableRtaView(dailyProgressRecordDto(existing.id, { ...(existing.data() || {}), timeline }), context), context };
    }
    if (!context.eligible) throw new HttpsError('failed-precondition', context.reason || 'Daily Statistics and Evaluation is not available for today.');
    const template = getDailyClinicalTemplate(context.area, context.trackId);
    if (!template) throw new HttpsError('failed-precondition', 'Today\'s Statistics and Evaluation is not available.');
    const nowMs = Date.now();
    const record = {
      approvalContractNonce: crypto.randomBytes(32).toString('hex'),
      schemaVersion: DAILY_PROGRESS_SCHEMA_VERSION, templateVersion: DAILY_PROGRESS_TEMPLATE_VERSION, area: context.area, sourceForm: template.sourceForm, status: DAILY_PROGRESS_STATUS.DRAFT,
      trackId: context.trackId, trackLabel: context.trackLabel, requiresTrainer: context.requiresTrainer, trainerScheduleCode: context.trainerScheduleCode,
      directoryId: trainee.directoryId, orienteeId: trainee.orienteeId, traineeName: trainee.displayName, traineeEmail: trainee.kfmcEmail, traineeLevel: trainee.level,
      dateKey, shiftCode: context.shiftCode, shift: context.shift, section: context.section, category: context.category, unit: context.unit,
      traineeSubmissionDueAtMs: Math.max(0, Number(context.traineeSubmissionDueAtMs || 0)),
      traineeSubmissionDueSource: clean(context.traineeSubmissionDueSource, 60),
      trainerEmployeeId: context.trainerEmployeeId, trainerName: context.trainerName, trainerEmail: context.trainerEmail,
      assignedEducatorEmployeeId: context.assignedEducatorEmployeeId, assignedEducatorName: context.assignedEducatorName, assignedEducatorAssignedAtMs: context.assignedEducatorAssignedAtMs,
      statistics: {}, trainerVerifiedStatistics: {}, educatorVerifiedStatistics: {}, education: {}, observationOnly: false, shiftSatisfaction: 0, traineeReflection: '', trainerRatings: {}, trainerCriterionComments: {}, educatorRatings: {}, educatorCriterionComments: {},
      preceptorComment: '', assignment: '', trainerReturnReason: '', educatorComment: '', educatorReturnReason: '', actionDueAtMs: 0, revision: 1,
      createdAtMs: nowMs, updatedAtMs: nowMs, lastActionAtMs: nowMs, lastActionByName: actor.name, lastActionType: 'entry_started', traineeSubmittedAtMs: 0, firstTraineeSubmittedAtMs: 0, lastTraineeResubmittedAtMs: 0, trainerApprovedAtMs: 0, trainerReturnedAtMs: 0, educatorApprovedAtMs: 0, finalizedAtMs: 0, finalizedByName: '',
      createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    record.lastWorkflowSnapshot = dailyProgressWorkflowSnapshot(record);
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (snap.exists) return;
      const contractRef = dailyProgressApprovalContractRef(trainee.directoryId, recordId);
      const contractSnap = await transaction.get(contractRef);
      const priorContract = contractSnap.exists ? contractSnap.data() : null;
      if (priorContract && (priorContract.state !== 'cancelled' || priorContract.directoryId !== trainee.directoryId ||
          priorContract.recordId !== recordId || !Number.isInteger(priorContract.minimumVersion) ||
          priorContract.minimumVersion < 1 || priorContract.minimumVersion > 4 ||
          !Number.isInteger(priorContract.revision) || priorContract.revision < 1)) {
        throw new HttpsError('failed-precondition', 'This assessment identity already has approval provenance.');
      }
      transaction.create(ref, record);
      const newContract = {
        schemaVersion: 1, source: 'server_assessment_creation', state: 'active',
        directoryId: trainee.directoryId, recordId, assessmentNonce: record.approvalContractNonce,
        initialVersion: 3, minimumVersion: 3, revision: (priorContract?.revision || 0) + 1,
        establishedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      if (priorContract) transaction.set(contractRef, newContract); else transaction.create(contractRef, newContract);
      appendDailyProgressTimeline(transaction, { directoryId: trainee.directoryId, recordId, rawBefore: { lastWorkflowSnapshot: record.lastWorkflowSnapshot }, current: record, next: record, action: 'entry_started', actionLabel: 'Entry started', actorRole: 'orientee', actorEmployeeId: actor.employeeId, actorName: actor.name, atMs: nowMs });
      transaction.set(dailyProgressTraineeRoot(trainee.directoryId), { directoryId: trainee.directoryId, orienteeId: trainee.orienteeId, traineeName: trainee.displayName, latestRecordId: recordId, latestDateKey: dateKey, latestStatus: DAILY_PROGRESS_STATUS.DRAFT, updatedAtMs: nowMs }, { merge: true });
      applyDailyProgressSummaryTransition(transaction, '', DAILY_PROGRESS_STATUS.DRAFT, true);
    });
    const created = await ref.get();
    const timeline = await loadDailyProgressTimeline(trainee.directoryId, created.id);
    return { record: dailyProgressRecordDto(created.id, { ...(created.data() || record), timeline }), context };
  }

  async function handleDailyProgressSaveDraft(payload, actor) {
    const { trainee } = await resolveOwnTrainee(actor);
    const recordId = clean(payload?.recordId, 120);
    const ref = dailyProgressRecordRef(trainee.directoryId, recordId);
    let next = null;
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'Daily Statistics and Evaluation was not found.');
      const current = dailyProgressRecordDto(snap.id, snap.data() || {});
      if (![DAILY_PROGRESS_STATUS.DRAFT, DAILY_PROGRESS_STATUS.RETURNED_TRAINEE].includes(current.status)) throw new HttpsError('failed-precondition', 'This Statistics and Evaluation entry is no longer editable.');
      const expectedRevision = Number(payload?.expectedRevision || 0);
      if (expectedRevision && expectedRevision !== current.revision) throw new HttpsError('aborted', 'This entry changed. Refresh before saving again.');
      const template = getDailyClinicalTemplate(current.area, current.trackId);
      const statistics = sanitizeDailyNumericMap(payload?.statistics, dailyProgressTemplateItemIds(current.area, current.trackId), current.area, current.trackId);
      const education = sanitizeDailyNumericMap(payload?.education, DAILY_PROGRESS_EDUCATION_ITEMS.map((entry) => entry.id), current.area, current.trackId);
      const shiftSatisfaction = Math.max(0, Math.min(5, Math.round(Number(payload?.shiftSatisfaction || 0))));
      const nowMs = Date.now();
      const traineeReflection = dailyProgressOptionalNote(payload?.traineeReflection, 'Orientee comment');
      const nextRevision = current.revision + 1;
      const actionDueAtMs = current.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINEE
        ? applyDailyProgressTimeout(transaction, current, current.status, nextRevision, nowMs)
        : current.actionDueAtMs;
      const patch = { statistics, education, observationOnly: payload?.observationOnly === true, shiftSatisfaction, traineeReflection, actionDueAtMs, lastActionAtMs: nowMs, lastActionByName: actor.name, lastActionType: 'orientee_saved', revision: nextRevision, updatedAtMs: nowMs, updatedAt: admin.firestore.FieldValue.serverTimestamp() };
      if (!template) throw new HttpsError('failed-precondition', 'This Statistics and Evaluation entry is not supported.');
      transaction.set(ref, patch, { merge: true });
      transaction.set(dailyProgressTraineeRoot(trainee.directoryId), { latestRecordId: recordId, latestDateKey: current.dateKey, latestStatus: current.status, updatedAtMs: nowMs }, { merge: true });
      next = { ...current, ...patch };
    });
    const timeline = await loadDailyProgressTimeline(trainee.directoryId, recordId);
    const savedRecord = dailyProgressRecordDto(recordId, { ...(next || {}), timeline });
    let savedPresentationContext = null;
    if (dailyProgressLegacyRtaDraft(savedRecord)) {
      // Save has already committed. Resolving display context must never turn a
      // successful autosave into an error, or mutate the legacy record's route.
      try {
        const resolution = await resolveOwnDailyProgressContext(actor, savedRecord.dateKey, { allowExistingReturned: true });
        savedPresentationContext = resolution.context;
      } catch (error) {
        // The next Open/Submit independently refreshes and validates the duty.
        // Never expose an internal error to the Orientee or invent a match.
        console.warn('Daily Statistics legacy RTA save context unavailable', clean(error?.code, 60));
      }
    }
    return { ok: true, record: dailyProgressEditableRtaView(savedRecord, savedPresentationContext) };
  }

  async function handleDailyProgressSubmit(payload, actor) {
    const { trainee } = await resolveOwnTrainee(actor);
    const recordId = clean(payload?.recordId, 120);
    const ref = dailyProgressRecordRef(trainee.directoryId, recordId);
    const preflightSnap = await ref.get();
    if (!preflightSnap.exists) throw new HttpsError('not-found', 'Daily Statistics and Evaluation was not found.');
    const preflightRecord = dailyProgressRecordDto(preflightSnap.id, preflightSnap.data() || {});
    const submissionResolution = await resolveOwnDailyProgressContext(actor, preflightRecord.dateKey, { allowExistingReturned: preflightRecord.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINEE });
    let next = null;
    let trainerRecipient = '';
    let timeoutTask = null;
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'Daily Statistics and Evaluation was not found.');
      const rawBefore = snap.data() || {};
      const current = dailyProgressRecordDto(snap.id, rawBefore);
      if (![DAILY_PROGRESS_STATUS.DRAFT, DAILY_PROGRESS_STATUS.RETURNED_TRAINEE].includes(current.status)) throw new HttpsError('failed-precondition', 'This Statistics and Evaluation entry cannot be submitted from its current status.');
      const expectedRevision = Number(payload?.expectedRevision || 0);
      if (expectedRevision && expectedRevision !== current.revision) throw new HttpsError('aborted', 'This entry changed. Refresh before submitting again.');
      const submitContext = submissionResolution.context || {};
      const restoreLegacyRtaPreceptor = dailyProgressLegacyRtaDraft(current);
      const requiresTrainer = restoreLegacyRtaPreceptor ? submitContext.requiresTrainer === true : current.requiresTrainer;
      if (restoreLegacyRtaPreceptor && !requiresTrainer) throw new HttpsError('failed-precondition', 'The RTA preceptor could not be confirmed. Please refresh and try again.');
      const resolvedTrainerEmployeeId = requiresTrainer ? clean(submitContext.trainerEmployeeId, 120) : '';
      const resolvedTrainerName = requiresTrainer ? clean(submitContext.trainerName, 250) : '';
      const resolvedTrainerEmail = requiresTrainer ? cleanEmail(submitContext.trainerEmail) : '';
      const resolvedTrainerScheduleCode = requiresTrainer ? clean(submitContext.trainerScheduleCode, 80).toUpperCase() : '';
      if (requiresTrainer && (!resolvedTrainerEmployeeId || submitContext.trainerMatchStatus !== 'matched')) throw new HttpsError('failed-precondition', 'A current preceptor could not be assigned for this submission. Refresh the assignment or contact your Educator.');
      if (current.area === 'ambulatory' && requiresTrainer) {
        const expectedTrainerCode = clean(getDailyProgressAmbulatoryTrack(current.trackId)?.trainerScheduleCode, 80).toUpperCase();
        if (!expectedTrainerCode || resolvedTrainerScheduleCode !== expectedTrainerCode || submitContext.trainerMatchStatus !== 'matched') {
          throw new HttpsError('failed-precondition', 'A matching preceptor could not be confirmed for this assignment. Refresh or contact your Educator.');
        }
      }
      if (requiresTrainer) {
        if (!submissionResolution.effectiveRelationship || typeof assertEffectivePreceptorAuthority !== 'function') throw new HttpsError('failed-precondition', 'Refresh your current Preceptor assignment before submitting.');
        await assertEffectivePreceptorAuthority(transaction, submissionResolution.effectiveRelationship);
      }
      if (!Number.isFinite(current.shiftSatisfaction) || current.shiftSatisfaction < 1 || current.shiftSatisfaction > 5) throw new HttpsError('invalid-argument', 'Select Shift Satisfaction from 1 to 5 before submitting.');
      dailyProgressRequiredNote(current.traineeReflection, 'Orientee comment');
      const nowMs = Date.now();
      const status = requiresTrainer ? DAILY_PROGRESS_STATUS.PENDING_TRAINER : DAILY_PROGRESS_STATUS.PENDING_EDUCATOR;
      const nextRevision = current.revision + 1;
      const actionDueAtMs = applyDailyProgressTimeout(transaction,
        { ...current, requiresTrainer, trainerEmployeeId: resolvedTrainerEmployeeId }, status, nextRevision, nowMs);
      const firstSubmissionPatch = current.firstTraineeSubmittedAtMs > 0 ? {}
        : current.status === DAILY_PROGRESS_STATUS.DRAFT && current.traineeSubmittedAtMs === 0
          ? { firstTraineeSubmittedAtMs: nowMs } : {};
      // On legacy returned records, never invent a first submission from a later resubmission.
      const resubmissionPatch = current.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINEE
        ? { lastTraineeResubmittedAtMs: nowMs } : {};
      const patch = { status, requiresTrainer, actionDueAtMs, trainerEmployeeId: resolvedTrainerEmployeeId, trainerName: resolvedTrainerName, trainerEmail: resolvedTrainerEmail, trainerScheduleCode: resolvedTrainerScheduleCode, traineeSubmittedAtMs: nowMs, ...firstSubmissionPatch, ...resubmissionPatch, trainerReturnReason: '', educatorReturnReason: '', lastActionAtMs: nowMs, lastActionByName: actor.name, lastActionType: current.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINEE ? 'orientee_resubmitted' : 'orientee_submitted', revision: nextRevision, updatedAtMs: nowMs, updatedAt: admin.firestore.FieldValue.serverTimestamp() };
      next = { ...current, ...patch };
      const timelineWrite = appendDailyProgressTimeline(transaction, {
        directoryId: current.directoryId, recordId, rawBefore, current, next,
        action: current.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINEE ? 'orientee_resubmitted' : 'orientee_submitted',
        actionLabel: current.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINEE ? 'Orientee resubmitted' : 'Orientee submitted',
        actorRole: 'orientee', actorEmployeeId: actor.employeeId, actorName: actor.name, atMs: nowMs,
      });
      patch.lastWorkflowSnapshot = timelineWrite.lastWorkflowSnapshot;
      transaction.set(ref, patch, { merge: true });
      if (requiresTrainer) {
        transaction.set(dailyProgressTrainerQueue(resolvedTrainerEmployeeId).doc(recordId), {
          ...dailyProgressQueueProjection(next, status, nowMs, trainee.finishDate),
          createdAtMs: current.traineeSubmittedAtMs || nowMs, viewedAtMs: 0,
        }, { merge: true });
        trainerRecipient = resolvedTrainerEmployeeId;
      } else {
        transaction.set(dailyProgressEducatorQueue().doc(recordId), dailyProgressQueueProjection(next, status, nowMs), { merge: false });
      }
      transaction.set(dailyProgressTraineeRoot(current.directoryId), { latestRecordId: recordId, latestDateKey: current.dateKey, latestStatus: status, updatedAtMs: nowMs }, { merge: true });
      applyDailyProgressSummaryTransition(transaction, current.status, status, false);
      if (actionDueAtMs > 0) timeoutTask = { recordId, directoryId: current.directoryId, dueAtMs: actionDueAtMs, expectedStatus: status, expectedRevision: nextRevision };
    });
    await scheduleDailyProgressTimeoutAfterCommit(timeoutTask);
    if (next?.requiresTrainer) {
      await notifyDailyProgress({ eventKey: `daily-progress:${recordId}:trainer:${next.revision}`, recipientEmployeeId: trainerRecipient, title: 'Statistics and evaluation ready', body: `${trainee.displayName || 'An orientee'} submitted Daily Statistics and Evaluation for your review.`, recordId, directoryId: trainee.directoryId, status: DAILY_PROGRESS_STATUS.PENDING_TRAINER, audience: 'trainer', dateKey: next?.dateKey });
    }
    const timeline = await loadDailyProgressTimeline(trainee.directoryId, recordId);
    return { ok: true, record: dailyProgressRecordDto(recordId, { ...(next || {}), timeline }) };
  }

  async function handleDailyProgressTrainerDetails(recordId, actor) {
    const queueRef = dailyProgressTrainerQueue(actor.employeeId).doc(recordId);
    const queueSnap = await queueRef.get();
    if (!queueSnap.exists) throw new HttpsError('not-found', 'This review is no longer pending with you.');
    const queue = queueSnap.data() || {};
    if (normalizeEmployeeId(queue.trainerEmployeeId, canonicalEmployeeId) !== actor.employeeId) throw new HttpsError('permission-denied', 'This review is assigned to another preceptor.');
    const { record } = await readDailyProgressRecord(clean(queue.directoryId, 300), recordId);
    if (!record.requiresTrainer) throw new HttpsError('failed-precondition', 'This submission does not require preceptor review.');
    if (normalizeEmployeeId(record.trainerEmployeeId, canonicalEmployeeId) !== actor.employeeId) throw new HttpsError('permission-denied', 'This review is assigned to another preceptor.');
    return { queueRef, queueSnap, record };
  }

  async function handleDailyProgressTrainerDecision(payload, actor) {
    const recordId = clean(payload?.recordId, 120);
    const decision = clean(payload?.decision, 20).toLowerCase();
    if (!recordId || !['approve', 'return'].includes(decision)) throw new HttpsError('invalid-argument', 'Choose Approve or Return.');
    const queueRef = dailyProgressTrainerQueue(actor.employeeId).doc(recordId);
    let next = null;
    let traineeRecipient = '';
    let timeoutTask = null;
    await db.runTransaction(async (transaction) => {
      const queueSnap = await transaction.get(queueRef);
      if (!queueSnap.exists) throw new HttpsError('not-found', 'This review is no longer pending with you.');
      const queue = queueSnap.data() || {};
      const directoryId = clean(queue.directoryId, 300);
      const ref = dailyProgressRecordRef(directoryId, recordId);
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'Daily Statistics and Evaluation was not found.');
      const rawBefore = snap.data() || {};
      const current = dailyProgressRecordDto(snap.id, rawBefore);
      if (!current.requiresTrainer) throw new HttpsError('failed-precondition', 'This submission does not require preceptor review.');
      if (![DAILY_PROGRESS_STATUS.PENDING_TRAINER, DAILY_PROGRESS_STATUS.RETURNED_TRAINER].includes(current.status)) throw new HttpsError('failed-precondition', 'This review is no longer awaiting preceptor action.');
      if (normalizeEmployeeId(current.trainerEmployeeId, canonicalEmployeeId) !== actor.employeeId) throw new HttpsError('permission-denied', 'This review is assigned to another preceptor.');
      if (current.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINER && decision === 'return') throw new HttpsError('failed-precondition', 'This review was returned by the Educator and must be resubmitted to the Educator.');
      const expectedRevision = Number(payload?.expectedRevision || 0);
      if (expectedRevision && expectedRevision !== current.revision) throw new HttpsError('aborted', 'This review changed. Refresh before submitting again.');

      const nowMs = Date.now();
      const ratings = sanitizeDailyRatings(payload?.ratings);
      const verifiedStatistics = sanitizeDailyNumericMap(payload?.verifiedStatistics, dailyProgressTemplateItemIds(current.area, current.trackId), current.area, current.trackId);
      const criterionComments = sanitizeDailyCriterionComments(payload?.criterionComments, ratings, { requireLowRatings: decision === 'approve' });
      const preceptorComment = decision === 'approve'
        ? dailyProgressRequiredNote(payload?.preceptorComment, 'Preceptor comment')
        : current.preceptorComment;
      const assignment = dailyProgressOptionalNote(payload?.assignment, 'Assignment');

      if (decision === 'return') {
        const reason = dailyProgressRequiredNote(payload?.reason, 'Return reason');
        const status = DAILY_PROGRESS_STATUS.RETURNED_TRAINEE;
        const nextRevision = current.revision + 1;
        const actionDueAtMs = applyDailyProgressTimeout(transaction, current, status, nextRevision, nowMs);
        const patch = {
          status, trainerVerifiedStatistics: verifiedStatistics, trainerRatings: ratings, trainerCriterionComments: criterionComments,
          preceptorComment, assignment, trainerReturnReason: reason, trainerReturnedAtMs: nowMs, actionDueAtMs,
          lastActionAtMs: nowMs, lastActionByName: actor.name, lastActionType: 'preceptor_returned',
          revision: nextRevision, updatedAtMs: nowMs, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };
        next = { ...current, ...patch };
        const timelineWrite = appendDailyProgressTimeline(transaction, {
          directoryId, recordId, rawBefore, current, next, action: 'preceptor_returned', actionLabel: 'Preceptor returned to Orientee',
          actorRole: 'preceptor', actorEmployeeId: actor.employeeId, actorName: actor.name, returnReason: reason, atMs: nowMs,
        });
        patch.lastWorkflowSnapshot = timelineWrite.lastWorkflowSnapshot;
        transaction.set(ref, patch, { merge: true });
        transaction.delete(queueRef);
        transaction.set(dailyProgressTraineeRoot(directoryId), { latestRecordId: recordId, latestDateKey: current.dateKey, latestStatus: status, updatedAtMs: nowMs }, { merge: true });
        applyDailyProgressSummaryTransition(transaction, current.status, status, false);
        timeoutTask = { recordId, directoryId, dueAtMs: actionDueAtMs, expectedStatus: status, expectedRevision: nextRevision };
      } else {
        if (DAILY_PROGRESS_EVALUATION_DOMAINS.some((domain) => !ratings[domain.id])) throw new HttpsError('invalid-argument', 'Complete all four Daily Evaluation ratings before approving.');
        const status = DAILY_PROGRESS_STATUS.PENDING_EDUCATOR;
        const nextRevision = current.revision + 1;
        const actionDueAtMs = applyDailyProgressTimeout(transaction, current, status, nextRevision, nowMs);
        const patch = {
          status, trainerVerifiedStatistics: verifiedStatistics, trainerRatings: ratings, trainerCriterionComments: criterionComments,
          preceptorComment, assignment, trainerApprovedAtMs: nowMs, educatorReturnReason: '', actionDueAtMs,
          lastActionAtMs: nowMs, lastActionByName: actor.name, lastActionType: current.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINER ? 'preceptor_resubmitted' : 'preceptor_approved',
          revision: nextRevision, updatedAtMs: nowMs, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };
        next = { ...current, ...patch };
        const timelineWrite = appendDailyProgressTimeline(transaction, {
          directoryId, recordId, rawBefore, current, next,
          action: current.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINER ? 'preceptor_resubmitted' : 'preceptor_approved',
          actionLabel: current.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINER ? 'Preceptor resubmitted to Educator' : 'Preceptor approved',
          actorRole: 'preceptor', actorEmployeeId: actor.employeeId, actorName: actor.name, atMs: nowMs,
        });
        patch.lastWorkflowSnapshot = timelineWrite.lastWorkflowSnapshot;
        transaction.set(ref, patch, { merge: true });
        transaction.delete(queueRef);
        transaction.set(dailyProgressEducatorQueue().doc(recordId), dailyProgressQueueProjection(next, status, nowMs), { merge: false });
        transaction.set(dailyProgressTraineeRoot(directoryId), { latestRecordId: recordId, latestDateKey: current.dateKey, latestStatus: status, updatedAtMs: nowMs }, { merge: true });
        applyDailyProgressSummaryTransition(transaction, current.status, status, false);
      }
      traineeRecipient = current.orienteeId;
    });
    await scheduleDailyProgressTimeoutAfterCommit(timeoutTask);
    if (decision === 'return') await notifyDailyProgress({ eventKey: `daily-progress:${recordId}:trainer-return:${next?.revision}`, recipientEmployeeId: traineeRecipient, title: 'Statistics and evaluation returned', body: 'Your preceptor returned today\'s Daily Statistics and Evaluation for an update.', recordId, directoryId: next?.directoryId, status: DAILY_PROGRESS_STATUS.RETURNED_TRAINEE, audience: 'trainee', dateKey: next?.dateKey });
    else await notifyDailyProgress({ eventKey: `daily-progress:${recordId}:trainer-approved:${next?.revision}`, recipientEmployeeId: traineeRecipient, title: 'Preceptor review completed', body: 'Your Daily Statistics and Evaluation is now awaiting final Educator approval.', recordId, directoryId: next?.directoryId, status: DAILY_PROGRESS_STATUS.PENDING_EDUCATOR, audience: 'trainee', dateKey: next?.dateKey });
    const timeline = await loadDailyProgressTimeline(next?.directoryId, recordId);
    return { ok: true, record: dailyProgressRecordDto(recordId, { ...(next || {}), timeline }) };
  }

  async function getOrienteeForDailyProgress(directoryId) {
    const id = clean(directoryId, 300);
    if (!id) throw new HttpsError('invalid-argument', 'Orientee directory ID is required.');
    const document = await db.collection('orienteeDirectory').doc(id).get();
    if (!document.exists) throw new HttpsError('not-found', 'Orientee was not found in the Orientee Directory.');
    return toOrienteeDto(document);
  }

  async function handleDailyProgressSearch(payload) {
    const searchText = clean(payload?.query, 150);
    const token = searchText.toLowerCase().replace(/\s+/g, ' ').trim().split(' ')[0];
    if (token.length < 2) return { items: [] };
    const rows = new Map();
    const exact = await db.collection('orienteeDirectory').doc(searchText).get();
    if (exact.exists) { const value = toOrienteeDto(exact); rows.set(value.directoryId, value); }
    if (!rows.size) {
      const snapshot = await db.collection('orienteeDirectory').where('searchTokens', 'array-contains', token).limit(SEARCH_LIMIT).get();
      snapshot.docs.forEach((document) => { const value = toOrienteeDto(document); rows.set(value.directoryId, value); });
    }
    if (!rows.size) {
      const normalized = normalizeEmployeeId(searchText, canonicalEmployeeId);
      if (normalized) {
        const direct = await db.collection('orienteeDirectory').where('orienteeId', '==', normalized).limit(SEARCH_LIMIT).get();
        direct.docs.forEach((document) => { const value = toOrienteeDto(document); rows.set(value.directoryId, value); });
      }
    }
    return { items: Array.from(rows.values()).slice(0, SEARCH_LIMIT) };
  }

  function dailyProgressAverageScore(record) {
    const ratings = record?.requiresTrainer === false ? (record?.educatorRatings || {}) : (record?.trainerRatings || {});
    const points = DAILY_PROGRESS_EVALUATION_DOMAINS.map((domain) => dailyProgressRatingPoint(ratings[domain.id])).filter((value) => value > 0);
    return points.length ? Math.round((points.reduce((sum, value) => sum + value, 0) / points.length) * 100) / 100 : 0;
  }

  async function handleDailyProgressProfile(payload) {
    const trainee = await getOrienteeForDailyProgress(payload?.directoryId);
    const snap = await dailyProgressItems(trainee.directoryId).limit(DAILY_PROGRESS_RECORD_LIMIT).get();
    const records = snap.docs.map((document) => dailyProgressRecordDto(document.id, document.data() || {})).sort((a, b) => clean(b.dateKey, 20).localeCompare(clean(a.dateKey, 20)) || b.updatedAtMs - a.updatedAtMs);
    const finalized = records.filter((record) => record.status === DAILY_PROGRESS_STATUS.FINALIZED);
    const statusCounts = {};
    records.forEach((record) => { statusCounts[record.status] = Number(statusCounts[record.status] || 0) + 1; });
    const exposure = new Map();
    for (const record of finalized) {
      const template = getDailyClinicalTemplate(record.area, record.trackId); if (!template) continue;
      const values = effectiveDailyProgressStatistics(record);
      for (const section of template.sections) for (const field of section.items) {
        const key = `${record.area}:${record.trackId || 'core'}:${field.id}`; const current = exposure.get(key) || { id: key, label: field.label, count: 0, recordIds: [] };
        const value = Number(values?.[field.id] || 0); current.count += Number.isFinite(value) ? value : 0; if (value > 0) current.recordIds.push(record.id); exposure.set(key, current);
      }
    }
    const exposureValues = Array.from(exposure.values()).map((entry) => ({ ...entry, count: Math.round(entry.count * 100) / 100, recordIds: Array.from(new Set(entry.recordIds)) }));
    const coaching = [];
    for (const domain of DAILY_PROGRESS_EVALUATION_DOMAINS) {
      const evidence = finalized.filter((record) => {
        const rating = record.educatorRatings?.[domain.id] || record.trainerRatings?.[domain.id]; return rating === 'below_average' || rating === 'unacceptable';
      }).map((record) => record.id);
      if (evidence.length >= 2) coaching.push({ id: domain.id, label: domain.label, count: evidence.length, recordIds: evidence });
    }
    return {
      trainee: { directoryId: trainee.directoryId, orienteeId: trainee.orienteeId, displayName: trainee.displayName, level: trainee.level, startDate: trainee.startDate, finishDate: trainee.finishDate, assignedEducatorEmployeeId: trainee.assignedEducatorEmployeeId || '', assignedEducatorName: trainee.assignedEducatorName || '' },
      completion: { totalRecords: records.length, finalized: finalized.length, inProgress: Math.max(0, records.length - finalized.length), completionRate: records.length ? Math.round((finalized.length / records.length) * 1000) / 10 : 0 },
      statusCounts,
      trends: finalized.slice().reverse().map((record) => ({ recordId: record.id, dateKey: record.dateKey, averageScore: dailyProgressAverageScore(record) })),
      exposureTotals: exposureValues.filter((entry) => entry.count > 0).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
      exposureGaps: exposureValues.filter((entry) => entry.count === 0).sort((a, b) => a.label.localeCompare(b.label)),
      repeatedCoachingAreas: coaching.sort((a, b) => b.count - a.count),
      history: records.map((record) => ({ id: record.id, dateKey: record.dateKey, area: record.area, areaLabel: dailyProgressDisplayLabel(record.area, record.trackId), trackId: record.trackId, trackLabel: record.trackLabel, requiresTrainer: record.requiresTrainer, status: record.status, trainerName: record.trainerName, assignedEducatorName: record.assignedEducatorName || '', updatedAtMs: record.updatedAtMs, finalizedAtMs: record.finalizedAtMs, averageScore: dailyProgressAverageScore(record) })),
    };
  }

  // Reports are on-demand, bounded and server-only. Existing historical records are
  // read from their authoritative collections; no fabricated ratings or backfill.
  // A manual assessment is a separately authored review of a real, closed Daily
  // evaluation. It never creates a second evaluation or overwrites automatic evidence.
  async function handleManualPreceptorMonitoring(payload, actor) {
    if (actor.viewAsPreview || !actor.employeeId || !actor.uid) throw new HttpsError('permission-denied', 'Education access is required.');
    const directoryId = clean(payload?.directoryId, 300);
    const recordId = clean(payload?.recordId, 120);
    const month = clean(payload?.month, 7);
    const note = String(payload?.manualNote ?? '').trim();
    if (!directoryId || !/^dcp_[a-f0-9]{40}$/.test(recordId) || !/^\d{4}-\d{2}$/.test(month) || !isValidIsoDate(`${month}-01`) || !note || note.length > 500) {
      throw new HttpsError('invalid-argument', 'Select a completed evaluation and add a monitoring note.');
    }
    const ratings = validateEducationQualityReview(payload?.preceptorQuality, HttpsError, false);
    const ref = dailyProgressRecordRef(directoryId, recordId);
    const reviewRef = educationQualityReviewRef(directoryId, recordId);
    const deletedRef = dailyProgressDeletedItems(directoryId).doc(recordId);
    return db.runTransaction(async transaction => {
      const [snapshot, existing, deleted] = await Promise.all([transaction.get(ref), transaction.get(reviewRef), transaction.get(deletedRef)]);
      const raw = snapshot.exists ? snapshot.data() || {} : {};
      const current = dailyProgressRecordDto(recordId, raw);
      if (!snapshot.exists || deleted.exists || raw.requiresTrainer !== true || current.status !== DAILY_PROGRESS_STATUS.FINALIZED ||
          current.directoryId !== directoryId || recordId !== dailyClinicalProgressRecordId(directoryId, current.dateKey) ||
          !isValidIsoDate(current.dateKey) || current.dateKey.slice(0, 7) !== month || current.dateKey > actor.todayDateKey ||
          !current.trainerEmployeeId || !current.orienteeId || current.finalizedAtMs <= 0 || !Number.isSafeInteger(current.revision) || current.revision < 1) {
        throw new HttpsError('failed-precondition', 'Select a verified, completed Preceptor evaluation in this month.');
      }
      if (existing.exists) {
        const prior = existing.data() || {};
        const same = prior.source === 'manual' && prior.educatorEmployeeId === actor.employeeId &&
          prior.directoryId === directoryId && prior.recordId === recordId && prior.finalizedRevision === current.revision &&
          prior.manualNote === note && prior.feedback === ratings.feedback &&
          EDUCATION_QUALITY_FIELDS.every(field => prior.ratings?.[field] === ratings.ratings[field]);
        if (same) return { ok: true, idempotent: true };
        throw new HttpsError('already-exists', 'This evaluation already has a monitoring review. No additional points were added.');
      }
      const atMs = Date.now();
      // Late classifications belong to the original final approval. Never infer
      // a missed category when a historical approval did not record one.
      transaction.create(reviewRef, {
        ...ratings, source: 'manual', manualNote: note,
        directoryId, recordId, dateKey: current.dateKey, orienteeId: current.orienteeId, orienteeName: current.traineeName,
        preceptorEmployeeId: current.trainerEmployeeId, preceptorName: current.trainerName,
        educatorEmployeeId: actor.employeeId, educatorName: actor.name, educatorAuthUid: actor.uid,
        finalizedRevision: current.revision, finalizedAtMs: current.finalizedAtMs, createdAtMs: atMs,
        preceptorAutoProcessedAtMs: Math.max(0, Number(raw.preceptorAutoProcessedAtMs || 0)), latePreceptorProcessing: null,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { ok: true, idempotent: false };
    });
  }

  // Standalone monitoring is limited to a real verified Orientee and clinical
  // date. The existing Daily Statistics review path is authoritative whenever
  // it exists. Manual observations use a separate deterministic record ID so
  // older clients can still finalize the original Daily record without conflict.
  const standaloneMonitoringRef = (directoryId, recordId) => educationQualityReviews().doc(`m_${educationQualityReviewRef(directoryId, recordId).id.slice(2)}`);

  async function standaloneMonitoringContext(payload, actor) {
    if (actor.viewAsPreview || !actor.uid || !actor.employeeId) throw new HttpsError('permission-denied', 'Education access is required.');
    const month = String(payload?.month || '').trim();
    const dateKey = String(payload?.dateKey || '').trim();
    const directoryId = String(payload?.directoryId || '').trim();
    if (!directoryId || directoryId.length > 300 || directoryId.includes('/') || !/^\d{4}-\d{2}$/.test(month) || !isValidIsoDate(dateKey) || dateKey.slice(0, 7) !== month || dateKey > actor.todayDateKey) throw new HttpsError('invalid-argument', 'Select a valid clinical date in this month.');
    const trainee = await getOrienteeForDailyProgress(directoryId);
    if (!isValidIsoDate(trainee.startDate) || !isValidIsoDate(trainee.finishDate) || dateKey < trainee.startDate || dateKey > trainee.finishDate) throw new HttpsError('failed-precondition', 'Select a date within the verified training period.');
    const authority = await readEffectivePreceptorAuthority(dateKey);
    const relationship = uniqueEffectiveRelationship(authority, trainee.orienteeId);
    const preceptorEmployeeId = normalizeEmployeeId(relationship?.trainerEmployeeId, canonicalEmployeeId);
    const preceptorName = clean(relationship?.trainer?.employeeName || relationship?.trainer?.fullName || relationship?.trainer?.displayName || relationship?.trainer?.name, 250);
    if (!relationship || relationship.context?.date !== dateKey || !relationship.trainer || !preceptorEmployeeId || preceptorEmployeeId === normalizeEmployeeId(trainee.orienteeId, canonicalEmployeeId) || !preceptorName || !/^[a-f0-9]{64}$/.test(relationship.sessionId || '') || relationship.attendanceExpected === false || relationship.selfAttendanceAllowed || relationship.status === 'TRAINER_REASSIGNMENT_REQUIRED' || !/^[a-f0-9]{64}$/.test(relationship.eventCoverageFingerprint || '') || !Number.isSafeInteger(relationship.authorityRevision) || relationship.authorityRevision < 0 || typeof assertEffectivePreceptorAuthority !== 'function') {
      throw new HttpsError('failed-precondition', 'A Preceptor could not be verified for this clinical date.');
    }
    const recordId = dailyClinicalProgressRecordId(directoryId, dateKey);
    const proof = crypto.createHash('sha256').update(JSON.stringify([directoryId,dateKey,relationship.sessionId,preceptorEmployeeId,relationship.authorityRevision,relationship.eventCoverageFingerprint])).digest('hex');
    return { trainee, directoryId, dateKey, recordId, relationship, preceptorEmployeeId, preceptorName, proof };
  }

  async function standaloneMonitoringAvailability(context, transaction = null) {
    const read = ref => transaction ? transaction.get(ref) : ref.get();
    const [daily, quality, deleted, manual] = await Promise.all([
      read(dailyProgressRecordRef(context.directoryId, context.recordId)),
      read(educationQualityReviewRef(context.directoryId, context.recordId)),
      read(dailyProgressDeletedItems(context.directoryId).doc(context.recordId)),
      read(standaloneMonitoringRef(context.directoryId, context.recordId)),
    ]);
    if (daily.exists || quality.exists || deleted.exists) throw new HttpsError('failed-precondition', 'A Daily evaluation already exists for this date. Use its existing review instead.');
    return manual;
  }

  async function handleStandaloneMonitoringPreview(payload, actor) {
    const context = await standaloneMonitoringContext(payload, actor);
    const existing = await standaloneMonitoringAvailability(context);
    if (existing.exists) throw new HttpsError('already-exists', 'This date has already been monitored.');
    return { dateKey: context.dateKey, preceptorEmployeeId: context.preceptorEmployeeId, preceptorName: context.preceptorName, proof: context.proof };
  }

  async function handleStandaloneMonitoringSave(payload, actor) {
    const context = await standaloneMonitoringContext(payload, actor);
    if (payload?.proof !== context.proof) throw new HttpsError('aborted', 'The Preceptor changed. Verify the clinical date again.');
    const kind = payload?.monitoringKind;
    const note = String(payload?.manualNote ?? '').trim();
    if (!['evaluation','missed','technical_missed'].includes(kind) || !note || note.length > 500) throw new HttpsError('invalid-argument', 'Choose a monitoring type and add a note.');
    if (kind === 'evaluation' && payload?.confirmedOutsideDutySync !== true) throw new HttpsError('invalid-argument', 'Confirm that this evaluation was completed outside DutySync.');
    if (kind !== 'evaluation' && payload?.preceptorQuality != null) throw new HttpsError('invalid-argument', 'Follow-up observations do not award points.');
    const ratings = kind === 'evaluation' ? validateEducationQualityReview(payload?.preceptorQuality, HttpsError, false) : { ratings: {}, feedback: '', schemaVersion: 2 };
    const row = { ...ratings, source: 'standalone_manual', manualSchemaVersion: 1, monitoringKind: kind, manualNote: note,
      dateKey: context.dateKey, directoryId: context.directoryId, recordId: context.recordId,
      orienteeId: context.trainee.orienteeId, orienteeName: context.trainee.displayName,
      preceptorEmployeeId: context.preceptorEmployeeId, preceptorName: context.preceptorName,
      educatorEmployeeId: actor.employeeId, educatorName: actor.name, educatorAuthUid: actor.uid,
      authorityProof: context.proof };
    return db.runTransaction(async transaction => {
      const existing = await standaloneMonitoringAvailability(context, transaction);
      if (existing.exists) {
        const prior = existing.data() || {};
        if (Object.keys(row).every(key => JSON.stringify(row[key]) === JSON.stringify(prior[key]))) return { ok: true, idempotent: true };
        throw new HttpsError('already-exists', 'This date has already been monitored. No duplicate points were added.');
      }
      await assertEffectivePreceptorAuthority(transaction, context.relationship);
      // No Daily evaluation, assignment, Event, or roster mutation here.
      transaction.create(standaloneMonitoringRef(context.directoryId, context.recordId), { ...row, createdAtMs: Date.now(), createdAt: admin.firestore.FieldValue.serverTimestamp() });
      return { ok: true, idempotent: false };
    });
  }

  async function handleMonthlyPreceptorMonitoring(payload, actor, ownOnly = false) {
    if (actor.viewAsPreview || !actor.employeeId) throw new HttpsError('permission-denied', 'Monitoring is not available in preview.');
    if (ownOnly && (actor.role === 'orientee' || normalizeRole(actor.data?.effectivePersonType) === 'orientee')) throw new HttpsError('permission-denied', 'This report is available to Preceptors only.');
    const month = clean(payload?.month || actor.todayDateKey.slice(0, 7), 7);
    const start = `${month}-01`;
    if (!/^\d{4}-\d{2}$/.test(month) || !isValidIsoDate(start) || start > actor.todayDateKey) throw new HttpsError('invalid-argument', 'Select a valid month.');
    const end = new Date(`${start}T00:00:00Z`); end.setUTCMonth(end.getUTCMonth() + 1);
    // Server-owned quality records are created atomically at finalization and removed on deletion.
    let query = educationQualityReviews().where('dateKey', '>=', start).where('dateKey', '<', end.toISOString().slice(0, 10));
    if (ownOnly) query = query.where('preceptorEmployeeId', '==', actor.employeeId);
    return db.runTransaction(async transaction => {
      const snap = await transaction.get(query.limit(EDUCATION_REPORT_TOTAL_LIMIT + 1));
      if (snap.size > EDUCATION_REPORT_TOTAL_LIMIT) throw new HttpsError('resource-exhausted', 'This report contains too many records. Contact Education.');
      const rows = snap.docs.map(doc => ({ ...(doc.data() || {}), id: doc.id })).filter(row => {
        if (!row.directoryId || !row.recordId || (ownOnly && row.preceptorEmployeeId !== actor.employeeId)) return false;
        if (row.source === 'standalone_manual') return row.manualSchemaVersion === 1 && row.id === standaloneMonitoringRef(row.directoryId, row.recordId).id &&
          isValidIsoDate(row.dateKey) && row.recordId === dailyClinicalProgressRecordId(row.directoryId, row.dateKey) && ['evaluation','missed','technical_missed'].includes(row.monitoringKind);
        return row.id === educationQualityReviewRef(row.directoryId, row.recordId).id && Number(row.finalizedRevision) > 0;
      });
      // Check canonical evidence even for a personal report: a later Daily
      // evaluation may be assigned to a different Preceptor. Only the manual
      // author's own observation is returned, never that other person's data.
      const manual = rows.filter(row => row.source === 'standalone_manual');
      for (let offset = 0; offset < manual.length; offset += 80) {
        const group = manual.slice(offset, offset + 80);
        const refs = group.flatMap(row => [dailyProgressRecordRef(row.directoryId,row.recordId),educationQualityReviewRef(row.directoryId,row.recordId),dailyProgressDeletedItems(row.directoryId).doc(row.recordId)]);
        const snapshots = await transaction.getAll(...refs);
        for (let i = 0; i < group.length; i++) group[i].superseded = snapshots.slice(i*3,i*3+3).some(doc => doc.exists);
      }
      return { month, rows: aggregateMonthlyPreceptorMonitoring(rows) };
    }, { readOnly: true });
  }

  async function handleEducationQualityReport(payload, actor) {
    if (actor.viewAsPreview) throw new HttpsError('permission-denied', 'Quality reports are not available in preview.');
    const startDate = clean(payload?.startDate, 20);
    const endDate = clean(payload?.endDate, 20);
    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate > endDate ||
        isoDateDiffDays(startDate, endDate) >= EDUCATION_REPORT_MAX_DAYS || endDate > actor.todayDateKey) {
      throw new HttpsError('invalid-argument', 'Select a valid reporting period of 366 days or fewer, ending no later than today.');
    }
    const directorySnap = await db.collection('orienteeDirectory').limit(EDUCATION_REPORT_ACTIVE_LIMIT + 1).get();
    if (directorySnap.size > EDUCATION_REPORT_ACTIVE_LIMIT) throw new HttpsError('resource-exhausted', 'The orientee directory exceeds the supported report size.');
    const active = directorySnap.docs.map((document) => toOrienteeDto(document)).filter((trainee) =>
      trainee.orienteeActive && (!trainee.startDate || trainee.startDate <= actor.todayDateKey) &&
      (!trainee.finishDate || trainee.finishDate >= actor.todayDateKey));
    const evidence = [];
    // Bounded concurrency avoids simultaneous reads of every trainee's subcollections.
    for (let offset = 0; offset < active.length; offset += 8) {
      const batch = active.slice(offset, offset + 8);
      const reports = await Promise.all(batch.map(async (trainee) => {
        const [dailySnap, spotSnap] = await Promise.all([
          dailyProgressItems(trainee.directoryId).where('dateKey', '>=', startDate).where('dateKey', '<=', endDate).limit(EDUCATION_REPORT_PER_SOURCE_LIMIT + 1).get(),
          traineeRef(trainee.directoryId).collection('spotChecks').where('dateKey', '>=', startDate).where('dateKey', '<=', endDate).limit(EDUCATION_REPORT_PER_SOURCE_LIMIT + 1).get(),
        ]);
        if (dailySnap.size > EDUCATION_REPORT_PER_SOURCE_LIMIT || spotSnap.size > EDUCATION_REPORT_PER_SOURCE_LIMIT) {
          throw new HttpsError('resource-exhausted', 'This date range contains too many records for one orientee. Choose a shorter period.');
        }
        const rows = [];
        for (const document of dailySnap.docs) {
          const raw = document.data() || {};
          if (clean(raw.directoryId, 300) !== trainee.directoryId) continue;
          rows.push({
            type: 'daily_statistics', directoryId: trainee.directoryId, recordId: document.id,
            orienteeName: trainee.displayName, orienteeId: trainee.orienteeId,
            preceptorEmployeeId: raw.requiresTrainer === false ? '' : clean(raw.trainerEmployeeId, 120),
            preceptorName: raw.requiresTrainer === false ? '' : clean(raw.trainerName, 250),
            educatorEmployeeId: clean(raw.finalizedByEmployeeId, 120),
            educatorName: clean(raw.finalizedByName, 250),
            dateKey: clean(raw.dateKey, 20), status: clean(raw.status, 40),
            preceptorAutoProcessed: Number(raw.preceptorAutoProcessedAtMs || 0) > 0 || wasPreceptorAutoForwarded(raw),
            quality: null, reviewKey: educationQualityReviewRef(trainee.directoryId, document.id).id,
          });
        }
        for (const document of spotSnap.docs) {
          const raw = document.data() || {};
          if (clean(raw.directoryId, 300) && clean(raw.directoryId, 300) !== trainee.directoryId) continue;
          rows.push({
            type: 'spot_check', directoryId: trainee.directoryId, recordId: document.id,
            orienteeName: trainee.displayName, orienteeId: trainee.orienteeId,
            preceptorEmployeeId: clean(raw.preceptorEmployeeId, 120), preceptorName: clean(raw.preceptorName, 250),
            educatorEmployeeId: clean(raw.educatorEmployeeId, 120), educatorName: clean(raw.educatorName, 250),
            dateKey: clean(raw.dateKey, 20), status: normalizeSpotStatus(raw), quality: null,
          });
        }
        return rows;
      }));
      for (const rows of reports) evidence.push(...rows);
      if (evidence.length > EDUCATION_REPORT_TOTAL_LIMIT) throw new HttpsError('resource-exhausted', 'The report exceeds the record limit. Choose a shorter period.');
    }
    const qualitySnap = await educationQualityReviews()
      .where('dateKey', '>=', startDate).where('dateKey', '<=', endDate)
      .limit(EDUCATION_REPORT_TOTAL_LIMIT + 1).get();
    if (qualitySnap.size > EDUCATION_REPORT_TOTAL_LIMIT) throw new HttpsError('resource-exhausted', 'The report exceeds the quality review limit.');
    const qualityById = new Map(qualitySnap.docs.map((document) => [document.id, document.data() || {}]));
    const publicEvidence = evidence.map((item) => {
      if (item.type !== 'daily_statistics' || item.status !== DAILY_PROGRESS_STATUS.FINALIZED) return item;
      const review = qualityById.get(item.reviewKey);
      if (!review || review.source === 'manual' || clean(review.directoryId, 300) !== item.directoryId || clean(review.recordId, 120) !== item.recordId ||
          clean(review.preceptorEmployeeId, 120) !== item.preceptorEmployeeId ||
          clean(review.educatorEmployeeId, 120) !== item.educatorEmployeeId) return { ...item, reviewKey: undefined };
      return { ...item, quality: review.ratings || null,
        qualitySchemaVersion: Number(review.schemaVersion || 1),
        latePreceptorProcessing: item.preceptorAutoProcessed &&
          ['justified','unjustified'].includes(review.latePreceptorProcessing?.decision)
          ? { decision: review.latePreceptorProcessing.decision,
              comment: clean(review.latePreceptorProcessing.comment, 500),
              classification: ['technical_missed','missed'].includes(review.latePreceptorProcessing.classification) ? review.latePreceptorProcessing.classification : null } : null,
        feedback: clean(review.feedback, 500), reviewKey: undefined };
    }).map((source) => { const item = { ...source }; delete item.reviewKey; return item; })
      .sort((a,b) => b.dateKey.localeCompare(a.dateKey) || a.recordId.localeCompare(b.recordId));
    const rows = aggregateEducationQualityEvidence(publicEvidence, active);
    return {
      period: { startDate, endDate }, activeOrienteeCount: active.length,
      summary: {
        spotChecks: publicEvidence.filter((item) => item.type === 'spot_check').length,
        dailyStatistics: publicEvidence.filter((item) => item.type === 'daily_statistics').length,
        qualityReviews: publicEvidence.filter((item) => item.type === 'daily_statistics' && item.quality).length,
      },
      rows, evidence: publicEvidence,
    };
  }

  async function handleDailyProgressDashboard(actor) {
    const [rootSnap, queueSnap, trainerQueueRefs] = await Promise.all([
      dailyProgressRoot().get(),
      dailyProgressEducatorQueue().limit(DAILY_PROGRESS_QUEUE_LIMIT).get(),
      dailyProgressRoot().collection('trainerQueues').listDocuments(),
    ]);
    const trainerQueueSnapshots = await Promise.all(trainerQueueRefs.slice(0, DAILY_PROGRESS_QUEUE_LIMIT).map((ref) => ref.collection('items').limit(DAILY_PROGRESS_QUEUE_LIMIT).get()));
    const withPreceptor = trainerQueueSnapshots
      .flatMap((snapshot) => snapshot.docs)
      .map(dailyProgressQueueDto)
      .filter((item) => [DAILY_PROGRESS_STATUS.PENDING_TRAINER, DAILY_PROGRESS_STATUS.RETURNED_TRAINER].includes(item.status))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .slice(0, DAILY_PROGRESS_QUEUE_LIMIT);
    const raw = rootSnap.data() || {};
    return {
      summary: { draft: Math.max(0, Number(raw.draftCount || 0)), returnedToTrainee: Math.max(0, Number(raw.returnedToTraineeCount || 0)), pendingTrainer: Math.max(0, Number(raw.pendingTrainerCount || 0)), returnedToTrainer: Math.max(0, Number(raw.returnedToTrainerCount || 0)), pendingEducator: Math.max(0, Number(raw.pendingEducatorCount || 0)), finalized: Math.max(0, Number(raw.finalizedCount || 0)) },
      viewerEmployeeId: actor.employeeId,
      withPreceptor,
      pendingEducator: queueSnap.docs.map(dailyProgressQueueDto).sort((a, b) => b.updatedAtMs - a.updatedAtMs),
    };
  }

  function canDeleteDailyProgress(actor) {
    return !!actor && !actor.viewAsPreview && (actor.role === 'owner' || actor.employeeId === PRIVILEGED_EMPLOYEE_ID);
  }

  async function handleDailyProgressEducatorRecord(payload, actor) {
    const trainee = await getOrienteeForDailyProgress(payload?.directoryId);
    const { record } = await readDailyProgressRecord(trainee.directoryId, payload?.recordId);
    return { record, canDelete: canDeleteDailyProgress(actor) };
  }

  async function handleDailyProgressEducatorDecision(payload, actor, action = DAILY_PROGRESS_EDUCATOR_LEGACY_ACTION) {
    const directoryId = clean(payload?.directoryId, 300);
    const recordId = clean(payload?.recordId, 120);
    const decision = clean(payload?.decision, 20).toLowerCase();
    if (!directoryId || !recordId || !['approve', 'return'].includes(decision)) throw new HttpsError('invalid-argument', 'Orientee, record and Educator decision are required.');
    const ref = dailyProgressRecordRef(directoryId, recordId);
    const educatorQueueRef = dailyProgressEducatorQueue().doc(recordId);
    let next = null;
    let traineeRecipient = '';
    let trainerRecipient = '';
    let timeoutTask = null;
    let qualityReviewState = null;
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'Daily Statistics and Evaluation was not found.');
      const rawBefore = snap.data() || {};
      const current = dailyProgressRecordDto(snap.id, rawBefore);
      if (current.status !== DAILY_PROGRESS_STATUS.PENDING_EDUCATOR) throw new HttpsError('failed-precondition', 'This submission is not awaiting Educator review.');
      const expectedRevision = Number(payload?.expectedRevision || 0);
      if (expectedRevision && expectedRevision !== current.revision) throw new HttpsError('aborted', 'This submission changed. Refresh before final review.');
      const approvalContract = decision === 'approve' && current.requiresTrainer === true
        ? await readDailyProgressApprovalContract(transaction, snap, directoryId, recordId) : null;
      const requestedContractVersion = action === DAILY_PROGRESS_EDUCATOR_MONITOR_V4_ACTION ? 4
        : action === DAILY_PROGRESS_EDUCATOR_MONITOR_ACTION ? 3
        : action === DAILY_PROGRESS_EDUCATOR_QUALITY_ACTION ? 2 : 1;
      if (approvalContract && requestedContractVersion < approvalContract.policy.minimumVersion) {
        throw new HttpsError('failed-precondition', 'This assessment requires the current approval contract.');
      }
      const nowMs = Date.now();
      traineeRecipient = current.orienteeId;
      trainerRecipient = current.requiresTrainer ? current.trainerEmployeeId : '';
      // Return for Correction is governed by its own reason, not an approval note.
      // Retain the prior final-approval note on Return rather than overwrite it.
      const educatorComment = decision === 'return'
        ? current.educatorComment
        : current.requiresTrainer === false || action === DAILY_PROGRESS_EDUCATOR_MONITOR_V4_ACTION
          ? dailyProgressOptionalNote(payload?.educatorComment, 'Educator comment')
          : dailyProgressRequiredNote(payload?.educatorComment, 'Educator comment');
      const directVerifiedStatistics = current.requiresTrainer === false
        ? sanitizeDailyNumericMap(payload?.verifiedStatistics, dailyProgressTemplateItemIds(current.area, current.trackId), current.area, current.trackId)
        : current.educatorVerifiedStatistics;
      const directRatings = current.requiresTrainer === false ? sanitizeDailyRatings(payload?.ratings) : current.educatorRatings;
      const directCriterionComments = current.requiresTrainer === false
        ? sanitizeDailyCriterionComments(payload?.criterionComments, directRatings, { requireLowRatings: decision === 'approve' })
        : current.educatorCriterionComments;
      const autoProcessedPreceptor = wasPreceptorAutoForwarded(current);
      const historicPreceptorLate = hadPreceptorAutoForwarded(current);
      const qualityContract = resolveEducationQualityApprovalContract(
        action, payload, current.requiresTrainer === true, decision, HttpsError, historicPreceptorLate,
      );
      const preceptorQuality = qualityContract.review;
      const latePreceptorReview = qualityContract.lateReview;
      qualityReviewState = qualityContract.state;
      if (decision === 'approve' && current.requiresTrainer === true && (!current.trainerEmployeeId || (!autoProcessedPreceptor && !current.trainerApprovedAtMs))) {
        throw new HttpsError('failed-precondition', 'A verified Preceptor review is required before final approval.');
      }
      if (decision === 'approve' && current.requiresTrainer === true && !autoProcessedPreceptor) {
        for (const domain of DAILY_PROGRESS_EVALUATION_DOMAINS) {
          if (!current.trainerRatings?.[domain.id]) throw new HttpsError('failed-precondition', `Preceptor ${domain.label} rating is missing. Return the entry to the Preceptor.`);
        }
      }

      if (decision === 'return') {
        const reason = dailyProgressRequiredNote(payload?.reason, 'Return reason');
        const status = current.requiresTrainer ? DAILY_PROGRESS_STATUS.RETURNED_TRAINER : DAILY_PROGRESS_STATUS.RETURNED_TRAINEE;
        const nextRevision = current.revision + 1;
        const actionDueAtMs = applyDailyProgressTimeout(transaction, current, status, nextRevision, nowMs);
        const patch = {
          status, educatorComment, educatorVerifiedStatistics: directVerifiedStatistics, educatorRatings: directRatings, educatorCriterionComments: directCriterionComments,
          educatorReturnReason: reason, actionDueAtMs, lastActionAtMs: nowMs, lastActionByName: actor.name, lastActionType: 'educator_returned', revision: nextRevision,
          // Capture a verified timeout before Return replaces the latest action.
          ...(autoProcessedPreceptor && !current.preceptorAutoProcessedAtMs
            ? { preceptorAutoProcessedAtMs: current.lastActionAtMs } : {}),
          updatedAtMs: nowMs, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        };
        next = { ...current, ...patch };
        const timelineWrite = appendDailyProgressTimeline(transaction, {
          directoryId, recordId, rawBefore, current, next,
          action: current.requiresTrainer ? 'educator_returned_preceptor' : 'educator_returned_orientee',
          actionLabel: current.requiresTrainer ? 'Educator returned to Preceptor' : 'Educator returned to Orientee',
          actorRole: 'educator', actorEmployeeId: actor.employeeId, actorName: actor.name, returnReason: reason, atMs: nowMs,
        });
        patch.lastWorkflowSnapshot = timelineWrite.lastWorkflowSnapshot;
        transaction.set(ref, patch, { merge: true });
        transaction.delete(educatorQueueRef);
        if (current.requiresTrainer) {
          transaction.set(dailyProgressTrainerQueue(current.trainerEmployeeId).doc(recordId), {
            ...dailyProgressQueueProjection(next, status, nowMs), createdAtMs: nowMs, viewedAtMs: 0,
          }, { merge: true });
        }
        transaction.set(dailyProgressTraineeRoot(directoryId), { latestRecordId: recordId, latestDateKey: current.dateKey, latestStatus: status, updatedAtMs: nowMs }, { merge: true });
        applyDailyProgressSummaryTransition(transaction, current.status, status, false);
        timeoutTask = { recordId, directoryId, dueAtMs: actionDueAtMs, expectedStatus: status, expectedRevision: nextRevision };
      } else {
        const status = DAILY_PROGRESS_STATUS.FINALIZED;
        const nextRevision = current.revision + 1;
        const actionDueAtMs = applyDailyProgressTimeout(transaction, current, status, nextRevision, nowMs);
        const patch = {
          status, educatorComment, educatorVerifiedStatistics: directVerifiedStatistics, educatorRatings: directRatings, educatorCriterionComments: directCriterionComments,
          educatorReturnReason: '', actionDueAtMs, educatorApprovedAtMs: nowMs, finalizedAtMs: nowMs,
          finalizedByEmployeeId: actor.employeeId, finalizedByName: actor.name, lastActionAtMs: nowMs, lastActionByName: actor.name, lastActionType: 'educator_approved', revision: nextRevision,
          updatedAtMs: nowMs, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          ...(historicPreceptorLate ? {
            preceptorAutoProcessedAtMs: current.preceptorAutoProcessedAtMs || current.lastActionAtMs,
            latePreceptorReviewState: latePreceptorReview ? 'reviewed' : 'legacy_unreviewed',
          } : {}),
          ...(qualityReviewState ? {
            preceptorQualityReviewState: qualityReviewState,
            preceptorQualityContractVersion: qualityContract.contractVersion,
          } : {}),
        };
        next = { ...current, ...patch };
        const timelineWrite = appendDailyProgressTimeline(transaction, {
          directoryId, recordId, rawBefore, current, next, action: 'educator_approved', actionLabel: 'Educator final approval',
          actorRole: 'educator', actorEmployeeId: actor.employeeId, actorName: actor.name, atMs: nowMs,
        });
        patch.lastWorkflowSnapshot = timelineWrite.lastWorkflowSnapshot;
        transaction.set(ref, patch, { merge: true });
        if (approvalContract) {
          transaction.update(approvalContract.ref, {
            minimumVersion: Math.max(approvalContract.policy.minimumVersion, requestedContractVersion),
            state: 'finalized', revision: approvalContract.policy.revision + 1,
            finalizedRevision: nextRevision, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }
        if (preceptorQuality) {
          transaction.create(educationQualityReviewRef(directoryId, recordId), {
            ...preceptorQuality,
            preceptorAutoProcessedAtMs: historicPreceptorLate ? (current.preceptorAutoProcessedAtMs || current.lastActionAtMs) : 0,
            latePreceptorProcessing: latePreceptorReview,
            directoryId, recordId, dateKey: current.dateKey,
            orienteeId: current.orienteeId, orienteeName: current.traineeName,
            preceptorEmployeeId: current.trainerEmployeeId, preceptorName: current.trainerName,
            educatorEmployeeId: actor.employeeId, educatorName: actor.name,
            finalizedRevision: nextRevision, finalizedAtMs: nowMs, createdAtMs: nowMs,
          });
        }
        transaction.delete(educatorQueueRef);
        transaction.set(dailyProgressTraineeRoot(directoryId), { latestRecordId: recordId, latestDateKey: current.dateKey, latestStatus: status, updatedAtMs: nowMs }, { merge: true });
        applyDailyProgressSummaryTransition(transaction, current.status, status, false);
      }
    });
    await scheduleDailyProgressTimeoutAfterCommit(timeoutTask);
    if (decision === 'approve' && qualityReviewState === 'legacy_unrated') {
      // Non-identifying migration telemetry. Do not disclose record or staff identities.
      console.info('Education Quality legacy approval: unrated v1 contract');
    }
    if (decision === 'return') {
      if (next?.requiresTrainer) await notifyDailyProgress({ eventKey: `daily-progress:${recordId}:educator-return-trainer:${next.revision}`, recipientEmployeeId: trainerRecipient, title: 'Statistics and evaluation needs review', body: 'The Educator returned Daily Statistics and Evaluation for preceptor review.', recordId, directoryId, status: DAILY_PROGRESS_STATUS.RETURNED_TRAINER, audience: 'trainer', dateKey: next?.dateKey });
      else await notifyDailyProgress({ eventKey: `daily-progress:${recordId}:educator-return-trainee:${next?.revision}`, recipientEmployeeId: traineeRecipient, title: 'Statistics and evaluation returned', body: 'The Educator returned your Daily Statistics and Evaluation for an update.', recordId, directoryId, status: DAILY_PROGRESS_STATUS.RETURNED_TRAINEE, audience: 'trainee', dateKey: next?.dateKey });
    } else {
      const notifications = [notifyDailyProgress({ eventKey: `daily-progress:${recordId}:finalized-trainee:${next?.revision}`, recipientEmployeeId: traineeRecipient, title: 'Statistics and evaluation completed', body: 'Your Daily Statistics and Evaluation received final Educator approval.', recordId, directoryId, status: DAILY_PROGRESS_STATUS.FINALIZED, audience: 'trainee', dateKey: next?.dateKey })];
      if (trainerRecipient) notifications.push(notifyDailyProgress({ eventKey: `daily-progress:${recordId}:finalized-trainer:${next?.revision}`, recipientEmployeeId: trainerRecipient, title: 'Statistics and evaluation finalized', body: 'The Daily Statistics and Evaluation you reviewed received final Educator approval.', recordId, directoryId, status: DAILY_PROGRESS_STATUS.FINALIZED, audience: 'trainer', dateKey: next?.dateKey }));
      await Promise.all(notifications);
    }
    // The decision is already committed. A timeline read must not turn a
    // successful approval into a misleading retry prompt.
    let timeline = [];
    try { timeline = await loadDailyProgressTimeline(directoryId, recordId); }
    catch (_) { console.info('Daily Progress: committed decision; timeline refresh deferred.'); }
    return { ok: true, record: dailyProgressRecordDto(recordId, { ...(next || {}), timeline }) };
  }

  async function handleDailyProgressDelete(payload, actor) {
    if (!canDeleteDailyProgress(actor)) throw new HttpsError('permission-denied', 'Only Owner or employee 8994 can delete Daily Statistics and Evaluation.');
    const directoryId = clean(payload?.directoryId, 300);
    const recordId = clean(payload?.recordId, 120);
    const reason = clean(payload?.reason, DAILY_PROGRESS_MAX_NOTE_CHARACTERS);
    const expectedRevision = Math.max(0, Number(payload?.expectedRevision || 0));
    if (!directoryId || !recordId) throw new HttpsError('invalid-argument', 'Orientee and Daily Progress record are required.');
    if (reason.length < 10) throw new HttpsError('invalid-argument', 'Delete reason is required.');

    const ref = dailyProgressRecordRef(directoryId, recordId);
    const traineeRootRef = dailyProgressTraineeRoot(directoryId);
    const timelineQuery = dailyProgressTimeline(directoryId, recordId).orderBy('atMs', 'asc').limit(DAILY_PROGRESS_DELETE_TIMELINE_LIMIT + 1);
    const remainingQuery = dailyProgressItems(directoryId).orderBy('dateKey', 'desc').limit(2);
    const tombstoneRef = dailyProgressDeletedItems(directoryId).doc(recordId);
    const qualityRef = educationQualityReviewRef(directoryId, recordId);
    const nowMs = Date.now();

    await db.runTransaction(async (transaction) => {
      const contractRef = dailyProgressApprovalContractRef(directoryId, recordId);
      const [snap, rootSnap, timelineSnap, remainingSnap, qualitySnap, contractSnap] = await Promise.all([
        transaction.get(ref),
        transaction.get(traineeRootRef),
        transaction.get(timelineQuery),
        transaction.get(remainingQuery),
        transaction.get(qualityRef),
        transaction.get(contractRef),
      ]);
      if (!snap.exists) throw new HttpsError('not-found', 'Daily Statistics and Evaluation was not found.');
      const raw = snap.data() || {};
      const current = dailyProgressRecordDto(snap.id, raw);
      if (expectedRevision && expectedRevision !== current.revision) throw new HttpsError('aborted', 'This record changed. Refresh before deleting.');
      if (timelineSnap.size > DAILY_PROGRESS_DELETE_TIMELINE_LIMIT) throw new HttpsError('resource-exhausted', 'This record has more audit events than the guarded delete limit. Delete was not applied.');

      const fallbackDoc = remainingSnap.docs.find((document) => document.id !== recordId) || null;
      const fallback = fallbackDoc ? dailyProgressRecordDto(fallbackDoc.id, fallbackDoc.data() || {}) : null;

      transaction.create(tombstoneRef, {
        schemaVersion: 2,
        recordType: 'daily_clinical_progress_delete_tombstone',
        recordId,
        directoryId,
        deletedAtMs: nowMs,
        deletedAt: admin.firestore.Timestamp.fromMillis(nowMs),
        deletedByUid: actor.uid,
        deletedByEmployeeId: actor.employeeId,
        deletedByName: actor.name,
        reason,
        previousRevision: current.revision,
        previousStatus: current.status,
        previousDateKey: current.dateKey,
        previousArea: current.area,
        previousTrackId: current.trackId,
        orienteeId: current.orienteeId,
        traineeName: current.traineeName,
        trainerEmployeeId: current.trainerEmployeeId,
        trainerName: current.trainerName,
        assignedEducatorEmployeeId: current.assignedEducatorEmployeeId,
        assignedEducatorName: current.assignedEducatorName,
        snapshot: dailyProgressWorkflowSnapshot(current),
        archivedPreceptorQualityReview: qualitySnap.exists ? (qualitySnap.data() || {}) : null,
        archivedApprovalContract: contractSnap.exists ? contractSnap.data() : null,
      });
      for (const timelineDocument of timelineSnap.docs) {
        transaction.create(tombstoneRef.collection('timeline').doc(timelineDocument.id), timelineDocument.data() || {});
        transaction.delete(timelineDocument.ref);
      }

      transaction.delete(ref);
      // Keep the floor as a cancellation tombstone. A legitimate fresh Open can
      // replace it only with new server-created v3 provenance, never Legacy.
      if (contractSnap.exists) transaction.update(contractRef, { state: 'cancelled', updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      if (qualitySnap.exists) transaction.delete(qualityRef);
      transaction.delete(dailyProgressTimeoutRef(recordId));
      transaction.delete(dailyProgressEducatorQueue().doc(recordId));
      if (current.trainerEmployeeId) transaction.delete(dailyProgressTrainerQueue(current.trainerEmployeeId).doc(recordId));
      applyDailyProgressSummaryTransition(transaction, current.status, '', false);

      if (!rootSnap.exists || clean(rootSnap.data()?.latestRecordId, 120) === recordId) {
        if (fallback) {
          transaction.set(traineeRootRef, {
            directoryId,
            orienteeId: fallback.orienteeId,
            traineeName: fallback.traineeName,
            latestRecordId: fallback.id,
            latestDateKey: fallback.dateKey,
            latestStatus: fallback.status,
            updatedAtMs: nowMs,
          }, { merge: true });
        } else {
          transaction.delete(traineeRootRef);
        }
      } else {
        transaction.set(traineeRootRef, { updatedAtMs: nowMs }, { merge: true });
      }
    });
    return { ok: true, deleted: true };
  }

  async function processDailyProgressTimeoutTask(payload = {}) {
    const directoryId = clean(payload?.directoryId, 300);
    const recordId = clean(payload?.recordId, 120);
    if (!directoryId || !recordId) return { ok: true, skipped: true, reason: 'missing_identity' };
    const ref = dailyProgressRecordRef(directoryId, recordId);
    const timeoutRef = dailyProgressTimeoutRef(recordId);
    const nowMs = Date.now();
    let result = { ok: true, skipped: true, reason: 'stale' };
    let next = null;
    let nextTimeoutTask = null;

    await db.runTransaction(async (transaction) => {
      const [recordSnap, timeoutSnap] = await Promise.all([transaction.get(ref), transaction.get(timeoutRef)]);
      if (!recordSnap.exists || !timeoutSnap.exists) return;
      const rawBefore = recordSnap.data() || {};
      const current = dailyProgressRecordDto(recordSnap.id, rawBefore);
      const timeout = timeoutSnap.data() || {};
      const dueAtMs = Math.max(0, Number(timeout.dueAtMs || 0));
      const expectedStatus = clean(timeout.expectedStatus, 40);
      const expectedRevision = Math.max(0, Number(timeout.expectedRevision || 0));
      if (current.status !== expectedStatus || current.revision !== expectedRevision) {
        transaction.delete(timeoutRef);
        result = { ok: true, skipped: true, reason: 'stale_revision' };
        return;
      }
      if (dueAtMs > nowMs + 1000) {
        result = { ok: true, skipped: true, reason: 'not_due', dueAtMs, directoryId, recordId, expectedStatus, expectedRevision };
        return;
      }
      // A correction deadline is a reminder only. Preserve status/revision,
      // queue ownership, reason and timeline until a person resubmits.
      if ([DAILY_PROGRESS_STATUS.RETURNED_TRAINEE, DAILY_PROGRESS_STATUS.RETURNED_TRAINER].includes(current.status)) {
        const toOrientee = current.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINEE;
        result = { ok: true, correctionReminderDue: true, directoryId, recordId, revision: current.revision,
          status: current.status, dateKey: current.dateKey,
          recipientEmployeeId: toOrientee ? current.orienteeId : current.trainerEmployeeId,
          audience: toOrientee ? 'trainee' : 'trainer' };
        return;
      }
      const status = dailyProgressAutoProcessTargetStatus(current);
      if (!status) {
        transaction.delete(timeoutRef);
        result = { ok: true, skipped: true, reason: 'status_not_eligible' };
        return;
      }

      const nextRevision = current.revision + 1;
      const actionDueAtMs = applyDailyProgressTimeout(transaction, current, status, nextRevision, nowMs);
      const originalPreceptorTimeout = current.preceptorAutoProcessedAtMs > 0
        ? current.preceptorAutoProcessedAtMs : nowMs;
      const patch = {
        status,
        actionDueAtMs,
        ...(status === DAILY_PROGRESS_STATUS.PENDING_EDUCATOR && current.status === DAILY_PROGRESS_STATUS.PENDING_TRAINER
          ? { preceptorAutoProcessedAtMs: originalPreceptorTimeout } : {}),
        lastActionAtMs: nowMs,
        lastActionByName: 'DutySync System',
        lastActionType: 'system_timeout_transition',
        revision: nextRevision,
        updatedAtMs: nowMs,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      if (current.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINEE) patch.trainerReturnReason = '';
      if (current.status === DAILY_PROGRESS_STATUS.RETURNED_TRAINER) patch.educatorReturnReason = '';
      next = { ...current, ...patch };
      const action = status === DAILY_PROGRESS_STATUS.PENDING_TRAINER ? 'system_resubmitted_preceptor' : 'system_forwarded_educator';
      const actionLabel = status === DAILY_PROGRESS_STATUS.PENDING_TRAINER ? 'Auto-resubmitted to Preceptor' : 'Auto-forwarded to Educator';
      const timelineWrite = appendDailyProgressTimeline(transaction, {
        directoryId, recordId, rawBefore, current, next, action, actionLabel,
        actorRole: 'system', actorEmployeeId: '', actorName: 'DutySync System',
        systemReason: '48-hour inactivity limit reached.', atMs: nowMs,
      });
      patch.lastWorkflowSnapshot = timelineWrite.lastWorkflowSnapshot;
      transaction.set(ref, patch, { merge: true });

      if (current.trainerEmployeeId) transaction.delete(dailyProgressTrainerQueue(current.trainerEmployeeId).doc(recordId));
      transaction.delete(dailyProgressEducatorQueue().doc(recordId));
      if (status === DAILY_PROGRESS_STATUS.PENDING_TRAINER && current.trainerEmployeeId) {
        transaction.set(dailyProgressTrainerQueue(current.trainerEmployeeId).doc(recordId), {
          ...dailyProgressQueueProjection(next, status, nowMs), createdAtMs: nowMs, viewedAtMs: 0,
        }, { merge: true });
      }
      if (status === DAILY_PROGRESS_STATUS.PENDING_EDUCATOR) {
        transaction.set(dailyProgressEducatorQueue().doc(recordId), dailyProgressQueueProjection(next, status, nowMs), { merge: true });
      }
      transaction.set(dailyProgressTraineeRoot(directoryId), {
        latestRecordId: recordId, latestDateKey: current.dateKey, latestStatus: status, updatedAtMs: nowMs,
      }, { merge: true });
      applyDailyProgressSummaryTransition(transaction, current.status, status, false);
      if (actionDueAtMs > 0) nextTimeoutTask = { recordId, directoryId, dueAtMs: actionDueAtMs, expectedStatus: status, expectedRevision: nextRevision };
      result = { ok: true, processed: true, directoryId, recordId, statusFrom: current.status, statusTo: status, revision: nextRevision };
    });

    if (result.reason === 'not_due') {
      await scheduleDailyProgressTimeoutAfterCommit(result);
      return result;
    }
    if (result.correctionReminderDue) {
      const delivered = result.recipientEmployeeId
        ? await notifyDailyProgress({
          eventKey: `daily-progress:${recordId}:correction-overdue:${result.revision}`,
          recipientEmployeeId: result.recipientEmployeeId,
          title: 'Statistics and evaluation needs correction',
          body: 'Your returned Daily Statistics and Evaluation is still awaiting correction.',
          recordId, directoryId, status: result.status, audience: result.audience, dateKey: result.dateKey,
        })
        : { created: false, reason: 'missing_recipient' };
      if (delivered?.reason === 'notification_failed') {
        // Keep the durable deadline for a retry by Cloud Tasks or reconciler.
        throw new Error('Daily Progress correction reminder delivery failed.');
      }
      await db.runTransaction(async (transaction) => {
        const [timeoutSnap, recordSnap] = await Promise.all([transaction.get(timeoutRef), transaction.get(ref)]);
        const timeout = timeoutSnap.exists ? timeoutSnap.data() || {} : {};
        const current = recordSnap.exists ? dailyProgressRecordDto(recordSnap.id, recordSnap.data() || {}) : null;
        if (timeoutSnap.exists && current && current.status === result.status && current.revision === result.revision &&
          clean(timeout.expectedStatus, 40) === result.status && Number(timeout.expectedRevision || 0) === result.revision) {
          transaction.delete(timeoutRef);
        }
      });
      return { ok: true, reminded: !!result.recipientEmployeeId, directoryId, recordId, status: result.status, revision: result.revision };
    }
    await scheduleDailyProgressTimeoutAfterCommit(nextTimeoutTask);
    if (result.processed && next) {
      const notifications = [];
      if (next.status === DAILY_PROGRESS_STATUS.PENDING_TRAINER && next.trainerEmployeeId) {
        notifications.push(notifyDailyProgress({ eventKey: `daily-progress:${recordId}:auto-preceptor:${next.revision}`, recipientEmployeeId: next.trainerEmployeeId, title: 'Statistics and evaluation auto-resubmitted', body: 'DutySync returned this Daily Statistics and Evaluation to your review after 48 hours without action.', recordId, directoryId, status: next.status, audience: 'trainer', dateKey: next.dateKey }));
      }
      if (next.orienteeId) {
        notifications.push(notifyDailyProgress({ eventKey: `daily-progress:${recordId}:auto-orientee:${next.revision}`, recipientEmployeeId: next.orienteeId, title: 'Statistics and evaluation auto-processed', body: next.status === DAILY_PROGRESS_STATUS.PENDING_TRAINER ? 'Your returned entry was automatically resubmitted after 48 hours.' : 'Your Daily Statistics and Evaluation moved forward automatically after 48 hours without action.', recordId, directoryId, status: next.status, audience: 'trainee', dateKey: next.dateKey }));
      }
      await Promise.all(notifications);
    }
    return result;
  }

  async function reconcileDailyProgressTimeouts() {
    const nowMs = Date.now();
    const due = await dailyProgressTimeoutQueue().where('dueAtMs', '<=', nowMs).orderBy('dueAtMs', 'asc').limit(50).get();
    const results = [];
    for (const document of due.docs) {
      const raw = document.data() || {};
      results.push(await processDailyProgressTimeoutTask({
        recordId: clean(raw.recordId || document.id, 120),
        directoryId: clean(raw.directoryId, 300),
        dueAtMs: Number(raw.dueAtMs || 0),
        expectedStatus: clean(raw.expectedStatus, 40),
        expectedRevision: Number(raw.expectedRevision || 0),
      }));
    }
    return { ok: true, checked: due.size, processed: results.filter((entry) => entry?.processed).length };
  }

  async function notifySpot({ eventKey, recipientEmployeeId, title, body, spotCheckId, directoryId, status }) {
    const recipient = clean(recipientEmployeeId, 120);
    if (!recipient) return { created: false, reason: 'missing_recipient' };
    try {
      let writer = createNotification;
      if (typeof writer !== 'function') {
        const { createNotificationOnce } = require('./notificationReliability');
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
        entityType: 'spot_check',
        entityId: spotCheckId,
        targetRoute: 'Alerts',
        data: { spotCheckId, directoryId, relatedId: spotCheckId, status, category: 'spot_check', delivery: { inApp: true, push: true }, shouldPush: true },
      });
    } catch (error) {
      console.error('Spot Check notification failed:', clean(error?.message || error, 300));
      return { created: false, reason: 'notification_failed' };
    }
  }

  async function resolveActor(context, requireUniqueUid = false) {
    const uid = clean(context?.auth?.uid, 200);
    if (!uid) throw new HttpsError('unauthenticated', 'Authentication is required.');
    let snapshot = await db.collection('employees').where('authUid', '==', uid).limit(requireUniqueUid ? 2 : 1).get();
    if (requireUniqueUid && snapshot.size !== 1) throw new HttpsError('permission-denied', 'A unique authenticated employee link is required.');
    if (snapshot.empty && !requireUniqueUid) {
      const tokenEmail = cleanEmail(context?.auth?.token?.email);
      if (tokenEmail) snapshot = await db.collection('employees').where('email', '==', tokenEmail).limit(1).get();
    }
    if (snapshot.empty) throw new HttpsError('permission-denied', 'Employee profile is not linked to this account.');
    const document = snapshot.docs[0];
    const data = document.data() || {};
    const todayDateKey = todayIsoRiyadh();
    if (evaluateEmployeeAccess && !evaluateEmployeeAccess(data, todayDateKey).allowed) {
      throw new HttpsError('permission-denied', 'This employee account is not currently active.');
    }
    return {
      uid,
      id: document.id,
      data,
      role: normalizeRole(data.role),
      employeeId: normalizeEmployeeId(data.employeeIdNormalized || data.employeeId || document.id, canonicalEmployeeId),
      todayDateKey,
      name: clean(data.fullName || data.employeeName || data.name || document.id, 250),
      email: cleanEmail(data.email || data.workEmail || data.staffProfile?.email),
    };
  }

  async function resolvePreviewActor(payload, context, realActor, action) {
    const preview = payload?.viewAsPreview && typeof payload.viewAsPreview === 'object' ? payload.viewAsPreview : null;
    if (!preview) return realActor;
    if (!VIEW_AS_READ_ACTIONS.has(action)) throw new HttpsError('failed-precondition', 'View As is read-only. Exit preview mode to perform this action.');
    const tokenEmail = cleanEmail(context?.auth?.token?.email);
    if (realActor.role !== 'owner' || !VIEW_AS_OWNER_EMAIL || tokenEmail !== VIEW_AS_OWNER_EMAIL) throw new HttpsError('permission-denied', 'View As is restricted to the configured Owner account.');
    if (clean(preview.mode, 40).toLowerCase() !== 'employee') throw new HttpsError('permission-denied', 'Educator Hub preview requires a selected employee.');
    const employeeDocumentId = clean(preview.employeeDocumentId, 300);
    if (!employeeDocumentId) throw new HttpsError('invalid-argument', 'Select an employee to preview.');
    const targetDocument = await db.collection('employees').doc(employeeDocumentId).get();
    if (!targetDocument.exists) throw new HttpsError('not-found', 'Preview employee was not found.');
    const data = targetDocument.data() || {};
    if (evaluateEmployeeAccess && !evaluateEmployeeAccess(data, realActor.todayDateKey).allowed) throw new HttpsError('permission-denied', 'This employee account is not currently active.');
    return { uid: realActor.uid, id: targetDocument.id, data, role: normalizeRole(data.role),
      employeeId: normalizeEmployeeId(data.employeeIdNormalized || data.employeeId || targetDocument.id, canonicalEmployeeId),
      todayDateKey: realActor.todayDateKey, name: clean(data.fullName || data.employeeName || data.name || targetDocument.id, 250),
      email: cleanEmail(data.email || data.workEmail || data.staffProfile?.email), viewAsPreview: true, realActorId: realActor.id };
  }

  const withEducationDuty = educationDutyReadsFactory({db, limit: DUTY_OPERATIONAL_LOCK_LIMIT, HttpsError});
  function loadTodayCoverageDocs(dateKey) {
    return withEducationDuty(view => view.coverage(dateKey));
  }

  async function loadEffectiveEducation9DIds(dateKey, view) {
    const [coverageDocs, locks] = await Promise.all([view.coverage(dateKey), view.locks(dateKey)]);
    const snapshot = applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), locks, canonicalEmployeeId);
    return collectEducation9DIdsFromDutySnapshot(snapshot, canonicalEmployeeId, isEducation9DCode);
  }

  // Reuse the exact same 3-of-5 Sunday-Thursday effective 9D rule for
  // weekend Hub entry and its assigned-educator management operations.
  // Neither this helper nor its callers grant Acting Supervisor authority.
  async function loadWeekendEducation9DEligibility(actor, view) {
    // Weekend authority must not be inferred from the legacy email fallback
    // or an ambiguous UID link. Preserve all pre-existing non-weekend paths.
    const links = await view.links(actor.uid);
    const link = links.size === 1 ? links.docs[0] : null;
    const uidMatches = link && clean(link.data()?.authUid, 200) === actor.uid;
    const directActor = uidMatches && link.id === actor.id;
    // resolvePreviewActor has already verified the configured Owner, selected
    // target and read-only action. Bind this branch to that real Owner, never
    // to a caller-supplied target UID or an email fallback.
    const previewOwner = uidMatches && actor.viewAsPreview === true
      && link.id === actor.realActorId && normalizeRole(link.data()?.role) === 'owner';
    if (!directActor && !previewOwner) {
      return { eligible: false, education9DDays: 0, weekStartDateKey: '', weekEndDateKey: '' };
    }
    const weekDateKeys = educationWeekendWorkweekDateKeys(actor.todayDateKey);
    if (weekDateKeys.length !== 5) {
      return { eligible: false, education9DDays: 0, weekStartDateKey: '', weekEndDateKey: '' };
    }
    const daily9DSets = await Promise.all(weekDateKeys.map((dateKey) => loadEffectiveEducation9DIds(dateKey, view)));
    const education9DDays = daily9DSets.reduce((count, ids) => count + (ids.has(actor.employeeId) ? 1 : 0), 0);
    return {
      eligible: education9DDays >= EDUCATION_WEEKEND_MIN_9D_DAYS,
      education9DDays,
      weekStartDateKey: weekDateKeys[0],
      weekEndDateKey: weekDateKeys[4],
    };
  }

  async function canManageAssignedEducator(actor) {
    if (!actor?.employeeId) return false;
    if (actor.role === 'owner' || actor.employeeId === PRIVILEGED_EMPLOYEE_ID) return true;
    return withEducationDuty(async view => {
      const education9DIds = await loadEffectiveEducation9DIds(actor.todayDateKey, view);
      if (education9DIds.has(actor.employeeId)) return true;
      if (!isRiyadhWeekendDate(actor.todayDateKey)) return false;
      return (await loadWeekendEducation9DEligibility(actor, view)).eligible;
    });
  }

  function orienteeDirectoryManageReason(actor, canManage) {
    if (!canManage) return 'not_authorized';
    if (actor.role === 'owner') return 'owner';
    if (actor.employeeId === PRIVILEGED_EMPLOYEE_ID) return 'employee_8994';
    return 'education_9d';
  }

  async function handleOrienteeDirectoryAccess(payload, context) {
    const actor = await resolveActor(context || {});
    if (payload?.viewAsPreview) return { canManageProfile: false, canAssignEducator: false, reason: 'view_as_read_only' };
    const canManage = await canManageAssignedEducator(actor);
    return {
      canManageProfile: canManage,
      canAssignEducator: canManage,
      reason: orienteeDirectoryManageReason(actor, canManage),
    };
  }

  async function assertOrienteeDirectoryManager(payload, context) {
    const actor = await resolveActor(context || {});
    if (payload?.viewAsPreview || actor.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only.');
    if (!(await canManageAssignedEducator(actor))) {
      throw new HttpsError('permission-denied', 'Orientee profile changes require Owner, employee 8994, or eligible 9D Education duty.');
    }
    return actor;
  }

  async function handleOrienteeDirectoryCreate(payload, context) {
    const actor = await assertOrienteeDirectoryManager(payload, context);
    const orienteeId = normalizeAppOrienteeId(payload?.orienteeId);
    const profile = normalizeOrienteeProfileInput(payload, { todayDateKey: actor.todayDateKey });

    await assertOrienteeIdentityAvailable(orienteeId);
    await assertOrienteeEmailAvailable(profile.kfmcEmail);

    const selectedEducatorId = normalizeEmployeeId(payload?.assignedEducatorEmployeeId, canonicalEmployeeId);
    const selectedEducator = selectedEducatorId
      ? await resolveActiveAssignedEducator({ employeeId: selectedEducatorId }, actor.todayDateKey)
      : null;

    const directoryRef = db.collection('orienteeDirectory').doc(orienteeId);
    const employeeRef = db.collection('employees').doc(orienteeId);
    const idClaimRef = orienteeClaimRef('id', orienteeId);
    const emailClaimRef = orienteeClaimRef('email', profile.kfmcEmail);
    const nowMs = Date.now();
    const searchTokens = orienteeSearchTokens([orienteeId, profile.displayName, profile.phoneNumber, profile.kfmcEmail, profile.level]);
    const profileRevision = 1;
    const directoryPayload = {
      orienteeId,
      orienteeIdNormalized: orienteeId,
      displayName: profile.displayName,
      gender: profile.gender,
      level: profile.level,
      phoneNumber: profile.phoneNumber,
      kfmcEmail: profile.kfmcEmail,
      startDate: profile.startDate,
      finishDate: profile.finishDate,
      orienteeActive: profile.orienteeActive,
      searchTokens,
      identitySyncVersion: IDENTITY_SYNC_VERSION,
      profileAuthority: ORIENTEE_PROFILE_AUTHORITY,
      profileAuthorityVersion: ORIENTEE_PROFILE_AUTHORITY_VERSION,
      profileRevision,
      profileCreatedAtMs: nowMs,
      profileUpdatedAtMs: nowMs,
      profileCreatedByEmployeeId: actor.employeeId,
      profileCreatedByName: actor.name,
      profileUpdatedByEmployeeId: actor.employeeId,
      profileUpdatedByName: actor.name,
      ...(selectedEducator ? {
        assignedEducatorEmployeeId: selectedEducator.employeeId,
        assignedEducatorName: selectedEducator.name,
        assignedEducatorEmployeeDocumentId: selectedEducator.employeeDocumentId,
        assignedEducatorAssignedAtMs: nowMs,
        assignedEducatorUpdatedAtMs: nowMs,
        assignedEducatorUpdatedByEmployeeId: actor.employeeId,
        assignedEducatorUpdatedByName: actor.name,
      } : {}),
    };
    const employeePayload = buildOrienteeEmployeeMirror(null, orienteeId, orienteeId, profile, actor.todayDateKey, nowMs);
    const afterAudit = orienteeProfileAuditSnapshot(orienteeId, profile);
    const auditId = `profile_${nowMs}_create`;

    await db.runTransaction(async (transaction) => {
      const [directorySnap, employeeSnap, idClaimSnap, emailClaimSnap] = await Promise.all([
        transaction.get(directoryRef),
        transaction.get(employeeRef),
        transaction.get(idClaimRef),
        transaction.get(emailClaimRef),
      ]);
      if (directorySnap.exists || employeeSnap.exists) throw new HttpsError('already-exists', 'This Orientee identity was created by another request. Refresh and try again.');
      if (idClaimSnap.exists) throw new HttpsError('already-exists', 'This Orientee ID is already reserved.');
      if (emailClaimSnap.exists) throw new HttpsError('already-exists', 'This email is already reserved by another Orientee.');

      transaction.create(directoryRef, {
        ...directoryPayload,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      transaction.create(employeeRef, {
        ...employeePayload,
        accountStatus: 'not_activated',
        mustChangePassword: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        orienteeProfileUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      transaction.create(idClaimRef, { kind: 'id', ownerOrienteeId: orienteeId, createdAtMs: nowMs, createdAt: admin.firestore.FieldValue.serverTimestamp() });
      transaction.create(emailClaimRef, { kind: 'email', ownerOrienteeId: orienteeId, email: profile.kfmcEmail, createdAtMs: nowMs, createdAt: admin.firestore.FieldValue.serverTimestamp() });
      transaction.create(directoryRef.collection('profileAudit').doc(auditId), {
        schemaVersion: 1, action: 'create', profileRevision, orienteeId, changedFields: Object.keys(afterAudit), before: null, after: afterAudit,
        changedByEmployeeId: actor.employeeId, changedByName: actor.name, changedAtMs: nowMs, createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      if (selectedEducator) {
        transaction.create(directoryRef.collection('assignedEducatorHistory').doc(`edu_${nowMs}_${selectedEducator.employeeId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)}`), {
          schemaVersion: 1, effectiveAtMs: nowMs, previousEmployeeId: '', previousName: '',
          assignedEducatorEmployeeId: selectedEducator.employeeId, assignedEducatorName: selectedEducator.name, assignedEducatorEmployeeDocumentId: selectedEducator.employeeDocumentId,
          changedByEmployeeId: actor.employeeId, changedByName: actor.name, createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    });

    return { ok: true, orientee: orienteeDtoFromData(orienteeId, directoryPayload) };
  }

  async function handleOrienteeDirectoryUpdate(payload, context) {
    const actor = await assertOrienteeDirectoryManager(payload, context);
    const directoryId = clean(payload?.directoryId, 300);
    if (!directoryId) throw new HttpsError('invalid-argument', 'Orientee is required.');

    const preDirectorySnap = await db.collection('orienteeDirectory').doc(directoryId).get();
    if (!preDirectorySnap.exists) throw new HttpsError('not-found', 'Orientee was not found.');
    const preDirectory = preDirectorySnap.data() || {};
    const orienteeId = normalizeAppOrienteeId(preDirectory.orienteeIdNormalized || preDirectory.orienteeId || preDirectorySnap.id);
    if (preDirectorySnap.id !== directoryId) throw new HttpsError('failed-precondition', 'Orientee identity changed while loading. Refresh and try again.');

    const employeeDocument = await resolveUniqueEmployeeMirror(orienteeId);
    if (!employeeDocument) throw new HttpsError('failed-precondition', 'The linked employee identity is missing. No profile change was applied.');
    const preEmployee = employeeDocument.data() || {};
    const expectedProfileRef = `orienteeDirectory/${directoryId}`;
    if (clean(preEmployee.orienteeProfileRef, 500) && clean(preEmployee.orienteeProfileRef, 500) !== expectedProfileRef) {
      throw new HttpsError('failed-precondition', 'The linked employee identity points to another Orientee profile. No change was applied.');
    }

    const previousEmail = cleanEmail(preDirectory.kfmcEmail || preDirectory.orienteeProfile?.kfmcEmail || preDirectory.orienteeProfile?.email);
    const profile = normalizeOrienteeProfileInput(payload, {
      todayDateKey: actor.todayDateKey,
      previousEmail,
      allowUnchangedLegacyEmail: true,
    });
    const emailChanged = profile.kfmcEmail !== previousEmail;
    const linkedAuthUid = clean(preEmployee.authUid, 300);
    const accountStatus = clean(preEmployee.accountStatus, 80).toLowerCase();
    if (emailChanged && (linkedAuthUid || accountStatus === 'activated')) {
      throw new HttpsError('failed-precondition', 'Email is locked because this Orientee has an activated sign-in account. Use the dedicated account email migration workflow.');
    }
    if (emailChanged) {
      await assertOrienteeEmailAvailable(profile.kfmcEmail, {
        ignoreDirectoryId: directoryId,
        ignoreEmployeeDocumentId: employeeDocument.id,
        allowedAuthUid: linkedAuthUid,
      });
    }

    const currentRevision = Math.max(0, Number(preDirectory.profileRevision || 0));
    const expectedRevision = Number(payload?.expectedRevision);
    if (!Number.isFinite(expectedRevision) || expectedRevision !== currentRevision) {
      throw new HttpsError('aborted', 'This Orientee profile changed. Refresh before saving.');
    }

    const nextRevision = currentRevision + 1;
    const nowMs = Date.now();
    const searchTokens = orienteeSearchTokens([orienteeId, profile.displayName, profile.phoneNumber, profile.kfmcEmail, profile.level]);
    const directoryRef = db.collection('orienteeDirectory').doc(directoryId);
    const employeeRef = db.collection('employees').doc(employeeDocument.id);
    const idClaimRef = orienteeClaimRef('id', orienteeId);
    const emailClaimRef = orienteeClaimRef('email', profile.kfmcEmail);
    const oldEmailClaimRef = previousEmail ? orienteeClaimRef('email', previousEmail) : null;
    const beforeAudit = orienteeProfileAuditSnapshot(orienteeId, {
      displayName: clean(preDirectory.displayName || preDirectory.orienteeProfile?.displayName, 250),
      gender: clean(preDirectory.gender || preDirectory.orienteeProfile?.gender, 40),
      level: clean(preDirectory.level || preDirectory.orienteeProfile?.level, 120),
      phoneNumber: clean(preDirectory.phoneNumber || preDirectory.orienteeProfile?.phoneNumber, 80),
      kfmcEmail: previousEmail,
      startDate: clean(preDirectory.startDate || preDirectory.orienteeProfile?.startDate, 20),
      finishDate: clean(preDirectory.finishDate || preDirectory.orienteeProfile?.finishDate, 20),
      orienteeActive: preDirectory.orienteeActive !== false,
    });
    const afterAudit = orienteeProfileAuditSnapshot(orienteeId, profile);
    const changedFields = changedOrienteeProfileFields(beforeAudit, afterAudit);
    const employeePayload = buildOrienteeEmployeeMirror(preEmployee, directoryId, orienteeId, profile, actor.todayDateKey, nowMs);
    const directoryPatch = {
      displayName: profile.displayName,
      gender: profile.gender,
      level: profile.level,
      phoneNumber: profile.phoneNumber,
      kfmcEmail: profile.kfmcEmail,
      startDate: profile.startDate,
      finishDate: profile.finishDate,
      orienteeActive: profile.orienteeActive,
      searchTokens,
      profileAuthority: ORIENTEE_PROFILE_AUTHORITY,
      profileAuthorityVersion: ORIENTEE_PROFILE_AUTHORITY_VERSION,
      profileRevision: nextRevision,
      profileUpdatedAtMs: nowMs,
      profileUpdatedByEmployeeId: actor.employeeId,
      profileUpdatedByName: actor.name,
      identitySyncVersion: IDENTITY_SYNC_VERSION,
    };

    await db.runTransaction(async (transaction) => {
      const reads = [
        transaction.get(directoryRef),
        transaction.get(employeeRef),
        transaction.get(idClaimRef),
        transaction.get(emailClaimRef),
      ];
      if (oldEmailClaimRef && oldEmailClaimRef.path !== emailClaimRef.path) reads.push(transaction.get(oldEmailClaimRef));
      const snapshots = await Promise.all(reads);
      const directorySnap = snapshots[0];
      const employeeSnap = snapshots[1];
      const idClaimSnap = snapshots[2];
      const emailClaimSnap = snapshots[3];
      const oldEmailClaimSnap = snapshots[4] || null;
      if (!directorySnap.exists || !employeeSnap.exists) throw new HttpsError('failed-precondition', 'Orientee profile linkage changed. Refresh before saving.');
      const liveDirectory = directorySnap.data() || {};
      const liveRevision = Math.max(0, Number(liveDirectory.profileRevision || 0));
      if (liveRevision !== currentRevision) throw new HttpsError('aborted', 'This Orientee profile changed. Refresh before saving.');
      const liveOrienteeId = normalizeAppOrienteeId(liveDirectory.orienteeIdNormalized || liveDirectory.orienteeId || directorySnap.id);
      if (liveOrienteeId !== orienteeId) throw new HttpsError('failed-precondition', 'Orientee ID is immutable and no longer matches this profile.');
      const liveEmployee = employeeSnap.data() || {};
      const liveAuthUid = clean(liveEmployee.authUid, 300);
      const liveAccountStatus = clean(liveEmployee.accountStatus, 80).toLowerCase();
      if (emailChanged && (liveAuthUid || liveAccountStatus === 'activated')) {
        throw new HttpsError('failed-precondition', 'Email became locked by an activated sign-in account. No change was applied.');
      }
      if (idClaimSnap.exists && clean(idClaimSnap.data()?.ownerOrienteeId, 120) !== orienteeId) throw new HttpsError('already-exists', 'Orientee ID reservation belongs to another identity.');
      if (emailClaimSnap.exists && clean(emailClaimSnap.data()?.ownerOrienteeId, 120) !== orienteeId) throw new HttpsError('already-exists', 'Email reservation belongs to another Orientee.');

      transaction.set(directoryRef, { ...directoryPatch, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      transaction.set(employeeRef, {
        ...employeePayload,
        orienteeProfileUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(idClaimRef, { kind: 'id', ownerOrienteeId: orienteeId, updatedAtMs: nowMs, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      transaction.set(emailClaimRef, { kind: 'email', ownerOrienteeId: orienteeId, email: profile.kfmcEmail, updatedAtMs: nowMs, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
      if (oldEmailClaimSnap?.exists && oldEmailClaimRef && clean(oldEmailClaimSnap.data()?.ownerOrienteeId, 120) === orienteeId && oldEmailClaimRef.path !== emailClaimRef.path) {
        transaction.delete(oldEmailClaimRef);
      }
      transaction.create(directoryRef.collection('profileAudit').doc(`profile_${nowMs}_${nextRevision}`), {
        schemaVersion: 1, action: currentRevision === 0 ? 'adopt_and_update' : 'update', profileRevision: nextRevision, orienteeId, changedFields,
        before: beforeAudit, after: afterAudit, changedByEmployeeId: actor.employeeId, changedByName: actor.name, changedAtMs: nowMs, createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    });

    return { ok: true, orientee: orienteeDtoFromData(directoryId, { ...preDirectory, ...directoryPatch }) };
  }

  async function handleAssignedEducatorAccess(payload, context) {
    const actor = await resolveActor(context || {});
    if (payload?.viewAsPreview) return { canAssign: false, reason: 'view_as_read_only' };
    const canAssign = await canManageAssignedEducator(actor);
    return { canAssign, reason: canAssign ? (actor.role === 'owner' ? 'owner' : actor.employeeId === PRIVILEGED_EMPLOYEE_ID ? 'employee_8994' : 'education_9d') : 'not_authorized' };
  }

  async function resolveActiveAssignedEducator(payload, todayDateKey) {
    const requestedDocumentId = clean(payload?.employeeDocumentId, 300);
    const requestedEmployeeId = normalizeEmployeeId(payload?.employeeId, canonicalEmployeeId);
    let document = null;
    if (requestedDocumentId) {
      const direct = await db.collection('employees').doc(requestedDocumentId).get();
      if (direct.exists) document = direct;
    }
    if (!document && requestedEmployeeId) {
      const byNormalized = await db.collection('employees').where('employeeIdNormalized', '==', requestedEmployeeId).limit(1).get();
      if (!byNormalized.empty) document = byNormalized.docs[0];
    }
    if (!document && requestedEmployeeId) {
      const byRaw = await db.collection('employees').where('employeeId', '==', requestedEmployeeId).limit(1).get();
      if (!byRaw.empty) document = byRaw.docs[0];
    }
    if (!document) throw new HttpsError('not-found', 'Selected active employee could not be resolved.');
    const data = document.data() || {};
    if (evaluateEmployeeAccess && !evaluateEmployeeAccess(data, todayDateKey).allowed) throw new HttpsError('failed-precondition', 'Assigned Educator must be an active employee.');
    const employeeId = normalizeEmployeeId(data.employeeIdNormalized || data.employeeId || document.id, canonicalEmployeeId);
    if (!employeeId) throw new HttpsError('failed-precondition', 'Selected employee does not have a valid employee ID.');
    return {
      employeeDocumentId: document.id,
      employeeId,
      name: clean(data.fullName || data.employeeName || data.name || document.id, 250),
    };
  }

  async function handleSetAssignedEducator(payload, context) {
    const actor = await resolveActor(context || {});
    if (payload?.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only.');
    if (!(await canManageAssignedEducator(actor))) throw new HttpsError('permission-denied', 'Assigned Educator changes require Owner, employee 8994, or eligible 9D Education duty.');
    const directoryId = clean(payload?.directoryId, 300);
    if (!directoryId) throw new HttpsError('invalid-argument', 'Orientee is required.');
    const selected = await resolveActiveAssignedEducator(payload, actor.todayDateKey);
    const orienteeRef = db.collection('orienteeDirectory').doc(directoryId);
    const nowMs = Date.now();
    let updated = null;
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(orienteeRef);
      if (!snap.exists) throw new HttpsError('not-found', 'Orientee was not found in the Orientee Directory.');
      const raw = snap.data() || {};
      const previous = dailyProgressAssignedEducatorFields(raw);
      const patch = {
        assignedEducatorEmployeeId: selected.employeeId,
        assignedEducatorName: selected.name,
        assignedEducatorEmployeeDocumentId: selected.employeeDocumentId,
        assignedEducatorAssignedAtMs: nowMs,
        assignedEducatorUpdatedAtMs: nowMs,
        assignedEducatorUpdatedByEmployeeId: actor.employeeId,
        assignedEducatorUpdatedByName: actor.name,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      transaction.set(orienteeRef, patch, { merge: true });
      const historyId = `edu_${nowMs}_${selected.employeeId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)}`;
      transaction.set(orienteeRef.collection('assignedEducatorHistory').doc(historyId), {
        schemaVersion: 1, effectiveAtMs: nowMs,
        previousEmployeeId: previous.assignedEducatorEmployeeId, previousName: previous.assignedEducatorName,
        assignedEducatorEmployeeId: selected.employeeId, assignedEducatorName: selected.name, assignedEducatorEmployeeDocumentId: selected.employeeDocumentId,
        changedByEmployeeId: actor.employeeId, changedByName: actor.name,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: false });
      updated = {
        ...toOrienteeDto(snap),
        assignedEducatorEmployeeId: selected.employeeId,
        assignedEducatorName: selected.name,
        assignedEducatorEmployeeDocumentId: selected.employeeDocumentId,
        assignedEducatorAssignedAtMs: nowMs,
        assignedEducatorUpdatedAtMs: nowMs,
        assignedEducatorUpdatedByEmployeeId: actor.employeeId,
        assignedEducatorUpdatedByName: actor.name,
      };
    });
    return { ok: true, orientee: updated, assignedEducator: { employeeId: selected.employeeId, name: selected.name, assignedAtMs: nowMs } };
  }

  async function assertAccess(context, payload, action, dutyView) {
    // Final review authority is a unique Firebase UID binding, never an email
    // fallback or an employee identifier supplied by the requesting client.
    const strictUid = action === 'education_coverage' || action === 'preceptor_monitoring_month' || action === 'preceptor_monitoring_manual_save' || action === 'preceptor_monitoring_external_preview' || action === 'preceptor_monitoring_external_save' || [
      DAILY_PROGRESS_EDUCATOR_LEGACY_ACTION,
      DAILY_PROGRESS_EDUCATOR_QUALITY_ACTION,
      DAILY_PROGRESS_EDUCATOR_MONITOR_ACTION,
      DAILY_PROGRESS_EDUCATOR_MONITOR_V4_ACTION,
    ].includes(action);
    const realActor = await resolveActor(context, strictUid);
    const actor = await resolvePreviewActor(payload, context, realActor, action);
    let coverageDocs = null;
    let education9DIds = new Set();
    let weekendEducationEligibility = null;
    const needsCoverage = actor.employeeId !== PRIVILEGED_EMPLOYEE_ID
      && (actor.viewAsPreview || actor.role !== 'owner');
    let operationalLocks = null;
    const readDuty = async view => {
      [coverageDocs, operationalLocks] = await Promise.all([
        view.coverage(actor.todayDateKey),
        view.locks(actor.todayDateKey),
      ]);
      const effectiveDutySnapshot = applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), operationalLocks, canonicalEmployeeId);
      education9DIds = collectEducation9DIdsFromDutySnapshot(effectiveDutySnapshot, canonicalEmployeeId, isEducation9DCode);
      if (isRiyadhWeekendDate(actor.todayDateKey) && !education9DIds.has(actor.employeeId)) {
        weekendEducationEligibility = await loadWeekendEducation9DEligibility(actor, view);
        if (weekendEducationEligibility.eligible) education9DIds.add(actor.employeeId);
      }
    };
    if (needsCoverage) {
      if (dutyView) await readDuty(dutyView);
      else await withEducationDuty(readDuty);
    }
    const decision = resolveAccessDecision({
      actorRole: actor.viewAsPreview ? '' : actor.role,
      actorEmployeeId: actor.employeeId,
      education9DIds,
    });
    if (!decision.allowed) throw new HttpsError('permission-denied', 'Educator Hub is available to today\'s 9D Education staff, eligible Education weekend coverage, Owner, and employee 8994 only.');
    return { ...actor, accessReason: decision.reason, coverageDocs, operationalLocks, weekendEducationEligibility };
  }

  async function coverageForActor(actor) {
    if (Array.isArray(actor.coverageDocs)) return actor.coverageDocs;
    return loadTodayCoverageDocs(actor.todayDateKey);
  }

  async function operationalDutySnapshot(actor, dateKey = actor.todayDateKey) {
    const cached = dateKey === actor.todayDateKey && Array.isArray(actor.coverageDocs) && Array.isArray(actor.operationalLocks);
    const [coverageDocs, locks] = cached ? [actor.coverageDocs, actor.operationalLocks]
      : await withEducationDuty(view => Promise.all([view.coverage(dateKey), view.locks(dateKey)]));
    return applyOperationalLocksToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), locks, canonicalEmployeeId);
  }

  async function getOrientee(directoryId) {
    const id = clean(directoryId, 300);
    if (!id) throw new HttpsError('invalid-argument', 'Orientee directory ID is required.');
    const document = await db.collection('orienteeDirectory').doc(id).get();
    if (!document.exists) throw new HttpsError('not-found', 'Orientee was not found in the Orientee Directory.');
    const trainee = toOrienteeDto(document);
    if (!trainee.orienteeActive) throw new HttpsError('failed-precondition', 'This orientee is not active in the Orientee Directory.');
    return { document, trainee };
  }

  function assertOrienteeActor(actor) {
    const effective = normalizeRole(actor?.data?.effectivePersonType);
    if (actor?.role !== 'orientee' && effective !== 'orientee') throw new HttpsError('permission-denied', 'My Evaluations is available to orientees only.');
  }

  async function resolveOwnTrainee(actor) {
    assertOrienteeActor(actor);
    const refPath = clean(actor?.data?.orienteeProfileRef, 350);
    const candidateIds = [];
    if (/^orienteeDirectory\/[A-Za-z0-9_-]+$/.test(refPath)) candidateIds.push(refPath.split('/')[1]);
    if (actor?.employeeId) candidateIds.push(actor.employeeId);
    for (const id of Array.from(new Set(candidateIds))) {
      const document = await db.collection('orienteeDirectory').doc(id).get();
      if (document.exists) return { trainee: toOrienteeDto(document), stableKey: stableTraineeKey(document.id) };
    }
    if (actor?.employeeId) {
      const snap = await db.collection('orienteeDirectory').where('orienteeId', '==', actor.employeeId).limit(1).get();
      if (!snap.empty) {
        const document = snap.docs[0];
        return { trainee: toOrienteeDto(document), stableKey: stableTraineeKey(document.id) };
      }
    }
    throw new HttpsError('not-found', 'Your orientee profile could not be resolved.');
  }

  function trainerProjectionDto(document) {
    const data = document?.data?.() || {};
    return {
      id: clean(document?.id, 120),
      reviewType: clean(data.reviewType, 40),
      sourceId: clean(data.sourceId, 180),
      directoryId: clean(data.directoryId, 300),
      traineeName: clean(data.traineeName, 250),
      orienteeId: clean(data.orienteeId, 120),
      traineeFinishDate: clean(data.traineeFinishDate, 20),
      dateKey: clean(data.dateKey, 20),
      evaluatorName: clean(data.evaluatorName, 250),
      createdAtMs: Number(data.createdAtMs || 0),
      expiresAtMs: Number(data.expiresAtMs || 0),
      viewedAtMs: Number(data.viewedAtMs || 0),
    };
  }

  function assertTrainerProjection(actor, raw, nowMs = Date.now()) {
    const ownerId = normalizeEmployeeId(raw?.trainerEmployeeId, canonicalEmployeeId);
    if (!actor?.employeeId || ownerId !== actor.employeeId) throw new HttpsError('permission-denied', 'This review belongs to another preceptor.');
    if (Number(raw?.expiresAtMs || 0) < nowMs) throw new HttpsError('not-found', 'This orientee review is no longer available.');
  }

  async function handleTrainerReviewsList(actor) {
    if (!actor?.employeeId) return { items: [] };
    const items = trainerItemsRef(db, actor.employeeId);
    const dailyItems = dailyProgressTrainerQueue(actor.employeeId);
    const [legacySnap, dailySnap, activeEvents] = await Promise.all([
      items ? items.where('expiresAtMs', '>=', Date.now()).orderBy('expiresAtMs', 'asc').limit(TRAINER_REVIEW_LIST_LIMIT).get() : Promise.resolve({ docs: [] }),
      dailyItems.limit(DAILY_PROGRESS_QUEUE_LIMIT).get(),
      loadActiveTraineeEventsForDate(actor.todayDateKey),
    ]);
    const legacy = legacySnap.docs.map(trainerProjectionDto);
    const daily = dailySnap.docs.map(dailyProgressTrainerListDto);
    const visible = [...legacy, ...daily]
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, TRAINER_REVIEW_LIST_LIMIT + DAILY_PROGRESS_QUEUE_LIMIT)
      .map((item) => ({
        ...item,
        activeEvent: primaryTraineeEvent(activeEvents.filter((event) => traineeEventMatchesIdentity(event, [item.directoryId, item.orienteeId], canonicalEmployeeId))),
      }));
    return { items: visible };
  }

  async function handleTrainerReviewsHome(actor) {
    if (!actor?.employeeId) return { hasReviews: false, availableUntilMs: 0 };
    const items = trainerItemsRef(db, actor.employeeId);
    const dailyItems = dailyProgressTrainerQueue(actor.employeeId);
    const [legacySnap, dailySnap] = await Promise.all([
      items ? items.where('expiresAtMs', '>=', Date.now()).orderBy('expiresAtMs', 'desc').limit(1).get() : Promise.resolve({ docs: [], empty: true }),
      dailyItems.limit(1).get(),
    ]);
    const hasDaily = !dailySnap.empty;
    const hasLegacy = !legacySnap.empty;
    if (!hasDaily && !hasLegacy) return { hasReviews: false, availableUntilMs: 0 };
    // Daily Clinical Progress requests never expire from the trainer queue. A zero
    // availableUntilMs tells the client to rely on hasReviews rather than a TTL.
    return { hasReviews: true, availableUntilMs: hasDaily ? 0 : Number(legacySnap.docs[0]?.data?.()?.expiresAtMs || 0) };
  }

  async function loadTrainerReviewSource(projection, actor) {
    let sourceRef = null;
    if (projection.reviewType === 'spot_check') {
      sourceRef = traineeRef(projection.directoryId).collection('spotChecks').doc(projection.sourceId);
    } else if (projection.reviewType === 'summative') {
      sourceRef = db.collection(HUB_ROOT_COLLECTION).doc('training').collection('summativeEvaluations').doc(projection.sourceId);
    }
    if (!sourceRef) throw new HttpsError('failed-precondition', 'This review type is not supported.');
    const source = await sourceRef.get();
    if (!source.exists) throw new HttpsError('not-found', 'The source evaluation is no longer available.');
    const raw = source.data() || {};
    const sourceTrainerId = normalizeEmployeeId(raw.preceptorEmployeeId, canonicalEmployeeId);
    if (!sourceTrainerId || sourceTrainerId !== actor.employeeId) throw new HttpsError('permission-denied', 'Preceptor assignment no longer matches this review.');
    if (projection.reviewType === 'spot_check') {
      return { reviewType: 'spot_check', ...safeSpotOrienteeRecord(source.id, raw) };
    }
    return {
      reviewType: 'summative',
      id: source.id,
      status: clean(raw.status, 60),
      statusLabel: raw.status === 'pending_trainee_review' ? 'Awaiting Orientee' : raw.status === 'pending_final_approval' ? 'Final Approval' : raw.status === 'review_requested' ? 'Review Requested' : raw.status === 'finalized' ? 'Approved' : raw.status === 'rejected' ? 'Rejected' : 'Evaluation',
      dateKey: clean(raw.dateKey, 20), level: clean(raw.level, 40), shift: clean(raw.shift, 100), section: clean(raw.section, 150), category: clean(raw.category, 150), unit: clean(raw.unit, 200),
      totalMonths: Math.max(0, Number(raw.totalMonths || 0)),
      evaluatorName: clean(raw.evaluatorName, 250), preceptorName: clean(raw.preceptorName, 250),
      responses: raw.responses && typeof raw.responses === 'object' ? raw.responses : {},
      criterionComments: raw.criterionComments && typeof raw.criterionComments === 'object' ? raw.criterionComments : {},
      educatorNoteAssignment: clean(raw.educatorNoteAssignment, MAX_TEXT), preceptorRecommendations: clean(raw.preceptorRecommendations, MAX_TEXT), precepteeRecommendations: clean(raw.precepteeRecommendations, MAX_TEXT),
      traineeDecision: clean(raw.traineeDecision, 40), traineeReflection: clean(raw.traineeReflection, MAX_TEXT), traineeRespondedAtMs: Number(raw.traineeRespondedAtMs || 0),
      submittedAtMs: Number(raw.submittedAtMs || 0), updatedAtMs: Number(raw.updatedAtMs || 0), finalizedAtMs: Number(raw.finalizedAtMs || 0), finalizedByName: clean(raw.finalizedByName, 250),
    };
  }

  async function loadDailyProgressPreceptorInsightsForContext({ directoryId, area, trackId = '', dateKey = '', excludeRecordId = '' }) {
    const cleanDirectoryId = clean(directoryId, 300);
    if (!cleanDirectoryId) {
      return {
        summative: { finalizedCount: 0, averageScore: 0, percentageScore: 0, latestScore: 0, previousScore: 0, latestEvaluationAtMs: 0 },
        dailyStatistics: { priorFinalizedRecords: 0, focusItems: [] },
      };
    }
    const summaryRef = db.collection(HUB_ROOT_COLLECTION).doc('training').collection('summativeSummaries').doc(stableTraineeKey(cleanDirectoryId));
    const [summarySnap, priorSnap] = await Promise.all([
      summaryRef.get(),
      dailyProgressItems(cleanDirectoryId).limit(DAILY_PROGRESS_RECORD_LIMIT).get(),
    ]);
    const summary = summarySnap.data() || {};
    const cleanExcludeRecordId = clean(excludeRecordId, 120);
    const cutoffDateKey = clean(dateKey, 20);
    const prior = priorSnap.docs
      .filter((document) => !cleanExcludeRecordId || document.id !== cleanExcludeRecordId)
      .map((document) => dailyProgressRecordDto(document.id, document.data() || {}))
      .filter((item) => item.status === DAILY_PROGRESS_STATUS.FINALIZED && (!cutoffDateKey || !item.dateKey || item.dateKey < cutoffDateKey));
    const focusItems = [];
    for (const item of dailyProgressAllTemplateItems(area, trackId)) {
      let total = 0;
      let recordedDays = 0;
      for (const priorRecord of prior) {
        if (priorRecord.area !== normalizeDailyClinicalArea(area) || clean(priorRecord.trackId, 80) !== clean(trackId, 80)) continue;
        const values = { ...(priorRecord.statistics || {}), ...(priorRecord.trainerVerifiedStatistics || {}) };
        if (!Object.prototype.hasOwnProperty.call(values, item.id)) continue;
        const value = Number(values[item.id]);
        if (!Number.isFinite(value)) continue;
        total += value;
        recordedDays += 1;
      }
      total = Math.round(total * 100) / 100;
      if (recordedDays === 0) focusItems.push({ id: item.id, label: item.label, unit: item.unit || 'count', state: 'no_previous_entry', total: 0, recordedDays: 0 });
      else if (total < 1) focusItems.push({ id: item.id, label: item.label, unit: item.unit || 'count', state: 'below_one', total, recordedDays });
    }
    focusItems.sort((a, b) => (a.state === b.state ? a.label.localeCompare(b.label) : a.state === 'no_previous_entry' ? -1 : 1));
    const totalPoints = Number(summary.totalPoints || 0);
    const ratedCount = Number(summary.ratedCount || 0);
    const averageScore = ratedCount > 0 ? Math.round((totalPoints / ratedCount) * 100) / 100 : 0;
    return {
      summative: {
        finalizedCount: Math.max(0, Number(summary.finalizedCount || 0)), averageScore,
        percentageScore: Math.max(0, Math.min(100, Math.round((averageScore / 5) * 10000) / 100)),
        latestScore: Math.round(Number(summary.latestScore || 0) * 100) / 100,
        previousScore: Math.round(Number(summary.previousScore || 0) * 100) / 100,
        latestEvaluationAtMs: Math.max(0, Number(summary.latestEvaluationAtMs || 0)),
      },
      dailyStatistics: { priorFinalizedRecords: prior.length, focusItems },
    };
  }

  async function loadDailyProgressPreceptorInsights(record) {
    return loadDailyProgressPreceptorInsightsForContext({
      directoryId: record?.directoryId,
      area: record?.area,
      trackId: record?.trackId,
      dateKey: record?.dateKey,
      excludeRecordId: record?.id,
    });
  }

  async function resolveTrainerHistoryOrientee(row) {
    const employeeId = normalizeEmployeeId(row?.employeeId, canonicalEmployeeId);
    const email = cleanEmail(row?.email);
    const documents = new Map();
    if (employeeId) {
      const [exact, byOrienteeId] = await Promise.all([
        db.collection('orienteeDirectory').doc(employeeId).get(),
        db.collection('orienteeDirectory').where('orienteeId', '==', employeeId).limit(2).get(),
      ]);
      if (exact.exists) documents.set(exact.id, exact);
      byOrienteeId.docs.forEach((document) => documents.set(document.id, document));
    }
    if (email && documents.size < 2) {
      const byEmail = await db.collection('orienteeDirectory').where('kfmcEmail', '==', email).limit(2).get();
      byEmail.docs.forEach((document) => documents.set(document.id, document));
    }
    const candidates = Array.from(documents.values())
      .map((document) => toOrienteeDto(document))
      .filter((trainee) => trainee.orienteeActive)
      .filter((trainee) => {
        const candidateId = normalizeEmployeeId(trainee.orienteeId, canonicalEmployeeId);
        return (!!employeeId && candidateId === employeeId) || (!!email && cleanEmail(trainee.kfmcEmail) === email);
      })
      .sort((left, right) => left.displayName.localeCompare(right.displayName) || left.directoryId.localeCompare(right.directoryId));
    return candidates[0] || null;
  }

  async function handleTrainerReviewHistory(actor) {
    if (!actor?.employeeId) return { dateKey: actor?.todayDateKey || todayIsoRiyadh(), items: [] };
    const dateKey = actor.todayDateKey || todayIsoRiyadh();
    const [baseSnapshot, activeEvents, authority] = await Promise.all([
      operationalDutySnapshot(actor, dateKey), loadActiveTraineeEventsForDate(dateKey), readEffectivePreceptorAuthority(dateKey),
    ]);
    const snapshot = applyTraineeEventsToDutySnapshot(baseSnapshot, activeEvents, canonicalEmployeeId);
    const linked = new Map();
    for (const row of snapshot.trainees || []) {
      const orienteeId = normalizeEmployeeId(row?.employeeId, canonicalEmployeeId);
      if (!orienteeId) continue;
      const relationship = uniqueEffectiveRelationship(authority, orienteeId);
      if (!relationship || normalizeEmployeeId(relationship.trainerEmployeeId, canonicalEmployeeId) !== actor.employeeId) continue;
      const dutyContext = applyEffectivePreceptor(buildDutyContextForTrainee(snapshot, [row?.employeeId, ...(row?.identities || []), row?.email], dateKey), relationship);
      if (dutyContext.trainerMatchStatus !== 'matched') continue;
      if (!linked.has(orienteeId)) linked.set(orienteeId, { row, dutyContext, assignmentSource: relationship.manual ? 'manual' : 'roster' });
    }

    const candidates = Array.from(linked.values())
      .sort((left, right) => clean(left.row?.displayName, 250).localeCompare(clean(right.row?.displayName, 250)))
      .slice(0, TRAINER_HISTORY_ORIENTEE_LIMIT);
    const resolved = await Promise.all(candidates.map(async ({ row, dutyContext, assignmentSource }) => {
      const trainee = await resolveTrainerHistoryOrientee(row);
      if (!trainee) return null;
      const progressContext = dailyProgressContextFromDuty(trainee, dutyContext);
      const preceptorInsights = await loadDailyProgressPreceptorInsightsForContext({
        directoryId: trainee.directoryId,
        area: progressContext.area,
        trackId: progressContext.trackId,
        dateKey,
      });
      return {
        directoryId: trainee.directoryId,
        orienteeId: trainee.orienteeId,
        traineeName: trainee.displayName,
        dateKey,
        shift: clean(dutyContext?.shift, 80),
        shiftCode: clean(dutyContext?.shiftCode, 80),
        area: clean(progressContext.area, 80),
        areaLabel: clean(progressContext.areaLabel || coverageAreaLabel(dutyContext?.targetArea || dutyContext?.coverageArea || dutyContext?.category), 120),
        trackId: clean(progressContext.trackId, 80),
        trackLabel: clean(progressContext.trackLabel, 120),
        assignmentSource,
        preceptorInsights,
      };
    }));
    return { dateKey, items: resolved.filter(Boolean) };
  }

  async function handleTrainerReviewDetails(payload, actor) {
    const id = clean(payload?.trainerReviewId, 120);
    if (!id) throw new HttpsError('invalid-argument', 'Orientee Review is required.');
    if (id.startsWith('dcp_')) {
      const daily = await handleDailyProgressTrainerDetails(id, actor);
      const projection = dailyProgressTrainerListDto(daily.queueSnap);
      const activeEvents = await loadActiveTraineeEventsForDate(actor.todayDateKey);
      const activeEvent = primaryTraineeEvent(activeEvents.filter((event) => traineeEventMatchesIdentity(event, [projection.directoryId, projection.orienteeId], canonicalEmployeeId)));
      const preceptorInsights = await loadDailyProgressPreceptorInsights(daily.record);
      return { item: { ...projection, activeEvent, content: { reviewType: 'daily_clinical_progress', ...daily.record, preceptorInsights } } };
    }
    const ref = trainerReviewItemRef(db, actor.employeeId, id);
    if (!ref) throw new HttpsError('invalid-argument', 'Orientee Review is invalid.');
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Orientee Review was not found.');
    const raw = snap.data() || {};
    assertTrainerProjection(actor, raw);
    const projection = trainerProjectionDto(snap);
    const [content, activeEvents] = await Promise.all([
      loadTrainerReviewSource(projection, actor),
      loadActiveTraineeEventsForDate(actor.todayDateKey),
    ]);
    const activeEvent = primaryTraineeEvent(activeEvents.filter((event) => traineeEventMatchesIdentity(event, [projection.directoryId, projection.orienteeId], canonicalEmployeeId)));
    return { item: { ...projection, activeEvent, content } };
  }

  async function handleTrainerReviewView(payload, actor) {
    const id = clean(payload?.trainerReviewId, 120);
    if (!id) throw new HttpsError('invalid-argument', 'Orientee Review is required.');
    if (id.startsWith('dcp_')) {
      const ref = dailyProgressTrainerQueue(actor.employeeId).doc(id);
      let viewedAtMs = 0;
      await db.runTransaction(async (transaction) => {
        const snap = await transaction.get(ref);
        if (!snap.exists) throw new HttpsError('not-found', 'This review is no longer pending with you.');
        const raw = snap.data() || {};
        if (normalizeEmployeeId(raw.trainerEmployeeId, canonicalEmployeeId) !== actor.employeeId) throw new HttpsError('permission-denied', 'This request belongs to another preceptor.');
        viewedAtMs = Number(raw.viewedAtMs || 0);
        if (!viewedAtMs) { viewedAtMs = Date.now(); transaction.set(ref, { viewedAtMs, updatedAtMs: Date.now() }, { merge: true }); }
      });
      return { ok: true, viewedAtMs };
    }
    const ref = trainerReviewItemRef(db, actor.employeeId, id);
    if (!ref) throw new HttpsError('invalid-argument', 'Orientee Review is required.');
    let viewedAtMs = 0;
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'Orientee Review was not found.');
      const raw = snap.data() || {};
      assertTrainerProjection(actor, raw);
      viewedAtMs = Number(raw.viewedAtMs || 0);
      if (!viewedAtMs) {
        viewedAtMs = Date.now();
        transaction.set(ref, { viewedAtMs }, { merge: true });
      }
    });
    return { ok: true, viewedAtMs };
  }

  async function handleMySpotList(actor) {
    const { trainee } = await resolveOwnTrainee(actor);
    const snap = await traineeRef(trainee.directoryId).collection('spotChecks').orderBy('historySortKey', 'desc').limit(MY_SPOT_LIST_LIMIT).get();
    const items = snap.docs.filter((document) => Number(document.data()?.workflowVersion || 0) >= SPOT_WORKFLOW_VERSION).slice(0, 20).map((document) => safeSpotOrienteeRecord(document.id, document.data() || {}));
    return { items };
  }

  async function handleMySpotDetails(payload, actor) {
    const { trainee } = await resolveOwnTrainee(actor);
    const id = clean(payload?.spotCheckId, 120);
    if (!id) throw new HttpsError('invalid-argument', 'Spot Check is required.');
    const snap = await traineeRef(trainee.directoryId).collection('spotChecks').doc(id).get();
    if (!snap.exists || Number(snap.data()?.workflowVersion || 0) < SPOT_WORKFLOW_VERSION) throw new HttpsError('not-found', 'Spot Check was not found.');
    return { item: safeSpotOrienteeRecord(snap.id, snap.data() || {}) };
  }

  async function handleRespondSpot(payload, actor) {
    const { trainee, stableKey } = await resolveOwnTrainee(actor);
    const id = clean(payload?.spotCheckId, 120);
    const comment = clean(payload?.comment, MAX_TEXT);
    if (!id) throw new HttpsError('invalid-argument', 'Spot Check is required.');
    if (comment.length < 10) throw new HttpsError('invalid-argument', 'Add a brief comment before acknowledging this Spot Check.');
    const ref = traineeRef(trainee.directoryId).collection('spotChecks').doc(id);
    const parentRef = trainees().doc(stableKey);
    const nowMs = Date.now();
    let educatorEmployeeId = '';
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      const parentSnap = await transaction.get(parentRef);
      if (!snap.exists) throw new HttpsError('not-found', 'Spot Check was not found.');
      const current = snap.data() || {};
      educatorEmployeeId = normalizeEmployeeId(current.educatorEmployeeId, canonicalEmployeeId);
      if (normalizeSpotStatus(current) !== SPOT_STATUS.PENDING_TRAINEE) throw new HttpsError('failed-precondition', 'This Spot Check is no longer awaiting your acknowledgement.');
      const parent = parentSnap.exists ? (parentSnap.data() || {}) : {};
      transaction.set(ref, { status: SPOT_STATUS.PENDING_FINAL, traineeComment: comment, traineeAcknowledgedAtMs: nowMs, updatedAtMs: nowMs }, { merge: true });
      transaction.set(parentRef, {
        ...nextSpotWorkflowCounterState(parent, SPOT_STATUS.PENDING_TRAINEE, SPOT_STATUS.PENDING_FINAL),
        ...latestSpotWorkflowPatch(parent, id, current.dateKey, SPOT_STATUS.PENDING_FINAL, nowMs),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    await Promise.all([
      notifySpot({ eventKey: `spot:${id}:trainee_response:educator`, recipientEmployeeId: educatorEmployeeId, title: 'Orientee responded to Spot Check', body: 'The orientee acknowledged the Spot Check and added a comment. Final approval is ready.', spotCheckId: id, directoryId: trainee.directoryId, status: SPOT_STATUS.PENDING_FINAL }),
      notifySpot({ eventKey: `spot:${id}:trainee_response:trainee`, recipientEmployeeId: actor.employeeId, title: 'Spot Check response submitted', body: 'Your response was submitted. The Spot Check is awaiting final approval.', spotCheckId: id, directoryId: trainee.directoryId, status: SPOT_STATUS.PENDING_FINAL }),
    ]);
    return { ok: true, status: SPOT_STATUS.PENDING_FINAL };
  }

  async function loadActiveTraineeEventsForDate(dateKey) {
    if (!isValidIsoDate(dateKey)) return [];
    const snap = await traineeEvents().where('affectedDates', 'array-contains', dateKey).limit(TRAINEE_EVENT_DAY_LIMIT + 1).get();
    if (snap.size > TRAINEE_EVENT_DAY_LIMIT) throw new HttpsError('resource-exhausted', 'Orientee Event day view exceeded the reviewed safety bound.');
    return snap.docs
      .map((document) => traineeEventDto(document.id, document.data() || {}))
      .filter((item) => item.status === 'active');
  }

  async function loadTraineeScheduleContext(trainee, dateKey) {
    const coverageDocs = await loadTodayCoverageDocs(dateKey);
    const snapshot = buildDutyRosterSnapshot(coverageDocs);
    const row = (snapshot.trainees || []).find((candidate) => rowMatchesIdentities(candidate, [trainee.orienteeId, trainee.directoryId, trainee.kfmcEmail])) || null;
    const code = clean(row?.shiftCode, 80).toUpperCase();
    return {
      matched: !!row,
      dateKey,
      shiftCode: code,
      shift: clean(row?.shift, 40),
      area: clean(row?.coverageArea || row?.category, 80),
      section: clean(row?.section, 150),
      unit: clean(row?.unit, 200),
      codeSuggestions: traineeEventCodeSuggestions(code, row?.coverageArea || row?.category, row?.shift),
    };
  }

  function validateTraineeEventPayload(payload, trainee, schedule) {
    const eventType = clean(payload?.eventType, 80).toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(TRAINEE_EVENT_TYPES, eventType)) throw new HttpsError('invalid-argument', 'Choose a recognized Orientee Event type.');
    const startDate = clean(payload?.startDate, 20);
    const endDate = clean(payload?.endDate || startDate, 20);
    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) throw new HttpsError('invalid-argument', 'Choose a valid Orientee Event date range.');
    const affectedDates = enumerateIsoDates(startDate, endDate);
    if (!affectedDates.length) throw new HttpsError('invalid-argument', `Orientee Event duration must be between 1 and ${TRAINEE_EVENT_MAX_DAYS} days.`);
    if (eventType === 'code_change' && affectedDates.length !== 1) throw new HttpsError('invalid-argument', 'Code Change is limited to one day.');
    const rawReason = String(payload?.reason ?? '').trim();
    const rawNotes = String(payload?.notes ?? '').trim();
    if (rawReason.length > MAX_TEXT || rawNotes.length > MAX_TEXT) throw new HttpsError('invalid-argument', `Reason and notes cannot exceed ${MAX_TEXT} characters.`);
    const newShiftCode = clean(payload?.newShiftCode, 80).toUpperCase().replace(/\s+/g, '');
    const requestedNewShift = clean(payload?.newShift || schedule?.shift, 40).toLowerCase();
    if (eventType === 'code_change') {
      if (!newShiftCode || !isOrienteeCode(newShiftCode)) throw new HttpsError('invalid-argument', 'Choose a valid orientee schedule code for Code Change.');
      if (!['day', 'night'].includes(requestedNewShift)) throw new HttpsError('invalid-argument', 'Choose Day or Night for the effective Code Change shift.');
      const currentShift = clean(schedule?.shift, 40).toLowerCase();
      if (schedule?.shiftCode && newShiftCode === clean(schedule.shiftCode, 80).toUpperCase() && requestedNewShift === currentShift) {
        throw new HttpsError('invalid-argument', 'Choose a different code or effective shift.');
      }
    }
    const explicitLateMinutes = eventType === 'late_coming' && payload?.lateMinutes != null;
    const minutes = explicitLateMinutes ? Number(payload.lateMinutes) : 0;
    if (explicitLateMinutes && (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)) throw new HttpsError('invalid-argument', 'Select between 1 and 1440 minutes.');
    const numericHours = explicitLateMinutes ? minutes / 60 : Number(payload?.hours || 0);
    const requiresHours = TRAINEE_EVENT_SUPPORT_TYPES.has(eventType) || TRAINEE_EVENT_TIMING_TYPES.has(eventType);
    if (requiresHours && (!Number.isFinite(numericHours) || numericHours <= 0 || numericHours > 24)) throw new HttpsError('invalid-argument', 'Hours must be greater than 0 and no more than 24.');
    const lateMinutes = eventType === 'late_coming' ? Math.max(1, Math.round(numericHours * 60)) : 0;
    const hours = eventType === 'late_coming' ? lateMinutes / 60 : requiresHours ? Math.round(numericHours * 4) / 4 : 0;
    const impactKind = traineeEventImpactKind(eventType);
    return {
      eventType,
      eventTypeLabel: TRAINEE_EVENT_TYPES[eventType],
      impactKind,
      startDate,
      endDate,
      durationDays: affectedDates.length,
      affectedDates,
      reason: rawReason,
      notes: rawNotes,
      newShiftCode: eventType === 'code_change' ? newShiftCode : '',
      originalShiftCode: clean(schedule?.shiftCode, 80),
      shift: clean(schedule?.shift, 40).toLowerCase(),
      newShift: eventType === 'code_change' ? requestedNewShift : '',
      area: clean(schedule?.area, 80),
      code: clean(payload?.code, 80),
      hours, lateMinutes,
      stableKey: stableTraineeKey(trainee.directoryId),
    };
  }

  function traineeEventLockRefs(stableKey, affectedDates, impactKind) {
    if (!['unavailable', 'code_change'].includes(impactKind)) return [];
    return affectedDates.map((dateKey) => traineeEventLocks().doc(`${stableKey}_${dateKey}_schedule`));
  }

  async function handleTraineeEventFormContext(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    const dateKey = isValidIsoDate(payload?.dateKey) ? clean(payload.dateKey, 20) : todayIsoRiyadh();
    const [schedule, activeEvents] = await Promise.all([
      loadTraineeScheduleContext(trainee, dateKey),
      loadActiveTraineeEventsForDate(dateKey),
    ]);
    return {
      trainee,
      schedule,
      activeEvents: activeEvents.filter((item) => traineeEventMatchesIdentity(item, [trainee.directoryId, trainee.orienteeId, trainee.kfmcEmail], canonicalEmployeeId)),
    };
  }

  async function loadEventsForTrainee(directoryId) {
    const snap = await traineeEvents().where('directoryId', '==', clean(directoryId, 300)).limit(TRAINEE_EVENT_LIST_LIMIT + 1).get();
    if (snap.size > TRAINEE_EVENT_LIST_LIMIT) throw new HttpsError('resource-exhausted', 'Orientee Event history exceeded the reviewed safety bound.');
    return snap.docs
      .map((document) => traineeEventDto(document.id, document.data() || {}))
      .sort((left, right) => right.startDate.localeCompare(left.startDate) || right.updatedAtMs - left.updatedAtMs);
  }

  async function handleTraineeEventList(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    const items = await loadEventsForTrainee(trainee.directoryId);
    const startDate = clean(payload?.startDate, 20);
    const endDate = clean(payload?.endDate, 20);
    const eventType = clean(payload?.eventType, 80).toLowerCase();
    const status = clean(payload?.status, 40).toLowerCase();
    return {
      trainee,
      items: items.filter((item) => {
        if (eventType && eventType !== 'all' && item.eventType !== eventType) return false;
        if (status && status !== 'all' && item.status !== status) return false;
        if (startDate && item.endDate < startDate) return false;
        if (endDate && item.startDate > endDate) return false;
        return true;
      }),
    };
  }

  async function handleTraineeEventDayStatus(payload) {
    const dateKey = isValidIsoDate(payload?.dateKey) ? clean(payload.dateKey, 20) : todayIsoRiyadh();
    const items = await loadActiveTraineeEventsForDate(dateKey);
    return { dateKey, items };
  }

  async function handleSaveTraineeEvent(payload, actor) {
    if (actor?.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only. Exit preview mode to manage Orientee Events.');
    const { trainee } = await getOrientee(payload?.directoryId);
    const clientRequestId = clean(payload?.clientRequestId, 200);
    if (!clientRequestId) throw new HttpsError('invalid-argument', 'Orientee Event request ID is required.');
    const requestedEventId = clean(payload?.eventId, 120);
    const dateForSchedule = clean(payload?.startDate, 20);
    const schedule = await loadTraineeScheduleContext(trainee, dateForSchedule);
    const validated = validateTraineeEventPayload(payload, trainee, schedule);
    const eventId = requestedEventId || deterministicTraineeEventId(actor.uid, clientRequestId);
    const ref = traineeEvents().doc(eventId);
    const nowMs = Date.now();

    await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(ref);
      const current = existing.exists ? (existing.data() || {}) : null;
      if (requestedEventId && !existing.exists) throw new HttpsError('not-found', 'Orientee Event was not found.');
      if (clean(current?.source, 80) === 'trainee_attendance' || current?.immutableProjection === true) throw new HttpsError('failed-precondition', 'Attendance-linked Early Leave is managed from Orientee Attendance.');
      if (current && clean(current.directoryId, 300) !== trainee.directoryId) throw new HttpsError('permission-denied', 'Orientee Event belongs to another orientee.');
      if (current && clean(current.status, 40).toLowerCase() === 'cancelled') throw new HttpsError('failed-precondition', 'Cancelled Orientee Events cannot be edited.');
      const expectedRevision = Number(payload?.expectedRevision || 0);
      if (current && expectedRevision && Number(current.revision || 1) !== expectedRevision) throw new HttpsError('aborted', 'Orientee Event changed. Refresh before saving again.');
      if (!requestedEventId && current) {
        if (clean(current.clientRequestId, 200) === clientRequestId) return;
        throw new HttpsError('already-exists', 'Orientee Event request ID already exists.');
      }
      const oldImpact = current ? traineeEventImpactKind(current.eventType) : 'other';
      const oldDates = current && clean(current.status, 40).toLowerCase() === 'active' ? (Array.isArray(current.affectedDates) ? current.affectedDates : []) : [];
      const oldLocks = traineeEventLockRefs(validated.stableKey, oldDates, oldImpact);
      const newLocks = traineeEventLockRefs(validated.stableKey, validated.affectedDates, validated.impactKind);
      const lockMap = new Map([...oldLocks, ...newLocks].map((lockRef) => [lockRef.path, lockRef]));
      const lockSnaps = await Promise.all(Array.from(lockMap.values()).map((lockRef) => transaction.get(lockRef)));
      for (const lockSnap of lockSnaps) {
        const owner = lockSnap.exists ? clean(lockSnap.data()?.eventId, 120) : '';
        if (owner && owner !== eventId && newLocks.some((lockRef) => lockRef.path === lockSnap.ref.path)) {
          throw new HttpsError('already-exists', 'Another schedule-impacting Orientee Event already exists on one of the selected dates.');
        }
      }
      const revision = current ? Math.max(1, Number(current.revision || 1)) + 1 : 1;
      const record = {
        schemaVersion: 1,
        directoryId: trainee.directoryId,
        stableKey: validated.stableKey,
        orienteeId: trainee.orienteeId,
        traineeName: trainee.displayName,
        traineeEmail: trainee.kfmcEmail,
        eventType: validated.eventType,
        eventTypeLabel: validated.eventTypeLabel,
        impactKind: validated.impactKind,
        status: 'active',
        startDate: validated.startDate,
        endDate: validated.endDate,
        durationDays: validated.durationDays,
        affectedDates: validated.affectedDates,
        originalShiftCode: validated.originalShiftCode,
        newShiftCode: validated.newShiftCode,
        shift: validated.shift,
        newShift: validated.newShift,
        area: validated.area,
        code: validated.code,
        hours: validated.hours,
        lateMinutes: validated.lateMinutes,
        reason: validated.reason,
        notes: validated.notes,
        clientRequestId,
        revision,
        createdAtMs: current ? Number(current.createdAtMs || nowMs) : nowMs,
        createdByUid: current ? clean(current.createdByUid, 200) : actor.uid,
        createdByEmployeeId: current ? clean(current.createdByEmployeeId, 120) : actor.employeeId,
        createdByName: current ? clean(current.createdByName, 250) : actor.name,
        updatedAtMs: nowMs,
        updatedByUid: actor.uid,
        updatedByEmployeeId: actor.employeeId,
        updatedByName: actor.name,
        cancelledAtMs: 0,
        cancelledByUid: '',
        cancelledByEmployeeId: '',
        cancelledByName: '',
        createdAt: current?.createdAt || admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      if (current) transaction.set(ref, record, { merge: false }); else transaction.create(ref, record);
      transaction.create(traineeEventAudits().doc(`${eventId}_${String(revision).padStart(4, '0')}`), {
        schemaVersion: 1, recordType: 'trainee_event_audit', action: current ? 'update' : 'create', eventId, revision,
        directoryId: trainee.directoryId, orienteeId: trainee.orienteeId, eventType: validated.eventType,
        startDate: validated.startDate, endDate: validated.endDate, status: 'active', changedAtMs: nowMs,
        changedAt: admin.firestore.FieldValue.serverTimestamp(), changedByUid: actor.uid,
        changedByEmployeeId: actor.employeeId, changedByName: actor.name,
      });
      for (const lockRef of oldLocks) {
        if (!newLocks.some((candidate) => candidate.path === lockRef.path)) transaction.delete(lockRef);
      }
      for (const lockRef of newLocks) {
        transaction.set(lockRef, { schemaVersion: 1, eventId, directoryId: trainee.directoryId, dateKey: lockRef.id.split('_').slice(-2, -1)[0] || '', impactKind: validated.impactKind, updatedAtMs: nowMs }, { merge: false });
      }
    });
    return { ok: true, eventId };
  }

  async function handleCancelTraineeEvent(payload, actor) {
    if (actor?.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only. Exit preview mode to manage Orientee Events.');
    const eventId = clean(payload?.eventId, 120);
    const rawReason = String(payload?.reason ?? '').trim();
    if (!eventId) throw new HttpsError('invalid-argument', 'Orientee Event is required.');
    if (rawReason.length < 5 || rawReason.length > MAX_TEXT) throw new HttpsError('invalid-argument', 'Cancellation reason must be 5 to 4000 characters.');
    const ref = traineeEvents().doc(eventId);
    const nowMs = Date.now();
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists) throw new HttpsError('not-found', 'Orientee Event was not found.');
      const current = snap.data() || {};
      if (clean(current.source, 80) === 'trainee_attendance' || current.immutableProjection === true) throw new HttpsError('failed-precondition', 'Attendance-linked Early Leave is managed from Orientee Attendance.');
      if (clean(current.status, 40).toLowerCase() === 'cancelled') throw new HttpsError('failed-precondition', 'Orientee Event is already cancelled.');
      const expectedRevision = Number(payload?.expectedRevision || 0);
      if (expectedRevision && Number(current.revision || 1) !== expectedRevision) throw new HttpsError('aborted', 'Orientee Event changed. Refresh before cancelling.');
      const revision = Math.max(1, Number(current.revision || 1)) + 1;
      const locks = traineeEventLockRefs(clean(current.stableKey, 120), Array.isArray(current.affectedDates) ? current.affectedDates : [], traineeEventImpactKind(current.eventType));
      await Promise.all(locks.map((lockRef) => transaction.get(lockRef)));
      transaction.set(ref, {
        status: 'cancelled', revision, cancellationReason: rawReason, cancelledAtMs: nowMs,
        cancelledAt: admin.firestore.FieldValue.serverTimestamp(), cancelledByUid: actor.uid,
        cancelledByEmployeeId: actor.employeeId, cancelledByName: actor.name,
        updatedAtMs: nowMs, updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedByUid: actor.uid, updatedByEmployeeId: actor.employeeId, updatedByName: actor.name,
      }, { merge: true });
      transaction.create(traineeEventAudits().doc(`${eventId}_${String(revision).padStart(4, '0')}`), {
        schemaVersion: 1, recordType: 'trainee_event_audit', action: 'cancel', eventId, revision,
        directoryId: clean(current.directoryId, 300), orienteeId: clean(current.orienteeId, 120), eventType: clean(current.eventType, 80),
        startDate: clean(current.startDate, 20), endDate: clean(current.endDate, 20), status: 'cancelled', cancellationReason: rawReason,
        changedAtMs: nowMs, changedAt: admin.firestore.FieldValue.serverTimestamp(), changedByUid: actor.uid,
        changedByEmployeeId: actor.employeeId, changedByName: actor.name,
      });
      for (const lockRef of locks) transaction.delete(lockRef);
    });
    return { ok: true, cancelled: true };
  }

  function normalizeReportPeriods(payload) {
    const input = Array.isArray(payload?.periods) ? payload.periods.slice(0, TRAINEE_EVENT_MAX_REPORT_PERIODS) : [];
    if (!input.length) throw new HttpsError('invalid-argument', 'Add at least one report period.');
    return input.map((period, index) => {
      const startDate = clean(period?.startDate, 20);
      const endDate = clean(period?.endDate, 20);
      const diff = isoDateDiffDays(startDate, endDate);
      if (diff < 0 || diff + 1 > TRAINEE_EVENT_MAX_REPORT_DAYS) throw new HttpsError('invalid-argument', `Report period ${index + 1} must be between 1 and ${TRAINEE_EVENT_MAX_REPORT_DAYS} days.`);
      return { id: clean(period?.id, 80) || `period_${index + 1}`, startDate, endDate };
    });
  }

  async function handleTraineeEventReport(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    const periods = normalizeReportPeriods(payload);
    const eventType = clean(payload?.eventType, 80).toLowerCase();
    if (eventType && eventType !== 'all' && !Object.prototype.hasOwnProperty.call(TRAINEE_EVENT_TYPES, eventType)) {
      throw new HttpsError('invalid-argument', 'Choose a recognized Orientee Event type.');
    }
    const includeCancelled = payload?.includeCancelled === true;
    const allItems = await loadEventsForTrainee(trainee.directoryId);
    const items = allItems.filter((item) => {
      if (!includeCancelled && item.status === 'cancelled') return false;
      if (eventType && eventType !== 'all' && item.eventType !== eventType) return false;
      return periods.some((period) => item.endDate >= period.startDate && item.startDate <= period.endDate);
    });
    const periodSummaries = periods.map((period) => {
      const periodItems = items.filter((item) => item.endDate >= period.startDate && item.startDate <= period.endDate);
      const affectedDays = new Set(periodItems.flatMap((item) => (item.affectedDates || []).filter((dateKey) => dateKey >= period.startDate && dateKey <= period.endDate)));
      return {
        ...period,
        eventCount: periodItems.length,
        affectedDayCount: affectedDays.size,
        unavailableDayCount: new Set(periodItems.filter((item) => item.impactKind === 'unavailable').flatMap((item) => (item.affectedDates || []).filter((dateKey) => dateKey >= period.startDate && dateKey <= period.endDate))).size,
      };
    });
    const typeTotals = {};
    items.forEach((item) => { typeTotals[item.eventType] = Number(typeTotals[item.eventType] || 0) + 1; });
    return {
      trainee,
      periods,
      items,
      summary: {
        eventCount: items.length,
        activeCount: items.filter((item) => item.status === 'active').length,
        cancelledCount: items.filter((item) => item.status === 'cancelled').length,
        totalAffectedDays: new Set(items.flatMap((item) => item.affectedDates || [])).size,
        unavailableDays: new Set(items.filter((item) => item.impactKind === 'unavailable').flatMap((item) => item.affectedDates || [])).size,
        typeTotals,
      },
      periodSummaries,
      generatedAtMs: Date.now(),
    };
  }

  async function handleTraineeEventOverviewReport(payload, actor) {
    const periods = normalizeReportPeriods(payload);
    const directorySnap = await db.collection('orienteeDirectory').limit(TRAINEE_EVENT_OVERVIEW_TRAINEE_LIMIT + 1).get();
    if (directorySnap.size > TRAINEE_EVENT_OVERVIEW_TRAINEE_LIMIT) throw new HttpsError('resource-exhausted', 'Active orientee directory exceeded the reviewed report safety bound.');
    const trainees = directorySnap.docs
      .map((document) => toOrienteeDto(document))
      .filter((trainee) => trainee.orienteeActive)
      .sort((left, right) => left.displayName.localeCompare(right.displayName) || left.orienteeId.localeCompare(right.orienteeId));

    const minStart = periods.reduce((value, period) => value && value < period.startDate ? value : period.startDate, '');
    const maxEnd = periods.reduce((value, period) => value && value > period.endDate ? value : period.endDate, '');
    const earliestPossibleStart = addIsoDays(minStart, -(TRAINEE_EVENT_MAX_DAYS - 1));
    const eventSnap = await traineeEvents()
      .where('startDate', '>=', earliestPossibleStart)
      .where('startDate', '<=', maxEnd)
      .limit(TRAINEE_EVENT_OVERVIEW_EVENT_LIMIT + 1)
      .get();
    if (eventSnap.size > TRAINEE_EVENT_OVERVIEW_EVENT_LIMIT) throw new HttpsError('resource-exhausted', 'Orientee Event report exceeded the reviewed event safety bound.');

    const eventTypes = Object.keys(TRAINEE_EVENT_TYPES);
    const blankTotals = () => Object.fromEntries(eventTypes.map((type) => [type, 0]));
    const relevant = eventSnap.docs
      .map((document) => traineeEventDto(document.id, document.data() || {}))
      .filter((item) => item.status === 'active')
      .filter((item) => Object.prototype.hasOwnProperty.call(TRAINEE_EVENT_TYPES, item.eventType))
      .filter((item) => periods.some((period) => item.endDate >= period.startDate && item.startDate <= period.endDate));

    const byDirectory = new Map();
    const summaryTypeTotals = blankTotals();
    for (const item of relevant) {
      const directoryId = clean(item.directoryId, 300);
      if (!directoryId) continue;
      if (!byDirectory.has(directoryId)) byDirectory.set(directoryId, { eventCount: 0, lateMinutes: 0, typeTotals: blankTotals() });
      const bucket = byDirectory.get(directoryId);
      bucket.eventCount += 1;
      bucket.lateMinutes += item.lateMinutes || 0;
      bucket.typeTotals[item.eventType] = Number(bucket.typeTotals[item.eventType] || 0) + 1;
      summaryTypeTotals[item.eventType] = Number(summaryTypeTotals[item.eventType] || 0) + 1;
    }

    const rows = trainees.map((trainee) => {
      const bucket = byDirectory.get(trainee.directoryId) || { eventCount: 0, lateMinutes: 0, typeTotals: blankTotals() };
      return {
        trainee,
        trainingMonths: elapsedTrainingMonths(trainee.startDate, actor.todayDateKey),
        eventCount: bucket.eventCount,
        lateMinutes: bucket.lateMinutes,
        typeTotals: bucket.typeTotals,
      };
    });

    return {
      periods,
      rows,
      summary: {
        traineeCount: rows.length,
        eventCount: relevant.length,
        typeTotals: summaryTypeTotals,
      },
      asOfDate: actor.todayDateKey,
      generatedAtMs: Date.now(),
    };
  }

  async function handleTraineeEventHome(actor) {
    const dateKey = actor.todayDateKey || todayIsoRiyadh();
    const activeEvents = await loadActiveTraineeEventsForDate(dateKey);
    const effective = normalizeRole(actor?.data?.effectivePersonType);
    if (actor.role === 'orientee' || effective === 'orientee') {
      const { trainee } = await resolveOwnTrainee(actor);
      const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, [trainee.directoryId, trainee.orienteeId, trainee.kfmcEmail], canonicalEmployeeId));
      return { dateKey, selfEvent: primaryTraineeEvent(matching), traineeEvents: [] };
    }
    const coverageDocs = await loadTodayCoverageDocs(dateKey);
    const dutySnapshot = applyTraineeEventsToDutySnapshot(buildDutyRosterSnapshot(coverageDocs), activeEvents, canonicalEmployeeId);
    const authority = await readEffectivePreceptorAuthority(dateKey);
    const assigned = [];
    for (const row of dutySnapshot.trainees || []) {
      const rowId = normalizeEmployeeId(row?.employeeId, canonicalEmployeeId);
      const relationship = uniqueEffectiveRelationship(authority, rowId);
      if (relationship && normalizeEmployeeId(relationship.trainerEmployeeId, canonicalEmployeeId) === actor.employeeId) {
        const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, [row?.employeeId, ...(row?.identities || []), row?.email], canonicalEmployeeId));
        assigned.push({ orienteeId: rowId || clean(row?.employeeId, 120), displayName: clean(row?.displayName, 250), event: primaryTraineeEvent(matching) });
      }
    }
    return { dateKey, selfEvent: null, traineeEvents: assigned.filter((item) => item.event) };
  }

  async function loadHistory(directoryId, cursorKey) {
    const ref = traineeRef(directoryId).collection('spotChecks');
    let query = ref.orderBy('historySortKey', 'desc').limit(HISTORY_LIMIT);
    const cursor = clean(cursorKey, 180);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    const items = snapshot.docs.map((document) => spotCheckSummary(document.id, document.data() || {}));
    const lastRaw = snapshot.size === HISTORY_LIMIT && snapshot.docs.length
      ? (snapshot.docs[snapshot.docs.length - 1].data() || {})
      : null;
    return {
      items,
      nextCursorKey: lastRaw ? clean(lastRaw.historySortKey, 180) || null : null,
    };
  }

  async function handleRecent(actor) {
    const [snapshot, activeEvents] = await Promise.all([
      trainees().orderBy('lastSpotCheckAtMs', 'desc').limit(RECENT_LIMIT).get(),
      loadActiveTraineeEventsForDate(actor.todayDateKey),
    ]);
    return { items: snapshot.docs.map((document) => {
      const summary = summaryDto(document);
      const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, [summary.directoryId, summary.orienteeId, summary.kfmcEmail], canonicalEmployeeId));
      return { ...summary, activeEvent: primaryTraineeEvent(matching) };
    }) };
  }

  async function handleSpotProgress(actor) {
    const [snapshot, activeEvents] = await Promise.all([
      trainees().orderBy('latestSpotCheckUpdatedAtMs', 'desc').limit(SPOT_PROGRESS_LIMIT).get(),
      loadActiveTraineeEventsForDate(actor.todayDateKey),
    ]);
    return {
      trainees: snapshot.docs
        .map(summaryDto)
        .filter((item) => item.workflowV2SpotCheckCount > 0)
        .map((item) => ({
          ...item,
          activeEvent: primaryTraineeEvent(activeEvents.filter((event) => traineeEventMatchesIdentity(event, [item.directoryId, item.orienteeId, item.kfmcEmail], canonicalEmployeeId))),
        })),
    };
  }

  async function handleHome(actor) {
    const [dutySnapshot, recentSnapshot, activeEvents] = await Promise.all([
      operationalDutySnapshot(actor),
      trainees().orderBy('lastSpotCheckAtMs', 'desc').limit(RECENT_LIMIT).get(),
      loadActiveTraineeEventsForDate(actor.todayDateKey),
    ]);
    const effectiveDutySnapshot = applyTraineeEventsToDutySnapshot(dutySnapshot, activeEvents, canonicalEmployeeId);
    return {
      todayDateKey: actor.todayDateKey,
      onDutyTrainees: buildOnDutyTraineeOptions(effectiveDutySnapshot, actor.todayDateKey).map((option) => {
        const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, [option.rosterIdentity, option.email], canonicalEmployeeId));
        return { ...option, activeEvent: primaryTraineeEvent(matching) };
      }),
      recent: recentSnapshot.docs.map((document) => {
        const summary = summaryDto(document);
        const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, [summary.directoryId, summary.orienteeId, summary.kfmcEmail], canonicalEmployeeId));
        return { ...summary, activeEvent: primaryTraineeEvent(matching) };
      }),
    };
  }

  async function handleDutyContext(payload, actor) {
    const dateKey = clean(payload?.dateKey, 20) || actor.todayDateKey;
    if (!isValidIsoDate(dateKey) || dateKey > actor.todayDateKey) throw new HttpsError('invalid-argument', 'Select a valid clinical date, not in the future.');
    const [{ trainee }, dutySnapshot, activeEvents] = await Promise.all([
      getOrientee(payload?.directoryId),
      operationalDutySnapshot(actor, dateKey),
      loadActiveTraineeEventsForDate(dateKey),
    ]);
    const identities = [trainee.orienteeId, trainee.directoryId, trainee.kfmcEmail];
    const effective = applyTraineeEventsToDutySnapshot(dutySnapshot, activeEvents, canonicalEmployeeId);
    const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, identities, canonicalEmployeeId));
    return { context: { ...buildDutyContextForTrainee(effective, identities, dateKey), activeEvent: primaryTraineeEvent(matching) } };
  }

  async function resolveUniqueOrienteeAliasByEmployeeIdentity(searchText) {
    const compact = clean(searchText, 150).replace(/\s+/g, '');
    if (!/^(?:A)?\d+$/i.test(compact)) return null;
    const normalized = normalizeEmployeeId(compact, canonicalEmployeeId);
    if (!normalized) return null;

    const employeeSnapshot = await db.collection('employees')
      .where('employeeIdNormalized', '==', normalized)
      .limit(2)
      .get();
    if (employeeSnapshot.size !== 1) return null;

    const employee = employeeSnapshot.docs[0].data() || {};
    const email = cleanEmail(employee.kfmcEmail || employee.email || employee.workEmail || employee.staffProfile?.email);
    if (!email) return null;

    const orienteeSnapshot = await db.collection('orienteeDirectory')
      .where('kfmcEmail', '==', email)
      .limit(2)
      .get();
    const active = orienteeSnapshot.docs
      .map((document) => ({ document, value: toOrienteeDto(document) }))
      .filter(({ value }) => value.orienteeActive && value.kfmcEmail === email);
    return active.length === 1 ? active[0].value : null;
  }

  async function handleSearch(payload, actor) {
    const searchText = clean(payload?.query, 150);
    const token = searchText.toLowerCase().replace(/\s+/g, ' ').trim().split(' ')[0];
    if (token.length < 2) return { items: [] };
    const rows = new Map();
    const exact = await db.collection('orienteeDirectory').doc(searchText).get();
    if (exact.exists) {
      const value = toOrienteeDto(exact);
      if (value.orienteeActive) rows.set(value.directoryId, value);
    }
    if (!rows.size) {
      const snapshot = await db.collection('orienteeDirectory').where('searchTokens', 'array-contains', token).limit(SEARCH_LIMIT).get();
      snapshot.docs.forEach((document) => {
        const value = toOrienteeDto(document);
        if (value.orienteeActive) rows.set(value.directoryId, value);
      });
    }
    if (!rows.size) {
      const alias = await resolveUniqueOrienteeAliasByEmployeeIdentity(searchText);
      if (alias) rows.set(alias.directoryId, alias);
    }
    const activeEvents = await loadActiveTraineeEventsForDate(actor.todayDateKey);
    return { items: Array.from(rows.values()).slice(0, SEARCH_LIMIT).map((value) => ({
      ...value,
      activeEvent: primaryTraineeEvent(activeEvents.filter((item) => traineeEventMatchesIdentity(item, [value.directoryId, value.orienteeId, value.kfmcEmail], canonicalEmployeeId))),
    })) };
  }

  async function handleTrainee(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    const [summaryDocument, activeEvents] = await Promise.all([
      traineeRef(trainee.directoryId).get(),
      loadActiveTraineeEventsForDate(todayIsoRiyadh()),
    ]);
    const matching = activeEvents.filter((item) => traineeEventMatchesIdentity(item, [trainee.directoryId, trainee.orienteeId, trainee.kfmcEmail], canonicalEmployeeId));
    return {
      trainee: { ...trainee, activeEvent: primaryTraineeEvent(matching) },
      summary: summaryDocument.exists ? { ...summaryDto(summaryDocument), activeEvent: primaryTraineeEvent(matching) } : null,
      history: [],
      nextCursorKey: null,
    };
  }

  async function handleHistory(payload) {
    const { trainee } = await getOrientee(payload?.directoryId);
    return loadHistory(trainee.directoryId, payload?.cursorKey);
  }

  async function handleDetails(payload, actor) {
    const { trainee } = await getOrientee(payload?.directoryId);
    const spotCheckId = clean(payload?.spotCheckId, 120);
    if (!spotCheckId) throw new HttpsError('invalid-argument', 'Spot Check ID is required.');
    const document = await traineeRef(trainee.directoryId).collection('spotChecks').doc(spotCheckId).get();
    if (!document.exists) throw new HttpsError('not-found', 'Spot Check was not found.');
    const raw = document.data() || {};
    return { item: detailsDto(document.id, raw), canFinalize: !actor?.viewAsPreview && canFinalizeSpot(actor, raw), canDelete: !actor?.viewAsPreview && isSpotHubAdmin(actor) };
  }

  function validateSubmit(payload) {
    const directoryId = clean(payload?.directoryId, 300);
    const clientRequestId = clean(payload?.clientRequestId, 200);
    const dateKey = clean(payload?.dateKey, 20);
    if (!directoryId || !clientRequestId || !isValidIsoDate(dateKey)) {
      throw new HttpsError('invalid-argument', 'Orientee, request ID, and date are required.');
    }
    if (Number(payload?.templateVersion) !== TEMPLATE_VERSION) throw new HttpsError('failed-precondition', 'Spot Check template version is not supported.');
    const workflowVersion = Number(payload?.workflowVersion || 1) >= SPOT_WORKFLOW_VERSION ? SPOT_WORKFLOW_VERSION : 1;
    const responses = sanitizeResponses(payload?.responses);
    const rawDecision = clean(payload?.decision, 20).toLowerCase();
    if (workflowVersion < SPOT_WORKFLOW_VERSION && !Object.keys(responses).length) throw new HttpsError('invalid-argument', 'Assess at least one checklist item.');
    if (workflowVersion < SPOT_WORKFLOW_VERSION && rawDecision !== 'approved' && rawDecision !== 'rejected') throw new HttpsError('invalid-argument', 'Approve or Reject is required.');
    const decision = rawDecision === 'rejected' ? 'rejected' : 'approved';
    const workloadHandled = clampInteger(payload?.workloadHandled, 0, 1000, 0);
    const workloadTotal = clampInteger(payload?.workloadTotal, 0, 1000, 0);
    if (workloadHandled > workloadTotal) throw new HttpsError('invalid-argument', 'Patients handled cannot exceed total assignment.');
    const totalMonths = clampInteger(payload?.totalMonths, 0, 240, 0);
    const level = clean(payload?.level, 40).toLowerCase();
    const educatorComments = clean(payload?.educatorComments, MAX_TEXT);
    const preceptorRecommendations = clean(payload?.preceptorRecommendations, MAX_TEXT);
    const precepteeRecommendations = clean(payload?.precepteeReflectionStatus, MAX_TEXT);
    if (workflowVersion >= SPOT_WORKFLOW_VERSION) {
      if (!SPOT_LEVELS.has(level)) throw new HttpsError('invalid-argument', 'Select the orientee level.');
      if (![educatorComments, preceptorRecommendations, precepteeRecommendations].some((value) => value.length >= 10)) throw new HttpsError('invalid-argument', 'Add at least one comment or recommendation before submitting this Spot Check.');
    }
    return { directoryId, clientRequestId, dateKey, workflowVersion, responses, decision, workloadHandled, workloadTotal, totalMonths, level, educatorComments, preceptorRecommendations, precepteeRecommendations };
  }

  async function handlePlanSpotDate(payload, actor) {
    if (actor?.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only.');
    const { trainee } = await getOrientee(payload?.directoryId);
    const plannedDateKey = clean(payload?.plannedDateKey, 20);
    if (!isValidIsoDate(plannedDateKey) || (trainee.startDate && plannedDateKey < trainee.startDate) ||
        (trainee.finishDate && plannedDateKey > trainee.finishDate)) {
      throw new HttpsError('invalid-argument', 'Scheduled date must be within the orientee training period.');
    }
    return createAssessmentPlan({ db, kind: 'spot_check', directoryId: trainee.directoryId, plannedDateKey, actor, firestore: admin.firestore });
  }

  async function handleSubmit(payload, actor) {
    if (actor?.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only. Exit preview mode to submit a Spot Check.');
    const validated = validateSubmit(payload);
    if (validated.dateKey > actor.todayDateKey) throw new HttpsError('invalid-argument', 'Spot Check cannot be submitted for a future date.');
    const scheduleMode = resolveSubmissionSchedule(payload, 'spot_check', validated.dateKey, actor.todayDateKey);
    if (!scheduleMode.allowed) throw new HttpsError('failed-precondition', scheduleMode.reason);
    const scheduleRef = scheduleMode.mode === 'scheduled' ? assessmentScheduleRef(db, scheduleMode.scheduleId) : null;
    const [{ trainee }, dutySnapshot, activeEvents, planSnap] = await Promise.all([
      getOrientee(validated.directoryId),
      operationalDutySnapshot(actor, validated.dateKey),
      loadActiveTraineeEventsForDate(validated.dateKey),
      scheduleRef ? scheduleRef.get() : Promise.resolve(null),
    ]);
    if (scheduleRef && (!planSnap.exists || !verifyAssessmentPlan(planSnap.data(), { kind: 'spot_check', directoryId: trainee.directoryId, actualDateKey: validated.dateKey, todayDateKey: actor.todayDateKey }))) {
      throw new HttpsError('failed-precondition', 'The evaluation date must fall within two days of the confirmed scheduled date.');
    }
    const identities = [trainee.orienteeId, trainee.directoryId, trainee.kfmcEmail];
    const matchingTraineeEvents = activeEvents.filter((item) => traineeEventMatchesIdentity(item, identities, canonicalEmployeeId));
    const blockingTraineeEvent = primaryTraineeEvent(matchingTraineeEvents.filter((item) => item.impactKind === 'unavailable'));
    if (blockingTraineeEvent) throw new HttpsError('failed-precondition', `Spot Check is unavailable while ${blockingTraineeEvent.eventTypeLabel || 'a Orientee Event'} is active.`);
    const dutyContext = buildDutyContextForTrainee(applyTraineeEventsToDutySnapshot(dutySnapshot, matchingTraineeEvents, canonicalEmployeeId), identities, validated.dateKey);
    const strictDutyContext = Number(payload?.dutyContextVersion) === DUTY_CONTEXT_VERSION;
    const controlled = {
      shift: resolveControlledDutyChoice({ value: payload?.shift, options: dutyContext.shiftOptions, preferred: dutyContext.shift, strict: strictDutyContext, fieldLabel: 'Shift', HttpsError }),
      section: resolveControlledDutyChoice({ value: payload?.section, options: dutyContext.sectionOptions, preferred: dutyContext.section, strict: strictDutyContext, fieldLabel: 'Section', HttpsError }),
      category: resolveControlledDutyChoice({ value: payload?.category, options: dutyContext.categoryOptions, preferred: dutyContext.category, strict: strictDutyContext, fieldLabel: 'Category', HttpsError }),
      unit: resolveControlledDutyChoice({ value: payload?.unit, options: dutyContext.unitOptions, preferred: dutyContext.unit, strict: strictDutyContext, fieldLabel: 'Unit', HttpsError }),
    };
    const requestedPreceptorId = clean(payload?.preceptorEmployeeId, 120);
    const requestedPreceptorEmail = cleanEmail(payload?.preceptorEmail);
    const preceptor = requestedPreceptorId
      ? dutyContext.preceptorCandidates.find((row) => clean(row.employeeId, 120).toLowerCase() === requestedPreceptorId.toLowerCase())
      : requestedPreceptorEmail
        ? dutyContext.preceptorCandidates.find((row) => cleanEmail(row.email) === requestedPreceptorEmail)
        : null;
    if (strictDutyContext && requestedPreceptorId && !preceptor) throw new HttpsError('invalid-argument', 'Preceptor must match the selected clinical date roster.');
    const canonicalPayload = {
      ...payload,
      dutyContextVersion: strictDutyContext ? DUTY_CONTEXT_VERSION : 0,
      ...controlled,
      preceptorEmployeeId: preceptor?.employeeId || (strictDutyContext ? '' : requestedPreceptorId),
      preceptorName: preceptor?.displayName || (strictDutyContext ? '' : clean(payload?.preceptorName, 250)),
      preceptorEmail: preceptor?.email || (strictDutyContext ? '' : requestedPreceptorEmail),
    };
    const stableKey = stableTraineeKey(trainee.directoryId);
    const parentRef = trainees().doc(stableKey);
    const spotCheckId = deterministicSpotCheckId(actor.uid, validated.clientRequestId);
    const checkRef = parentRef.collection('spotChecks').doc(spotCheckId);
    const requestFingerprint = submitFingerprint(validated, canonicalPayload);
    const workflowV2 = validated.workflowVersion >= SPOT_WORKFLOW_VERSION;
    const observedAtMs = Date.now();
    const checkHistorySortKey = historySortKey(observedAtMs, spotCheckId);
    const workloadPercent = validated.workloadTotal > 0
      ? Math.min(100, Math.round((validated.workloadHandled / validated.workloadTotal) * 100))
      : 0;
    const doneCount = Object.values(validated.responses).filter((item) => item.state === 'done').length;
    const reviewCount = Object.values(validated.responses).filter((item) => item.state === 'review').length;

    let duplicate = false;
    await db.runTransaction(async (transaction) => {
      const [existing, verifiedPlan] = await Promise.all([transaction.get(checkRef), scheduleRef ? transaction.get(scheduleRef) : Promise.resolve(null)]);
      if (scheduleRef && (!verifiedPlan.exists || !verifyAssessmentPlan(verifiedPlan.data(), { kind: 'spot_check', directoryId: trainee.directoryId, actualDateKey: validated.dateKey, todayDateKey: actor.todayDateKey }))) throw new HttpsError('failed-precondition', 'Scheduled assessment changed; refresh and retry.');
      if (existing.exists) {
        const existingData = existing.data() || {};
        if (clean(existingData.requestFingerprint, 100) !== requestFingerprint) {
          throw new HttpsError('already-exists', 'This Spot Check request ID was already used with different content.');
        }
        duplicate = true;
        return;
      }
      const summarySnapshot = await transaction.get(parentRef);
      const current = summarySnapshot.exists ? (summarySnapshot.data() || {}) : {};
      const next = workflowV2 ? {} : buildNextSummaryState({
        current,
        responses: validated.responses,
        dateKey: validated.dateKey,
        spotCheckId,
        observedAtMs,
        workloadPercent,
      });
      const workflowProgress = workflowV2 ? nextSpotWorkflowCounterState(current, '', SPOT_STATUS.PENDING_TRAINEE) : null;
      const check = {
        schemaVersion: workflowV2 ? 2 : 1,
        ...(workflowV2 ? { workflowVersion: SPOT_WORKFLOW_VERSION, status: SPOT_STATUS.PENDING_TRAINEE } : {}),
        templateVersion: TEMPLATE_VERSION,
        dutyContextVersion: canonicalPayload.dutyContextVersion || 0,
        directoryId: trainee.directoryId,
        stableKey,
        precepteeId: trainee.orienteeId,
        precepteeName: trainee.displayName,
        precepteeEmail: trainee.kfmcEmail,
        educatorEmployeeId: actor.employeeId,
        educatorName: actor.name,
        educatorEmail: actor.email,
        accessReason: actor.accessReason,
        preceptorEmployeeId: preceptor?.employeeId || '',
        preceptorName: preceptor?.displayName || '',
        preceptorEmail: preceptor?.email || '',
        dateKey: validated.dateKey,
        ...(scheduleRef ? { plannedDateKey: clean(planSnap.data()?.plannedDateKey, 20), scheduleId: scheduleRef.id } : {}),
        shift: controlled.shift,
        section: controlled.section,
        category: controlled.category,
        unit: controlled.unit,
        workloadHandled: validated.workloadHandled,
        workloadTotal: validated.workloadTotal,
        workloadPercent,
        ...(workflowV2 ? { totalMonths: validated.totalMonths, level: validated.level } : {}),
        responses: validated.responses,
        doneCount,
        reviewCount,
        additionalObservedActivity: clean(payload?.additionalObservedActivity, MAX_TEXT),
        educatorComments: validated.educatorComments,
        assignments: clean(payload?.assignments, MAX_TEXT),
        preceptorRecommendations: workflowV2 ? validated.preceptorRecommendations : clean(payload?.preceptorRecommendations, MAX_TEXT),
        precepteeReflectionStatus: workflowV2 ? validated.precepteeRecommendations : clean(payload?.precepteeReflectionStatus, MAX_TEXT),
        decision: validated.decision,
        ...(workflowV2 ? { traineeComment: '', traineeAcknowledgedAtMs: 0, finalizedAtMs: 0, finalizedByEmployeeId: '', finalizedByName: '', updatedAtMs: observedAtMs } : {}),
        clientRequestId: validated.clientRequestId,
        requestFingerprint,
        historySortKey: checkHistorySortKey,
        submittedAtMs: observedAtMs,
        submittedAt: admin.firestore.Timestamp.fromMillis(observedAtMs),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      transaction.create(checkRef, check);
      transaction.set(parentRef, {
        schemaVersion: workflowV2 ? Math.max(2, Number(current.schemaVersion || 1)) : Number(current.schemaVersion || 1),
        directoryId: trainee.directoryId,
        displayName: trainee.displayName,
        orienteeId: trainee.orienteeId,
        kfmcEmail: trainee.kfmcEmail,
        level: trainee.level,
        startDate: trainee.startDate,
        finishDate: trainee.finishDate,
        spotCheckCount: Number(current.spotCheckCount || 0) + 1,
        lastSpotCheckAtMs: observedAtMs,
        lastSpotCheckAt: admin.firestore.Timestamp.fromMillis(observedAtMs),
        ...(workflowV2 ? {
          ...workflowProgress,
          ...latestSpotWorkflowPatch(current, spotCheckId, validated.dateKey, SPOT_STATUS.PENDING_TRAINEE, observedAtMs, true),
        } : {}),
        ...next,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        ...(summarySnapshot.exists ? {} : { createdAt: admin.firestore.FieldValue.serverTimestamp() }),
      }, { merge: true });
      if (workflowV2) writeTrainerReviewProjection({
        transaction, db, trainerEmployeeId: normalizeEmployeeId(preceptor?.employeeId, canonicalEmployeeId), reviewType: 'spot_check', sourceId: spotCheckId,
        directoryId: trainee.directoryId, traineeName: trainee.displayName, orienteeId: trainee.orienteeId,
        finishDate: trainee.finishDate, dateKey: validated.dateKey, evaluatorName: actor.name, createdAtMs: observedAtMs,
      });
    });
    if (workflowV2 && !duplicate) {
      await notifySpot({ eventKey: `spot:${spotCheckId}:submitted`, recipientEmployeeId: trainee.orienteeId, title: 'New Spot Check', body: 'A Clinical Spot Check is ready for your review and acknowledgement.', spotCheckId, directoryId: trainee.directoryId, status: SPOT_STATUS.PENDING_TRAINEE });
    }
    return { ok: true, spotCheckId, duplicate };
  }

  async function handleFinalizeSpot(payload, actor) {
    const directoryId = clean(payload?.directoryId, 300);
    const spotCheckId = clean(payload?.spotCheckId, 120);
    if (!directoryId || !spotCheckId) throw new HttpsError('invalid-argument', 'Orientee and Spot Check are required.');
    const parentRef = traineeRef(directoryId);
    const ref = parentRef.collection('spotChecks').doc(spotCheckId);
    const nowMs = Date.now();
    let orienteeId = '';
    let educatorEmployeeId = '';
    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      const parentSnap = await transaction.get(parentRef);
      if (!snap.exists) throw new HttpsError('not-found', 'Spot Check was not found.');
      const current = snap.data() || {};
      orienteeId = normalizeEmployeeId(current.precepteeId, canonicalEmployeeId);
      educatorEmployeeId = normalizeEmployeeId(current.educatorEmployeeId, canonicalEmployeeId);
      if (!canFinalizeSpot(actor, current)) throw new HttpsError('permission-denied', 'Only the original educator or Educator Hub administrator can give final approval when the orientee response is ready.');
      const parent = parentSnap.exists ? (parentSnap.data() || {}) : {};
      transaction.set(ref, { status: SPOT_STATUS.FINALIZED, finalizedAtMs: nowMs, finalizedByEmployeeId: actor.employeeId, finalizedByName: actor.name, updatedAtMs: nowMs }, { merge: true });
      transaction.set(parentRef, {
        ...nextSpotWorkflowCounterState(parent, SPOT_STATUS.PENDING_FINAL, SPOT_STATUS.FINALIZED),
        ...latestSpotWorkflowPatch(parent, spotCheckId, current.dateKey, SPOT_STATUS.FINALIZED, nowMs),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    const notifications = [
      notifySpot({ eventKey: `spot:${spotCheckId}:finalized:trainee`, recipientEmployeeId: orienteeId, title: 'Spot Check finalized', body: 'Your Clinical Spot Check has received final approval.', spotCheckId, directoryId, status: SPOT_STATUS.FINALIZED }),
    ];
    if (educatorEmployeeId && educatorEmployeeId !== actor.employeeId) notifications.push(
      notifySpot({ eventKey: `spot:${spotCheckId}:finalized:educator`, recipientEmployeeId: educatorEmployeeId, title: 'Spot Check finalized', body: 'An Educator Hub administrator finalized a Spot Check you submitted.', spotCheckId, directoryId, status: SPOT_STATUS.FINALIZED }),
    );
    await Promise.all(notifications);
    return { ok: true, status: SPOT_STATUS.FINALIZED };
  }

  async function handleDeleteSpot(payload, actor) {
    if (!isSpotHubAdmin(actor)) throw new HttpsError('permission-denied', 'Only Owner or employee 8994 can delete Spot Checks.');
    const directoryId = clean(payload?.directoryId, 300);
    const spotCheckId = clean(payload?.spotCheckId, 120);
    const reason = String(payload?.reason ?? '').trim();
    if (!directoryId || !spotCheckId) throw new HttpsError('invalid-argument', 'Orientee and Spot Check are required.');
    if (reason.length < 10) throw new HttpsError('invalid-argument', 'Delete reason must be at least 10 characters.');
    if (reason.length > MAX_TEXT) throw new HttpsError('invalid-argument', `Delete reason cannot exceed ${MAX_TEXT} characters.`);

    const parentRef = traineeRef(directoryId);
    const spotChecksRef = parentRef.collection('spotChecks');
    const ref = spotChecksRef.doc(spotCheckId);
    const auditRef = parentRef.collection('deletedSpotChecks').doc(spotCheckId);
    const rebuildQuery = spotChecksRef.orderBy('historySortKey', 'asc').limit(SPOT_DELETE_REBUILD_LIMIT + 1);
    const nowMs = Date.now();

    await db.runTransaction(async (transaction) => {
      const [snap, parentSnap, allSnap] = await Promise.all([
        transaction.get(ref),
        transaction.get(parentRef),
        transaction.get(rebuildQuery),
      ]);
      if (!snap.exists) throw new HttpsError('not-found', 'Spot Check was not found.');
      if (!parentSnap.exists) throw new HttpsError('failed-precondition', 'Spot Check summary is missing. Delete was not applied.');
      if (allSnap.size > SPOT_DELETE_REBUILD_LIMIT) {
        throw new HttpsError('resource-exhausted', `Safe Spot Check delete supports up to ${SPOT_DELETE_REBUILD_LIMIT} records for one orientee.`);
      }
      const parentCount = Math.max(0, Number(parentSnap.data()?.spotCheckCount || 0));
      if (parentCount !== allSnap.size || !allSnap.docs.some((document) => document.id === spotCheckId)) {
        throw new HttpsError('failed-precondition', 'Spot Check summary and source records are inconsistent. Delete was not applied.');
      }

      const current = snap.data() || {};
      const remaining = allSnap.docs
        .filter((document) => document.id !== spotCheckId)
        .map((document) => ({ id: document.id, raw: document.data() || {} }));
      let rebuilt;
      try {
        rebuilt = rebuildSpotDerivedStateAfterDelete(parentSnap.data() || {}, remaining);
      } catch (error) {
        throw new HttpsError('failed-precondition', clean(error?.message || 'Spot Check summary could not be rebuilt safely.', 300));
      }

      const trainerId = normalizeEmployeeId(current.preceptorEmployeeId, canonicalEmployeeId);
      const projectionId = Number(current.workflowVersion || 0) >= SPOT_WORKFLOW_VERSION
        ? trainerReviewProjectionId('spot_check', spotCheckId)
        : '';
      const trainerProjectionRef = trainerId && projectionId ? trainerReviewItemRef(db, trainerId, projectionId) : null;

      transaction.create(auditRef, {
        schemaVersion: 1,
        recordType: 'spot_check_delete_tombstone',
        spotCheckId,
        directoryId,
        stableKey: clean(current.stableKey || parentSnap.id, 120),
        previousWorkflowVersion: Number(current.workflowVersion || 0),
        previousStatus: clean(current.status, 60),
        previousDateKey: clean(current.dateKey, 20),
        precepteeId: clean(current.precepteeId, 120),
        educatorEmployeeId: clean(current.educatorEmployeeId, 120),
        preceptorEmployeeId: clean(current.preceptorEmployeeId, 120),
        submittedAtMs: Number(current.submittedAtMs || toMs(current.submittedAt)) || 0,
        finalizedAtMs: Number(current.finalizedAtMs || 0),
        requestFingerprint: clean(current.requestFingerprint, 100),
        deletedAt: admin.firestore.Timestamp.fromMillis(nowMs),
        deletedAtMs: nowMs,
        deletedByUid: actor.uid,
        deletedByEmployeeId: actor.employeeId,
        deletedByName: actor.name,
        reason,
      });
      transaction.delete(ref);
      if (trainerProjectionRef) transaction.delete(trainerProjectionRef);

      if (!remaining.length) {
        transaction.delete(parentRef);
      } else {
        transaction.set(parentRef, {
          ...rebuilt,
          lastSpotCheckAt: admin.firestore.Timestamp.fromMillis(rebuilt.lastSpotCheckAtMs),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      }
    });
    return { ok: true, deleted: true };
  }

  const educatorHubHandler = async function educatorHubHandler(payload = {}, context = {}) {
    const action = clean(payload?.action, 40).toLowerCase();
    if (action === 'preceptor_monitoring_own') {
      if (payload?.viewAsPreview) throw new HttpsError('permission-denied', 'Monitoring is not available in preview.');
      return handleMonthlyPreceptorMonitoring(payload, await resolveActor(context, true), true);
    }
    if (action === 'orientee_directory_access') return handleOrienteeDirectoryAccess(payload, context);
    if (action === 'orientee_directory_create') return handleOrienteeDirectoryCreate(payload, context);
    if (action === 'orientee_directory_update') return handleOrienteeDirectoryUpdate(payload, context);
    if (action === 'assigned_educator_access') return handleAssignedEducatorAccess(payload, context);
    if (action === 'assigned_educator_set') return handleSetAssignedEducator(payload, context);
    if (['trainer_reviews_home', 'trainer_reviews_list', 'trainer_review_history', 'trainer_review_details', 'trainer_review_view', 'daily_progress_trainer_decide'].includes(action)) {
      const realActor = await resolveActor(context || {});
      const trainerActor = await resolvePreviewActor(payload, context || {}, realActor, action);
      if (action === 'trainer_reviews_home') return handleTrainerReviewsHome(trainerActor);
      if (action === 'trainer_reviews_list') return handleTrainerReviewsList(trainerActor);
      if (action === 'trainer_review_history') return handleTrainerReviewHistory(trainerActor);
      if (action === 'trainer_review_details') return handleTrainerReviewDetails(payload, trainerActor);
      if (action === 'trainer_review_view') return handleTrainerReviewView(payload, trainerActor);
      if (trainerActor.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only.');
      return handleDailyProgressTrainerDecision(payload, trainerActor);
    }
    if (['daily_progress_home', 'daily_progress_own_history', 'daily_progress_open', 'daily_progress_save_draft', 'daily_progress_submit'].includes(action)) {
      const historicalRead = action === 'daily_progress_own_history' || (action === 'daily_progress_home' && !!payload?.dateKey);
      const realActor = await resolveActor(context || {}, historicalRead);
      const traineeActor = await resolvePreviewActor(payload, context || {}, realActor, action);
      if (action === 'daily_progress_home') return handleDailyProgressHome(payload, traineeActor);
      if (action === 'daily_progress_own_history') return handleDailyProgressOwnHistory(payload, traineeActor);
      if (traineeActor.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only.');
      if (action === 'daily_progress_open') return handleDailyProgressOpen(payload, traineeActor);
      if (action === 'daily_progress_save_draft') return handleDailyProgressSaveDraft(payload, traineeActor);
      return handleDailyProgressSubmit(payload, traineeActor);
    }
    if (action === 'trainee_event_home') {
      const realActor = await resolveActor(context || {});
      const homeActor = await resolvePreviewActor(payload, context || {}, realActor, action);
      return handleTraineeEventHome(homeActor);
    }
    if (['my_spot_list', 'my_spot_details', 'respond_spot'].includes(action)) {
      const realActor = await resolveActor(context || {});
      const traineeActor = await resolvePreviewActor(payload, context || {}, realActor, action);
      if (action === 'my_spot_list') return handleMySpotList(traineeActor);
      if (action === 'my_spot_details') return handleMySpotDetails(payload, traineeActor);
      if (traineeActor.viewAsPreview) throw new HttpsError('failed-precondition', 'View As is read-only.');
      return handleRespondSpot(payload, traineeActor);
    }
    if (action === 'education_coverage') return withEducationDuty(async view => {
      const actor = await assertAccess(context || {}, payload, action, view);
      return loadEducationCoverageSnapshot({db, todayDateKey:actor.todayDateKey, HttpsError, dutyView:view});
    });
    const actor = await assertAccess(context || {}, payload, action);
    if (action === 'access') return {
      allowed: true,
      reason: actor.accessReason,
      todayDateKey: actor.todayDateKey,
      ...(actor.viewAsPreview ? { readOnly: true } : {}),
      ...(actor.weekendEducationEligibility?.eligible ? {
        weekendEducationEligibility: {
          eligible: true,
          education9DDays: actor.weekendEducationEligibility.education9DDays,
        },
      } : {}),
    };
    if (action === 'home') return handleHome(actor);
    if (action === 'recent') return handleRecent(actor);
    if (action === 'spot_progress') return handleSpotProgress(actor);
    if (action === 'search_orientee') return handleSearch(payload, actor);
    if (action === 'duty_context') return handleDutyContext(payload, actor);
    if (action === 'plan_spot_date') return handlePlanSpotDate(payload, actor);
    if (action === 'trainee') return handleTrainee(payload);
    if (action === 'history') return handleHistory(payload);
    if (action === 'details') return handleDetails(payload, actor);
    if (action === 'submit') return handleSubmit(payload, actor);
    if (action === 'finalize_spot') return handleFinalizeSpot(payload, actor);
    if (action === 'delete_spot') return handleDeleteSpot(payload, actor);
    if (action === 'trainee_event_list') return handleTraineeEventList(payload);
    if (action === 'trainee_event_day_status') return handleTraineeEventDayStatus(payload);
    if (action === 'trainee_event_form_context') return handleTraineeEventFormContext(payload);
    if (action === 'trainee_event_save') return handleSaveTraineeEvent(payload, actor);
    if (action === 'trainee_event_cancel') return handleCancelTraineeEvent(payload, actor);
    if (action === 'trainee_event_report') return handleTraineeEventReport(payload);
    if (action === 'trainee_event_overview_report') return handleTraineeEventOverviewReport(payload, actor);
    if (action === 'education_quality_report') return handleEducationQualityReport(payload, actor);
    if (action === 'preceptor_monitoring_month') return handleMonthlyPreceptorMonitoring(payload, actor);
    if (action === 'preceptor_monitoring_manual_save') return handleManualPreceptorMonitoring(payload, actor);
    if (action === 'preceptor_monitoring_external_preview') return handleStandaloneMonitoringPreview(payload, actor);
    if (action === 'preceptor_monitoring_external_save') return handleStandaloneMonitoringSave(payload, actor);
    if (action === 'daily_progress_dashboard') return handleDailyProgressDashboard(actor);
    if (action === 'daily_progress_search') return handleDailyProgressSearch(payload);
    if (action === 'daily_progress_profile') return handleDailyProgressProfile(payload);
    if (action === 'daily_progress_educator_record') return handleDailyProgressEducatorRecord(payload, actor);
    if ([DAILY_PROGRESS_EDUCATOR_LEGACY_ACTION, DAILY_PROGRESS_EDUCATOR_QUALITY_ACTION, DAILY_PROGRESS_EDUCATOR_MONITOR_ACTION, DAILY_PROGRESS_EDUCATOR_MONITOR_V4_ACTION].includes(action)) {
      return handleDailyProgressEducatorDecision(payload, actor, action);
    }
    if (action === 'daily_progress_delete') return handleDailyProgressDelete(payload, actor);
    throw new HttpsError('invalid-argument', 'Unsupported Educator Hub action.');
  };

  educatorHubHandler.processDailyProgressTimeoutTask = processDailyProgressTimeoutTask;
  educatorHubHandler.reconcileDailyProgressTimeouts = reconcileDailyProgressTimeouts;
  return educatorHubHandler;
}

module.exports = {
  HUB_ROOT_COLLECTION,
  HUB_ROOT_DOCUMENT,
  PRIVILEGED_EMPLOYEE_ID,
  DUTY_CONTEXT_VERSION,
  SPOT_STATUS,
  SPOT_DELETE_REBUILD_LIMIT,
  stableTraineeKey,
  deterministicSpotCheckId,
  deterministicTraineeEventId,
  traineeEventImpactKind,
  elapsedTrainingMonths,
  enumerateIsoDates,
  traineeEventCodeSuggestions,
  traineeEventDto,
  primaryTraineeEvent,
  applyTraineeEventsToDutySnapshot,
  historySortKey,
  submitFingerprint,
  collectEducation9DIds,
  collectEducation9DIdsFromDutySnapshot,
  isRiyadhWeekendDate,
  buildDutyRosterSnapshot,
  applyOperationalEventsToDutySnapshot,
  applyOperationalLocksToDutySnapshot,
  buildDutyContextForTrainee,
  buildOnDutyTraineeOptions,
  resolveControlledDutyChoice,
  resolveAccessDecision,
  sanitizeResponses,
  isValidIsoDate,
  buildDomainCoverage,
  buildNextSummaryState,
  spotWorkflowCounterState,
  nextSpotWorkflowCounterState,
  latestSpotWorkflowPatch,
  rebuildSpotDerivedStateAfterDelete,
  isSpotHubAdmin,
  createEducatorHubCallable,
  createEducatorHubHandler,
};
