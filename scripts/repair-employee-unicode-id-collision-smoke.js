const {
  normalizePersonName,
  hashNormalizedPersonName,
  comparePersonNames,
  compareAccessFields,
  collisionGuards,
  buildMergePayload,
} = require('./repair-employee-unicode-id-collision');

function assert(condition, message) {
  if (!condition) throw new Error(`Unicode repair guard smoke failed: ${message}`);
}

assert(normalizePersonName('  First   Last  ') === normalizePersonName('First Last'), 'repeated whitespace names must match');
assert(normalizePersonName('FIRST LAST') === normalizePersonName('first last'), 'Latin case differences must match');

const alternateNameMatch = comparePersonNames(
  { staffProfile: { displayName: 'First Last' } },
  { fullName: '', orienteeProfileSummary: { displayName: 'First   Last' } },
);
assert(alternateNameMatch.compatible, 'a missing primary candidate must not block another recognized matching pair');
assert(alternateNameMatch.matchingPairs.some((pair) => pair.sourceField === 'staffProfile.displayName' && pair.targetField === 'orienteeProfileSummary.displayName'), 'matching name field paths must be reported');
assert(!comparePersonNames({ fullName: 'First Last' }, { fullName: 'Different Person' }).compatible, 'materially different names must block');

const reviewedSourceName = 'Example Person AlMozaini';
const reviewedTargetName = 'Example Person AlMuzaini';
const reviewedSourceHash = hashNormalizedPersonName(reviewedSourceName);
const reviewedTargetHash = hashNormalizedPersonName(reviewedTargetName);
const reviewedNameVariant = comparePersonNames(
  { fullName: reviewedSourceName },
  { fullName: reviewedTargetName },
  {
    confirmReviewedNameVariant: true,
    sourceNameSha256: reviewedSourceHash,
    targetNameSha256: reviewedTargetHash,
  },
);
assert(reviewedNameVariant.compatible, 'explicit reviewed name variant with exact hashes must be accepted');
assert(reviewedNameVariant.reviewedVariant.accepted, 'reviewed name variant acceptance must be reported');
assert(!comparePersonNames(
  { fullName: reviewedSourceName },
  { fullName: reviewedTargetName },
  {
    confirmReviewedNameVariant: true,
    sourceNameSha256: '0'.repeat(64),
    targetNameSha256: reviewedTargetHash,
  },
).compatible, 'wrong source name hash must remain blocked');
assert(!comparePersonNames(
  { fullName: reviewedSourceName },
  { fullName: reviewedTargetName },
).compatible, 'name variant must remain blocked without explicit confirmation');

const compatibleAccess = compareAccessFields({ isActive: true }, { staffActive: true });
assert(compatibleAccess.compatible, 'source isActive true and target staffActive true must be compatible');
assert(compatibleAccess.fields.isActive.source === 'true' && compatibleAccess.fields.isActive.target === 'missing', 'missing versus true state must be reported');
assert(compareAccessFields({}, { isActive: true }).compatible, 'missing versus true must be compatible');

const blockedSource = compareAccessFields({ isActive: false }, {});
const blockedPayload = buildMergePayload({ isActive: false }, {}, 'A250979', blockedSource).payload;
assert(blockedSource.compatible && blockedPayload.isActive === false, 'source isActive false must be preserved when target is missing');

const approvalSource = compareAccessFields({ accessApproved: false }, {});
const approvalPayload = buildMergePayload({ accessApproved: false }, {}, 'A250979', approvalSource).payload;
assert(approvalSource.compatible && approvalPayload.accessApproved === false, 'source accessApproved false must be preserved when target is missing');

const sourceId = '\u0410250979';
const targetId = 'A250979';
const source = {
  employeeId: sourceId,
  employeeIdNormalized: sourceId,
  email: 'same@kfmc.med.sa',
  role: 'orientee',
  staffProfile: { displayName: 'First Last' },
  manualOverrides: { fullName: 'Source Override' },
};
const target = {
  employeeId: targetId,
  employeeIdNormalized: targetId,
  email: 'same@kfmc.med.sa',
  role: 'orientee',
  orienteeProfileSummary: { displayName: 'First Last' },
  manualOverrides: { fullName: 'Target Override' },
};
const manualOverrideGuard = collisionGuards(sourceId, targetId, source, target, false, true);
assert(manualOverrideGuard.failures.includes('manualOverrides conflict.'), 'conflicting manualOverrides must block');

console.log(JSON.stringify({ accepted: true, nameCases: 7, accessCases: 4, manualOverrideCases: 1, totalCases: 12 }, null, 2));
