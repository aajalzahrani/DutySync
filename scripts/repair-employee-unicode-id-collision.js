const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
let admin = null;
const {
  canonicalEmployeeId,
  normalizeEmail,
  normalizeName,
  normalizedRole,
} = require(path.join(projectRoot, 'functions', 'employeeIdentity'));

const ACCESS_FIELDS = [
  'accessApproved',
  'isActive',
  'manuallyDisabled',
  'staffActive',
  'staffSourceActive',
  'orienteeSourceActive',
  'effectivePersonType',
  'effectiveAccessEndDate',
  'effectiveAccessActive',
];
const IDENTITY_FIELDS = ['employeeId', 'employeeIdNormalized', 'employeeIdRaw'];
const SAFE_MISSING_FIELDS = [
  'lineManagerEmployeeId',
  'lineManagerId',
  'lineManagerName',
  'fullNameKey',
  'employeeNameKey',
  'createdAt',
  'createdBy',
];
const PROTECTED_TARGET_FIELDS = [
  'orienteeProfileSummary',
  'orienteeProfileRef',
  'orienteeDataHash',
  'orienteeSyncedAt',
  'authUid',
  'accountStatus',
  'mustChangePassword',
  'role',
  'permissions',
  'manualOverrides',
  'updatedAt',
  'updatedBy',
  ...ACCESS_FIELDS,
];
const NAME_FIELD_PATHS = [
  'fullName',
  'employeeName',
  'displayName',
  'staffProfile.displayName',
  'staffProfile.fullName',
  'staffProfile.employeeName',
  'orienteeProfileSummary.displayName',
  'orienteeProfileSummary.fullName',
  'orienteeProfileSummary.employeeName',
];

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? String(process.argv[index + 1] || '') : '';
}

function requiredArgument(name) {
  const value = argument(name).trim();
  if (!value) throw new Error(`Missing required argument: ${name}`);
  return value;
}

function maskEmail(value) {
  const email = normalizeEmail(value);
  if (!email || !email.includes('@')) return email ? '[invalid email hidden]' : '';
  const [local, domain] = email.split('@');
  const maskedLocal = local.length <= 1 ? '*' : `${local[0]}${'*'.repeat(Math.min(6, local.length - 1))}`;
  const domainParts = domain.split('.');
  const maskedDomain = domainParts.map((part, index) => index === domainParts.length - 1 ? part : `${part.slice(0, 1)}***`).join('.');
  return `${maskedLocal}@${maskedDomain}`;
}

function sanitizeName(value) {
  const name = normalizeName(value);
  if (!name) return '';
  return name.split(' ').map((part) => `${part.slice(0, 1)}${part.length > 1 ? '***' : ''}`).join(' ');
}

function firestoreValue(value) {
  if (value === undefined) return { __firestoreType: 'Undefined' };
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Buffer.isBuffer(value)) return { __firestoreType: 'Bytes', base64: value.toString('base64') };
  if (value && typeof value.toDate === 'function' && Number.isFinite(value.seconds) && Number.isFinite(value.nanoseconds)) {
    return { __firestoreType: 'Timestamp', seconds: value.seconds, nanoseconds: value.nanoseconds, iso: value.toDate().toISOString() };
  }
  if (value && typeof value.path === 'string' && value.firestore) return { __firestoreType: 'DocumentReference', path: value.path };
  if (value && Number.isFinite(value.latitude) && Number.isFinite(value.longitude)) {
    return { __firestoreType: 'GeoPoint', latitude: value.latitude, longitude: value.longitude };
  }
  if (Array.isArray(value)) return value.map(firestoreValue);
  if (typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, firestoreValue(value[key])]));
  }
  return String(value);
}

function stableJson(value) {
  return JSON.stringify(firestoreValue(value));
}

function fingerprint(value) {
  return crypto.createHash('sha256').update(stableJson(value)).digest('hex');
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
}

function employeeEmail(data) {
  return normalizeEmail(data.email || data.staffProfile?.email || data.orienteeProfileSummary?.kfmcEmail || '');
}

function normalizePersonName(value) {
  return String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

function hashNormalizedPersonName(value) {
  const normalized = normalizePersonName(value);
  return normalized ? crypto.createHash('sha256').update(normalized, 'utf8').digest('hex') : '';
}

function normalizedSha256Argument(value) {
  const hash = String(value || '').trim().toLowerCase();
  return /^[a-f0-9]{64}$/.test(hash) ? hash : '';
}

function valueAtPath(data, fieldPath) {
  return fieldPath.split('.').reduce((value, key) => value?.[key], data);
}

function personNameCandidates(data) {
  return NAME_FIELD_PATHS
    .map((field) => {
      const value = valueAtPath(data, field);
      const normalized = normalizePersonName(value);
      return normalized ? {
        field,
        normalized,
        normalizedHash: hashNormalizedPersonName(value),
        sanitizedName: sanitizeName(value),
      } : null;
    })
    .filter(Boolean);
}

function comparePersonNames(sourceData, targetData, options = {}) {
  const sourceCandidates = personNameCandidates(sourceData);
  const targetCandidates = personNameCandidates(targetData);
  const matchingPairs = [];
  for (const source of sourceCandidates) {
    for (const target of targetCandidates) {
      if (source.normalized === target.normalized) matchingPairs.push({ sourceField: source.field, targetField: target.field });
    }
  }

  const requestedSourceHash = normalizedSha256Argument(options.sourceNameSha256);
  const requestedTargetHash = normalizedSha256Argument(options.targetNameSha256);
  const reviewedVariantRequested = Boolean(options.confirmReviewedNameVariant);
  const sourceHashMatched = Boolean(requestedSourceHash && sourceCandidates.some((candidate) => candidate.normalizedHash === requestedSourceHash));
  const targetHashMatched = Boolean(requestedTargetHash && targetCandidates.some((candidate) => candidate.normalizedHash === requestedTargetHash));
  const reviewedVariantAccepted = reviewedVariantRequested
    && sourceHashMatched
    && targetHashMatched
    && requestedSourceHash !== requestedTargetHash;
  const exactMatch = sourceCandidates.length > 0 && targetCandidates.length > 0 && matchingPairs.length > 0;

  return {
    compatible: exactMatch || reviewedVariantAccepted,
    exactMatch,
    reviewedVariant: {
      requested: reviewedVariantRequested,
      accepted: reviewedVariantAccepted,
      sourceHashValid: Boolean(requestedSourceHash),
      targetHashValid: Boolean(requestedTargetHash),
      sourceHashMatched,
      targetHashMatched,
      sourceNameSha256: requestedSourceHash,
      targetNameSha256: requestedTargetHash,
    },
    sourceCandidates: sourceCandidates.map((source) => { const candidate = { ...source }; delete candidate.normalized; delete candidate.normalizedHash; return candidate; }),
    targetCandidates: targetCandidates.map((source) => { const candidate = { ...source }; delete candidate.normalized; delete candidate.normalizedHash; return candidate; }),
    matchingPairs,
  };
}

function accessValueState(data, field) {
  if (!own(data, field)) return 'missing';
  if (data[field] === true) return 'true';
  if (data[field] === false) return 'false';
  if (data[field] === null) return 'null';
  return String(data[field]);
}

function compareAccessFields(sourceData, targetData) {
  const fields = Object.fromEntries(ACCESS_FIELDS.map((field) => [field, {
    source: accessValueState(sourceData, field),
    target: accessValueState(targetData, field),
  }]));
  const conflicts = [];
  const restrictionsToCopy = {};
  const manualRestrictions = [
    { field: 'isActive', blockedValue: false },
    { field: 'accessApproved', blockedValue: false },
    { field: 'manuallyDisabled', blockedValue: true },
  ];
  for (const { field, blockedValue } of manualRestrictions) {
    if (sourceData[field] !== blockedValue) continue;
    if (!own(targetData, field)) {
      restrictionsToCopy[field] = blockedValue;
    } else if (targetData[field] !== blockedValue) {
      conflicts.push(`Explicit source restriction conflicts with target ${field}.`);
    }
  }
  return { compatible: conflicts.length === 0, fields, conflicts, restrictionsToCopy };
}

function reviewedUnicodeCorrection(value) {
  const input = String(value || '').trim().normalize('NFKC');
  let replacements = 0;
  const corrected = Array.from(input).map((character) => {
    if (character.codePointAt(0) === 0x0410) {
      replacements += 1;
      return 'A';
    }
    return character;
  }).join('');
  return { corrected, replacements };
}

function isExactReviewedCollision(sourceId, targetId) {
  const correction = reviewedUnicodeCorrection(sourceId);
  return correction.replacements === 1 && correction.corrected === targetId;
}

function sourceIdentityValueMatchesTarget(value, sourceId, targetId) {
  const text = String(value || '').trim();
  if (!text) return true;
  if (text === sourceId || isExactReviewedCollision(text, targetId)) return true;
  try {
    return canonicalEmployeeId(text) === targetId;
  } catch {
    return false;
  }
}

function targetIdentityValueIsCanonical(value, targetId) {
  const text = String(value || '').trim();
  if (!text) return true;
  try {
    return canonicalEmployeeId(text) === targetId;
  } catch {
    return false;
  }
}

function own(data, key) {
  return Object.prototype.hasOwnProperty.call(data || {}, key);
}

function selectedFields(data) {
  return {
    employeeId: String(data.employeeId || ''),
    employeeIdNormalized: String(data.employeeIdNormalized || ''),
    employeeIdRaw: String(data.employeeIdRaw || ''),
    fullName: sanitizeName(data.fullName),
    employeeName: sanitizeName(data.employeeName),
    maskedEmail: maskEmail(employeeEmail(data)),
    role: String(data.role || ''),
    accountStatus: String(data.accountStatus || ''),
    hasAuthUid: Boolean(data.authUid),
    hasStaffProfile: Boolean(data.staffProfile),
    hasOrienteeProfileSummary: Boolean(data.orienteeProfileSummary),
    hasManualOverrides: Boolean(data.manualOverrides && Object.keys(data.manualOverrides).length),
    access: Object.fromEntries(ACCESS_FIELDS.filter((key) => own(data, key)).map((key) => [key, firestoreValue(data[key])])),
    timestamps: collectMatchingFields(data, (key, value) => /(?:at|timestamp)$/i.test(key) && value && typeof value === 'object'),
    sourceHashes: collectMatchingFields(data, (key) => /hash$/i.test(key)),
  };
}

function collectMatchingFields(data, predicate, prefix = '', result = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return result;
  Object.keys(data).forEach((key) => {
    const fieldPath = prefix ? `${prefix}.${key}` : key;
    const value = data[key];
    if (predicate(key, value)) result[fieldPath] = firestoreValue(value);
    if (value && typeof value === 'object' && !Array.isArray(value) && typeof value.toDate !== 'function') {
      collectMatchingFields(value, predicate, fieldPath, result);
    }
  });
  return result;
}

function compareDocuments(sourceData, targetData) {
  const sourceFields = Object.keys(sourceData).sort();
  const targetFields = Object.keys(targetData).sort();
  return {
    fieldsOnlyInSource: sourceFields.filter((key) => !own(targetData, key)),
    fieldsOnlyInTarget: targetFields.filter((key) => !own(sourceData, key)),
    conflictingFields: sourceFields.filter((key) => own(targetData, key) && stableJson(sourceData[key]) !== stableJson(targetData[key])),
  };
}

function collisionGuards(sourceId, targetId, sourceData, targetData, sourceOrienteeExists, targetOrienteeExists, options = {}) {
  const failures = [];
  const nameComparison = comparePersonNames(sourceData, targetData, options);
  const accessComparison = compareAccessFields(sourceData, targetData);
  let targetCanonical = '';
  try {
    targetCanonical = canonicalEmployeeId(targetId);
  } catch {
    failures.push('Target ID is not a valid ASCII Employee ID.');
  }
  let sourceWasRejected = false;
  try {
    canonicalEmployeeId(sourceId);
  } catch {
    sourceWasRejected = true;
  }
  if (!sourceWasRejected || targetCanonical !== targetId || !isExactReviewedCollision(sourceId, targetId)) {
    failures.push('Source/target arguments are reversed or are not the exact reviewed U+0410 to U+0041 collision.');
  }
  if (sourceData.authUid || targetData.authUid) failures.push('One or both employee documents have authUid linkage.');
  if (sourceData.accountStatus === 'activated' || targetData.accountStatus === 'activated') failures.push('One or both employee documents are activated.');
  const sourceEmail = employeeEmail(sourceData);
  const targetEmail = employeeEmail(targetData);
  if (!sourceEmail || !targetEmail || sourceEmail !== targetEmail) failures.push('Normalized employee emails are missing or differ.');
  if (nameComparison.reviewedVariant.requested
      && (!nameComparison.reviewedVariant.sourceHashValid || !nameComparison.reviewedVariant.targetHashValid)) {
    failures.push('Reviewed name variant confirmation requires valid 64-character SHA-256 hashes for both names.');
  }
  if (!nameComparison.compatible) failures.push('Normalized employee names materially differ or cannot be verified from recognized name fields.');
  for (const field of IDENTITY_FIELDS) {
    if (!sourceIdentityValueMatchesTarget(sourceData[field], sourceId, targetId)) failures.push(`Source ${field} does not match the reviewed identity correction.`);
    if (!targetIdentityValueIsCanonical(targetData[field], targetId)) failures.push(`Target ${field} does not match the canonical target identity.`);
  }
  if (normalizedRole(sourceData.role) !== normalizedRole(targetData.role)) failures.push('Protected role values conflict.');
  failures.push(...accessComparison.conflicts);
  const sourceOverrides = sourceData.manualOverrides && Object.keys(sourceData.manualOverrides).length ? sourceData.manualOverrides : null;
  const targetOverrides = targetData.manualOverrides && Object.keys(targetData.manualOverrides).length ? targetData.manualOverrides : null;
  if (sourceOverrides && stableJson(sourceOverrides) !== stableJson(targetOverrides)) {
    failures.push('manualOverrides conflict.');
  }
  if (sourceOrienteeExists) failures.push('The non-ASCII source has an orienteeDirectory document; this repair will not merge or delete it.');
  if (!targetOrienteeExists) failures.push('The expected canonical orienteeDirectory target document is missing.');
  return { failures: Array.from(new Set(failures)), nameComparison, accessComparison };
}

function meaningfulRawId(sourceData, targetData, targetId) {
  for (const value of [targetData.employeeIdRaw, sourceData.employeeIdRaw, targetId]) {
    try {
      if (canonicalEmployeeId(value) === targetId) return String(value).trim().normalize('NFKC');
    } catch { /* An invalid candidate is ignored; keep looking for the exact canonical identity. */ }
  }
  return targetId;
}

function buildMergePayload(sourceData, targetData, targetId, accessComparison = compareAccessFields(sourceData, targetData)) {
  const payload = {};
  const copiedSafeMissingFields = [];
  for (const field of SAFE_MISSING_FIELDS) {
    if (!own(targetData, field) && own(sourceData, field)) {
      if (field === 'orienteeProfileRef' && sourceData[field] !== `orienteeDirectory/${targetId}`) continue;
      payload[field] = sourceData[field];
      copiedSafeMissingFields.push(field);
    }
  }
  if (!own(targetData, 'accountStatus') && sourceData.accountStatus === 'not_activated') {
    payload.accountStatus = 'not_activated';
    copiedSafeMissingFields.push('accountStatus');
  }
  if (!own(targetData, 'mustChangePassword') && own(sourceData, 'mustChangePassword')) {
    payload.mustChangePassword = sourceData.mustChangePassword;
    copiedSafeMissingFields.push('mustChangePassword');
  }
  if (!own(targetData, 'isActive') && own(sourceData, 'isActive')) {
    payload.isActive = sourceData.isActive;
    copiedSafeMissingFields.push('isActive');
  }
  for (const [field, value] of Object.entries(accessComparison.restrictionsToCopy)) {
    if (!own(payload, field)) {
      payload[field] = value;
      copiedSafeMissingFields.push(field);
    }
  }
  payload.employeeId = targetId;
  payload.employeeIdNormalized = targetId;
  payload.employeeIdRaw = meaningfulRawId(sourceData, targetData, targetId);
  return { payload, copiedSafeMissingFields };
}

function documentBackup(snapshot) {
  return {
    path: snapshot.ref.path,
    exists: snapshot.exists,
    data: snapshot.exists ? firestoreValue(snapshot.data() || {}) : null,
  };
}

function printHuman(report) {
  console.log(`Unicode Employee ID collision repair - ${report.mode.toUpperCase()}`);
  console.log(`Project: ${report.projectId}`);
  console.log(`Source: employees/${report.sourceId}`);
  console.log(`Target: employees/${report.targetId}`);
  console.log(`Eligible for apply: ${report.eligibleForApply}`);
  console.log(`Backup: ${report.backupFile}`);
  console.log(`Source summary: ${JSON.stringify(report.source)}`);
  console.log(`Target summary: ${JSON.stringify(report.target)}`);
  console.log(`Name fields compared: ${JSON.stringify({ source: report.nameComparison.sourceCandidates, target: report.nameComparison.targetCandidates, matchingPairs: report.nameComparison.matchingPairs })}`);
  console.log(`Normalized-name compatible: ${report.nameComparison.compatible}`);
  console.log(`Reviewed name variant: ${JSON.stringify(report.nameComparison.reviewedVariant)}`);
  console.log(`Access fields compared: ${JSON.stringify(report.accessComparison.fields)}`);
  console.log(`Safe source-only fields to copy: ${report.copiedSafeMissingFields.join(', ') || 'none'}`);
  console.log(`Protected target-owned fields: ${report.protectedTargetFields.join(', ')}`);
  console.log(`Fields only in source: ${report.comparison.fieldsOnlyInSource.join(', ') || 'none'}`);
  console.log(`Fields only in target: ${report.comparison.fieldsOnlyInTarget.join(', ') || 'none'}`);
  console.log(`Conflicting fields: ${report.comparison.conflictingFields.join(', ') || 'none'}`);
  console.log(`Safety failures: ${report.safetyFailures.join(' | ') || 'none'}`);
  if (report.verification) console.log(`Final verification: ${JSON.stringify(report.verification)}`);
  console.log(`JSON report: ${report.reportFile}`);
}

async function main() {
  admin = require(path.join(projectRoot, 'functions', 'node_modules', 'firebase-admin'));
  const credentialPath = path.resolve(requiredArgument('--credentials'));
  const requestedProject = requiredArgument('--project');
  const sourceId = requiredArgument('--source-id');
  const targetId = requiredArgument('--target-id');
  const apply = process.argv.includes('--apply');
  const confirmed = process.argv.includes('--confirm-exact-collision');
  const nameReviewOptions = {
    confirmReviewedNameVariant: process.argv.includes('--confirm-reviewed-name-variant'),
    sourceNameSha256: argument('--source-name-sha256'),
    targetNameSha256: argument('--target-name-sha256'),
  };
  if (apply && !confirmed) throw new Error('Mutation requires both --apply and --confirm-exact-collision.');
  if (!fs.existsSync(credentialPath)) throw new Error(`Credential file not found: ${credentialPath}`);
  const serviceAccount = JSON.parse(fs.readFileSync(credentialPath, 'utf8'));
  if (!serviceAccount.project_id || serviceAccount.project_id !== requestedProject) {
    throw new Error(`Credential project ${serviceAccount.project_id || '[missing]'} does not match --project ${requestedProject}.`);
  }

  admin.initializeApp({ credential: admin.credential.cert(serviceAccount), projectId: serviceAccount.project_id });
  const db = admin.firestore();
  const sourceRef = db.collection('employees').doc(sourceId);
  const targetRef = db.collection('employees').doc(targetId);
  const sourceOrienteeRef = db.collection('orienteeDirectory').doc(sourceId);
  const targetOrienteeRef = db.collection('orienteeDirectory').doc(targetId);
  const [sourceSnap, targetSnap, sourceOrienteeSnap, targetOrienteeSnap] = await db.getAll(sourceRef, targetRef, sourceOrienteeRef, targetOrienteeRef);
  if (!sourceSnap.exists) throw new Error(`Source employee document does not exist: ${sourceRef.path}`);
  if (!targetSnap.exists) throw new Error(`Target employee document does not exist: ${targetRef.path}`);

  const sourceData = sourceSnap.data() || {};
  const targetData = targetSnap.data() || {};
  const guardResult = collisionGuards(
    sourceId,
    targetId,
    sourceData,
    targetData,
    sourceOrienteeSnap.exists,
    targetOrienteeSnap.exists,
    nameReviewOptions,
  );
  const safetyFailures = guardResult.failures;
  const comparison = compareDocuments(sourceData, targetData);
  const { payload, copiedSafeMissingFields } = buildMergePayload(sourceData, targetData, targetId, guardResult.accessComparison);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outputDirectory = path.join(projectRoot, 'backup-before-unicode-identity-repair');
  const baseName = `${timestamp}_${targetId.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  const backupFile = path.join(outputDirectory, `${baseName}_backup.json`);
  const reportFile = path.join(outputDirectory, `${baseName}_report.json`);
  const backup = {
    generatedAt: new Date().toISOString(),
    projectId: requestedProject,
    sourceEmployee: documentBackup(sourceSnap),
    targetEmployee: documentBackup(targetSnap),
    sourceOrienteeDirectory: documentBackup(sourceOrienteeSnap),
    targetOrienteeDirectory: documentBackup(targetOrienteeSnap),
  };
  writeJson(backupFile, backup);

  const report = {
    generatedAt: new Date().toISOString(),
    mode: apply ? 'apply' : 'dry-run',
    projectId: requestedProject,
    sourceId,
    targetId,
    backupFile,
    reportFile,
    eligibleForApply: safetyFailures.length === 0,
    safetyFailures,
    source: selectedFields(sourceData),
    target: selectedFields(targetData),
    sourceOrienteeExists: sourceOrienteeSnap.exists,
    targetOrienteeExists: targetOrienteeSnap.exists,
    nameComparison: guardResult.nameComparison,
    accessComparison: guardResult.accessComparison,
    comparison,
    copiedSafeMissingFields,
    protectedTargetFields: PROTECTED_TARGET_FIELDS,
    fieldsNotAutoCopied: comparison.fieldsOnlyInSource.filter((field) => !copiedSafeMissingFields.includes(field)),
    mergeIdentityFields: { employeeId: targetId, employeeIdNormalized: targetId, employeeIdRaw: payload.employeeIdRaw },
    verification: null,
  };

  if (apply) {
    if (safetyFailures.length) {
      report.applyRefused = true;
      process.exitCode = 2;
    } else {
      const sourceFingerprint = fingerprint(sourceData);
      const targetFingerprint = fingerprint(targetData);
      await db.runTransaction(async (transaction) => {
        const [currentSource, currentTarget, currentSourceOrientee, currentTargetOrientee] = await transaction.getAll(sourceRef, targetRef, sourceOrienteeRef, targetOrienteeRef);
        if (!currentSource.exists || !currentTarget.exists) throw new Error('Source or target changed before merge.');
        if (currentSourceOrientee.exists || !currentTargetOrientee.exists) throw new Error('Related orienteeDirectory documents changed before merge.');
        if (fingerprint(currentSource.data() || {}) !== sourceFingerprint || fingerprint(currentTarget.data() || {}) !== targetFingerprint) {
          throw new Error('Source or target changed after the reviewed backup. Run a new dry run.');
        }
        transaction.set(targetRef, payload, { merge: true });
      });

      const mergedTarget = await targetRef.get();
      const mergedData = mergedTarget.data() || {};
      const mergeVerified = mergedTarget.exists
        && mergedData.employeeId === targetId
        && mergedData.employeeIdNormalized === targetId
        && Object.keys(payload).every((field) => stableJson(mergedData[field]) === stableJson(payload[field]));
      if (!mergeVerified) throw new Error('Post-merge verification failed. Source document was not deleted.');
      const mergedTargetFingerprint = fingerprint(mergedData);

      await db.runTransaction(async (transaction) => {
        const [currentSource, currentTarget, currentSourceOrientee, currentTargetOrientee] = await transaction.getAll(sourceRef, targetRef, sourceOrienteeRef, targetOrienteeRef);
        if (!currentSource.exists) throw new Error('Source disappeared before verified deletion.');
        if (fingerprint(currentSource.data() || {}) !== sourceFingerprint) throw new Error('Source changed before deletion.');
        const currentTargetData = currentTarget.data() || {};
        if (!currentTarget.exists || currentTargetData.employeeId !== targetId || currentTargetData.employeeIdNormalized !== targetId) {
          throw new Error('Canonical target failed final transaction verification.');
        }
        if (fingerprint(currentTargetData) !== mergedTargetFingerprint) throw new Error('Canonical target changed after post-merge verification.');
        if (currentSourceOrientee.exists || !currentTargetOrientee.exists) throw new Error('Related orienteeDirectory documents changed before deletion.');
        transaction.delete(sourceRef);
      });

      const [finalSource, finalTarget, finalSourceOrientee, finalTargetOrientee] = await db.getAll(sourceRef, targetRef, sourceOrienteeRef, targetOrienteeRef);
      report.verification = {
        sourceEmployeeDeleted: !finalSource.exists,
        targetEmployeeExists: finalTarget.exists,
        targetEmployeeIdCanonical: finalTarget.exists && finalTarget.data()?.employeeId === targetId && finalTarget.data()?.employeeIdNormalized === targetId,
        sourceOrienteeAbsent: !finalSourceOrientee.exists,
        targetOrienteePreserved: finalTargetOrientee.exists,
      };
      if (!Object.values(report.verification).every(Boolean)) throw new Error('Final verification failed after source deletion. Review the local backup immediately.');
    }
  }

  writeJson(reportFile, report);
  printHuman(report);
  console.log('\nJSON report:');
  console.log(JSON.stringify(report, null, 2));
  if (!apply && safetyFailures.length) process.exitCode = 2;
}

module.exports = {
  normalizePersonName,
  hashNormalizedPersonName,
  personNameCandidates,
  comparePersonNames,
  compareAccessFields,
  collisionGuards,
  buildMergePayload,
};

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(`Repair failed: ${error.message}`);
      process.exitCode = 1;
    })
    .finally(async () => {
      if (admin?.apps?.length) await admin.app().delete().catch(() => null);
    });
}
