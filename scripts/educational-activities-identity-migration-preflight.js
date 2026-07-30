#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const projectRoot = path.resolve(__dirname, '..');
const admin = require(path.join(projectRoot, 'functions', 'node_modules', 'firebase-admin'));

const EDUCATIONAL_COLLECTIONS = [
  'educationalActivities',
  'educationalActivitySessions',
  'educationalActivityBookings',
  'educationalActivityAttendanceRequests',
];

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : '';
}

function exactId(value) {
  return String(value ?? '').trim().replace(/\s+/g, '').toUpperCase();
}

function legacyId(value) {
  const exact = exactId(value);
  return /^\d+$/.test(exact) ? exact.replace(/^0+/, '') || '0' : exact;
}

function deterministicId(...parts) {
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);
}

function correlationId(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex').slice(0, 12);
}

function hasStableIdentity(value = {}, prefix = '') {
  const field = (name) => value[`${prefix}${name}`];
  return Boolean(
    String(field('AuthUid') || '').trim()
      || String(field('EmployeeDocumentId') || '').trim()
      || exactId(field('EmployeeIdExact'))
      || (prefix === 'employee' && (
        String(value.authUid || '').trim()
          || String(value.employeeDocumentId || '').trim()
          || exactId(value.employeeIdExact)
      )),
  );
}

function identityFields(value = {}) {
  return [
    value.employeeId,
    value.employeeIdExact,
    value.employeeIdNormalized,
    value.createdByEmployeeId,
    value.createdByEmployeeIdExact,
    value.createdByEmployeeIdNormalized,
    value.organizerEmployeeIdExact,
  ].map(exactId).filter(Boolean);
}

async function main() {
  if (process.argv.includes('--apply')) {
    throw new Error('This preflight is read-only. No migration writes are implemented.');
  }
  const credentialPath = path.resolve(
    argument('--credentials')
      || process.env.GOOGLE_APPLICATION_CREDENTIALS
      || path.join(projectRoot, 'serviceAccountKey.json'),
  );
  if (!fs.existsSync(credentialPath)) {
    throw new Error(`Credentials not found: ${credentialPath}`);
  }
  const serviceAccount = JSON.parse(fs.readFileSync(credentialPath, 'utf8'));
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id,
  });
  const db = admin.firestore();
  const employees = await db.collection('employees').get();
  const legacyToExact = new Map();
  let unresolvedEmployees = 0;
  let leadingZeroExactIds = 0;
  employees.docs.forEach((document) => {
    const data = document.data() || {};
    const exact = exactId(
      data.employeeIdExact
        || data.employeeIdRaw
        || data.staffProfile?.employeeId
        || data.employeeId
        || document.id,
    );
    if (!exact) {
      unresolvedEmployees += 1;
      return;
    }
    if (/^0+\d+$/.test(exact)) leadingZeroExactIds += 1;
    const legacy = legacyId(exact);
    if (!legacyToExact.has(legacy)) legacyToExact.set(legacy, new Set());
    legacyToExact.get(legacy).add(exact);
  });
  const collisions = Array.from(legacyToExact.entries())
    .filter(([, values]) => values.size > 1)
    .map(([legacy, values]) => ({
      correlationId: correlationId(legacy),
      exactIdentityCount: values.size,
    }));
  const collections = {};
  let legacySpeakerAssignments = 0;
  let legacyOrganizerAssignments = 0;
  let documentsMissingStableEmployeeReference = 0;
  let qrBookingDocumentIdMismatch = 0;
  let legacyExcusedAttendance = 0;
  let notRecordedWithStaleEvidence = 0;
  for (const collectionName of EDUCATIONAL_COLLECTIONS) {
    const snapshot = await db.collection(collectionName).get();
    let unresolvedDocuments = 0;
    let legacyOnlyDocuments = 0;
    snapshot.docs.forEach((document) => {
      const value = document.data() || {};
      const fields = identityFields(value);
      const stableReferences = [
        value.employeeAuthUid,
        value.employeeDocumentId,
        value.createdByAuthUid,
        value.createdByEmployeeDocumentId,
        value.organizerAuthUid,
        value.organizerEmployeeDocumentId,
      ].map((item) => String(item || '').trim()).filter(Boolean);
      if (!fields.length && !stableReferences.length) unresolvedDocuments += 1;
      if (fields.length && !stableReferences.length && Number(value.identitySchemaVersion || 0) < 2) {
        legacyOnlyDocuments += 1;
      }
      if (['educationalActivityBookings', 'educationalActivityAttendanceRequests'].includes(collectionName)
        && !hasStableIdentity(value, 'employee')) {
        documentsMissingStableEmployeeReference += 1;
      }
      if (collectionName === 'educationalActivities') {
        const speakers = Array.isArray(value.speakers) ? value.speakers : [];
        legacySpeakerAssignments += speakers.filter((speaker) =>
          !hasStableIdentity(speaker, 'employee')).length;
        if (value.organizer && !hasStableIdentity(value.organizer, 'employee')) {
          legacyOrganizerAssignments += 1;
        }
      }
      if (collectionName === 'educationalActivityBookings') {
        const activityId = String(value.activityId || '').trim();
        const stableKey = String(value.employeeAuthUid || '').trim()
          ? `employeeAuth:${String(value.employeeAuthUid).trim()}`
          : String(value.employeeDocumentId || '').trim()
            ? `employeeDoc:${String(value.employeeDocumentId).trim()}`
            : exactId(value.employeeIdExact)
              ? `employeeExact:${exactId(value.employeeIdExact)}`
              : '';
        if (activityId && stableKey
          && document.id !== deterministicId(activityId, stableKey)) {
          qrBookingDocumentIdMismatch += 1;
        }
        const attendanceStatus = String(value.attendanceStatus || '').trim().toLowerCase();
        if (attendanceStatus === 'excused' || attendanceStatus === 'excused_legacy') {
          legacyExcusedAttendance += 1;
        }
        if (attendanceStatus === 'not_recorded'
          && (value.checkedInAt || value.attendanceRecordedAt || value.attendanceMethod)) {
          notRecordedWithStaleEvidence += 1;
        }
      }
    });
    collections[collectionName] = {
      documents: snapshot.size,
      unresolvedDocuments,
      legacyOnlyDocuments,
    };
  }
  const notifications = await db.collection('notifications').get();
  const legacyNotificationRecipientIdentities = notifications.docs.filter((document) => {
    const value = document.data() || {};
    return Number(value.recipientIdentitySchemaVersion || 1) < 2
      || !hasStableIdentity(value, 'recipient');
  }).length;
  const report = {
    mode: 'dry-run-read-only',
    projectId: serviceAccount.project_id,
    employees: employees.size,
    unresolvedEmployees,
    leadingZeroExactIds,
    legacyCollisionGroups: collisions.length,
    collisionDiagnostics: collisions,
    migrationSafe: collisions.length === 0,
    collections,
    legacyActivities: collections.educationalActivities?.legacyOnlyDocuments || 0,
    legacySessions: collections.educationalActivitySessions?.legacyOnlyDocuments || 0,
    legacyBookings: collections.educationalActivityBookings?.legacyOnlyDocuments || 0,
    legacyAttendanceRequests:
      collections.educationalActivityAttendanceRequests?.legacyOnlyDocuments || 0,
    legacySpeakerAssignments,
    legacyOrganizerAssignments,
    legacyNotificationRecipientIdentities,
    documentsMissingStableEmployeeReference,
    qrBookingDocumentIdMismatch,
    legacyExcusedAttendance,
    notRecordedWithStaleEvidence,
    notificationDocumentsScanned: notifications.size,
    writes: 0,
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (collisions.length) {
    process.exitCode = 2;
  }
}

main()
  .catch((error) => {
    console.error(`Educational identity preflight failed: ${String(error?.message || error)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.all(admin.apps.map((app) => app.delete()));
  });
