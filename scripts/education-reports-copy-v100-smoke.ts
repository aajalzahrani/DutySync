import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { educationQualityEvidenceStatusLabel } from '../app/educatorHub/educationQualityTypes';

const root = path.resolve(__dirname, '..');
const workspacePath = path.join(root, 'app', 'educatorHub', 'EducationQualityReportsWorkspace.tsx');
const workspaceSource = fs.readFileSync(workspacePath, 'utf8');

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2, '0')} ${name}`);
}

test('Review History replaces the old user-facing heading', () => {
  assert.match(workspaceSource, />Review History<\/Text>/);
  assert.doesNotMatch(workspaceSource, />Source records<\/Text>/);
});

test('Spot Check statuses have explicit user-facing labels', () => {
  assert.equal(educationQualityEvidenceStatusLabel('spot_check', 'pending_trainee_review'), 'Awaiting Orientee');
  assert.equal(educationQualityEvidenceStatusLabel('spot_check', 'pending_final_approval'), 'Awaiting Final Approval');
  assert.equal(educationQualityEvidenceStatusLabel('spot_check', 'finalized'), 'Approved');
});

test('Daily Statistics statuses have explicit user-facing labels', () => {
  assert.equal(educationQualityEvidenceStatusLabel('daily_statistics', 'draft'), 'Draft');
  assert.equal(educationQualityEvidenceStatusLabel('daily_statistics', 'returned_to_trainee'), 'Returned to Orientee');
  assert.equal(educationQualityEvidenceStatusLabel('daily_statistics', 'pending_trainer'), 'Awaiting Preceptor');
  assert.equal(educationQualityEvidenceStatusLabel('daily_statistics', 'returned_to_trainer'), 'Returned to Preceptor');
  assert.equal(educationQualityEvidenceStatusLabel('daily_statistics', 'pending_educator'), 'Awaiting Educator');
  assert.equal(educationQualityEvidenceStatusLabel('daily_statistics', 'finalized'), 'Completed');
});

test('Unknown status fails safely without revealing its raw identifier', () => {
  const rawStatus = 'internal_future_status';
  const label = educationQualityEvidenceStatusLabel('daily_statistics', rawStatus);
  assert.equal(label, 'Status unavailable');
  assert.doesNotMatch(label, /internal|future|_/i);
});

test('Presentation mapping does not mutate the source status', () => {
  const rawStatus = 'pending_trainer';
  educationQualityEvidenceStatusLabel('daily_statistics', rawStatus);
  assert.equal(rawStatus, 'pending_trainer');
  assert.doesNotMatch(workspaceSource, /entry\.status\.replace/);
});

test('Report filtering and counts remain wired to the existing fields', () => {
  assert.match(workspaceSource, /source !== 'all' && item\.type !== source/);
  assert.match(workspaceSource, /report\.summary\.spotChecks/);
  assert.match(workspaceSource, /report\.summary\.dailyStatistics/);
  assert.match(workspaceSource, /report\.summary\.qualityReviews/);
});

test('Record details retain the existing navigation targets', () => {
  assert.match(workspaceSource, /navigation\.navigate\('EducatorSpotCheckDetails'/);
  assert.match(workspaceSource, /mode: 'clinicalProgress'/);
});

test('Report permission guard remains unchanged', () => {
  assert.match(workspaceSource, /session\.isViewAsActive \|\| \(session as any\)\.isShowcaseActive === true/);
  assert.match(workspaceSource, /if \(loading \|\| blocked\) return/);
});

test('No implementation terminology is introduced into visible report copy', () => {
  const visibleCopy = [
    ...workspaceSource.matchAll(/(?:title|subtitle|eyebrow)="([^"]+)"/g),
    ...workspaceSource.matchAll(/<Text[^>]*>([^<{][^<]*)<\/Text>/g),
  ].map((match) => match[1]).join('\n');
  assert.doesNotMatch(visibleCopy, /Firebase|Backend|Firestore|Callable|Resolver|Snapshot|Query|Legacy|\bV2\b/i);
});

console.log(`EDUCATION REPORTS USER-FACING COPY v1.0.0: ${passed}/${passed} PASS`);
