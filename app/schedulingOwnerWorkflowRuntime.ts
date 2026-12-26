import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  where,
} from 'firebase/firestore';

import { db } from './firebaseConfig';
import { loadStaffDirectoryForSchedulingPreview, staffDisplayName } from './staffDirectoryService';
import { buildSchedulingCapacityReport } from './schedulingEngine/schedulingCapacityEngine';
import type {
  SchedulingAvailabilityInput,
  SchedulingDemandInput,
  SchedulingDraftGenerationResult,
  SchedulingEmployeeInput,
  SchedulingExceptionInput,
  SchedulingShift,
} from './schedulingEngine/schedulingCoreTypes';
import { generateDeterministicSchedulingDraft } from './schedulingEngine/schedulingDraftGenerator';
import { validateSchedulingDraft } from './schedulingEngine/schedulingDraftValidator';
import { buildSchedulingFeasibilityReport } from './schedulingEngine/schedulingFeasibilityReport';
import { formatLocalIsoDate } from './schedulingEngine/schedulingPeriodUtils';
import type { EmployeeSchedulingProfile } from './schedulingEngine/types';
import { assertNoUndefinedSchedulingData, sanitizeSchedulingFirestoreData } from './schedulingFirestoreSerialization';
import { assertSchedulingLifecycleTransition, buildImmutableApprovedExportRecord, buildSchedulingReviewSnapshotHash, findOverlappingActiveSchedulingPointers, isSchedulingPublicationAlreadyActive } from './schedulingEngine/production/schedulingReviewLifecycle';
import { isSchedulingPointerActive, schedulingEmployeeProjectionId } from './schedulingEngine/production/schedulingCalendarProjection';
import { chunkSchedulingJsonPayload, schedulingUtf8ByteLength } from './schedulingEngine/production/schedulingChunking';
import { buildEmployeeProjectionManifest, validateEmployeeProjectionCompleteness } from './schedulingEngine/production/schedulingProjectionIntegrity';
import { addDoc, setDoc, updateDoc, writeBatch } from './viewAs/guardedFirestore';

export type SchedulingWorkflowMode =
  | 'availability'
  | 'exceptions'
  | 'periodOverrides'
  | 'demand'
  | 'analyzer'
  | 'draftScheduler'
  | 'reviewDraft'
  | 'publish'
  | 'activeSchedule'
  | 'rollback';

export type SchedulingOwnerActor = {
  employeeId?: string | null;
  email?: string | null;
  fullName?: string | null;
  role?: string | null;
};

export type SchedulingReviewStatus =
  | 'draft'
  | 'readyForOwnerReview'
  | 'awaitingOwnerReview'
  | 'changesRequested'
  | 'approvedNotPublished'
  | 'published'
  | 'superseded'
  | 'rolledBack';

export type SchedulingChangeRequestCategory =
  | 'coverage'
  | 'assignments'
  | 'weekends'
  | 'hours'
  | 'leavePlans'
  | 'restrictions'
  | 'previousContext'
  | 'manualOverrides'
  | 'other';

export type SchedulingDemandRequirementRecord = {
  requirementId: string;
  date: string;
  shift?: SchedulingShift;
  code: string;
  requiredCount: number;
  homeGroup?: string | null;
  workingArea?: string | null;
  priority: 'required' | 'preferred' | 'optional';
  notes?: string | null;
};

export type SchedulingDemandPlanRecord = {
  demandPlanId: string;
  periodId: string;
  periodStart: string;
  periodEnd: string;
  label: string;
  requirements: SchedulingDemandRequirementRecord[];
  status: 'draft' | 'ready';
  acceptedPartialPeriodWarning?: boolean;
  createdAt?: any;
  updatedAt?: any;
  updatedBy?: string | null;
};

export type SchedulingAvailabilityBlockRecord = {
  blockId: string;
  employeeId: string;
  date: string;
  shift?: SchedulingShift | 'FullDay' | null;
  status: 'unavailable' | 'leave' | 'training' | 'sick' | 'blocked' | 'unknown';
  source: string;
  reason: string;
  severity: 'hardBlock' | 'warning' | 'preference';
  active: boolean;
  createdAt?: any;
  updatedAt?: any;
  updatedBy?: string | null;
};

export type SchedulingExceptionRecord = {
  exceptionId: string;
  kind: 'employee' | 'code';
  type: string;
  employeeId?: string | null;
  code?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  shift?: SchedulingShift | 'FullDay' | null;
  severity: 'hardBlock' | 'warning';
  reason: string;
  active: boolean;
  acknowledged?: boolean;
  updatedAt?: any;
  updatedBy?: string | null;
};

export type SchedulingPeriodOverrideRecord = {
  periodOverrideId: string;
  periodId: string;
  startDate: string;
  endDate: string;
  type: 'Ramadan' | 'holiday' | 'custom';
  active: boolean;
  notes?: string | null;
  rules: {
    unknownReligionPolicy?: 'block' | 'warn';
  };
  updatedAt?: any;
  updatedBy?: string | null;
};

export type SchedulingGeneratedAssignment = {
  assignmentId: string;
  date: string;
  shift?: SchedulingShift;
  area?: string;
  code: string;
  employeeId: string;
  displayName: string;
  homeGroup: string;
  sourceRequirementId: string;
  status: 'proposed' | 'manualOverride' | 'removed';
  warnings: string[];
  workforceGroup?: 'CC' | 'GC';
  unit?: string;
  employeeName?: string;
  homeArea?: 'CC' | 'GC';
  assignedArea?: 'CC' | 'GC';
  isCrossCoverage?: boolean;
  crossCoverageDirection?: 'CC to GC' | 'GC to CC' | null;
  crossCoverageReason?: string | null;
};

export type SchedulingMissingCoverage = {
  requirementId: string;
  date: string;
  code: string;
  requiredCount: number;
  assignedCount: number;
  missingCount: number;
};

export type SchedulingAnalyzerResult = {
  canGenerateDraft: boolean;
  blockers: string[];
  warnings: string[];
  ownerSummary: string[];
  recommendedNextActions: string[];
  employeePoolCount: number;
  demandRequirementCount: number;
  hardAvailabilityBlocks: number;
  activeExceptions: number;
  ramadanBlockers: number;
  capacity?: ReturnType<typeof buildSchedulingCapacityReport>;
};

export type SchedulingDraftRecord = {
  draftId: string;
  periodId: string;
  demandPlanId: string;
  status: 'generated' | 'savedDraft' | SchedulingReviewStatus;
  publishStatus: 'notPublished' | 'published';
  assignments: SchedulingGeneratedAssignment[];
  missingCoverage: SchedulingMissingCoverage[];
  warnings: string[];
  conflicts: string[];
  acknowledgements: string[];
  workloadSummary: Record<string, number>;
  coverageSummary: {
    totalRequirements: number;
    totalAssignments: number;
    missingCoverageItems: number;
  };
  generatedAt: string;
  generatedBy: string | null;
  engineVersion: string;
  schemaVersion?: number;
  inputSnapshot?: Record<string, any>;
  productionReport?: Record<string, any>;
  generationSeed?: string;
  manualEdits?: Array<Record<string, any>>;
  revisionNumber?: number;
  submittedBy?: string | null;
  submittedByName?: string | null;
  submittedAt?: any;
  submittedSnapshotHash?: string | null;
  changeRequests?: Array<{
    category: SchedulingChangeRequestCategory;
    note: string | null;
    requestedBy: string | null;
    requestedAt: unknown;
  }>;
  approvedBy?: string | null;
  approvedByName?: string | null;
  approvedAt?: any;
  approvedSnapshotHash?: string | null;
  approvedVersionId?: string | null;
  publishedVersionId?: string | null;
  storageManifest?: { format: 'json-chunks-v1'; chunkCount: number; byteLength: number };
};

export type SchedulingActivePointerRecord = {
  periodId: string;
  activeVersionId?: string | null;
  previousVersionId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  status?: 'active' | 'superseded';
  inactive?: boolean;
  lastRollbackTargetVersionId?: string | null;
  rollbackCompleted?: boolean;
  replacedPointers?: Array<{ id: string; periodId: string; activeVersionId: string; previousVersionId?: string | null; startDate?: string | null; endDate?: string | null }>;
  updatedAt?: any;
  updatedBy?: string | null;
};

export type SchedulingWorkflowSnapshot = {
  demandPlan: SchedulingDemandPlanRecord | null;
  profiles: EmployeeSchedulingProfile[];
  availabilityBlocks: SchedulingAvailabilityBlockRecord[];
  exceptions: SchedulingExceptionRecord[];
  periodOverrides: SchedulingPeriodOverrideRecord[];
};

const ENGINE_VERSION = 'owner-workflow-v1';
const READ_PAGE_SIZE = 400;

function actorId(actor: SchedulingOwnerActor) {
  return actor.employeeId || actor.email || null;
}

function requireOwner(actor: SchedulingOwnerActor) {
  if (String(actor.role || '').trim().toLowerCase() !== 'owner') throw new Error('Only an Owner can complete this action.');
}

async function readAllSchedulingDocuments(name: string, constraints: any[] = []): Promise<any[]> {
  const rows: any[] = [];
  let cursor: any = null;
  for (;;) {
    const snap = await getDocs(query(collection(db, name), ...constraints, orderBy(documentId()), ...(cursor ? [startAfter(cursor)] : []), limit(READ_PAGE_SIZE)));
    rows.push(...snap.docs);
    if (snap.docs.length < READ_PAGE_SIZE) return rows;
    cursor = snap.docs[snap.docs.length - 1];
  }
}

async function readAllSchedulingSubcollectionDocuments(parentCollection: string, parentId: string, childCollection: string): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const rows: Array<{ id: string; data: Record<string, any> }> = [];
  let cursor: any = null;
  for (;;) {
    const snap = await getDocs(query(collection(db, parentCollection, parentId, childCollection), orderBy(documentId()), ...(cursor ? [startAfter(cursor)] : []), limit(READ_PAGE_SIZE)));
    rows.push(...snap.docs.map((item) => ({ id: item.id, data: item.data() })));
    if (snap.docs.length < READ_PAGE_SIZE) return rows;
    cursor = snap.docs[snap.docs.length - 1];
  }
}

function safeVersionId(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 220);
}

function draftLargePayload(draft: SchedulingDraftRecord) {
  return { assignments: draft.assignments, missingCoverage: draft.missingCoverage, inputSnapshot: draft.inputSnapshot || null, productionReport: draft.productionReport || null, manualEdits: draft.manualEdits || [] };
}

async function writeChunkDocuments(parentCollection: 'schedulingDrafts' | 'scheduleVersions', parentId: string, payload: unknown): Promise<{ format: 'json-chunks-v1'; chunkCount: number; byteLength: number }> {
  const encoded = chunkSchedulingJsonPayload(payload);
  for (let offset = 0; offset < encoded.chunks.length; offset += 400) {
    const batch = writeBatch(db);
    encoded.chunks.slice(offset, offset + 400).forEach((data, localIndex) => {
      const index = offset + localIndex;
      batch.set(doc(db, parentCollection, parentId, 'chunks', String(index).padStart(4, '0')), sanitizeSchedulingFirestoreData({ index, data }));
    });
    await batch.commit();
  }
  return { format: 'json-chunks-v1', chunkCount: encoded.chunks.length, byteLength: encoded.byteLength };
}

async function readChunkDocuments(parentCollection: 'schedulingDrafts' | 'scheduleVersions', parentId: string, manifest: { chunkCount: number; byteLength?: number }): Promise<any> {
  if (!Number.isInteger(manifest.chunkCount) || manifest.chunkCount < 1) throw new Error('The saved schedule manifest is invalid. No schedule data was changed.');
  const snapshots = await Promise.all(Array.from({ length: manifest.chunkCount }, (_, index) => getDoc(doc(db, parentCollection, parentId, 'chunks', String(index).padStart(4, '0')))));
  const json = snapshots.map((item) => item.exists() ? String(item.data().data || '') : '').join('');
  if (!json || snapshots.some((item) => !item.exists())) throw new Error('The saved schedule payload is incomplete. No schedule data was changed.');
  if (typeof manifest.byteLength === 'number' && schedulingUtf8ByteLength(json) !== manifest.byteLength) throw new Error('The saved schedule payload byte length does not match its manifest. No schedule data was changed.');
  return JSON.parse(json);
}

function compactDraftRecord(draft: SchedulingDraftRecord, manifest: SchedulingDraftRecord['storageManifest']) {
  return { ...draft, assignments: [], missingCoverage: [], inputSnapshot: null, productionReport: null, manualEdits: [], storageManifest: manifest };
}

async function writeSchedulingEmployeeProjections(versionId: string, draft: SchedulingDraftRecord) {
  const workforce = Array.isArray(draft.inputSnapshot?.workforce?.included) ? draft.inputSnapshot.workforce.included : [];
  const employeeIds = [...new Set([...workforce.map((item: any) => String(item?.employeeId || '').trim()), ...draft.assignments.map((item) => String(item.employeeId || '').trim())].filter(Boolean))];
  for (let offset = 0; offset < employeeIds.length; offset += 400) {
    const batch = writeBatch(db);
    employeeIds.slice(offset, offset + 400).forEach((employeeId) => {
      const employee = workforce.find((item: any) => String(item?.employeeId || '').trim() === employeeId);
      const assignments = draft.assignments.filter((item) => String(item.employeeId || '').trim() === employeeId);
      batch.set(doc(db, 'scheduleVersions', versionId, 'employees', schedulingEmployeeProjectionId(employeeId)), sanitizeSchedulingFirestoreData({ versionId, employeeId, workforceGroup: employee?.workforceGroup || assignments[0]?.homeArea || assignments[0]?.workforceGroup || null, homeArea: employee?.homeArea || assignments[0]?.homeArea || null, schedulingCategory: employee?.schedulingCategory || null, crossCoverageEligible: employee?.crossCoverageEligible || null, activeStart: employee?.activeStart || null, activeEnd: employee?.activeEnd || null, startDate: draft.inputSnapshot?.period?.startDate || null, endDate: draft.inputSnapshot?.period?.endDate || null, assignments, assignmentCount: assignments.length }));
    });
    await batch.commit();
  }
  return buildEmployeeProjectionManifest(draft);
}

function normalizeCode(value: string) {
  return String(value || '').trim().toUpperCase();
}

function normalizeEmployeeId(value: string) {
  return String(value || '').trim();
}

function todayIso() {
  return formatLocalIsoDate(new Date());
}

function schedulingSetDoc(ref: any, payload: Record<string, unknown>, options?: any) {
  const clean = sanitizeSchedulingFirestoreData(payload);
  assertNoUndefinedSchedulingData(clean, 'scheduling payload');
  return setDoc(ref, clean, options);
}

function isDateInRange(date: string, start?: string | null, end?: string | null) {
  if (start && date < start) return false;
  if (end && date > end) return false;
  return true;
}

function makeId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function requirementId(date: string, code: string) {
  return `req_${date}_${normalizeCode(code)}_${Math.random().toString(36).slice(2, 6)}`;
}

function shiftFromCode(code: string): SchedulingShift {
  return normalizeCode(code).startsWith('N') ? 'Night' : 'Day';
}

export async function saveSchedulingDemandPlan(
  input: Omit<SchedulingDemandPlanRecord, 'demandPlanId' | 'status' | 'updatedAt' | 'updatedBy'> & {
    demandPlanId?: string;
    status?: SchedulingDemandPlanRecord['status'];
  },
  actor: SchedulingOwnerActor,
): Promise<string> {
  const demandPlanId = input.demandPlanId || `${input.periodId}_${Date.now()}`;
  const ref = doc(db, 'schedulingDemandPlans', demandPlanId);
  const requirements = input.requirements.map((requirement) => ({
    ...requirement,
    requirementId: requirement.requirementId || requirementId(requirement.date, requirement.code),
    code: normalizeCode(requirement.code),
    requiredCount: Math.max(1, Number(requirement.requiredCount) || 1),
    priority: requirement.priority || 'required',
  }));

  await schedulingSetDoc(ref, {
    ...input,
    demandPlanId,
    requirements,
    status: input.status || 'ready',
    updatedAt: serverTimestamp(),
    updatedBy: actorId(actor),
  }, { merge: true });

  await addDoc(collection(ref, 'audit'), sanitizeSchedulingFirestoreData({
    action: 'save_demand_plan',
    actor: actorId(actor),
    createdAt: serverTimestamp(),
    requirementCount: requirements.length,
  }));

  return demandPlanId;
}

export async function addSchedulingAvailabilityBlock(
  input: Omit<SchedulingAvailabilityBlockRecord, 'blockId' | 'active' | 'createdAt' | 'updatedAt' | 'updatedBy'>,
  actor: SchedulingOwnerActor,
) {
  const blockId = makeId('avail');
  await schedulingSetDoc(doc(db, 'schedulingAvailabilityBlocks', blockId), {
    ...input,
    blockId,
    employeeId: normalizeEmployeeId(input.employeeId),
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: actorId(actor),
  });
  return blockId;
}

export async function addSchedulingException(
  input: Omit<SchedulingExceptionRecord, 'exceptionId' | 'active' | 'updatedAt' | 'updatedBy'>,
  actor: SchedulingOwnerActor,
) {
  const exceptionId = makeId(input.kind === 'code' ? 'code_ex' : 'emp_ex');
  const collectionPath = input.kind === 'code' ? 'schedulingCodeExceptions' : 'schedulingEmployeeExceptions';
  await schedulingSetDoc(doc(db, collectionPath, exceptionId), {
    ...input,
    exceptionId,
    employeeId: input.employeeId ? normalizeEmployeeId(input.employeeId) : null,
    code: input.code ? normalizeCode(input.code) : null,
    active: true,
    updatedAt: serverTimestamp(),
    updatedBy: actorId(actor),
  });
  return exceptionId;
}

export async function addSchedulingPeriodOverride(
  input: Omit<SchedulingPeriodOverrideRecord, 'periodOverrideId' | 'active' | 'updatedAt' | 'updatedBy'>,
  actor: SchedulingOwnerActor,
) {
  const periodOverrideId = makeId('period_override');
  await schedulingSetDoc(doc(db, 'schedulingPeriodOverrides', periodOverrideId), {
    ...input,
    periodOverrideId,
    active: true,
    rules: {
      unknownReligionPolicy: input.rules?.unknownReligionPolicy || 'block',
    },
    updatedAt: serverTimestamp(),
    updatedBy: actorId(actor),
  });
  return periodOverrideId;
}

async function loadSchedulingProfiles(): Promise<EmployeeSchedulingProfile[]> {
  const docs = await readAllSchedulingDocuments('employeeSchedulingProfiles');
  return docs.map((item) => item.data() as EmployeeSchedulingProfile);
}

async function loadLatestDemandPlan(periodId?: string): Promise<SchedulingDemandPlanRecord | null> {
  const docs = await readAllSchedulingDocuments('schedulingDemandPlans', periodId ? [where('periodId', '==', periodId)] : []);
  const plans = docs.map((item) => item.data() as SchedulingDemandPlanRecord);
  return plans.sort((a, b) => String(b.updatedAt?.seconds || b.createdAt?.seconds || '').localeCompare(String(a.updatedAt?.seconds || a.createdAt?.seconds || '')))[0] || null;
}

async function loadAvailabilityBlocks(periodStart?: string, periodEnd?: string): Promise<SchedulingAvailabilityBlockRecord[]> {
  const docs = await readAllSchedulingDocuments('schedulingAvailabilityBlocks');
  return docs
    .map((item) => item.data() as SchedulingAvailabilityBlockRecord)
    .filter((item) => item.active !== false)
    .filter((item) => !periodStart || !periodEnd || isDateInRange(item.date, periodStart, periodEnd));
}

async function loadExceptions(periodStart?: string, periodEnd?: string): Promise<SchedulingExceptionRecord[]> {
  const [employeeDocs, codeDocs] = await Promise.all([
    readAllSchedulingDocuments('schedulingEmployeeExceptions'),
    readAllSchedulingDocuments('schedulingCodeExceptions'),
  ]);
  return [...employeeDocs, ...codeDocs]
    .map((item) => item.data() as SchedulingExceptionRecord)
    .filter((item) => item.active !== false)
    .filter((item) => {
      if (!periodStart || !periodEnd) return true;
      return isDateInRange(item.periodStart || periodStart, periodStart, periodEnd) ||
        isDateInRange(item.periodEnd || periodEnd, periodStart, periodEnd);
    });
}

async function loadPeriodOverrides(periodStart?: string, periodEnd?: string): Promise<SchedulingPeriodOverrideRecord[]> {
  const docs = await readAllSchedulingDocuments('schedulingPeriodOverrides');
  return docs
    .map((item) => item.data() as SchedulingPeriodOverrideRecord)
    .filter((item) => item.active !== false)
    .filter((item) => {
      if (!periodStart || !periodEnd) return true;
      return isDateInRange(item.startDate, periodStart, periodEnd) || isDateInRange(item.endDate, periodStart, periodEnd);
    });
}

export async function loadSchedulingWorkflowSnapshot(periodId?: string): Promise<SchedulingWorkflowSnapshot> {
  const demandPlan = await loadLatestDemandPlan(periodId);
  const [profiles, availabilityBlocks, exceptions, periodOverrides] = await Promise.all([
    loadSchedulingProfiles(),
    loadAvailabilityBlocks(demandPlan?.periodStart, demandPlan?.periodEnd),
    loadExceptions(demandPlan?.periodStart, demandPlan?.periodEnd),
    loadPeriodOverrides(demandPlan?.periodStart, demandPlan?.periodEnd),
  ]);

  return {
    demandPlan,
    profiles,
    availabilityBlocks,
    exceptions,
    periodOverrides,
  };
}

function profileBlocksForRequirement(
  profile: EmployeeSchedulingProfile,
  requirement: SchedulingDemandRequirementRecord,
  snapshot: SchedulingWorkflowSnapshot,
): string[] {
  const reasons: string[] = [];
  const employeeId = normalizeEmployeeId(profile.employeeId);
  const code = normalizeCode(requirement.code);

  if (!employeeId) reasons.push('missing employee ID');
  if (profile.homeGroup === 'UNASSIGNED') reasons.push('home group unassigned');
  if (requirement.homeGroup && profile.homeGroup !== requirement.homeGroup) reasons.push('home group mismatch');
  if (profile.eligibility?.includedOnlyCodes?.length && !profile.eligibility.includedOnlyCodes.map(normalizeCode).includes(code)) {
    reasons.push('code not included');
  }
  if (profile.eligibility?.excludedCodes?.map(normalizeCode).includes(code)) {
    reasons.push('code excluded');
  }
  if (profile.eligibility?.excludedGroups?.includes(profile.homeGroup as any)) {
    reasons.push('group excluded');
  }

  const hardBlock = snapshot.availabilityBlocks.find(
    (block) => block.employeeId === employeeId && block.date === requirement.date && block.severity === 'hardBlock',
  );
  if (hardBlock) reasons.push(`unavailable: ${hardBlock.reason || hardBlock.status}`);

  const exception = snapshot.exceptions.find((item) => {
    if (!isDateInRange(requirement.date, item.periodStart, item.periodEnd)) return false;
    if (item.employeeId && item.employeeId !== employeeId) return false;
    if (item.code && normalizeCode(item.code) !== code) return false;
    return item.severity === 'hardBlock';
  });
  if (exception) reasons.push(`exception: ${exception.reason || exception.type}`);

  const ramadan = snapshot.periodOverrides.find(
    (override) => override.type === 'Ramadan' &&
      override.rules?.unknownReligionPolicy !== 'warn' &&
      isDateInRange(requirement.date, override.startDate, override.endDate),
  );
  if (ramadan && (profile as any).religion === 'Unknown') {
    reasons.push('unknown religion during Ramadan');
  }

  return reasons;
}

function profileDisplayName(profile: EmployeeSchedulingProfile): string {
  return String((profile as any).staffDirectoryDisplayName || (profile as any).displayName || profile.employeeId || 'Unnamed staff');
}

function normalizeReligionGroup(profile: EmployeeSchedulingProfile): 'Muslim' | 'Non-Muslim' | 'Unknown' {
  const value = String(profile.religionGroup || profile.religion || '').trim().toLowerCase();
  if (value === 'muslim') return 'Muslim';
  if (value === 'non-muslim' || value === 'non muslim' || value === 'nonmuslim') return 'Non-Muslim';
  return 'Unknown';
}

function profileWarnings(profile: EmployeeSchedulingProfile): string[] {
  const warnings: string[] = [];
  if (!profile.employeeId) warnings.push('Missing employee ID.');
  if (profile.homeGroup === 'UNASSIGNED') warnings.push('Assigned Team is missing.');
  if (!profile.scheduleType) warnings.push('Schedule Type is missing.');
  if (normalizeReligionGroup(profile) === 'Unknown') warnings.push('Religion / Ramadan Category is Unknown.');
  return warnings;
}

function mapProfilesToEngineEmployees(profiles: EmployeeSchedulingProfile[]): SchedulingEmployeeInput[] {
  return profiles.map((profile) => ({
    employeeId: normalizeEmployeeId(profile.employeeId),
    employeeName: profileDisplayName(profile),
    isActive: (profile as any).isActive !== false,
    assignedTeam: profile.homeGroup || 'UNASSIGNED',
    scheduleType: profile.scheduleType || 'mixed',
    eligibleCodes: (profile.eligibility?.includedOnlyCodes || profile.eligibility?.preferredCodes || [])
      .filter((code): code is string => Boolean(code))
      .map(normalizeCode),
    excludedCodes: (profile.eligibility?.excludedCodes || []).map(normalizeCode),
    religionGroup: normalizeReligionGroup(profile),
    targetHours: profile.quota?.targetHoursOverride ?? null,
    maxConsecutiveOn: profile.shiftPattern?.maxConsecutiveShifts || 4,
    minOffAfterNight: profile.shiftPattern?.minRestDaysAfterBlock || 1,
    warnings: profileWarnings(profile),
  }));
}

function mapDemandPlanToEngineDemand(plan: SchedulingDemandPlanRecord | null): SchedulingDemandInput[] {
  if (!plan) return [];
  return plan.requirements.map((requirement) => ({
    date: requirement.date,
    shift: requirement.shift || shiftFromCode(requirement.code),
    area: requirement.workingArea || requirement.homeGroup || 'Unassigned',
    code: normalizeCode(requirement.code),
    requiredCount: Math.max(1, Number(requirement.requiredCount) || 1),
  }));
}

function mapAvailabilityToEngine(blocks: SchedulingAvailabilityBlockRecord[]): SchedulingAvailabilityInput[] {
  return blocks.map((block) => ({
    employeeId: normalizeEmployeeId(block.employeeId),
    date: block.date,
    shift: block.shift || 'FullDay',
    reason: block.reason || block.status || 'Unavailable',
    source:
      block.status === 'leave'
        ? 'leave'
        : block.status === 'training'
          ? 'training'
          : block.source === 'exception'
            ? 'exception'
            : 'manual block',
  }));
}

function mapExceptionsToEngine(exceptions: SchedulingExceptionRecord[]): SchedulingExceptionInput[] {
  return exceptions.map((item) => ({
    employeeId: item.employeeId ? normalizeEmployeeId(item.employeeId) : null,
    code: item.code ? normalizeCode(item.code) : null,
    area: (item as any).area || null,
    startDate: item.periodStart || null,
    endDate: item.periodEnd || null,
    shift: item.shift || 'FullDay',
    restrictionType: item.severity === 'hardBlock' ? 'block' : 'warn',
    reason: item.reason || item.type || 'Exception',
  }));
}

function buildProductionEngineInputs(snapshot: SchedulingWorkflowSnapshot) {
  return {
    employees: mapProfilesToEngineEmployees(snapshot.profiles),
    demand: mapDemandPlanToEngineDemand(snapshot.demandPlan),
    availability: mapAvailabilityToEngine(snapshot.availabilityBlocks),
    exceptions: mapExceptionsToEngine(snapshot.exceptions),
  };
}

export function analyzeSchedulingSnapshot(snapshot: SchedulingWorkflowSnapshot): SchedulingAnalyzerResult {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const demandPlan = snapshot.demandPlan;
  const activeProfiles = snapshot.profiles.filter((profile) => profile.employeeId && profile.homeGroup !== 'UNASSIGNED');
  const engineInputs = buildProductionEngineInputs(snapshot);
  const capacity = buildSchedulingCapacityReport(engineInputs);
  const feasibility = buildSchedulingFeasibilityReport(capacity);

  if (!demandPlan) {
    blockers.push('Coverage Need is missing.');
  } else if (!demandPlan.requirements.length) {
    blockers.push('Coverage Need has no requirements.');
  }

  if (snapshot.profiles.length === 0) {
    blockers.push('Employee Scheduling Profiles are missing.');
  }

  const ramadanBlockers = demandPlan
    ? snapshot.periodOverrides
      .filter((override) => override.type === 'Ramadan' && override.rules?.unknownReligionPolicy !== 'warn')
      .reduce((count, override) => {
        const overlaps = demandPlan.periodStart <= override.endDate && demandPlan.periodEnd >= override.startDate;
        if (!overlaps) return count;
        return count + snapshot.profiles.filter((profile: any) => profile.homeGroup !== 'UNASSIGNED' && profile.religion === 'Unknown').length;
      }, 0)
    : 0;

  if (ramadanBlockers > 0) {
    blockers.push(`${ramadanBlockers} active profile(s) have Unknown religion during Ramadan.`);
  }

  if (demandPlan) {
    demandPlan.requirements.forEach((requirement) => {
      const eligible = activeProfiles.filter((profile) => profileBlocksForRequirement(profile, requirement, snapshot).length === 0);
      if (eligible.length < requirement.requiredCount) {
        blockers.push(`${requirement.date} ${requirement.code} has ${eligible.length}/${requirement.requiredCount} eligible staff.`);
      }
    });
  }

  const hardAvailabilityBlocks = snapshot.availabilityBlocks.filter((item) => item.severity === 'hardBlock').length;
  const activeExceptions = snapshot.exceptions.filter((item) => item.active !== false).length;
  if (hardAvailabilityBlocks > 0) warnings.push(`${hardAvailabilityBlocks} hard availability block(s) loaded.`);
  if (activeExceptions > 0) warnings.push(`${activeExceptions} exception(s) loaded.`);

  return {
    canGenerateDraft: blockers.length === 0 && feasibility.canGenerateDraft,
    blockers: [...new Set([...blockers, ...feasibility.blockers])],
    warnings: [...new Set([...warnings, ...feasibility.warnings])],
    ownerSummary: feasibility.ownerSummary,
    recommendedNextActions: feasibility.recommendedNextActions,
    employeePoolCount: activeProfiles.length,
    demandRequirementCount: demandPlan?.requirements.length || 0,
    hardAvailabilityBlocks,
    activeExceptions,
    ramadanBlockers,
    capacity,
  };
}

export async function generateSchedulingDraft(actor: SchedulingOwnerActor): Promise<SchedulingDraftRecord> {
  const snapshot = await loadSchedulingWorkflowSnapshot();
  const analyzer = analyzeSchedulingSnapshot(snapshot);
  if (!snapshot.demandPlan) {
    throw new Error('Coverage Need is required before generating a draft.');
  }

  const demandPlan = snapshot.demandPlan;
  const engineInputs = buildProductionEngineInputs(snapshot);
  const capacity = analyzer.capacity || buildSchedulingCapacityReport(engineInputs);
  const generated: SchedulingDraftGenerationResult = generateDeterministicSchedulingDraft(capacity);
  const validationViolations = validateSchedulingDraft({
    assignments: generated.assignments,
    unfilledSlots: generated.unfilledSlots,
    employees: engineInputs.employees,
    availability: engineInputs.availability,
    exceptions: engineInputs.exceptions,
  });
  const assignments: SchedulingGeneratedAssignment[] = generated.assignments.map((assignment) => {
    const profile = snapshot.profiles.find((item) => item.employeeId === assignment.employeeId);
    return {
      assignmentId: assignment.assignmentId,
      date: assignment.date,
      shift: assignment.shift,
      area: assignment.area,
      code: assignment.code,
      employeeId: assignment.employeeId,
      displayName: assignment.employeeName,
      homeGroup: profile?.homeGroup || 'UNASSIGNED',
      sourceRequirementId: `${assignment.date}:${assignment.shift}:${assignment.area}:${assignment.code}`,
      status: 'proposed',
      warnings: [],
    };
  });
  const missingCoverage: SchedulingMissingCoverage[] = generated.unfilledSlots.map((slot) => ({
    requirementId: slot.slotId,
    date: slot.date,
    code: slot.code,
    requiredCount: slot.requiredCount,
    assignedCount: slot.assignedCount,
    missingCount: slot.missingCount,
  }));
  const warnings = [...new Set([...analyzer.warnings, ...generated.warnings])];
  const conflicts = [...new Set([
    ...analyzer.blockers,
    ...validationViolations
      .filter((item) => item.type !== 'missing_coverage')
      .map((item) => item.message),
  ])];

  const now = new Date().toISOString();
  return {
    draftId: makeId('draft'),
    periodId: demandPlan.periodId,
    demandPlanId: demandPlan.demandPlanId,
    status: conflicts.length ? 'generated' : 'generated',
    publishStatus: 'notPublished',
    assignments,
    missingCoverage,
    warnings,
    conflicts,
    acknowledgements: [],
    workloadSummary: generated.targetHourSummary,
    coverageSummary: {
      totalRequirements: generated.coverageSummary.totalRequiredCount,
      totalAssignments: generated.coverageSummary.totalAssignments,
      missingCoverageItems: generated.coverageSummary.unfilledSlotCount,
    },
    generatedAt: now,
    generatedBy: actorId(actor),
    engineVersion: ENGINE_VERSION,
  };
}

export async function saveSchedulingDraft(
  draft: SchedulingDraftRecord,
  actor: SchedulingOwnerActor,
  options: { allowConflictsForReview?: boolean } = {},
): Promise<string> {
  if (draft.conflicts.length > 0 && !options.allowConflictsForReview) {
    throw new Error('Draft has hard blockers and cannot be saved.');
  }
  if (draft.missingCoverage.length > 0 && !draft.acknowledgements.includes('missingCoverage')) {
    throw new Error('Missing coverage must be acknowledged before saving.');
  }

  const ref = doc(db, 'schedulingDrafts', draft.draftId);
  const existing = await getDoc(ref);
  let revisionNumber = Number(existing.data()?.revisionNumber) || Number(draft.revisionNumber) || 0;
  if (!revisionNumber) {
    const periodDrafts = await readAllSchedulingDocuments('schedulingDrafts', [where('periodId', '==', draft.periodId)]);
    revisionNumber = periodDrafts.reduce((maximum, item) => Math.max(maximum, Number(item.data().revisionNumber) || 0), 0) + 1;
  }
  const nextDraft: SchedulingDraftRecord & Record<string, any> = {
    ...draft,
    status: 'draft' as const,
    publishStatus: 'notPublished',
    revisionNumber,
    savedAt: serverTimestamp(),
    savedBy: actorId(actor),
  };
  const storageManifest = await writeChunkDocuments('schedulingDrafts', draft.draftId, draftLargePayload(nextDraft));
  await schedulingSetDoc(ref, compactDraftRecord(nextDraft, storageManifest), { merge: true });
  await addDoc(collection(ref, 'audit'), sanitizeSchedulingFirestoreData({
    action: 'save_draft',
    actor: actorId(actor),
    createdAt: serverTimestamp(),
    assignmentCount: draft.assignments.length,
  }));
  return draft.draftId;
}

export async function loadSchedulingDraft(draftId: string): Promise<SchedulingDraftRecord | null> {
  const snap = await getDoc(doc(db, 'schedulingDrafts', draftId));
  if (!snap.exists()) return null;
  const record = snap.data() as SchedulingDraftRecord;
  if (!record.storageManifest) return record;
  const payload = await readChunkDocuments('schedulingDrafts', draftId, record.storageManifest);
  return { ...record, ...payload } as SchedulingDraftRecord;
}

export async function loadSchedulingVersionRecord(versionId: string): Promise<Record<string, any> | null> {
  const snap = await getDoc(doc(db, 'scheduleVersions', versionId));
  if (!snap.exists()) return null;
  const record = snap.data() as Record<string, any>;
  if (!record.storageManifest) return { versionId: snap.id, ...record };
  const payload = await readChunkDocuments('scheduleVersions', versionId, record.storageManifest);
  return { versionId: snap.id, ...record, ...payload };
}

export async function loadApprovedVersionForExport(draftId: string, actor: SchedulingOwnerActor): Promise<SchedulingDraftRecord> {
  requireOwner(actor);
  const draftSnap = await getDoc(doc(db, 'schedulingDrafts', draftId));
  if (!draftSnap.exists()) throw new Error('The approved schedule draft was not found.');
  const draftMetadata = { draftId: draftSnap.id, ...draftSnap.data() } as SchedulingDraftRecord;
  if (!draftMetadata.approvedVersionId) throw new Error('Only the exact approved schedule can be exported as final.');
  const version = await loadSchedulingVersionRecord(draftMetadata.approvedVersionId);
  if (!version) throw new Error('The immutable approved schedule version was not found.');
  return buildImmutableApprovedExportRecord({ draftMetadata, version }) as SchedulingDraftRecord;
}

export async function loadLatestSchedulingDraft(): Promise<SchedulingDraftRecord | null> {
  const docs = await readAllSchedulingDocuments('schedulingDrafts');
  const drafts = docs.map((item) => ({ id: item.id, ...(item.data() as SchedulingDraftRecord) }));
  const latest = drafts.sort((a, b) => String(b.generatedAt || '').localeCompare(String(a.generatedAt || '')))[0] || null;
  return latest ? loadSchedulingDraft(String(latest.draftId || latest.id)) : null;
}

export async function submitSchedulingDraftForOwnerReview(draftId: string, actor: SchedulingOwnerActor): Promise<SchedulingDraftRecord> {
  const draft = await loadSchedulingDraft(draftId);
  if (!draft) throw new Error('Saved draft was not found.');
  if (!['draft', 'savedDraft', 'readyForOwnerReview', 'changesRequested'].includes(draft.status)) throw new Error('This revision cannot be submitted from its current status.');
  assertSchedulingLifecycleTransition({ from: draft.status, to: 'awaitingOwnerReview', role: String(actor.role || '') });
  if (draft.conflicts.length > 0) throw new Error('Resolve all Must Fix issues before sending this schedule to the Owner.');
  const submittedSnapshotHash = buildSchedulingReviewSnapshotHash(draft);
  const payload = sanitizeSchedulingFirestoreData({
    status: 'awaitingOwnerReview',
    publishStatus: 'notPublished',
    submittedBy: actorId(actor),
    submittedByName: actor.fullName || actor.email || actorId(actor),
    submittedAt: serverTimestamp(),
    submittedSnapshotHash,
    approvedBy: null,
    approvedAt: null,
    approvedSnapshotHash: null,
    approvedVersionId: null,
  });
  const ref = doc(db, 'schedulingDrafts', draftId);
  await updateDoc(ref, payload);
  await addDoc(collection(ref, 'audit'), sanitizeSchedulingFirestoreData({ action: 'submit_for_owner_review', actor: actorId(actor), revisionNumber: draft.revisionNumber || 1, snapshotHash: submittedSnapshotHash, createdAt: serverTimestamp() }));
  return { ...draft, ...payload, status: 'awaitingOwnerReview', submittedSnapshotHash } as SchedulingDraftRecord;
}

export async function requestSchedulingDraftChanges(
  draftId: string,
  actor: SchedulingOwnerActor,
  category: SchedulingChangeRequestCategory,
  note: string,
): Promise<void> {
  requireOwner(actor);
  const draft = await loadSchedulingDraft(draftId);
  if (!draft) throw new Error('Submitted schedule was not found.');
  if (draft.status !== 'awaitingOwnerReview') throw new Error('Only a schedule awaiting Owner review can be returned for changes.');
  assertSchedulingLifecycleTransition({ from: draft.status, to: 'changesRequested', role: String(actor.role || '') });
  if (category === 'other' && !String(note || '').trim()) throw new Error('Add a short explanation when Other is selected.');
  const request = { category, note: String(note || '').trim() || null, requestedBy: actorId(actor), requestedAt: new Date().toISOString() };
  const ref = doc(db, 'schedulingDrafts', draftId);
  await updateDoc(ref, sanitizeSchedulingFirestoreData({ status: 'changesRequested', changeRequests: [...(draft.changeRequests || []), request], approvedBy: null, approvedAt: null, approvedSnapshotHash: null, approvedVersionId: null }));
  await addDoc(collection(ref, 'audit'), sanitizeSchedulingFirestoreData({ action: 'request_changes', ...request, createdAt: serverTimestamp() }));
}

export async function approveSchedulingDraft(draftId: string, actor: SchedulingOwnerActor): Promise<string> {
  requireOwner(actor);
  const draft = await loadSchedulingDraft(draftId);
  if (!draft) throw new Error('Submitted schedule was not found.');
  if (draft.status !== 'awaitingOwnerReview') throw new Error('This exact revision is not awaiting Owner review.');
  assertSchedulingLifecycleTransition({ from: draft.status, to: 'approvedNotPublished', role: String(actor.role || '') });
  if (draft.conflicts.length > 0) throw new Error('Resolve all Must Fix issues before approval.');
  const snapshotHash = buildSchedulingReviewSnapshotHash(draft);
  if (!draft.submittedSnapshotHash || draft.submittedSnapshotHash !== snapshotHash) throw new Error('This schedule changed after submission. Send the updated revision to the Owner again.');
  const versionId = safeVersionId(`${draft.periodId}_r${draft.revisionNumber || 1}_${snapshotHash}`);
  const versionRef = doc(db, 'scheduleVersions', versionId);
  const draftRef = doc(db, 'schedulingDrafts', draftId);
  const versionLargePayload = draftLargePayload(draft);
  const storageManifest = await writeChunkDocuments('scheduleVersions', versionId, versionLargePayload);
  const employeeProjectionManifest = await writeSchedulingEmployeeProjections(versionId, draft);
  const batch = writeBatch(db);
  batch.set(versionRef, sanitizeSchedulingFirestoreData({
    versionId,
    periodId: draft.periodId,
    draftId,
    revisionNumber: draft.revisionNumber || 1,
    status: 'approvedNotPublished',
    snapshotHash,
    assignments: [],
    missingCoverage: [],
    coverageSummary: draft.coverageSummary,
    workloadSummary: draft.workloadSummary,
    approvedAt: serverTimestamp(),
    approvedBy: actorId(actor),
    approvedByName: actor.fullName || actor.email || actorId(actor),
    engineVersion: draft.engineVersion,
    schemaVersion: draft.schemaVersion || 1,
    inputSnapshot: null,
    productionReport: null,
    generationSeed: draft.generationSeed || null,
    manualEdits: [],
    startDate: draft.inputSnapshot?.period?.startDate || null,
    endDate: draft.inputSnapshot?.period?.endDate || null,
    storageManifest,
    employeeProjectionCount: employeeProjectionManifest.employeeProjectionCount,
    employeeProjectionManifest,
    projectionStatus: 'ready',
  }));
  batch.update(draftRef, sanitizeSchedulingFirestoreData({ status: 'approvedNotPublished', publishStatus: 'notPublished', approvedBy: actorId(actor), approvedByName: actor.fullName || actor.email || actorId(actor), approvedAt: serverTimestamp(), approvedSnapshotHash: snapshotHash, approvedVersionId: versionId }));
  batch.set(doc(collection(draftRef, 'audit')), sanitizeSchedulingFirestoreData({ action: 'approve_revision', actor: actorId(actor), revisionNumber: draft.revisionNumber || 1, snapshotHash, versionId, createdAt: serverTimestamp() }));
  await batch.commit();
  return versionId;
}

export async function publishSchedulingDraft(
  draftId: string,
  actor: SchedulingOwnerActor,
  typedConfirmation: string,
  replaceOverlappingActivePeriods = false,
): Promise<string> {
  requireOwner(actor);
  if (typedConfirmation !== 'ISSUE SCHEDULE') {
    throw new Error('Type ISSUE SCHEDULE to publish.');
  }

  const draft = await loadSchedulingDraft(draftId);
  if (!draft) throw new Error('Saved draft was not found.');
  if (draft.conflicts.length > 0) throw new Error('Draft has hard blockers.');
  if (!['approvedNotPublished', 'published'].includes(draft.status)) throw new Error('The Owner must approve this exact revision before it can be published.');
  if (draft.status !== 'published') assertSchedulingLifecycleTransition({ from: draft.status, to: 'published', role: String(actor.role || '') });
  const snapshotHash = buildSchedulingReviewSnapshotHash(draft);
  if (!draft.approvedSnapshotHash || draft.approvedSnapshotHash !== snapshotHash || !draft.approvedVersionId) throw new Error('This schedule changed after approval. Send it to the Owner for approval again.');
  const versionId = draft.approvedVersionId;
  const startDate = String(draft.inputSnapshot?.period?.startDate || '');
  const endDate = String(draft.inputSnapshot?.period?.endDate || '');
  const activeDocs = await readAllSchedulingDocuments('scheduleActivePeriods');
  const activePointers = activeDocs.map((item) => ({ id: item.id, ...item.data() }));
  const overlap = findOverlappingActiveSchedulingPointers(activePointers, startDate, endDate, versionId);
  if (overlap.sameVersion.length && !overlap.conflicting.length) return versionId;
  if (overlap.conflicting.length && !replaceOverlappingActivePeriods) {
    const periods = overlap.conflicting.map((item) => `${item.startDate} to ${item.endDate}`).join(', ');
    throw new Error(`Another active schedule overlaps this period (${periods}). Confirm replacement before publishing.`);
  }
  const activeRef = doc(db, 'scheduleActivePeriods', draft.periodId);
  const activeSnap = await getDoc(activeRef);
  const previousPointer = activeSnap.exists() ? activeSnap.data() : null;
  if (isSchedulingPublicationAlreadyActive({ status: draft.status, approvedVersionId: versionId, activeVersionId: previousPointer?.activeVersionId })) return versionId;
  const rollbackId = `${draft.periodId}_${Date.now()}`;
  const batch = writeBatch(db);

  overlap.conflicting.forEach((pointer) => {
    if (String(pointer.id) !== draft.periodId) batch.set(doc(db, 'scheduleActivePeriods', String(pointer.id)), sanitizeSchedulingFirestoreData({ status: 'superseded', inactive: true, supersededAt: serverTimestamp(), supersededByVersionId: versionId, updatedAt: serverTimestamp(), updatedBy: actorId(actor) }), { merge: true });
    if (pointer.activeVersionId) batch.set(doc(db, 'scheduleVersions', String(pointer.activeVersionId)), sanitizeSchedulingFirestoreData({ status: 'superseded', supersededAt: serverTimestamp(), supersededByVersionId: versionId }), { merge: true });
  });

  batch.set(doc(db, 'schedulingRollbackSnapshots', rollbackId), sanitizeSchedulingFirestoreData({
    rollbackId,
    periodId: draft.periodId,
    previousPointer,
    previousVersionId: previousPointer?.activeVersionId || null,
    replacedPointers: overlap.conflicting,
    createdAt: serverTimestamp(),
    createdBy: actorId(actor),
  }));

  batch.set(doc(db, 'scheduleVersions', versionId), sanitizeSchedulingFirestoreData({
    status: 'published',
    publishedAt: serverTimestamp(),
    publishedBy: actorId(actor),
  }), { merge: true });

  if (previousPointer?.activeVersionId && previousPointer.activeVersionId !== versionId) {
    batch.set(doc(db, 'scheduleVersions', previousPointer.activeVersionId), sanitizeSchedulingFirestoreData({ status: 'superseded', supersededAt: serverTimestamp(), supersededByVersionId: versionId }), { merge: true });
  }

  batch.set(doc(db, 'schedulingPublishes', versionId), sanitizeSchedulingFirestoreData({
    publishId: versionId,
    periodId: draft.periodId,
    draftId,
    rollbackId,
    typedConfirmation,
    createdAt: serverTimestamp(),
    createdBy: actorId(actor),
    approvedSnapshotHash: snapshotHash,
  }));

  batch.set(activeRef, sanitizeSchedulingFirestoreData({
    periodId: draft.periodId,
    activeVersionId: versionId,
    previousVersionId: previousPointer?.activeVersionId || null,
    startDate: startDate || null,
    endDate: endDate || null,
    status: 'active',
    inactive: false,
    replacedPointers: overlap.conflicting.filter((pointer) => String(pointer.id) !== draft.periodId).map((pointer) => ({ id: String(pointer.id), periodId: String(pointer.periodId || pointer.id), activeVersionId: String(pointer.activeVersionId), previousVersionId: pointer.previousVersionId || null, startDate: pointer.startDate || null, endDate: pointer.endDate || null })),
    rollbackCompleted: false,
    updatedAt: serverTimestamp(),
    updatedBy: actorId(actor),
  }));

  batch.update(doc(db, 'schedulingDrafts', draftId), sanitizeSchedulingFirestoreData({
    status: 'published',
    publishStatus: 'published',
    publishedVersionId: versionId,
    publishedAt: serverTimestamp(),
    publishedBy: actorId(actor),
  }));

  await batch.commit();
  return versionId;
}

export async function loadActiveSchedule(periodId: string) {
  const pointerSnap = await getDoc(doc(db, 'scheduleActivePeriods', periodId));
  if (!pointerSnap.exists()) return { pointer: null, version: null };
  const pointer = pointerSnap.data() as SchedulingActivePointerRecord;
  if (!isSchedulingPointerActive({ periodId, ...pointer })) return { pointer, version: null };
  const version = await loadSchedulingVersionRecord(pointer.activeVersionId!);
  if (!version || !isSchedulingPointerActive({ periodId, ...pointer }, version)) return { pointer, version: null };
  return {
    pointer,
    version,
  };
}

export async function rollbackActiveSchedule(
  periodId: string,
  actor: SchedulingOwnerActor,
  typedConfirmation: string,
) {
  requireOwner(actor);
  if (typedConfirmation !== 'ROLLBACK SCHEDULE') {
    throw new Error('Type ROLLBACK SCHEDULE to rollback.');
  }
  const pointerSnap = await getDoc(doc(db, 'scheduleActivePeriods', periodId));
  if (!pointerSnap.exists()) throw new Error('No active schedule pointer exists.');
  const pointer = pointerSnap.data() as SchedulingActivePointerRecord;
  if (pointer.rollbackCompleted && pointer.lastRollbackTargetVersionId) return pointer.lastRollbackTargetVersionId;
  const replacedPointers = pointer.replacedPointers || [];
  if (!pointer.previousVersionId && !replacedPointers.length) throw new Error('No previous version is available for rollback.');

  const [targetVersion, currentVersion, replacedVersions] = await Promise.all([
    pointer.previousVersionId ? loadSchedulingVersionRecord(pointer.previousVersionId) : Promise.resolve(null),
    pointer.activeVersionId ? loadSchedulingVersionRecord(pointer.activeVersionId) : Promise.resolve(null),
    Promise.all(replacedPointers.map((item) => loadSchedulingVersionRecord(item.activeVersionId))),
  ]);
  if (pointer.previousVersionId && (!targetVersion || String(targetVersion.periodId || '') !== periodId)) throw new Error('The rollback target is incomplete or belongs to another schedule period.');
  if (pointer.activeVersionId && (!currentVersion || String(currentVersion.periodId || '') !== periodId)) throw new Error('The current active version is incomplete or belongs to another schedule period.');
  replacedVersions.forEach((version, index) => { if (!version || String(version.periodId || '') !== replacedPointers[index].periodId) throw new Error('A replaced rollback version is incomplete or belongs to another schedule period.'); });
  const projectionVersions = [...(targetVersion ? [targetVersion] : []), ...replacedVersions];
  const projectionChecks = await Promise.all(projectionVersions.map((version) => readAllSchedulingSubcollectionDocuments('scheduleVersions', String(version!.versionId), 'employees')));
  projectionVersions.forEach((version, index) => {
    const result = validateEmployeeProjectionCompleteness({ version, projectionDocuments: projectionChecks[index] });
    if (!result.valid) throw new Error(result.reason || 'A rollback target employee projection is incomplete.');
  });
  const restoredVersionId = pointer.previousVersionId || replacedPointers[0].activeVersionId;

  const batch = writeBatch(db);
  batch.update(doc(db, 'scheduleActivePeriods', periodId), sanitizeSchedulingFirestoreData({ activeVersionId: pointer.previousVersionId || null, previousVersionId: pointer.activeVersionId || null, status: pointer.previousVersionId ? 'active' : 'superseded', inactive: !pointer.previousVersionId, lastRollbackTargetVersionId: restoredVersionId, rollbackCompleted: true, rolledBackAt: serverTimestamp(), rolledBackBy: actorId(actor) }));
  if (pointer.previousVersionId) batch.set(doc(db, 'scheduleVersions', pointer.previousVersionId), sanitizeSchedulingFirestoreData({ status: 'published', restoredAt: serverTimestamp(), restoredBy: actorId(actor) }), { merge: true });
  if (pointer.activeVersionId) batch.set(doc(db, 'scheduleVersions', pointer.activeVersionId), sanitizeSchedulingFirestoreData({ status: 'rolledBack', rolledBackAt: serverTimestamp(), rolledBackBy: actorId(actor) }), { merge: true });
  replacedPointers.forEach((restored, index) => {
    batch.set(doc(db, 'scheduleActivePeriods', restored.id), sanitizeSchedulingFirestoreData({ periodId: restored.periodId, activeVersionId: restored.activeVersionId, previousVersionId: restored.previousVersionId || null, startDate: restored.startDate || null, endDate: restored.endDate || null, status: 'active', inactive: false, restoredAt: serverTimestamp(), restoredBy: actorId(actor) }), { merge: true });
    batch.set(doc(db, 'scheduleVersions', restored.activeVersionId), sanitizeSchedulingFirestoreData({ status: 'published', restoredAt: serverTimestamp(), restoredBy: actorId(actor) }), { merge: true });
    const restoredVersion = replacedVersions[index];
    if (restoredVersion?.draftId) batch.set(doc(db, 'schedulingDrafts', String(restoredVersion.draftId)), sanitizeSchedulingFirestoreData({ status: 'published', publishStatus: 'published', publishedVersionId: restored.activeVersionId, restoredAt: serverTimestamp(), restoredBy: actorId(actor) }), { merge: true });
  });
  if (targetVersion?.draftId && pointer.previousVersionId) batch.set(doc(db, 'schedulingDrafts', String(targetVersion.draftId)), sanitizeSchedulingFirestoreData({ status: 'published', publishStatus: 'published', publishedVersionId: pointer.previousVersionId, restoredAt: serverTimestamp(), restoredBy: actorId(actor) }), { merge: true });
  if (currentVersion?.draftId) batch.set(doc(db, 'schedulingDrafts', String(currentVersion.draftId)), sanitizeSchedulingFirestoreData({ status: 'rolledBack', publishStatus: 'notPublished', rolledBackAt: serverTimestamp(), rolledBackBy: actorId(actor) }), { merge: true });
  batch.set(doc(collection(db, 'schedulingPublishes')), sanitizeSchedulingFirestoreData({ action: 'rollback', periodId, restoredVersionId, restoredPointerIds: replacedPointers.map((item) => item.id), replacedVersionId: pointer.activeVersionId || null, immutableAssignmentsChanged: false, createdAt: serverTimestamp(), createdBy: actorId(actor) }));
  await batch.commit();
  return restoredVersionId;
}

export async function recordSchedulingApprovedExport(input: { draftId: string; approvedVersionId: string; approvedSnapshotHash: string; actor: SchedulingOwnerActor; format: 'excel' | 'pdf'; scope: 'schedule' | 'summary' | 'full' }): Promise<void> {
  requireOwner(input.actor);
  const approved = await loadApprovedVersionForExport(input.draftId, input.actor);
  if (approved.approvedVersionId !== input.approvedVersionId || approved.approvedSnapshotHash !== input.approvedSnapshotHash) throw new Error('The approved schedule changed before the export audit could be recorded.');
  await addDoc(collection(doc(db, 'schedulingDrafts', input.draftId), 'audit'), sanitizeSchedulingFirestoreData({ action: 'export_approved_schedule', actor: actorId(input.actor), approvedVersionId: input.approvedVersionId, approvedSnapshotHash: input.approvedSnapshotHash, format: input.format, scope: input.scope, createdAt: serverTimestamp() }));
}

export async function hydrateProfilesFromStaffDirectoryIfEmpty(actor: SchedulingOwnerActor) {
  const existing = await loadSchedulingProfiles();
  if (existing.length > 0) return existing.length;
  const staff = await loadStaffDirectoryForSchedulingPreview(READ_PAGE_SIZE);
  const batch = writeBatch(db);
  let count = 0;
  staff.forEach((record) => {
    const employeeId = String(record.staffProfile?.employeeId || record.employeeId || record.id || '').trim();
    if (!employeeId) return;
    batch.set(doc(db, 'employeeSchedulingProfiles', employeeId), sanitizeSchedulingFirestoreData({
      employeeId,
      employeeIdNormalized: record.employeeIdNormalized || record.id,
      staffDirectoryEmployeeDocId: record.id,
      staffDirectoryDisplayName: staffDisplayName(record),
      homeGroup: 'UNASSIGNED',
      canWorkGroupsSuggested: [],
      role: 'Unknown',
      scheduleType: 'mixed',
      defaultShift: null,
      quota: { targetMode: 'default', targetHoursOverride: null, targetShiftsOverride: null },
      eligibility: {
        mode: 'all_except',
        excludedCodes: [],
        includedOnlyCodes: null,
        excludedGroups: [],
        excludedShifts: [],
        preferredCodes: [],
        avoidCodes: [],
      },
      deployment: {
        internalRequirementFirst: false,
        canDeployRemainingToBedside: false,
        canBedside: false,
        canCrossCover: false,
        targetBedsideGroups: [],
        crossCoverPriority: 1,
      },
      shiftPattern: {
        useGroupDefault: true,
        preferredConsecutiveShifts: [2, 3, 4],
        maxConsecutiveShifts: 4,
        minRestDaysAfterBlock: 1,
        avoidSingleShiftBlocks: true,
        weekendFairness: true,
      },
      overrides: { periodOverrides: [], manualRestrictions: [] },
      reviewStatus: 'needs_review',
      createdFrom: 'staffDirectory',
      updatedAt: serverTimestamp(),
      updatedBy: actorId(actor),
    }), { merge: true });
    count += 1;
  });
  await batch.commit();
  return count;
}

export function createSingleDayDemandRequirement(date = todayIso(), code = 'D1', requiredCount = 1): SchedulingDemandRequirementRecord {
  const normalized = normalizeCode(code);
  return {
    requirementId: requirementId(date, normalized),
    date,
    shift: shiftFromCode(normalized),
    code: normalized,
    requiredCount: Math.max(1, Number(requiredCount) || 1),
    workingArea: normalized.startsWith('N4') || normalized.startsWith('D4') ? 'ER' : normalized.startsWith('N') || normalized.startsWith('D') ? 'CC' : 'ADMIN',
    priority: 'required',
  };
}
