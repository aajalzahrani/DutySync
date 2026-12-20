#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const gate = require('./firebase-production-release-gate');

const root = path.resolve(__dirname, '..');
const evidence = path.join(root, 'artifacts/event-intelligence-20261218');
const oldBytes = fs.readFileSync(path.join(__dirname, 'firebase-production-release-gate.contract.json'));
const current = JSON.parse(fs.readFileSync(path.join(__dirname, 'b138-protection/firebase-production-release-gate.b138.contract.json')));
const reviewed = JSON.parse(fs.readFileSync(path.join(evidence, 'protection-review/THREE-WAY-REGISTER.json')));
const queries = JSON.parse(fs.readFileSync(path.join(evidence, 'protection-review/QUERY-SURFACE-REGISTER.json')));
const externalUi = JSON.parse(fs.readFileSync(path.join(evidence, 'EXTERNAL-UI-REVIEW.json')));
const diagnosticsReview = JSON.parse(fs.readFileSync(path.join(evidence, 'DIAGNOSTICS-VIEWAS-REVIEW.json')));
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const report = () => ({rows: [], pass(label, detail) {this.rows.push({status:'PASS',label,detail});},
  fail(label, detail) {this.rows.push({status:'FAIL',label,detail});}});

assert.equal(sha(oldBytes), current.lastReviewedChange.historicalContractSha256,
  'The original historical contract must remain byte identical');
assert.equal(current.lastReviewedChange.productionPublicationApproved, false);
assert.equal(current.lastReviewedChange.activeB138Commit, reviewed.activeCommit);
assert.equal(reviewed.historicalSourcesRecovered, reviewed.mismatchCount);
assert.equal(queries.count, 13);
assert.equal(queries.candidateQueryChanges, 0);
assert.equal(Object.keys(current.protectedFiles).length, 280);
assert.deepEqual(gate.computeQuerySurface(), current.querySurface,
  'An unreviewed query edit must change the pinned B138 query surface');

const verified = report();
gate.verifyProtectedFiles(current, verified);
assert.equal(verified.rows.filter(row => row.status === 'FAIL').length, 0,
  'All candidate protected sources must match fixed reviewed hashes');
assert.equal(verified.rows.length, 280);

for (const file of ['app/EventsScreen.tsx','app/notifications/NotificationResponseCoordinator.tsx',
  'firestore.rules','functions/shiftEventMutation.js','scripts/firebase-production-release-gate.js']) {
  const bytes = fs.readFileSync(path.join(root, file));
  const altered = sha(Buffer.concat([bytes, Buffer.from('\nunauthorized-change')]));
  assert.notEqual(altered, current.protectedFiles[file]);
  const negative = report();
  gate.verifyProtectedFiles({protectedFiles:{[file]:altered}}, negative);
  assert.equal(negative.rows.length, 1);
  assert.equal(negative.rows[0].status, 'FAIL', `${file}: protected gate must reject an altered digest`);
}
for (const row of reviewed.rows) {
  const expected = row.file === diagnosticsReview.file ? diagnosticsReview.newReviewedSha256 : row.candidateSha256;
  if (row.file === externalUi.file) assert.equal(row.candidateSha256, externalUi.previousReviewedSha256);
  if (row.file === 'scripts/firebase-production-release-gate.js') {
    assert.equal(expected, current.reviewedProductionBaseline.previousGateSha256,
      'The pre-recertification gate must remain attributable');
    assert.equal(current.protectedFiles[row.file], sha(fs.readFileSync(path.join(root, row.file))));
  } else {
    assert.equal(current.protectedFiles[row.file], expected);
  }
  const historical = fs.readFileSync(path.join(evidence, 'historical-protected-source', row.file));
  assert.equal(sha(historical), row.historicalSha256, `${row.file}: historical preimage must stay reviewable`);
}
assert.equal(current.lastReviewedChange.externalUiReview, 'artifacts/event-intelligence-20261218/EXTERNAL-UI-REVIEW.json');
assert.equal(diagnosticsReview.file, externalUi.file);
assert.equal(diagnosticsReview.lineage[0], externalUi.newReviewedSha256);
assert.equal(diagnosticsReview.lineage[1], diagnosticsReview.previousReviewedSha256);
assert.equal(diagnosticsReview.lineage[2], diagnosticsReview.newReviewedSha256);
assert.equal(sha(execFileSync('git', ['show', `${diagnosticsReview.preChangeCommit}:${diagnosticsReview.file}`], {cwd:root})), diagnosticsReview.previousReviewedSha256);
assert.equal(current.lastReviewedChange.diagnosticsViewAsReview, 'artifacts/event-intelligence-20261218/DIAGNOSTICS-VIEWAS-REVIEW.json');
assert.notEqual(current.protectedFiles[externalUi.file], externalUi.previousReviewedSha256,
  'Pre-patch EventsScreen must not qualify after the owner-reviewed UI change');
const production = JSON.parse(fs.readFileSync(path.join(root, current.reviewedProductionBaseline.file)));
assert.equal(sha(fs.readFileSync(path.join(root, current.reviewedProductionBaseline.file))), current.reviewedProductionBaseline.sha256);
assert.equal(sha(fs.readFileSync(path.join(root, current.reviewedProductionBaseline.verifier))), current.reviewedProductionBaseline.verifierSha256);
const localRows = current.expectedFunctions.map((row) => ({name:row.name, version:'unknown', triggerClass:'unknown'}));
const deployedRows = production.functions.map((row) => row.firebaseCli);
const compareProduction = (rows) => {
  const result = report();
  gate.compareFunctionContract(current, localRows, rows, 'strict', result, true, deployedRows);
  return result.rows.filter((row) => row.status === 'FAIL');
};
assert.equal(compareProduction(deployedRows).length, 0);
const alteredProduction = (mutate) => {
  const rows = structuredClone(deployedRows);
  mutate(rows);
  assert(compareProduction(rows).length > 0, 'Production topology and contract drift must be rejected');
};
alteredProduction((rows) => rows.push({...rows[0], name:'unauthorizedFunction'}));
alteredProduction((rows) => rows.pop());
alteredProduction((rows) => {rows[0].runtime = 'nodejs22';});
alteredProduction((rows) => {rows[0].version = 'v1';});
alteredProduction((rows) => {rows[0].trigger = 'https';});
console.log(`B138 PROTECTION MIGRATION: ${verified.rows.length} pinned files, ${queries.count} reviewed query changes, 5 negative tamper checks PASS; original B137 contract preserved`);
