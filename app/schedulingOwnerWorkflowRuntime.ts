import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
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
};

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
  status: 'generated' | 'savedDraft' | 'published';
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
};

export type SchedulingActivePointerRecord = {
  periodId: string;
  activeVersionId?: string | null;
  previousVersionId?: string | null;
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
const READ_LIMIT = 500;

function actorId(actor: SchedulingOwnerActor) {
  return actor.employeeId || actor.email || null;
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
  const snap = await getDocs(query(collection(db, 'employeeSchedulingProfiles'), limit(READ_LIMIT)));
  return snap.docs.map((item) => item.data() as EmployeeSchedulingProfile);
}

async function loadLatestDemandPlan(periodId?: string): Promise<SchedulingDemandPlanRecord | null> {
  const q = periodId
    ? query(collection(db, 'schedulingDemandPlans'), where('periodId', '==', periodId), limit(25))
    : query(collection(db, 'schedulingDemandPlans'), limit(25));
  const snap = await getDocs(q);
  const plans = snap.docs.map((item) => item.data() as SchedulingDemandPlanRecord);
  return plans.sort((a, b) => String(b.updatedAt?.seconds || b.createdAt?.seconds || '').localeCompare(String(a.updatedAt?.seconds || a.createdAt?.seconds || '')))[0] || null;
}

async function loadAvailabilityBlocks(periodStart?: string, periodEnd?: string): Promise<SchedulingAvailabilityBlockRecord[]> {
  const snap = await getDocs(query(collection(db, 'schedulingAvailabilityBlocks'), limit(READ_LIMIT)));
  return snap.docs
    .map((item) => item.data() as SchedulingAvailabilityBlockRecord)
    .filter((item) => item.active !== false)
    .filter((item) => !periodStart || !periodEnd || isDateInRange(item.date, periodStart, periodEnd));
}

async function loadExceptions(periodStart?: string, periodEnd?: string): Promise<SchedulingExceptionRecord[]> {
  const [employeeSnap, codeSnap] = await Promise.all([
    getDocs(query(collection(db, 'schedulingEmployeeExceptions'), limit(READ_LIMIT))),
    getDocs(query(collection(db, 'schedulingCodeExceptions'), limit(READ_LIMIT))),
  ]);
  return [...employeeSnap.docs, ...codeSnap.docs]
    .map((item) => item.data() as SchedulingExceptionRecord)
    .filter((item) => item.active !== false)
    .filter((item) => {
      if (!periodStart || !periodEnd) return true;
      return isDateInRange(item.periodStart || periodStart, periodStart, periodEnd) ||
        isDateInRange(item.periodEnd || periodEnd, periodStart, periodEnd);
    });
}

async function loadPeriodOverrides(periodStart?: string, periodEnd?: string): Promise<SchedulingPeriodOverrideRecord[]> {
  const snap = await getDocs(query(collection(db, 'schedulingPeriodOverrides'), limit(READ_LIMIT)));
  return snap.docs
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
  const nextDraft = {
    ...draft,
    status: 'savedDraft',
    publishStatus: 'notPublished',
    savedAt: serverTimestamp(),
    savedBy: actorId(actor),
  };
  await schedulingSetDoc(ref, nextDraft, { merge: true });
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
  return snap.exists() ? (snap.data() as SchedulingDraftRecord) : null;
}

export async function loadLatestSchedulingDraft(): Promise<SchedulingDraftRecord | null> {
  const snap = await getDocs(query(collection(db, 'schedulingDrafts'), limit(25)));
  const drafts = snap.docs.map((item) => item.data() as SchedulingDraftRecord);
  return drafts.sort((a, b) => String(b.generatedAt || '').localeCompare(String(a.generatedAt || '')))[0] || null;
}

export async function publishSchedulingDraft(
  draftId: string,
  actor: SchedulingOwnerActor,
  typedConfirmation: string,
): Promise<string> {
  if (typedConfirmation !== 'ISSUE SCHEDULE') {
    throw new Error('Type ISSUE SCHEDULE to publish.');
  }

  const draft = await loadSchedulingDraft(draftId);
  if (!draft) throw new Error('Saved draft was not found.');
  if (draft.conflicts.length > 0) throw new Error('Draft has hard blockers.');
  if (draft.status !== 'savedDraft') throw new Error('Draft must be saved before publish.');

  const versionId = `${draft.periodId}_${Date.now()}`;
  const activeRef = doc(db, 'scheduleActivePeriods', draft.periodId);
  const activeSnap = await getDoc(activeRef);
  const previousPointer = activeSnap.exists() ? activeSnap.data() : null;
  const rollbackId = `${draft.periodId}_${Date.now()}`;
  const batch = writeBatch(db);

  batch.set(doc(db, 'schedulingRollbackSnapshots', rollbackId), sanitizeSchedulingFirestoreData({
    rollbackId,
    periodId: draft.periodId,
    previousPointer,
    previousVersionId: previousPointer?.activeVersionId || null,
    createdAt: serverTimestamp(),
    createdBy: actorId(actor),
  }));

  batch.set(doc(db, 'scheduleVersions', versionId), sanitizeSchedulingFirestoreData({
    versionId,
    periodId: draft.periodId,
    draftId,
    assignments: draft.assignments,
    missingCoverage: draft.missingCoverage,
    coverageSummary: draft.coverageSummary,
    workloadSummary: draft.workloadSummary,
    publishedAt: serverTimestamp(),
    publishedBy: actorId(actor),
    engineVersion: draft.engineVersion,
    schemaVersion: draft.schemaVersion || 1,
    inputSnapshot: draft.inputSnapshot || null,
    productionReport: draft.productionReport || null,
    generationSeed: draft.generationSeed || null,
    manualEdits: draft.manualEdits || [],
  }));

  batch.set(doc(db, 'schedulingPublishes', versionId), sanitizeSchedulingFirestoreData({
    publishId: versionId,
    periodId: draft.periodId,
    draftId,
    rollbackId,
    typedConfirmation,
    createdAt: serverTimestamp(),
    createdBy: actorId(actor),
  }));

  batch.set(activeRef, sanitizeSchedulingFirestoreData({
    periodId: draft.periodId,
    activeVersionId: versionId,
    previousVersionId: previousPointer?.activeVersionId || null,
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
  if (!pointer.activeVersionId) return { pointer, version: null };
  const versionSnap = await getDoc(doc(db, 'scheduleVersions', pointer.activeVersionId));
  return {
    pointer,
    version: versionSnap.exists() ? versionSnap.data() : null,
  };
}

export async function rollbackActiveSchedule(
  periodId: string,
  actor: SchedulingOwnerActor,
  typedConfirmation: string,
) {
  if (typedConfirmation !== 'ROLLBACK SCHEDULE') {
    throw new Error('Type ROLLBACK SCHEDULE to rollback.');
  }
  const pointerSnap = await getDoc(doc(db, 'scheduleActivePeriods', periodId));
  if (!pointerSnap.exists()) throw new Error('No active schedule pointer exists.');
  const pointer = pointerSnap.data() as SchedulingActivePointerRecord;
  if (!pointer.previousVersionId) throw new Error('No previous version is available for rollback.');

  await updateDoc(doc(db, 'scheduleActivePeriods', periodId), sanitizeSchedulingFirestoreData({
    activeVersionId: pointer.previousVersionId,
    previousVersionId: pointer.activeVersionId || null,
    rolledBackAt: serverTimestamp(),
    rolledBackBy: actorId(actor),
  }));

  await addDoc(collection(db, 'schedulingPublishes'), sanitizeSchedulingFirestoreData({
    action: 'rollback',
    periodId,
    restoredVersionId: pointer.previousVersionId,
    replacedVersionId: pointer.activeVersionId || null,
    createdAt: serverTimestamp(),
    createdBy: actorId(actor),
  }));
}

export async function hydrateProfilesFromStaffDirectoryIfEmpty(actor: SchedulingOwnerActor) {
  const existing = await loadSchedulingProfiles();
  if (existing.length > 0) return existing.length;
  const staff = await loadStaffDirectoryForSchedulingPreview(READ_LIMIT);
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
