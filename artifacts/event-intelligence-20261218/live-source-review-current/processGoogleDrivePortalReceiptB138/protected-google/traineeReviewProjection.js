
'use strict';

const crypto = require('crypto');

const TRAINER_REVIEW_ROOT_COLLECTION = 'educatorHub';
const TRAINER_REVIEW_ROOT_DOCUMENT = 'trainerReviews';
const TRAINER_REVIEW_GRACE_DAYS = 14;
const TRAINER_REVIEW_LIST_LIMIT = 60;

function clean(value, max = 500) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function cleanIsoDate(value) {
  const text = clean(value, 20).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
}

function stableTrainerKey(employeeId) {
  const id = clean(employeeId, 120).toLowerCase();
  if (!id) return '';
  return `tr_${crypto.createHash('sha256').update(id, 'utf8').digest('hex').slice(0, 40)}`;
}

function trainerReviewProjectionId(reviewType, sourceId) {
  const type = clean(reviewType, 40).toLowerCase();
  const source = clean(sourceId, 180);
  if (!type || !source) return '';
  return `rv_${crypto.createHash('sha256').update(`${type}|${source}`, 'utf8').digest('hex').slice(0, 40)}`;
}

function trainerReviewExpiryMs(finishDate) {
  const key = cleanIsoDate(finishDate);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return 0;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const startUtc = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(startUtc)) return 0;
  const check = new Date(startUtc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return 0;
  // End of finishDate + 14 calendar days in Asia/Riyadh (UTC+03, no DST).
  return startUtc + ((TRAINER_REVIEW_GRACE_DAYS + 1) * 24 * 60 * 60 * 1000) - (3 * 60 * 60 * 1000) - 1;
}

function trainerRootRef(db, trainerEmployeeId) {
  const key = stableTrainerKey(trainerEmployeeId);
  if (!key) return null;
  return db.collection(TRAINER_REVIEW_ROOT_COLLECTION).doc(TRAINER_REVIEW_ROOT_DOCUMENT).collection('trainers').doc(key);
}

function trainerItemsRef(db, trainerEmployeeId) {
  const root = trainerRootRef(db, trainerEmployeeId);
  return root ? root.collection('items') : null;
}

function trainerReviewItemRef(db, trainerEmployeeId, projectionId) {
  const items = trainerItemsRef(db, trainerEmployeeId);
  const id = clean(projectionId, 120);
  return items && id ? items.doc(id) : null;
}

function writeTrainerReviewProjection({
  transaction,
  db,
  trainerEmployeeId,
  reviewType,
  sourceId,
  directoryId,
  traineeName,
  orienteeId,
  finishDate,
  dateKey,
  evaluatorName,
  createdAtMs,
}) {
  if (!transaction || !db) return null;
  const trainerId = clean(trainerEmployeeId, 120);
  const type = clean(reviewType, 40).toLowerCase();
  const source = clean(sourceId, 180);
  const expiresAtMs = trainerReviewExpiryMs(finishDate);
  const created = Math.max(0, Number(createdAtMs || 0));
  if (!trainerId || !['spot_check', 'summative'].includes(type) || !source || !expiresAtMs || expiresAtMs < created) return null;
  const projectionId = trainerReviewProjectionId(type, source);
  const ref = trainerReviewItemRef(db, trainerId, projectionId);
  if (!ref) return null;
  transaction.set(ref, {
    schemaVersion: 1,
    projectionId,
    reviewType: type,
    sourceId: source,
    trainerEmployeeId: trainerId,
    directoryId: clean(directoryId, 300),
    traineeName: clean(traineeName, 250),
    orienteeId: clean(orienteeId, 120),
    traineeFinishDate: cleanIsoDate(finishDate),
    dateKey: cleanIsoDate(dateKey),
    evaluatorName: clean(evaluatorName, 250),
    createdAtMs: created,
    expiresAtMs,
    viewedAtMs: 0,
  });
  return { projectionId, expiresAtMs };
}

module.exports = {
  TRAINER_REVIEW_ROOT_COLLECTION,
  TRAINER_REVIEW_ROOT_DOCUMENT,
  TRAINER_REVIEW_GRACE_DAYS,
  TRAINER_REVIEW_LIST_LIMIT,
  stableTrainerKey,
  trainerReviewProjectionId,
  trainerReviewExpiryMs,
  trainerRootRef,
  trainerItemsRef,
  trainerReviewItemRef,
  writeTrainerReviewProjection,
};
