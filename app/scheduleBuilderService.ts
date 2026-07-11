import { collection, getDocs, limit, query, where } from 'firebase/firestore';

import { db } from './firebaseConfig';
import {
  buildScheduleBuilderVisibleModel,
  type ScheduleBuilderAvailabilitySummary,
  type ScheduleBuilderDemandSummary,
  type ScheduleBuilderStaffSummary,
} from './schedulingEngine/scheduleBuilderModel';
import { buildSchedulingCapacityReport } from './schedulingEngine/schedulingCapacityEngine';
import type {
  SchedulingAvailabilityInput,
  SchedulingCapacityReport,
  SchedulingDemandInput,
  SchedulingDraftGenerationResult,
  SchedulingEmployeeInput,
  SchedulingExceptionInput,
} from './schedulingEngine/schedulingCoreTypes';
import { generateDeterministicSchedulingDraft } from './schedulingEngine/schedulingDraftGenerator';
import { validateSchedulingDraft } from './schedulingEngine/schedulingDraftValidator';
import {
  buildSchedulingFeasibilityReport,
  type SchedulingFeasibilityReport,
} from './schedulingEngine/schedulingFeasibilityReport';
import type { EmployeeSchedulingProfile } from './schedulingEngine/types';
import {
  hydrateProfilesFromStaffDirectoryIfEmpty,
  publishSchedulingDraft,
  rollbackActiveSchedule,
  saveSchedulingDraft,
  type SchedulingDraftRecord,
  type SchedulingOwnerActor,
} from './schedulingOwnerWorkflowRuntime';

const READ_LIMIT = 700;

function normalizeCode(value: string): string {
  return String(value || '').trim().toUpperCase();
}

function normalizeEmployeeId(value: string): string {
  return String(value || '').trim();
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

function shiftFromCode(code: string): 'Day' | 'Night' {
  return normalizeCode(code).startsWith('N') ? 'Night' : 'Day';
}

function isDateInRange(date: string, startDate: string, endDate: string): boolean {
  return date >= startDate && date <= endDate;
}

function dateRangesOverlap(start: string | null | undefined, end: string | null | undefined, startDate: string, endDate: string): boolean {
  const safeStart = start || startDate;
  const safeEnd = end || endDate;
  return safeStart <= endDate && safeEnd >= startDate;
}

function profileWarnings(profile: EmployeeSchedulingProfile): string[] {
  const warnings: string[] = [];
  if (!profile.employeeId) warnings.push('Missing employee ID.');
  if (profile.homeGroup === 'UNASSIGNED') warnings.push('Assigned Team is missing.');
  if (!profile.scheduleType) warnings.push('Schedule Type is missing.');
  if (normalizeReligionGroup(profile) === 'Unknown') warnings.push('Religion / Ramadan Category is Unknown.');
  return warnings;
}

function mapProfile(profile: EmployeeSchedulingProfile): SchedulingEmployeeInput {
  return {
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
  };
}

function staffSummary(profiles: EmployeeSchedulingProfile[]): ScheduleBuilderStaffSummary {
  return {
    totalProfiles: profiles.length,
    readyProfiles: profiles.filter((profile) =>
      profile.employeeId &&
      profile.homeGroup !== 'UNASSIGNED' &&
      Boolean(profile.scheduleType) &&
      profile.reviewStatus === 'confirmed'
    ).length,
    missingAssignedTeam: profiles.filter((profile) => !profile.homeGroup || profile.homeGroup === 'UNASSIGNED').length,
    missingScheduleType: profiles.filter((profile) => !profile.scheduleType).length,
    unknownRamadanCategory: profiles.filter((profile) => normalizeReligionGroup(profile) === 'Unknown').length,
    inactiveStaff: profiles.filter((profile: any) => profile.isActive === false).length,
  };
}

function mapDemand(requirements: any[]): SchedulingDemandInput[] {
  return requirements.map((requirement) => ({
    date: String(requirement.date || ''),
    shift: requirement.shift === 'Night' || String(requirement.shift || '').toLowerCase() === 'night'
      ? 'Night'
      : shiftFromCode(requirement.code || requirement.codeId || ''),
    area: String(requirement.workingArea || requirement.areaId || requirement.homeGroup || 'Unassigned'),
    code: normalizeCode(requirement.code || requirement.codeId || ''),
    requiredCount: Math.max(0, Number(requirement.requiredCount || requirement.minimumCount || 0)),
  }));
}

function demandSummary(demand: SchedulingDemandInput[]): ScheduleBuilderDemandSummary {
  return {
    demandSlots: demand.length,
    areasCovered: new Set(demand.map((item) => item.area).filter(Boolean)).size,
    shiftsCovered: new Set(demand.map((item) => item.shift)).size,
    missingOrInvalidCount: demand.filter((item) => !item.date || !item.area || !item.code || item.requiredCount <= 0).length,
  };
}

function mapAvailability(blocks: any[], startDate: string, endDate: string): SchedulingAvailabilityInput[] {
  return blocks
    .filter((block) => block.active !== false)
    .filter((block) => isDateInRange(String(block.date || ''), startDate, endDate))
    .map((block) => ({
      employeeId: normalizeEmployeeId(block.employeeId),
      date: String(block.date || ''),
      shift: block.shift === 'Day' || block.shift === 'Night' ? block.shift : 'FullDay',
      reason: block.reason || block.status || 'Unavailable',
      source: block.status === 'leave' ? 'leave' : block.status === 'training' ? 'training' : 'manual block',
    }));
}

function mapExceptions(items: any[], startDate: string, endDate: string): SchedulingExceptionInput[] {
  return items
    .filter((item) => item.active !== false)
    .filter((item) => dateRangesOverlap(item.periodStart || item.startDate, item.periodEnd || item.endDate, startDate, endDate))
    .map((item) => ({
      employeeId: item.employeeId ? normalizeEmployeeId(item.employeeId) : null,
      code: item.code ? normalizeCode(item.code) : null,
      area: item.area || item.workingArea || null,
      startDate: item.periodStart || item.startDate || null,
      endDate: item.periodEnd || item.endDate || null,
      shift: item.shift === 'Day' || item.shift === 'Night' ? item.shift : 'FullDay',
      restrictionType: item.severity === 'hardBlock' || item.restrictionType === 'block' ? 'block' : 'warn',
      reason: item.reason || item.type || 'Exception',
    }));
}

export type ScheduleBuilderData = {
  profiles: EmployeeSchedulingProfile[];
  employees: SchedulingEmployeeInput[];
  demand: SchedulingDemandInput[];
  availability: SchedulingAvailabilityInput[];
  exceptions: SchedulingExceptionInput[];
  staffSummary: ScheduleBuilderStaffSummary;
  demandSummary: ScheduleBuilderDemandSummary;
  availabilitySummary: ScheduleBuilderAvailabilitySummary;
};

export async function loadScheduleBuilderData(startDate: string, endDate: string): Promise<ScheduleBuilderData> {
  const [profileSnap, demandSnap, availabilitySnap, employeeExceptionSnap, codeExceptionSnap, periodOverrideSnap] = await Promise.all([
    getDocs(query(collection(db, 'employeeSchedulingProfiles'), limit(READ_LIMIT))),
    getDocs(query(collection(db, 'schedulingDemandPlans'), limit(80))),
    getDocs(query(collection(db, 'schedulingAvailabilityBlocks'), limit(READ_LIMIT))),
    getDocs(query(collection(db, 'schedulingEmployeeExceptions'), limit(READ_LIMIT))),
    getDocs(query(collection(db, 'schedulingCodeExceptions'), limit(READ_LIMIT))),
    getDocs(query(collection(db, 'schedulingPeriodOverrides'), limit(READ_LIMIT))),
  ]);

  const profiles = profileSnap.docs.map((doc) => doc.data() as EmployeeSchedulingProfile);
  const demandPlans = demandSnap.docs.map((doc) => doc.data() as any);
  const matchingPlans = demandPlans.filter((plan) =>
    dateRangesOverlap(plan.periodStart || plan.startDate, plan.periodEnd || plan.endDate, startDate, endDate)
  );
  const demand = mapDemand(
    matchingPlans.flatMap((plan) => plan.requirements || [])
      .filter((requirement: any) => isDateInRange(String(requirement.date || ''), startDate, endDate)),
  );
  const availability = mapAvailability(availabilitySnap.docs.map((doc) => doc.data()), startDate, endDate);
  const exceptions = mapExceptions(
    [...employeeExceptionSnap.docs, ...codeExceptionSnap.docs].map((doc) => doc.data()),
    startDate,
    endDate,
  );

  return {
    profiles,
    employees: profiles.map(mapProfile),
    demand,
    availability,
    exceptions,
    staffSummary: staffSummary(profiles),
    demandSummary: demandSummary(demand),
    availabilitySummary: {
      unavailableStaff: new Set(availability.map((item) => item.employeeId).filter(Boolean)).size,
      employeeExceptions: employeeExceptionSnap.docs.length,
      codeExceptions: codeExceptionSnap.docs.length,
      periodOverrides: periodOverrideSnap.docs.filter((doc) => {
        const data: any = doc.data();
        return data.active !== false && dateRangesOverlap(data.startDate, data.endDate, startDate, endDate);
      }).length,
    },
  };
}

export function runScheduleBuilderCapacity(data: ScheduleBuilderData): {
  capacity: SchedulingCapacityReport;
  feasibility: SchedulingFeasibilityReport;
} {
  const capacity = buildSchedulingCapacityReport({
    employees: data.employees,
    demand: data.demand,
    availability: data.availability,
    exceptions: data.exceptions,
  });
  return { capacity, feasibility: buildSchedulingFeasibilityReport(capacity) };
}

export function generateScheduleBuilderDraft(data: ScheduleBuilderData, capacity: SchedulingCapacityReport): SchedulingDraftGenerationResult {
  const draft = generateDeterministicSchedulingDraft(capacity);
  const violations = validateSchedulingDraft({
    assignments: draft.assignments,
    unfilledSlots: draft.unfilledSlots,
    employees: data.employees,
    availability: data.availability,
    exceptions: data.exceptions,
  });
  return { ...draft, violations };
}

export function buildScheduleBuilderModel(input: {
  startDate: string;
  endDate: string;
  data: ScheduleBuilderData | null;
  capacity: SchedulingCapacityReport | null;
  feasibility: SchedulingFeasibilityReport | null;
  draft: SchedulingDraftGenerationResult | null;
  draftSaved: boolean;
}) {
  return buildScheduleBuilderVisibleModel({
    startDate: input.startDate,
    endDate: input.endDate,
    staff: input.data?.staffSummary || {
      totalProfiles: 0,
      readyProfiles: 0,
      missingAssignedTeam: 0,
      missingScheduleType: 0,
      unknownRamadanCategory: 0,
      inactiveStaff: 0,
    },
    demand: input.data?.demandSummary || { demandSlots: 0, areasCovered: 0, shiftsCovered: 0, missingOrInvalidCount: 0 },
    availability: input.data?.availabilitySummary || { unavailableStaff: 0, employeeExceptions: 0, codeExceptions: 0, periodOverrides: 0 },
    capacity: input.capacity,
    feasibility: input.feasibility,
    draft: input.draft,
    draftSaved: input.draftSaved,
  });
}

export async function syncScheduleBuilderStaff(actor: SchedulingOwnerActor): Promise<number> {
  return hydrateProfilesFromStaffDirectoryIfEmpty(actor);
}

export async function saveScheduleBuilderDraft(input: {
  startDate: string;
  endDate: string;
  draft: SchedulingDraftGenerationResult;
  actor: SchedulingOwnerActor;
}): Promise<string> {
  const draftId = `builder_${input.startDate}_${input.endDate}_${Date.now()}`;
  const record: SchedulingDraftRecord = {
    draftId,
    periodId: `period_${input.startDate}_${input.endDate}`,
    demandPlanId: `builder_${input.startDate}_${input.endDate}`,
    status: 'generated',
    publishStatus: 'notPublished',
    assignments: input.draft.assignments.map((assignment) => ({
      assignmentId: assignment.assignmentId,
      date: assignment.date,
      shift: assignment.shift,
      area: assignment.area,
      code: assignment.code,
      employeeId: assignment.employeeId,
      displayName: assignment.employeeName,
      homeGroup: 'UNASSIGNED',
      sourceRequirementId: `${assignment.date}:${assignment.shift}:${assignment.area}:${assignment.code}`,
      status: 'proposed',
      warnings: [],
    })),
    missingCoverage: input.draft.unfilledSlots.map((slot) => ({
      requirementId: slot.slotId,
      date: slot.date,
      code: slot.code,
      requiredCount: slot.requiredCount,
      assignedCount: slot.assignedCount,
      missingCount: slot.missingCount,
    })),
    warnings: input.draft.warnings,
    conflicts: input.draft.violations.filter((item) => item.type !== 'missing_coverage').map((item) => item.message),
    acknowledgements: ['missingCoverage'],
    workloadSummary: input.draft.targetHourSummary,
    coverageSummary: {
      totalRequirements: input.draft.coverageSummary.totalRequiredCount,
      totalAssignments: input.draft.coverageSummary.totalAssignments,
      missingCoverageItems: input.draft.coverageSummary.unfilledSlotCount,
    },
    generatedAt: new Date().toISOString(),
    generatedBy: input.actor.employeeId || input.actor.email || null,
    engineVersion: 'schedule-builder-v2',
  };
  return saveSchedulingDraft(record, input.actor);
}

export async function publishScheduleBuilderDraft(draftId: string, actor: SchedulingOwnerActor, typedConfirmation: string): Promise<string> {
  return publishSchedulingDraft(draftId, actor, typedConfirmation);
}

export async function rollbackScheduleBuilderPeriod(periodId: string, actor: SchedulingOwnerActor, typedConfirmation: string): Promise<void> {
  return rollbackActiveSchedule(periodId, actor, typedConfirmation);
}

export async function hasScheduleBuilderSavedDraft(draftId: string): Promise<boolean> {
  const snap = await getDocs(query(collection(db, 'schedulingDrafts'), where('draftId', '==', draftId), limit(1)));
  return !snap.empty;
}
