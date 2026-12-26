import { openScheduleReadForCurrentMode } from './versionedScheduleReader';
import { collection, doc, documentId, getDoc, getDocs, limit, orderBy, query, serverTimestamp, startAfter, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import { assertNoUndefinedSchedulingData, sanitizeSchedulingFirestoreData } from './schedulingFirestoreSerialization';
import { normalizeCodeCatalogRecord } from './schedulingEngine/production/schedulingCodeCatalog';
import { normalizeCoverageAdjustments, normalizeCoverageRanges } from './schedulingEngine/production/schedulingCoverage';
import { normalizeSchedulingExceptions } from './schedulingEngine/production/schedulingExceptions';
import { normalizePlannedBookings } from './schedulingEngine/production/schedulingLeave';
import { normalizeOtherPlans, validateOtherPlan } from './schedulingEngine/production/schedulingPlans';
import { emptyPreviousScheduleContext, previousContextFromActiveSchedule } from './schedulingEngine/production/schedulingPreviousContext';
import { normalizeSchedulingSettings } from './schedulingEngine/production/schedulingSettings';
import { buildEmployeeIdMatcher } from './schedulingEngine/production/schedulingEmployeeIdentity';
import { isSchedulingPointerActive, type SchedulingCalendarPointer } from './schedulingEngine/production/schedulingCalendarProjection';
import type {
  AuditActor,
  CodeCatalogEntry,
  CoverageAdjustment,
  CoverageRange,
  OtherPlan,
  PlannedBooking,
  PreviousScheduleContext,
  ScheduleAssignment,
  SchedulingException,
  SchedulingSettings,
} from './schedulingEngine/production/schedulingBusinessTypes';
import type { DirectorySchedulingRecord } from './schedulingEngine/production/schedulingWorkforce';
import { loadSchedulingDraft, loadSchedulingVersionRecord } from './schedulingOwnerWorkflowRuntime';
import { collectPaginatedResults } from './schedulingEngine/production/schedulingPagination';
import { buildPreviousContextFromSyncedRosters, type SyncedEmployeeRosterDocument, type SyncedRosterUploadSummary } from './schedulingEngine/production/schedulingSyncedRosterContext';
import { getPeriodsForYear } from './usePeriodCalculation';
import { setDoc } from './viewAs/guardedFirestore';

function stringValue(value: unknown): string {
  return String(value ?? '').trim();
}

function religion(value: unknown): DirectorySchedulingRecord['religionGroup'] {
  const normalized = stringValue(value).toLowerCase();
  if (normalized === 'muslim') return 'Muslim';
  if (['non-muslim', 'non muslim', 'nonmuslim'].includes(normalized)) return 'Non-Muslim';
  return 'Unknown';
}

function overlaps(record: Record<string, any>, startDate: string, endDate: string): boolean {
  const start = stringValue(record.startDate || record.periodStart || record.from || startDate).slice(0, 10);
  const end = stringValue(record.endDate || record.periodEnd || record.to || endDate).slice(0, 10);
  return start <= endDate && end >= startDate;
}

async function readCollection(name: string): Promise<Array<Record<string, any>>> {
  return collectPaginatedResults(async (cursor: Record<string, any> | null) => {
    const snap = await getDocs(query(collection(db, name), orderBy(documentId()), ...(cursor ? [startAfter(cursor.id)] : []), limit(400)));
    return snap.docs.map((item) => ({ id: item.id, ...item.data() }));
  });
}

export type SchedulingRepositoryData = {
  directory: DirectorySchedulingRecord[];
  profiles: Record<string, Record<string, any>>;
  settings: SchedulingSettings;
  catalog: CodeCatalogEntry[];
  coverageRanges: CoverageRange[];
  coverageAdjustments: CoverageAdjustment[];
  bookings: PlannedBooking[];
  otherPlans: OtherPlan[];
  exceptions: SchedulingException[];
  activePreviousSchedule: PreviousScheduleContext;
  syncedPreviousSchedule: PreviousScheduleContext;
  rawUpdatedAtSignature: string;
};

export async function loadSchedulingRepositoryData(startDate: string, endDate: string): Promise<SchedulingRepositoryData> {
  const periodId = `period_${startDate}_${endDate}`;
  const [employees, profileRows, bookingRows, catalogRows, demandRows, overrideRows, availabilityRows, employeeExceptions, codeExceptions, periodSettingsSnap] = await Promise.all([
    readCollection('employeeStaffDirectory'),
    readCollection('employeeSchedulingProfiles'),
    readCollection('bookings'),
    readCollection('schedulingCodeCatalog'),
    readCollection('schedulingDemandPlans'),
    readCollection('schedulingPeriodOverrides'),
    readCollection('schedulingAvailabilityBlocks'),
    readCollection('schedulingEmployeeExceptions'),
    readCollection('schedulingCodeExceptions'),
    getDoc(doc(db, 'schedulingRuleSets', periodId)),
  ]);

  const directory: DirectorySchedulingRecord[] = employees.flatMap((record) => {
    const profile = record.staffProfile || {};
    if (!profile) return [];
    const employeeId = stringValue(profile.employeeId || record.employeeIdRaw || record.employeeId || record.id);
    if (!employeeId) return [];
    const status = stringValue(profile.status || record.status);
    const statusActive = status.toLowerCase() === 'active';
    return [{
      id: stringValue(record.id),
      employeeId,
      employeeName: stringValue(profile.displayName || record.fullName || record.employeeName || employeeId),
      workingArea: stringValue(profile.workingAreas || profile.workingArea || record.workingArea),
      department: stringValue(profile.department || record.department),
      section: stringValue(profile.section || record.section),
      position: stringValue(profile.position || record.position),
      jobCategory: stringValue(profile.jobCategory || profile.leadershipPosition || record.jobCategory),
      gender: stringValue(profile.gender || record.gender) || null,
      religionGroup: religion(profile.religion || record.religion),
      status,
      active: statusActive && record.staffActive !== false && record.isActive !== false,
      respiratoryHiringDate: stringValue(profile.hiringDate || profile.respiratoryHiringDate).slice(0, 10) || null,
      lastWorkingDate: stringValue(profile.lastWorkingDate).slice(0, 10) || null,
    }];
  });

  const profiles: Record<string, Record<string, any>> = {};
  profileRows.forEach((profile) => {
    const employeeId = stringValue(profile.employeeId || profile.id);
    if (employeeId) profiles[employeeId] = profile;
  });

  const catalog = catalogRows.map((record) => normalizeCodeCatalogRecord(record.id, record)).filter((item): item is CodeCatalogEntry => Boolean(item));
  const selectedDemand = demandRows.filter((record) => record.periodId === periodId || overlaps(record, startDate, endDate)).sort((a, b) => stringValue(b.updatedAt?.seconds || b.updatedAt || b.createdAt).localeCompare(stringValue(a.updatedAt?.seconds || a.updatedAt || a.createdAt)))[0];
  const coverageRanges = normalizeCoverageRanges(selectedDemand?.coverageRanges || []);
  const coverageAdjustments = normalizeCoverageAdjustments(overrideRows.filter((record) => overlaps(record, startDate, endDate)));
  const matchEmployeeId = buildEmployeeIdMatcher(directory.map((item) => item.employeeId));
  const canonicalId = (value: unknown) => matchEmployeeId(value).canonicalEmployeeId || stringValue(value);
  const bookings = normalizePlannedBookings(bookingRows, startDate, endDate).map((item) => ({ ...item, employeeId: canonicalId(item.employeeId) }));
  const otherPlans = normalizeOtherPlans(availabilityRows.filter((record) => overlaps(record, startDate, endDate)), startDate, endDate).map((item) => ({ ...item, employeeId: canonicalId(item.employeeId) }));
  const exceptions = normalizeSchedulingExceptions(employeeExceptions, codeExceptions).map((item) => ({ ...item, employeeId: item.employeeId ? canonicalId(item.employeeId) : null, allowedEmployeeIds: item.allowedEmployeeIds.map(canonicalId) }));
  const settings = normalizeSchedulingSettings(periodSettingsSnap.exists() ? (periodSettingsSnap.data().settings || periodSettingsSnap.data()) : null);
  const [activePreviousSchedule, syncedPreviousSchedule] = await Promise.all([
    loadPreviousActiveSchedule(startDate, directory.map((item) => item.employeeId)),
    loadPreviousSyncedOneDriveSchedule(startDate, endDate, directory.map((item) => item.employeeId)),
  ]);
  const signatureSource = [...employees, ...profileRows, ...bookingRows, ...catalogRows, ...demandRows, ...overrideRows, ...availabilityRows, ...employeeExceptions, ...codeExceptions]
    .map((item) => `${item.id}:${stringValue(item.updatedAt?.seconds || item.updatedAt || item.createdAt?.seconds || item.createdAt)}`).sort().join('|');

  return { directory, profiles, settings, catalog, coverageRanges, coverageAdjustments, bookings, otherPlans, exceptions, activePreviousSchedule, syncedPreviousSchedule, rawUpdatedAtSignature: signatureSource };
}


function isoDate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

type SyncedUploadCandidate = SyncedRosterUploadSummary & {
  period: number;
  year: number;
  uploadedAtMs: number;
};

function timestampMillis(value: any): number {
  return Number(value?.toMillis?.() || (value?.seconds ? value.seconds * 1000 : 0) || Date.parse(String(value || '')) || 0);
}

function parseSyncedUploadCandidate(record: Record<string, any>): SyncedUploadCandidate | null {
  const uploadKey = stringValue(record.uploadKey || record.latestUploadKey || record.id);
  const match = /^(cc|gc)_(\d{4})_p(\d+)$/i.exec(uploadKey);
  if (!match) return null;
  const rosterType = match[1].toLowerCase() as 'cc' | 'gc';
  const year = Number(record.year || match[2]);
  const period = Number(record.period || match[3]);
  const periodInfo = getPeriodsForYear(year).find((item) => item.period === period);
  const startDate = stringValue(record.startDate || record.periodStartDate || (periodInfo ? isoDate(periodInfo.startDate) : '')).slice(0, 10);
  const endDate = stringValue(record.endDate || record.periodEndDate || (periodInfo ? isoDate(periodInfo.endDate) : '')).slice(0, 10);
  const rowsCount = Number(record.rowsCount || record.employeeRows || record.employeesCount || 0);
  if (!startDate || !endDate || rowsCount <= 0) return null;
  const uploadedAtMs = Math.max(timestampMillis(record.uploadedAt), timestampMillis(record.updatedAt), timestampMillis(record.createdAt));
  return {
    rosterType,
    uploadKey,
    sourceFile: stringValue(record.sourceFile || uploadKey),
    startDate,
    endDate,
    uploadedAtIso: uploadedAtMs ? new Date(uploadedAtMs).toISOString() : null,
    uploadedAtMs,
    year,
    period,
  };
}

function chooseSyncedUpload(records: Array<Record<string, any>>, rosterType: 'cc' | 'gc', scheduleStartDate: string): SyncedUploadCandidate | null {
  const deduped = new Map<string, SyncedUploadCandidate>();
  records.forEach((record) => {
    const candidate = parseSyncedUploadCandidate(record);
    if (!candidate || candidate.rosterType !== rosterType || candidate.startDate >= scheduleStartDate) return;
    const current = deduped.get(candidate.uploadKey);
    if (!current || candidate.uploadedAtMs >= current.uploadedAtMs) deduped.set(candidate.uploadKey, candidate);
  });
  return [...deduped.values()].sort((a, b) => b.endDate.localeCompare(a.endDate) || b.uploadedAtMs - a.uploadedAtMs || b.period - a.period)[0] || null;
}

async function readSyncedEmployeeRosters(candidate: SyncedUploadCandidate, reads: Awaited<ReturnType<typeof openScheduleReadForCurrentMode>>): Promise<Array<Record<string, any>>> {
  const byUpload = await collectPaginatedResults(async (cursor: Record<string, any> | null) => {
    const snap = await reads.readQuery('employeeRosters',
      where('uploadKey', '==', candidate.uploadKey),
      orderBy(documentId()),
      ...(cursor ? [startAfter(cursor.id)] : []),
      limit(400),
    );
    return snap.docs.map((item) => ({ id: item.id, ...item.data() }));
  });
  if (byUpload.length) return byUpload;
  return collectPaginatedResults(async (cursor: Record<string, any> | null) => {
    const snap = await reads.readQuery('employeeRosters',
      where('rosterType', '==', candidate.rosterType),
      where('year', '==', candidate.year),
      where('period', '==', candidate.period),
      orderBy(documentId()),
      ...(cursor ? [startAfter(cursor.id)] : []),
      limit(400),
    );
    return snap.docs.map((item) => ({ id: item.id, ...item.data() }));
  });
}

export async function loadPreviousSyncedOneDriveSchedule(startDate: string, endDate: string, workforceEmployeeIds: string[]): Promise<PreviousScheduleContext> {
  const reads = await openScheduleReadForCurrentMode(db);
  const uploadRecords = await collectPaginatedResults(async (cursor: Record<string, any> | null) => {
    const snapshot = await reads.readQuery('rosterUploads', orderBy(documentId()),
      ...(cursor ? [startAfter(cursor.id)] : []), limit(400));
    return snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
  });
  const uploads = (['cc', 'gc'] as const).map((rosterType) => chooseSyncedUpload(uploadRecords, rosterType, startDate)).filter((item): item is SyncedUploadCandidate => Boolean(item));
  if (!uploads.length) return emptyPreviousScheduleContext();
  const rosterGroups = await Promise.all(uploads.map(upload => readSyncedEmployeeRosters(upload, reads)));
  const documents: SyncedEmployeeRosterDocument[] = rosterGroups.flat().map((record) => ({
    employeeId: stringValue(record.employeeId || record.employeeIdRaw || record.id),
    employeeName: stringValue(record.employeeName),
    shifts: record.shifts && typeof record.shifts === 'object' ? record.shifts : {},
  }));
  const context = buildPreviousContextFromSyncedRosters({ documents, uploads, workforceEmployeeIds, scheduleStartDate: startDate, scheduleEndDate: endDate });
  return Object.keys(context.employees).length || context.unresolvedEmployeeIds.length ? context : emptyPreviousScheduleContext();
}

function parsePeriodId(periodId: string): { startDate: string; endDate: string } | null {
  const match = /^period_(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(periodId);
  return match ? { startDate: match[1], endDate: match[2] } : null;
}

export async function loadPreviousActiveSchedule(startDate: string, workforceEmployeeIds: string[]): Promise<PreviousScheduleContext> {
  const pointers = await readCollection('scheduleActivePeriods');
  const candidates = pointers.map((record) => {
    const periodId = stringValue(record.periodId || record.id);
    return { pointer: ({ ...record, periodId } as SchedulingCalendarPointer), period: parsePeriodId(periodId) };
  })
    .filter((item) => item.period && item.period.endDate < startDate && isSchedulingPointerActive(item.pointer))
    .sort((a, b) => b.period!.endDate.localeCompare(a.period!.endDate) || stringValue(b.pointer.updatedAt?.seconds || b.pointer.updatedAt).localeCompare(stringValue(a.pointer.updatedAt?.seconds || a.pointer.updatedAt)));
  let candidate: (typeof candidates)[number] | null = null;
  let version: any = null;
  for (const item of candidates) {
    const loaded = await loadSchedulingVersionRecord(stringValue(item.pointer.activeVersionId));
    if (!loaded || !isSchedulingPointerActive(item.pointer, loaded)) continue;
    candidate = item;
    version = loaded;
    break;
  }
  if (!candidate || !version) return emptyPreviousScheduleContext();
  const rows = Array.isArray(version.assignments) ? version.assignments : [];
  const assignments: ScheduleAssignment[] = rows.map((item: any, index: number) => ({
    assignmentId: stringValue(item.assignmentId || `active:${index}`), date: stringValue(item.date), shift: item.shift === 'Night' ? 'Night' : 'Day',
    workforceGroup: item.workforceGroup === 'GC' || String(item.homeGroup || '').startsWith('GC') ? 'GC' : 'CC', unit: stringValue(item.unit || item.area), code: stringValue(item.code),
    employeeId: stringValue(item.employeeId), employeeName: stringValue(item.employeeName || item.displayName || item.employeeId), source: 'generated', locked: false, overrideReason: null, updatedBy: null, updatedAt: null,
  }));
  return previousContextFromActiveSchedule(assignments, workforceEmployeeIds, `Active schedule ending ${candidate.period!.endDate}`);
}

export async function saveSchedulingBuilderInputs(input: {
  startDate: string;
  endDate: string;
  settings: SchedulingSettings;
  coverageRanges: CoverageRange[];
  actor: AuditActor;
}): Promise<void> {
  const periodId = `period_${input.startDate}_${input.endDate}`;
  const actorId = input.actor.employeeId || input.actor.email || 'authorized-user';
  const settingsPayload = sanitizeSchedulingFirestoreData({ schemaVersion: 2, scope: 'period', periodId, startDate: input.startDate, endDate: input.endDate, settings: input.settings, updatedAt: serverTimestamp(), updatedBy: actorId });
  const demandPayload = sanitizeSchedulingFirestoreData({ schemaVersion: 2, demandPlanId: periodId, periodId, periodStart: input.startDate, periodEnd: input.endDate, label: `${input.startDate} to ${input.endDate}`, status: 'ready', coverageRanges: input.coverageRanges, updatedAt: serverTimestamp(), updatedBy: actorId });
  assertNoUndefinedSchedulingData(settingsPayload, `schedulingRuleSets/${periodId}`);
  assertNoUndefinedSchedulingData(demandPayload, `schedulingDemandPlans/${periodId}`);
  await Promise.all([
    setDoc(doc(db, 'schedulingRuleSets', periodId), settingsPayload, { merge: true }),
    setDoc(doc(db, 'schedulingDemandPlans', periodId), demandPayload, { merge: true }),
  ]);
}

function safeDocumentId(value: string): string {
  return String(value || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 120);
}

export async function saveSchedulingCoverageAdjustment(adjustment: CoverageAdjustment, actor: AuditActor): Promise<void> {
  const actorId = actor.employeeId || actor.email || 'authorized-user';
  const payload = sanitizeSchedulingFirestoreData({ ...adjustment, recordKind: 'coverageAdjustment', schemaVersion: 2, updatedAt: serverTimestamp(), updatedBy: actorId, createdAt: adjustment.createdAt || serverTimestamp(), createdBy: adjustment.createdBy || actorId });
  assertNoUndefinedSchedulingData(payload, `schedulingPeriodOverrides/${adjustment.adjustmentId}`);
  await setDoc(doc(db, 'schedulingPeriodOverrides', safeDocumentId(adjustment.adjustmentId)), payload, { merge: true });
}

export async function saveSchedulingOtherPlan(plan: OtherPlan, actor: AuditActor, periodStart: string, periodEnd: string): Promise<OtherPlan> {
  const validationIssues = validateOtherPlan(plan, periodStart, periodEnd);
  if (validationIssues.length) throw new Error(validationIssues.join(' '));
  const documentId = safeDocumentId(plan.planId);
  const payload = sanitizeSchedulingFirestoreData({ ...plan, planId: documentId, recordKind: 'otherPlan', schemaVersion: 2, updatedAt: serverTimestamp(), updatedBy: actor.employeeId || actor.email || 'authorized-user' });
  assertNoUndefinedSchedulingData(payload, `schedulingAvailabilityBlocks/${documentId}`);
  await setDoc(doc(db, 'schedulingAvailabilityBlocks', documentId), payload, { merge: false });
  return { ...plan, planId: documentId };
}

export async function saveSchedulingExceptionRecord(exception: SchedulingException, actor: AuditActor): Promise<void> {
  if (!String(exception.reason || '').trim()) throw new Error('Add a structured reason for the scheduling restriction.');
  if (exception.startDate && exception.endDate && exception.startDate > exception.endDate) throw new Error('The restriction end date must be on or after the start date.');
  if (exception.scope === 'employee' && !String(exception.employeeId || '').trim()) throw new Error('Select an employee for this restriction.');
  if (exception.scope === 'code' && !exception.codeIds.length && !exception.areaIds.length) throw new Error('Select at least one code or Unit for this restriction.');
  const collectionName = exception.scope === 'employee' ? 'schedulingEmployeeExceptions' : 'schedulingCodeExceptions';
  const documentId = safeDocumentId(exception.exceptionId);
  const payload = sanitizeSchedulingFirestoreData({ ...exception, schemaVersion: 2, updatedAt: serverTimestamp(), updatedBy: actor.employeeId || actor.email || 'authorized-user' });
  assertNoUndefinedSchedulingData(payload, `${collectionName}/${documentId}`);
  await setDoc(doc(db, collectionName, documentId), payload, { merge: true });
}

export async function loadLatestSchedulingDraftForPeriod(periodId: string): Promise<Record<string, any> | null> {
  const drafts = (await readCollection('schedulingDrafts')).filter((item) => item.periodId === periodId);
  const latest = drafts.sort((a, b) => stringValue(b.generatedAt || b.savedAt?.seconds).localeCompare(stringValue(a.generatedAt || a.savedAt?.seconds)))[0] || null;
  return latest ? loadSchedulingDraft(stringValue(latest.draftId || latest.id)) : null;
}
