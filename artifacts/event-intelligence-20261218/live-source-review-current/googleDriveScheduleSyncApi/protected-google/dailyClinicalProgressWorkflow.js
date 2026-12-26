'use strict';

const {
  allTemplateItems,
  COMMON_EDUCATION_ITEMS,
  EVALUATION_DOMAINS,
  RATING_LABELS,
} = require('./shared/domain/dailyClinicalProgress');

const DAILY_PROGRESS_INACTIVITY_MS = 48 * 60 * 60 * 1000;
const DAILY_PROGRESS_TIMELINE_LIMIT = 120;
const DAILY_PROGRESS_CHANGE_LIMIT = 120;
const LOW_RATINGS = new Set(['below_average', 'unacceptable']);

function clean(value, max = 500) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function roundNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.round(number * 100) / 100;
}

function sortedNumericMap(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return Object.keys(source).sort().reduce((result, key) => {
    const value = Number(source[key]);
    if (Number.isFinite(value)) result[key] = roundNumber(value);
    return result;
  }, {});
}

function sortedTextMap(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return Object.keys(source).sort().reduce((result, key) => {
    const value = clean(source[key], 500);
    if (value) result[key] = value;
    return result;
  }, {});
}

function workflowSnapshot(record) {
  return {
    statistics: sortedNumericMap(record?.statistics),
    education: sortedNumericMap(record?.education),
    observationOnly: record?.observationOnly === true,
    shiftSatisfaction: roundNumber(record?.shiftSatisfaction),
    traineeReflection: clean(record?.traineeReflection, 500),
    trainerVerifiedStatistics: sortedNumericMap(record?.trainerVerifiedStatistics),
    educatorVerifiedStatistics: sortedNumericMap(record?.educatorVerifiedStatistics),
    trainerRatings: sortedTextMap(record?.trainerRatings),
    trainerCriterionComments: sortedTextMap(record?.trainerCriterionComments),
    educatorRatings: sortedTextMap(record?.educatorRatings),
    educatorCriterionComments: sortedTextMap(record?.educatorCriterionComments),
    preceptorComment: clean(record?.preceptorComment, 500),
    assignment: clean(record?.assignment, 500),
    educatorComment: clean(record?.educatorComment, 500),
  };
}

function formatValue(value) {
  if (value == null || value === '') return 'Not entered';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : String(roundNumber(value));
  return String(value);
}

function ratingLabel(value) {
  return RATING_LABELS?.[value] || clean(value, 80).replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function lookupMaps(record) {
  const stats = new Map(allTemplateItems(record?.area, record?.trackId).map((item) => [item.id, item]));
  const education = new Map((COMMON_EDUCATION_ITEMS || []).map((item) => [item.id, item]));
  const domains = new Map((EVALUATION_DOMAINS || []).map((item) => [item.id, item]));
  return { stats, education, domains };
}

function pushChange(changes, key, label, section, before, after, kind = 'value') {
  if (changes.length >= DAILY_PROGRESS_CHANGE_LIMIT) return;
  const beforeValue = formatValue(before);
  const afterValue = formatValue(after);
  if (beforeValue === afterValue) return;
  changes.push({ key, label, section, before: beforeValue, after: afterValue, kind });
}

function diffWorkflowSnapshots(beforeSnapshot, afterSnapshot, record) {
  const before = beforeSnapshot || {};
  const after = afterSnapshot || {};
  const changes = [];
  const { stats, education, domains } = lookupMaps(record);

  const statKeys = new Set([...Object.keys(before.statistics || {}), ...Object.keys(after.statistics || {})]);
  [...statKeys].sort().forEach((id) => {
    const item = stats.get(id);
    pushChange(changes, `statistics.${id}`, item?.label || id, 'Daily statistics', before.statistics?.[id], after.statistics?.[id]);
  });

  const educationKeys = new Set([...Object.keys(before.education || {}), ...Object.keys(after.education || {})]);
  [...educationKeys].sort().forEach((id) => {
    const item = education.get(id);
    pushChange(changes, `education.${id}`, item?.label || id, 'Education', before.education?.[id], after.education?.[id]);
  });

  pushChange(changes, 'observationOnly', 'Observation only', 'Education', before.observationOnly, after.observationOnly);
  pushChange(changes, 'shiftSatisfaction', 'Shift satisfaction', 'Shift', before.shiftSatisfaction, after.shiftSatisfaction);
  pushChange(changes, 'traineeReflection', 'Orientee comment', 'Orientee', before.traineeReflection, after.traineeReflection, 'text');

  const verifiedKeys = new Set([...Object.keys(before.trainerVerifiedStatistics || {}), ...Object.keys(after.trainerVerifiedStatistics || {})]);
  [...verifiedKeys].sort().forEach((id) => {
    const item = stats.get(id);
    pushChange(changes, `trainerVerifiedStatistics.${id}`, item?.label || id, 'Preceptor verification', before.trainerVerifiedStatistics?.[id], after.trainerVerifiedStatistics?.[id]);
  });

  const educatorVerifiedKeys = new Set([...Object.keys(before.educatorVerifiedStatistics || {}), ...Object.keys(after.educatorVerifiedStatistics || {})]);
  [...educatorVerifiedKeys].sort().forEach((id) => {
    const item = stats.get(id);
    pushChange(changes, `educatorVerifiedStatistics.${id}`, item?.label || id, 'Educator verification', before.educatorVerifiedStatistics?.[id], after.educatorVerifiedStatistics?.[id]);
  });

  const ratingKeys = new Set([...Object.keys(before.trainerRatings || {}), ...Object.keys(after.trainerRatings || {})]);
  [...ratingKeys].sort().forEach((id) => {
    const domain = domains.get(id);
    const beforeValue = before.trainerRatings?.[id] ? ratingLabel(before.trainerRatings[id]) : '';
    const afterValue = after.trainerRatings?.[id] ? ratingLabel(after.trainerRatings[id]) : '';
    pushChange(changes, `trainerRatings.${id}`, domain?.label || id, 'Preceptor rating', beforeValue, afterValue, 'rating');
  });

  const commentKeys = new Set([...Object.keys(before.trainerCriterionComments || {}), ...Object.keys(after.trainerCriterionComments || {})]);
  [...commentKeys].sort().forEach((id) => {
    const domain = domains.get(id);
    pushChange(changes, `trainerCriterionComments.${id}`, `${domain?.label || id} comment`, 'Preceptor rating', before.trainerCriterionComments?.[id], after.trainerCriterionComments?.[id], 'text');
  });

  const educatorRatingKeys = new Set([...Object.keys(before.educatorRatings || {}), ...Object.keys(after.educatorRatings || {})]);
  [...educatorRatingKeys].sort().forEach((id) => {
    const domain = domains.get(id);
    const beforeValue = before.educatorRatings?.[id] ? ratingLabel(before.educatorRatings[id]) : '';
    const afterValue = after.educatorRatings?.[id] ? ratingLabel(after.educatorRatings[id]) : '';
    pushChange(changes, `educatorRatings.${id}`, domain?.label || id, 'Educator rating', beforeValue, afterValue, 'rating');
  });

  const educatorCommentKeys = new Set([...Object.keys(before.educatorCriterionComments || {}), ...Object.keys(after.educatorCriterionComments || {})]);
  [...educatorCommentKeys].sort().forEach((id) => {
    const domain = domains.get(id);
    pushChange(changes, `educatorCriterionComments.${id}`, `${domain?.label || id} comment`, 'Educator rating', before.educatorCriterionComments?.[id], after.educatorCriterionComments?.[id], 'text');
  });

  pushChange(changes, 'preceptorComment', 'Preceptor comment', 'Preceptor', before.preceptorComment, after.preceptorComment, 'text');
  pushChange(changes, 'assignment', 'Assignment', 'Preceptor', before.assignment, after.assignment, 'text');
  pushChange(changes, 'educatorComment', 'Educator comment', 'Educator', before.educatorComment, after.educatorComment, 'text');

  return changes;
}

function compactChangeSummary(changes) {
  if (!Array.isArray(changes) || !changes.length) return ['No content changes'];
  const visible = changes.slice(0, 3).map((change) => {
    if (change.kind === 'text') return `${change.label} updated`;
    return `${change.label}: ${change.before} → ${change.after}`;
  });
  if (changes.length > visible.length) visible.push(`+${changes.length - visible.length} more`);
  return visible;
}

function buildTimelineEvent({
  id,
  action,
  actionLabel,
  actorRole,
  actorEmployeeId,
  actorName,
  statusFrom,
  statusTo,
  atMs,
  revision,
  returnReason = '',
  systemReason = '',
  baselineAvailable = true,
  beforeSnapshot,
  afterSnapshot,
  record,
}) {
  const changes = diffWorkflowSnapshots(beforeSnapshot, afterSnapshot, record);
  return {
    schemaVersion: 1,
    id: clean(id, 160),
    action: clean(action, 80),
    actionLabel: clean(actionLabel, 160),
    actorRole: clean(actorRole, 40),
    actorEmployeeId: clean(actorEmployeeId, 120),
    actorName: clean(actorName, 250),
    statusFrom: clean(statusFrom, 40),
    statusTo: clean(statusTo, 40),
    atMs: Math.max(0, Number(atMs || 0)),
    revision: Math.max(1, Number(revision || 1)),
    returnReason: clean(returnReason, 500),
    systemReason: clean(systemReason, 500),
    changeSummary: compactChangeSummary(changes),
    changes,
    baselineAvailable: baselineAvailable !== false,
  };
}

function isLowRating(value) {
  return LOW_RATINGS.has(clean(value, 40).toLowerCase());
}

function deadlineForStatus(status, nowMs) {
  const normalized = clean(status, 40);
  if (!['returned_to_trainee', 'pending_trainer', 'returned_to_trainer'].includes(normalized)) return 0;
  return Math.max(0, Number(nowMs || Date.now())) + DAILY_PROGRESS_INACTIVITY_MS;
}

function autoProcessTargetStatus(record) {
  const status = clean(record?.status, 40);
  if (status === 'returned_to_trainee') return record?.requiresTrainer === false ? 'pending_educator' : 'pending_trainer';
  if (status === 'pending_trainer' || status === 'returned_to_trainer') return 'pending_educator';
  return '';
}

module.exports = {
  DAILY_PROGRESS_INACTIVITY_MS,
  DAILY_PROGRESS_TIMELINE_LIMIT,
  LOW_RATINGS,
  workflowSnapshot,
  diffWorkflowSnapshots,
  compactChangeSummary,
  buildTimelineEvent,
  isLowRating,
  deadlineForStatus,
  autoProcessTargetStatus,
};
