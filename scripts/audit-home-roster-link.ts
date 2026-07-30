import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

type AnyRecord = Record<string, any>;

const projectRoot = path.resolve(__dirname, '..');
const argumentsList = process.argv.slice(2);

function argument(name: string) {
  const index = argumentsList.indexOf(name);
  return index >= 0 ? String(argumentsList[index + 1] || '').trim() : '';
}

function normalizeEmployeeId(value: unknown) {
  const compact = String(value || '')
    .trim()
    .normalize('NFKC')
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!compact) return '';
  return /^\d+$/.test(compact) ? compact.replace(/^0+(?=\d)/, '') : compact;
}

function fingerprint(value: unknown) {
  const normalized = normalizeEmployeeId(value) || String(value || '').trim().toLowerCase();
  return normalized ? crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 10) : '';
}

function maskedId(value: unknown) {
  const text = String(value || '').trim();
  if (!text) return '';
  return `${'*'.repeat(Math.max(3, text.length - 2))}${text.slice(-2)}`;
}

function sanitizedName(value: unknown) {
  return String(value || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => `${part.slice(0, 1).toUpperCase()}***`)
    .join(' ');
}

function sanitizedRosterDocumentId(value: unknown) {
  const text = String(value || '').trim();
  const match = text.match(/^(admin|cc|gc|ambulatory)_(.+)_(\d{4}_p\d+)$/i);
  if (!match) return text ? `[doc:${fingerprint(text)}]` : '';
  return `${match[1]}_[id:${fingerprint(match[2])}]_${match[3]}`;
}

function readMillis(value: any) {
  return Number(value?.toMillis?.() || Date.parse(value || '') || 0);
}

function normalizeShift(value: unknown) {
  const text = String(value || '').trim().toLowerCase();
  if (text === 'night' || text === 'n' || text.includes('night')) return 'night';
  if (text === 'day' || text === 'd' || text.includes('day')) return 'day';
  return '';
}

function toSafeMember(value: AnyRecord) {
  return {
    identity: {
      maskedEmployeeId: maskedId(value.employeeId),
      maskedEmployeeIdNormalized: maskedId(value.employeeIdNormalized),
      fingerprint: fingerprint(value.employeeIdNormalized || value.employeeId),
      normalizedIdsAgree: normalizeEmployeeId(value.employeeId) === normalizeEmployeeId(value.employeeIdNormalized),
    },
    name: sanitizedName(value.employeeName || value.fullName || value.name),
    code: String(value.orienteeCode || value.shiftCode || '').trim(),
    rosterType: String(value.rosterType || '').trim(),
    sourceRosterType: String(value.sourceRosterType || '').trim(),
    sourceSheetName: String(value.sourceSheetName || '').trim(),
    sourceShift: String(value.sourceShift || '').trim(),
    targetArea: String(value.targetArea || '').trim(),
    targetShift: String(value.targetShift || '').trim(),
    trainerRosterType: String(value.trainerRosterType || '').trim(),
    trainerShift: String(value.trainerShift || '').trim(),
    trainerNumber: String(value.trainerNumber || '').trim(),
    derivedTargetTrainerCode: String(value.derivedTargetTrainerCode || '').trim(),
  };
}

function selectNewestRosterDoc(documents: Array<{ id: string; data: AnyRecord }>, date: string) {
  return documents
    .filter((item) => item.data?.shifts && Object.prototype.hasOwnProperty.call(item.data.shifts, date))
    .sort((left, right) => {
      const freshness = Math.max(
        readMillis(right.data.updatedAt),
        readMillis(right.data.uploadedAt),
        readMillis(right.data.importedAt),
      ) - Math.max(
        readMillis(left.data.updatedAt),
        readMillis(left.data.uploadedAt),
        readMillis(left.data.importedAt),
      );
      return freshness || String(right.data.uploadKey || right.id).localeCompare(String(left.data.uploadKey || left.id));
    })[0] || null;
}

async function main() {
  const targetDate = argument('--date') || '2026-07-29';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) throw new Error('Use --date YYYY-MM-DD.');
  const requestedEmployee = normalizeEmployeeId(argument('--employee'));
  const credentialPath = path.resolve(
    argument('--credentials')
      || process.env.GOOGLE_APPLICATION_CREDENTIALS
      || path.join(projectRoot, 'serviceAccountKey.json'),
  );
  if (!fs.existsSync(credentialPath)) {
    throw new Error(`Credentials not found: ${credentialPath}`);
  }

  // The audit intentionally exposes only Firestore read methods.
  const admin = require(path.join(projectRoot, 'functions', 'node_modules', 'firebase-admin'));
  const serviceAccount = JSON.parse(fs.readFileSync(credentialPath, 'utf8'));
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id,
  });
  const db = admin.firestore();
  const rosterTypes = ['cc', 'gc', 'admin', 'ambulatory'];
  const coverageRefs = rosterTypes.map((rosterType) => db.doc(`rosterDailyCoverage/${targetDate}_${rosterType}`));
  const uploadRefs = rosterTypes.map((rosterType) => db.doc(`rosterUploads/${rosterType}`));
  const [coverageSnaps, uploadSnaps] = await Promise.all([
    db.getAll(...coverageRefs),
    db.getAll(...uploadRefs),
  ]);

  const coverageDocuments = coverageSnaps
    .filter((snap: any) => snap.exists)
    .map((snap: any) => ({ id: snap.id, data: snap.data() || {} }));
  const uploadDocuments = uploadSnaps
    .filter((snap: any) => snap.exists)
    .map((snap: any) => ({ id: snap.id, data: snap.data() || {} }));
  const allOrientees = coverageDocuments.flatMap((item: any) =>
    (Array.isArray(item.data.orienteeStaff) ? item.data.orienteeStaff : [])
      .map((entry: AnyRecord) => ({ ...entry, coverageDocumentId: item.id })),
  );
  const orientees = allOrientees.filter((entry: AnyRecord) =>
    !requestedEmployee
      || normalizeEmployeeId(entry.employeeIdNormalized || entry.employeeId) === requestedEmployee,
  );
  const allCoverageStaff = coverageDocuments.flatMap((item: any) =>
    (Array.isArray(item.data.coverageStaff) ? item.data.coverageStaff : [])
      .map((entry: AnyRecord) => ({ ...entry, coverageDocumentId: item.id })),
  );
  const matching = require(path.join(projectRoot, 'functions', 'orienteeMatching.js'));
  const manualSnapshot = await db.collection('orienteeManualAssignments')
    .where('date', '==', targetDate)
    .limit(100)
    .get();
  const manualAssignments = manualSnapshot.docs.map((docSnap: any) => ({ id: docSnap.id, ...docSnap.data() }));

  const rosterQueries = await Promise.all(orientees.map(async (entry: AnyRecord) => {
    const employeeIdNormalized = normalizeEmployeeId(entry.employeeIdNormalized || entry.employeeId);
    const snapshot = await db.collection('employeeRosters')
      .where('employeeIdNormalized', '==', employeeIdNormalized)
      .limit(60)
      .get();
    return {
      employeeIdNormalized,
      documents: snapshot.docs.map((docSnap: any) => ({ id: docSnap.id, data: docSnap.data() || {} })),
    };
  }));

  const rows = await Promise.all(orientees.map(async (entry: AnyRecord) => {
    const employeeIdNormalized = normalizeEmployeeId(entry.employeeIdNormalized || entry.employeeId);
    const rosterQuery = rosterQueries.find((item) => item.employeeIdNormalized === employeeIdNormalized);
    const selectedRoster = selectNewestRosterDoc(rosterQuery?.documents || [], targetDate);
    const rawShift = selectedRoster?.data?.shifts?.[targetDate] || null;
    const context = matching.resolveTargetContext(
      entry,
      targetDate,
      entry.targetShift || entry.trainerShift || entry.sourceShift,
      entry.targetArea || entry.trainerRosterType || entry.rosterType,
    );
    const manual = manualAssignments.find((assignment: AnyRecord) => {
      const orienteeId = normalizeEmployeeId(
        assignment.orienteeEmployeeIdNormalized || assignment.orienteeEmployeeId,
      );
      return orienteeId && orienteeId === employeeIdNormalized;
    }) || null;
    const manualTrainerKey = normalizeEmployeeId(
      manual?.trainerEmployeeIdNormalized || manual?.trainerEmployeeId,
    );
    const automaticTrainer = allCoverageStaff.find((trainer: AnyRecord) =>
      matching.orienteeMatchesTrainer(trainer, entry, context.targetArea, context.targetShift),
    ) || null;
    const manualTrainer = manualTrainerKey
      ? allCoverageStaff.find((trainer: AnyRecord) =>
        normalizeEmployeeId(trainer.employeeIdNormalized || trainer.employeeId) === manualTrainerKey)
      : null;
    const trainer = manual ? manualTrainer : automaticTrainer;
    const rawId = String(entry.employeeId || '').trim();
    const employeeDocIds = Array.from(new Set([rawId, employeeIdNormalized].filter(Boolean)));
    const employeeSnaps = employeeDocIds.length
      ? await db.getAll(...employeeDocIds.map((id) => db.doc(`employees/${id}`)))
      : [];
    const orienteeDirectorySnaps = employeeDocIds.length
      ? await db.getAll(...employeeDocIds.map((id) => db.doc(`orienteeDirectory/${id}`)))
      : [];
    const employeeMatches = employeeSnaps.filter((snap: any) => snap.exists);
    const directoryMatches = orienteeDirectorySnaps.filter((snap: any) => snap.exists);

    return {
      identity: toSafeMember(entry).identity,
      name: sanitizedName(entry.employeeName),
      coverageDocumentId: entry.coverageDocumentId,
      coverageEntry: toSafeMember(entry),
      directory: {
        employeeDocumentIds: employeeMatches.map((snap: any) => maskedId(snap.id)),
        employeeDocumentCount: employeeMatches.length,
        employeeRoleValues: employeeMatches.map((snap: any) => String(snap.data()?.role || '')).filter(Boolean),
        authLinked: employeeMatches.some((snap: any) => !!snap.data()?.authUid),
        orienteeDirectoryDocumentIds: directoryMatches.map((snap: any) => maskedId(snap.id)),
        orienteeDirectoryDocumentCount: directoryMatches.length,
        rawCanonicalCollision: employeeMatches.length > 1,
      },
      employeeRoster: {
        documentsFound: rosterQuery?.documents.map((item) => sanitizedRosterDocumentId(item.id)) || [],
        selectedDocumentId: sanitizedRosterDocumentId(selectedRoster?.id),
        selectedUploadKey: String(selectedRoster?.data?.uploadKey || ''),
        sourceFile: String(selectedRoster?.data?.sourceFile || ''),
        date: targetDate,
        rawCode: String(rawShift?.code || ''),
        storedType: String(rawShift?.type || ''),
        sourceSheetName: String(rawShift?.sourceSheetName || ''),
        sourceShift: String(rawShift?.sourceShift || ''),
        targetArea: String(rawShift?.targetArea || ''),
        targetShift: String(rawShift?.targetShift || ''),
      },
      resolvedTarget: {
        area: context.targetArea,
        shift: context.targetShift,
        trainerCode: context.derivedTargetTrainerCode,
        resolutionType: context.targetResolutionType,
      },
      trainer: trainer
        ? {
          status: manualTrainer ? 'manual' : 'matched',
          name: sanitizedName(trainer.employeeName),
          maskedEmployeeId: maskedId(trainer.employeeIdNormalized || trainer.employeeId),
          code: String(trainer.shiftCode || ''),
          rosterType: String(trainer.rosterType || ''),
          coverageDocumentId: trainer.coverageDocumentId,
        }
        : {
          status: manual ? 'manual-reference-not-on-duty' : 'not-found',
          expectedCode: context.derivedTargetTrainerCode,
          expectedArea: context.targetArea,
          expectedShift: context.targetShift,
        },
      diagnosis: {
        identityFound: employeeMatches.length > 0,
        rosterDateFound: !!rawShift,
        coverageOrienteeFound: true,
        storedAsOff: String(rawShift?.type || '').toUpperCase() === 'OFF',
        homeReverseTrainerLookupRequired: true,
      },
    };
  }));

  const report = {
    audit: 'DutySync Home roster link',
    readOnly: true,
    projectId: serviceAccount.project_id,
    targetDate,
    requestedEmployeeFingerprint: requestedEmployee ? fingerprint(requestedEmployee) : '',
    coverageDocumentIds: coverageDocuments.map((item) => item.id),
    currentUploads: uploadDocuments.map((item) => ({
      rosterType: item.id,
      uploadKey: String(item.data.latestUploadKey || item.data.uploadKey || ''),
      period: Number(item.data.period || 0),
      year: Number(item.data.year || 0),
      sourceFile: String(item.data.sourceFile || ''),
      updatedAtMs: Math.max(readMillis(item.data.updatedAt), readMillis(item.data.uploadedAt)),
    })),
    orienteeCount: rows.length,
    rows,
    aggregate: {
      manualAssignmentsRead: manualAssignments.length,
      normalCoverageStaff: allCoverageStaff.length,
      normalDayStaff: allCoverageStaff.filter((member: AnyRecord) =>
        normalizeShift(member.shift) === 'day'
          || String(member.shiftCode || '').trim().toUpperCase().startsWith('D')).length,
      normalNightStaff: allCoverageStaff.filter((member: AnyRecord) =>
        normalizeShift(member.shift) === 'night'
          || String(member.shiftCode || '').trim().toUpperCase().startsWith('N')).length,
      orienteeIdsPresentInCoverageStaff: allCoverageStaff.filter((member: AnyRecord) =>
        orientees.some((entry: AnyRecord) =>
          normalizeEmployeeId(entry.employeeIdNormalized || entry.employeeId)
            === normalizeEmployeeId(member.employeeIdNormalized || member.employeeId))).length,
      storedAsOff: rows.filter((row) => row.diagnosis.storedAsOff).length,
      rosterDateMissing: rows.filter((row) => !row.diagnosis.rosterDateFound).length,
      employeeIdentityMissing: rows.filter((row) => !row.diagnosis.identityFound).length,
      authLinkedOrienteeIdentities: rows.filter((row) => row.directory.authLinked).length,
      trainerMatched: rows.filter((row) => row.trainer.status === 'matched' || row.trainer.status === 'manual').length,
      trainerMissing: rows.filter((row) => row.trainer.status === 'not-found').length,
      manualTrainerNotOnDuty: rows.filter((row) => row.trainer.status === 'manual-reference-not-on-duty').length,
      rawCanonicalCollisions: rows.filter((row) => row.directory.rawCanonicalCollision).length,
    },
  };

  console.log('DutySync Home roster link audit (read-only, sanitized)');
  console.log(`Date: ${targetDate}`);
  console.log(`Coverage documents: ${report.coverageDocumentIds.join(', ') || 'none'}`);
  console.log(`Orientees audited: ${report.orienteeCount}`);
  console.log(`Stored as OFF: ${report.aggregate.storedAsOff}`);
  console.log(`Trainer matched: ${report.aggregate.trainerMatched}`);
  console.log(`Trainer missing: ${report.aggregate.trainerMissing}`);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error('Read-only roster link audit failed:', error?.message || error);
  process.exitCode = 1;
});
