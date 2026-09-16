'use strict';

const EXPECTED_PROJECT = 'staff-request-app';
const PAGE_SIZE = 500;
const MAX_PARENTS = 2000;
const MAX_SPOT_CHECKS_PER_TRAINEE = 2000;
const VALID_STATUS = new Set(['pending_trainee_review', 'pending_final_approval', 'finalized']);
const COUNTER_FIELDS = [
  'workflowV2SpotCheckCount',
  'pendingTraineeReviewCount',
  'pendingFinalApprovalCount',
  'finalizedCount',
  'latestSpotCheckId',
  'latestSpotCheckDateKey',
  'latestSpotCheckStatus',
  'latestSpotCheckUpdatedAtMs',
];

function argValue(name, fallback = '') {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? String(process.argv[index + 1]).trim() : fallback;
}
function hasArg(name) { return process.argv.includes(name); }
function fail(message) { throw new Error(message); }
function clean(value) { return String(value == null ? '' : value).trim(); }
function intField(value) { return { integerValue: String(Math.max(0, Math.trunc(Number(value) || 0))) }; }
function stringField(value) { return { stringValue: clean(value) }; }
function fieldValue(field) {
  if (!field || typeof field !== 'object') return null;
  if ('integerValue' in field) return Number(field.integerValue || 0);
  if ('doubleValue' in field) return Number(field.doubleValue || 0);
  if ('stringValue' in field) return String(field.stringValue || '');
  if ('timestampValue' in field) return Date.parse(field.timestampValue || '') || 0;
  return null;
}
function docField(doc, name) { return fieldValue(doc?.fields?.[name]); }
function statusOf(doc) {
  const status = clean(docField(doc, 'status')).toLowerCase();
  if (!VALID_STATUS.has(status)) fail(`Unexpected Spot Check v2 status ${status || '(blank)'} at ${clean(doc?.name) || '(unknown document)'}.`);
  return status;
}
function accessToken() {
  const token = clean(process.env.DUTYSYNC_GCLOUD_ACCESS_TOKEN);
  if (!token) {
    fail('DUTYSYNC_GCLOUD_ACCESS_TOKEN is missing. Run this backfill through the reviewed DutySync release installer.');
  }
  if (/\s/.test(token) || token.length < 20) {
    fail('DUTYSYNC_GCLOUD_ACCESS_TOKEN is malformed.');
  }
  return token;
}
async function requestJson(url, token, init = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!response.ok) fail(`Firestore REST ${response.status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`);
  return body;
}
function firestoreBase(project) {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(project)}/databases/(default)/documents`;
}
function shortDocumentPath(documentName) {
  const marker = '/documents/';
  const index = clean(documentName).indexOf(marker);
  return index >= 0 ? clean(documentName).slice(index + marker.length) : '';
}
async function listCollection(project, token, collectionPath, safetyCap) {
  const docs = [];
  let pageToken = '';
  do {
    const query = new URLSearchParams({ pageSize: String(PAGE_SIZE) });
    if (pageToken) query.set('pageToken', pageToken);
    const body = await requestJson(`${firestoreBase(project)}/${collectionPath}?${query.toString()}`, token, { method: 'GET' });
    const pageDocs = Array.isArray(body?.documents) ? body.documents : [];
    docs.push(...pageDocs);
    if (docs.length > safetyCap) fail(`Safety cap exceeded for ${collectionPath}: ${docs.length} > ${safetyCap}.`);
    pageToken = clean(body?.nextPageToken);
  } while (pageToken);
  return docs;
}
function aggregate(docs, parentName = '') {
  const row = {
    parentName,
    workflowV2SpotCheckCount: 0,
    pendingTraineeReviewCount: 0,
    pendingFinalApprovalCount: 0,
    finalizedCount: 0,
    latestSpotCheckId: '',
    latestSpotCheckDateKey: '',
    latestSpotCheckStatus: '',
    latestSpotCheckUpdatedAtMs: 0,
  };
  for (const doc of docs) {
    if (Number(docField(doc, 'workflowVersion') || 0) < 2) continue;
    const spotCheckId = shortDocumentPath(doc.name).split('/').pop() || '';
    const status = statusOf(doc);
    const dateKey = clean(docField(doc, 'dateKey'));
    const updatedAtMs = Number(docField(doc, 'updatedAtMs') || docField(doc, 'submittedAtMs') || docField(doc, 'submittedAt') || 0);
    row.workflowV2SpotCheckCount += 1;
    if (status === 'pending_trainee_review') row.pendingTraineeReviewCount += 1;
    else if (status === 'pending_final_approval') row.pendingFinalApprovalCount += 1;
    else row.finalizedCount += 1;
    if (updatedAtMs > row.latestSpotCheckUpdatedAtMs || (updatedAtMs === row.latestSpotCheckUpdatedAtMs && spotCheckId > row.latestSpotCheckId)) {
      row.latestSpotCheckId = spotCheckId;
      row.latestSpotCheckDateKey = dateKey;
      row.latestSpotCheckStatus = status;
      row.latestSpotCheckUpdatedAtMs = updatedAtMs;
    }
  }
  return row;
}
function writeFor(row, updateTime) {
  if (!clean(row?.parentName)) fail('Backfill write requires a parent document name.');
  if (!clean(updateTime)) fail(`Backfill write requires updateTime precondition for ${row.parentName}.`);
  const fields = {
    workflowV2SpotCheckCount: intField(row.workflowV2SpotCheckCount),
    pendingTraineeReviewCount: intField(row.pendingTraineeReviewCount),
    pendingFinalApprovalCount: intField(row.pendingFinalApprovalCount),
    finalizedCount: intField(row.finalizedCount),
    latestSpotCheckId: stringField(row.latestSpotCheckId),
    latestSpotCheckDateKey: stringField(row.latestSpotCheckDateKey),
    latestSpotCheckStatus: stringField(row.latestSpotCheckStatus),
    latestSpotCheckUpdatedAtMs: intField(row.latestSpotCheckUpdatedAtMs),
  };
  return {
    update: { name: row.parentName, fields },
    updateMask: { fieldPaths: Object.keys(fields) },
    currentDocument: { updateTime: clean(updateTime) },
  };
}
async function readParentAndAggregate(project, token, parentDocument) {
  const parentPath = shortDocumentPath(parentDocument?.name);
  if (!/^educatorHub\/spotChecks\/trainees\/[^/]+$/.test(parentPath)) fail(`Unexpected trainee parent path: ${parentPath}`);
  const parent = await requestJson(`${firestoreBase(project)}/${parentPath}`, token, { method: 'GET' });
  const updateTime = clean(parent?.updateTime);
  if (!updateTime) fail(`Missing updateTime for ${parentPath}.`);
  const spots = await listCollection(project, token, `${parentPath}/spotChecks`, MAX_SPOT_CHECKS_PER_TRAINEE);
  const row = aggregate(spots, clean(parent.name));
  return { row, updateTime };
}
async function commitOne(project, token, row, updateTime) {
  await requestJson(`${firestoreBase(project)}:commit`, token, {
    method: 'POST',
    body: JSON.stringify({ writes: [writeFor(row, updateTime)] }),
  });
}
async function verifyRow(project, token, expected) {
  const path = shortDocumentPath(expected.parentName);
  const actual = await requestJson(`${firestoreBase(project)}/${path}`, token, { method: 'GET' });
  for (const field of COUNTER_FIELDS) {
    const actualValue = docField(actual, field);
    if (String(actualValue == null ? '' : actualValue) !== String(expected[field] == null ? '' : expected[field])) {
      fail(`Verification mismatch ${path} ${field}: expected=${expected[field]} actual=${actualValue}`);
    }
  }
}
async function buildPlan(project, token) {
  const parents = await listCollection(project, token, 'educatorHub/spotChecks/trainees', MAX_PARENTS);
  const plan = [];
  let totalV2Records = 0;
  for (const parent of parents) {
    const { row, updateTime } = await readParentAndAggregate(project, token, parent);
    if (row.workflowV2SpotCheckCount <= 0) continue;
    totalV2Records += row.workflowV2SpotCheckCount;
    plan.push({ row, updateTime });
  }
  return { parentDocuments: parents.length, totalV2Records, plan };
}
async function applyPlan(project, token, plan) {
  for (const item of plan) {
    await commitOne(project, token, item.row, item.updateTime);
    await verifyRow(project, token, item.row);
  }
}
async function main() {
  const project = argValue('--project', EXPECTED_PROJECT);
  const applyMode = hasArg('--apply');
  if (project !== EXPECTED_PROJECT) fail(`Refusing project ${project}. Expected ${EXPECTED_PROJECT}.`);
  const token = accessToken();
  const result = await buildPlan(project, token);
  console.log(`Trainee parents : ${result.parentDocuments}`);
  console.log(`Spot v2 records : ${result.totalV2Records}`);
  console.log(`Parents to sync : ${result.plan.length}`);
  console.log(`Mode            : ${applyMode ? 'APPLY + VERIFY' : 'DRY RUN'}`);
  if (!applyMode) { console.log('BACKFILL DRY RUN: PASS'); return; }
  await applyPlan(project, token, result.plan);
  console.log('BACKFILL APPLY + VERIFY: PASS');
}
if (require.main === module) {
  main().catch((error) => {
    console.error(`ERROR: ${error?.stack || error?.message || String(error)}`);
    process.exit(1);
  });
}
module.exports = { aggregate, statusOf, writeFor, docField, shortDocumentPath, accessToken };
