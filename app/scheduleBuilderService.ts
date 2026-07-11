import {
  loadLatestSchedulingDraftForPeriod,
  loadSchedulingRepositoryData,
  appendSchedulingOtherPlanSegment,
  saveSchedulingCoverageAdjustment,
  saveSchedulingBuilderInputs,
  saveSchedulingExceptionRecord,
} from './schedulingRepository';
import { publishSchedulingDraft, rollbackActiveSchedule, saveSchedulingDraft, type SchedulingDraftRecord, type SchedulingOwnerActor } from './schedulingOwnerWorkflowRuntime';
import { buildRecommendedCodeCatalog, catalogUnits, validateCodeCatalog } from './schedulingEngine/production/schedulingCodeCatalog';
import { calculateEmployeeCapacities } from './schedulingEngine/production/schedulingCapacity';
import { buildDailyCoverageRequirements, validateCoverageAdjustments } from './schedulingEngine/production/schedulingCoverage';
import { schedulingInputSignature, isLegacySchedulingDraft } from './schedulingEngine/production/schedulingDraftSnapshot';
import { generateProductionSchedule, PRODUCTION_GENERATOR_VERSION } from './schedulingEngine/production/schedulingGenerationEngine';
import { applyManualAssignmentEdit, undoManualAssignmentEdit } from './schedulingEngine/production/schedulingManualEdits';
import { findOverlappingPlanSegments } from './schedulingEngine/production/schedulingPlans';
import { emptyPreviousScheduleContext, parsePreviousScheduleRows } from './schedulingEngine/production/schedulingPreviousContext';
import { buildSchedulingReport } from './schedulingEngine/production/schedulingReport';
import { normalizeSchedulingSettings, validateSchedulingSettings } from './schedulingEngine/production/schedulingSettings';
import { validateProductionSchedule } from './schedulingEngine/production/schedulingValidation';
import { classifySchedulingWorkforce } from './schedulingEngine/production/schedulingWorkforce';
import type {
  AuditActor,
  CodeCatalogEntry,
  CoverageRange,
  ManualEdit,
  PreviousScheduleContext,
  ProductionScheduleDraft,
  ScheduleAssignment,
  SchedulingIssue,
  SchedulingSettings,
  WorkforceClassification,
  EmployeeCapacity,
  DailyCoverageRequirement,
  LeaveImpact,
  SurplusAllocation,
  CoverageAdjustment,
  OtherPlan,
  SchedulingException,
} from './schedulingEngine/production/schedulingBusinessTypes';
import { syncSchedulingProfilesFromStaffDirectory } from './schedulingProfileService';

export type ScheduleBuilderData = {
  startDate: string;
  endDate: string;
  settings: SchedulingSettings;
  catalog: CodeCatalogEntry[];
  displayCatalog: CodeCatalogEntry[];
  workforce: WorkforceClassification;
  capacities: EmployeeCapacity[];
  coverageRanges: CoverageRange[];
  requirements: DailyCoverageRequirement[];
  coverageAdjustments: any[];
  bookings: any[];
  leaveImpacts: LeaveImpact[];
  otherPlans: any[];
  exceptions: any[];
  previousSchedule: PreviousScheduleContext;
  activePreviousSchedule: PreviousScheduleContext;
  lockedAssignments: ScheduleAssignment[];
  manualEdits: ManualEdit[];
  issues: SchedulingIssue[];
  latestDraft: Record<string, any> | null;
  inputsChangedAfterDraft: boolean;
  rawUpdatedAtSignature: string;
  surplusAllocation: SurplusAllocation;
};

function friendlyIssue(id: string, severity: SchedulingIssue['severity'], title: string, explanation: string, actionLabel: string, step: number): SchedulingIssue {
  return { issueId: id, severity, title, explanation, actionLabel, step, date: null, shift: null, unit: null, employeeId: null };
}

function calculateData(base: Omit<ScheduleBuilderData, 'capacities' | 'leaveImpacts' | 'requirements' | 'issues' | 'inputsChangedAfterDraft'>): ScheduleBuilderData {
  const { capacities, leaveImpacts } = calculateEmployeeCapacities({ employees: base.workforce.included, settings: base.settings, bookings: base.bookings, otherPlans: base.otherPlans, startDate: base.startDate, endDate: base.endDate });
  const requirements = buildDailyCoverageRequirements({ startDate: base.startDate, endDate: base.endDate, ranges: base.coverageRanges, adjustments: base.coverageAdjustments });
  const issues: SchedulingIssue[] = [];
  validateSchedulingSettings(base.settings).forEach((message, index) => issues.push(friendlyIssue(`settings:${index}`, 'blocker', 'Working hours and rules need attention.', message, 'Review Working Hours & Rules', 3)));
  validateCodeCatalog(base.catalog).forEach((message, index) => issues.push(friendlyIssue(`catalog:${index}`, 'blocker', 'The accepted Code Catalog is not ready.', message, 'Open Scheduling Settings', 3)));
  issues.push(...validateCoverageAdjustments(base.coverageAdjustments));
  if (!base.workforce.included.length) issues.push(friendlyIssue('workforce:none', 'blocker', 'No CC or GC employees were found.', 'Working Area in Employee Directory must resolve to CC or GC before a schedule can be built.', 'Review Employees', 2));
  if (base.workforce.needsReview.length) issues.push(friendlyIssue('workforce:review', 'warning', `${base.workforce.needsReview.length} employees need Working Area review.`, 'They are excluded from automatic scheduling until their Working Area clearly resolves to CC or GC.', 'Review Employees', 2));
  if (!base.coverageRanges.some((item) => item.dayMinimum > 0 || item.nightMinimum > 0)) issues.push(friendlyIssue('coverage:none', 'blocker', 'Coverage needs have not been entered.', 'Add minimum and maximum staff for Day and Night for each Unit before generating.', 'Set Coverage', 4));
  if (base.previousSchedule.source === 'none') issues.push(friendlyIssue('previous:none', 'blocker', 'Previous schedule is not connected.', 'Connect the previous Excel schedule or use a compatible active schedule so first-day rotation and rest are correct.', 'Connect Previous Schedule', 7));
  if (base.previousSchedule.unresolvedEmployeeIds.length) issues.push(friendlyIssue('previous:unresolved', 'warning', `${base.previousSchedule.unresolvedEmployeeIds.length} previous-schedule employees could not be matched.`, 'Review the unmatched IDs before generating. Leading zeros remain preserved during matching.', 'Review Previous Schedule', 7));
  findOverlappingPlanSegments(base.otherPlans).forEach((message, index) => issues.push(friendlyIssue(`plans:${index}`, 'warning', 'Overlapping Other Plan segments were found.', message, 'Review Other Plans', 5)));
  const totalCapacity = capacities.reduce((sum, item) => sum + item.roundedTargetShifts, 0);
  const minimumNeed = requirements.reduce((sum, item) => sum + item.minimum, 0);
  if (totalCapacity < minimumNeed) issues.push(friendlyIssue('capacity:short', 'warning', `Expected capacity is short by ${minimumNeed - totalCapacity} shifts.`, 'The generator will spread unavoidable gaps across the period and explain each shortage.', 'Review Ready to Build', 8));
  const availableSurplus = Math.max(0, totalCapacity - minimumNeed);
  const allocatedSurplus = base.surplusAllocation.plannedLeaveShifts + base.surplusAllocation.otherPlanShifts + base.surplusAllocation.bufferShifts;
  if (allocatedSurplus > availableSurplus) issues.push(friendlyIssue('surplus:over', 'blocker', 'Surplus allocation exceeds available capacity.', `Allocated ${allocatedSurplus} shifts, but only ${availableSurplus} surplus shifts are available.`, 'Review Planned Leave & Other Plans', 5));
  else if (availableSurplus > 0 && !base.surplusAllocation.confirmed) issues.push(friendlyIssue('surplus:confirm', 'warning', `${availableSurplus} surplus shifts need an allocation decision.`, 'Confirm how much is reserved for planned leave, Other Plans, and operational buffer.', 'Review Planned Leave & Other Plans', 5));
  const signature = schedulingInputSignature({ schemaVersion: 2, period: { startDate: base.startDate, endDate: base.endDate }, generatorVersion: PRODUCTION_GENERATOR_VERSION, generationSeed: `schedule-${base.startDate}-${base.endDate}`, workforce: base.workforce, capacities, settings: base.settings, coverageRanges: base.coverageRanges, coverageRequirements: requirements, coverageAdjustments: base.coverageAdjustments, bookings: base.bookings, leaveImpacts, otherPlans: base.otherPlans, exceptions: base.exceptions, codeCatalog: base.catalog, previousSchedule: base.previousSchedule, lockedAssignments: base.lockedAssignments, surplusAllocation: base.surplusAllocation });
  const oldSignature = base.latestDraft?.inputSnapshot?.inputSignature || base.latestDraft?.snapshot?.inputSignature;
  return { ...base, capacities, leaveImpacts, requirements, issues, inputsChangedAfterDraft: Boolean(base.latestDraft && oldSignature && oldSignature !== signature) };
}

export async function loadScheduleBuilderData(startDate: string, endDate: string): Promise<ScheduleBuilderData> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate > endDate) throw new Error('Choose valid schedule start and end dates.');
  const repository = await loadSchedulingRepositoryData(startDate, endDate);
  const displayCatalog = repository.catalog.length ? repository.catalog : buildRecommendedCodeCatalog();
  const workforce = classifySchedulingWorkforce({ directory: repository.directory, profiles: repository.profiles, settings: repository.settings });
  const coverageRanges = repository.coverageRanges.length ? repository.coverageRanges : catalogUnits(displayCatalog).map((item) => ({ coverageId: `${item.workforceGroup}:${item.unit}`, ...item, dayMinimum: 0, dayMaximum: 0, nightMinimum: 0, nightMaximum: 0 }));
  const latestDraft = await loadLatestSchedulingDraftForPeriod(`period_${startDate}_${endDate}`);
  return calculateData({ startDate, endDate, settings: repository.settings, catalog: repository.catalog, displayCatalog, workforce, coverageRanges, coverageAdjustments: repository.coverageAdjustments, bookings: repository.bookings, otherPlans: repository.otherPlans, exceptions: repository.exceptions, previousSchedule: emptyPreviousScheduleContext(), activePreviousSchedule: repository.activePreviousSchedule, lockedAssignments: [], manualEdits: [], latestDraft, rawUpdatedAtSignature: repository.rawUpdatedAtSignature, surplusAllocation: { plannedLeaveShifts: 0, otherPlanShifts: 0, bufferShifts: 0, confirmed: false } });
}

export function updateScheduleBuilderData(data: ScheduleBuilderData, patch: Partial<Pick<ScheduleBuilderData, 'settings' | 'coverageRanges' | 'previousSchedule' | 'lockedAssignments' | 'manualEdits' | 'surplusAllocation' | 'coverageAdjustments' | 'otherPlans' | 'exceptions'>>): ScheduleBuilderData {
  return calculateData({ ...data, ...patch, settings: normalizeSchedulingSettings(patch.settings || data.settings) });
}

export function connectPreviousExcelRows(data: ScheduleBuilderData, rows: Array<Record<string, unknown>>, sourceLabel: string): ScheduleBuilderData {
  return updateScheduleBuilderData(data, { previousSchedule: parsePreviousScheduleRows({ rows, workforceEmployeeIds: data.workforce.included.map((item) => item.employeeId), sourceLabel }) });
}

export function connectActivePreviousSchedule(data: ScheduleBuilderData): ScheduleBuilderData {
  if (data.activePreviousSchedule.source === 'none') throw new Error('No compatible earlier active schedule was found. Upload the previous Excel schedule instead.');
  return updateScheduleBuilderData(data, { previousSchedule: data.activePreviousSchedule });
}

export async function saveScheduleBuilderInputs(data: ScheduleBuilderData, actor: AuditActor): Promise<void> {
  await saveSchedulingBuilderInputs({ startDate: data.startDate, endDate: data.endDate, settings: data.settings, coverageRanges: data.coverageRanges, actor });
}

export async function addScheduleBuilderCoverageAdjustment(data: ScheduleBuilderData, adjustment: CoverageAdjustment, actor: AuditActor): Promise<ScheduleBuilderData> {
  await saveSchedulingCoverageAdjustment(adjustment, actor);
  return updateScheduleBuilderData(data, { coverageAdjustments: [...data.coverageAdjustments.filter((item) => item.adjustmentId !== adjustment.adjustmentId), adjustment] });
}

export async function addScheduleBuilderOtherPlan(data: ScheduleBuilderData, plan: OtherPlan, actor: AuditActor): Promise<ScheduleBuilderData> {
  const saved = await appendSchedulingOtherPlanSegment(plan, actor);
  return updateScheduleBuilderData(data, { otherPlans: [...data.otherPlans.filter((item) => item.planId !== saved.planId), saved] });
}

export async function addScheduleBuilderException(data: ScheduleBuilderData, exception: SchedulingException, actor: AuditActor): Promise<ScheduleBuilderData> {
  await saveSchedulingExceptionRecord(exception, actor);
  return updateScheduleBuilderData(data, { exceptions: [...data.exceptions.filter((item) => item.exceptionId !== exception.exceptionId), exception] });
}

export function generateScheduleBuilderDraft(data: ScheduleBuilderData, seed = `schedule-${data.startDate}-${data.endDate}`): ProductionScheduleDraft {
  const blockers = data.issues.filter((item) => item.severity === 'blocker');
  if (blockers.length) throw new Error(blockers[0].explanation);
  const generated = generateProductionSchedule({ startDate: data.startDate, endDate: data.endDate, seed, settings: data.settings, employees: data.workforce.included, capacities: data.capacities, requirements: data.requirements, catalog: data.catalog, leaveImpacts: data.leaveImpacts, otherPlans: data.otherPlans, exceptions: data.exceptions, previousSchedule: data.previousSchedule, lockedAssignments: data.lockedAssignments });
  const validationIssues = validateProductionSchedule({ assignments: generated.assignments, employees: data.workforce.included, requirements: data.requirements, leaveImpacts: data.leaveImpacts, otherPlans: data.otherPlans, exceptions: data.exceptions, settings: data.settings, catalog: data.catalog, previousSchedule: data.previousSchedule, startDate: data.startDate, endDate: data.endDate });
  generated.warnings.forEach((message, index) => validationIssues.push(friendlyIssue(`generator:${index}`, 'warning', 'An employee could not receive all expected shifts.', message, 'Review by Employee', 10)));
  const generatedAt = new Date().toISOString();
  const snapshotWithoutSignature: any = { schemaVersion: 2, period: { startDate: data.startDate, endDate: data.endDate }, generatorVersion: PRODUCTION_GENERATOR_VERSION, generationSeed: seed, workforce: data.workforce, capacities: data.capacities, settings: data.settings, coverageRanges: data.coverageRanges, coverageRequirements: data.requirements, coverageAdjustments: data.coverageAdjustments, bookings: data.bookings, leaveImpacts: data.leaveImpacts, otherPlans: data.otherPlans, exceptions: data.exceptions, codeCatalog: data.catalog, previousSchedule: data.previousSchedule, lockedAssignments: data.lockedAssignments, manualEdits: data.manualEdits, surplusAllocation: data.surplusAllocation, sourceRevision: data.rawUpdatedAtSignature };
  const { sourceRevision: _sourceRevision, manualEdits: _manualEdits, ...signatureFields } = snapshotWithoutSignature;
  const snapshot = { ...snapshotWithoutSignature, generatedAt, inputSignature: schedulingInputSignature(signatureFields) };
  const report = buildSchedulingReport({ workforce: data.workforce, capacities: data.capacities, assignments: generated.assignments, requirements: data.requirements, settings: data.settings, issues: validationIssues, manualEdits: data.manualEdits, startDate: data.startDate, endDate: data.endDate, surplusAllocation: data.surplusAllocation });
  return { schemaVersion: 2, generatorVersion: PRODUCTION_GENERATOR_VERSION, generationSeed: seed, assignments: generated.assignments, report, snapshot, manualEdits: data.manualEdits, createdAt: generatedAt };
}

export function applyScheduleBuilderManualEdit(input: { data: ScheduleBuilderData; draft: ProductionScheduleDraft; assignmentId: string; patch: Parameters<typeof applyManualAssignmentEdit>[0]['patch']; reason: string; actor: AuditActor }): ProductionScheduleDraft {
  const changed = applyManualAssignmentEdit({ assignments: input.draft.assignments, assignmentId: input.assignmentId, patch: input.patch, reason: input.reason, actor: input.actor });
  const manualEdits = [...input.draft.manualEdits, changed.edit];
  const issues = validateProductionSchedule({ assignments: changed.assignments, employees: input.data.workforce.included, requirements: input.data.requirements, leaveImpacts: input.data.leaveImpacts, otherPlans: input.data.otherPlans, exceptions: input.data.exceptions, settings: input.data.settings, catalog: input.data.catalog, previousSchedule: input.data.previousSchedule, startDate: input.data.startDate, endDate: input.data.endDate });
  return { ...input.draft, assignments: changed.assignments, manualEdits, snapshot: { ...input.draft.snapshot, manualEdits }, report: buildSchedulingReport({ workforce: input.data.workforce, capacities: input.data.capacities, assignments: changed.assignments, requirements: input.data.requirements, settings: input.data.settings, issues, manualEdits, startDate: input.data.startDate, endDate: input.data.endDate, surplusAllocation: input.data.surplusAllocation }) };
}

export function undoScheduleBuilderManualEdit(data: ScheduleBuilderData, draft: ProductionScheduleDraft): ProductionScheduleDraft {
  const edit = draft.manualEdits[draft.manualEdits.length - 1]; if (!edit) return draft;
  const assignments = undoManualAssignmentEdit(draft.assignments, edit); const manualEdits = draft.manualEdits.slice(0, -1);
  const issues = validateProductionSchedule({ assignments, employees: data.workforce.included, requirements: data.requirements, leaveImpacts: data.leaveImpacts, otherPlans: data.otherPlans, exceptions: data.exceptions, settings: data.settings, catalog: data.catalog, previousSchedule: data.previousSchedule, startDate: data.startDate, endDate: data.endDate });
  return { ...draft, assignments, manualEdits, snapshot: { ...draft.snapshot, manualEdits }, report: buildSchedulingReport({ workforce: data.workforce, capacities: data.capacities, assignments, requirements: data.requirements, settings: data.settings, issues, manualEdits, startDate: data.startDate, endDate: data.endDate, surplusAllocation: data.surplusAllocation }) };
}

export async function syncScheduleBuilderStaff(actor: AuditActor): Promise<number> {
  return (await syncSchedulingProfilesFromStaffDirectory(actor)).written;
}

export async function saveScheduleBuilderDraft(input: { data: ScheduleBuilderData; draft: ProductionScheduleDraft; actor: AuditActor }): Promise<string> {
  const draftId = `builder_${input.data.startDate}_${input.data.endDate}_${Date.now()}`;
  const blockers = input.draft.report.issues.filter((item) => item.severity === 'blocker');
  const record: SchedulingDraftRecord = {
    draftId, periodId: `period_${input.data.startDate}_${input.data.endDate}`, demandPlanId: `period_${input.data.startDate}_${input.data.endDate}`,
    status: 'generated', publishStatus: 'notPublished', assignments: input.draft.assignments.map((item) => ({ ...item, area: item.unit, displayName: item.employeeName, homeGroup: `${item.workforceGroup}_SHIFTS`, sourceRequirementId: `${item.date}:${item.shift}:${item.workforceGroup}:${item.unit}`, status: 'proposed', warnings: [] })),
    missingCoverage: input.draft.report.coverage.filter((item) => item.minimumShortage > 0).map((item) => ({ requirementId: item.requirementId, date: item.date, code: `${item.shift}:${item.unit}`, requiredCount: item.minimum, assignedCount: item.assigned, missingCount: item.minimumShortage })),
    warnings: input.draft.report.issues.filter((item) => item.severity === 'warning').map((item) => item.title), conflicts: blockers.map((item) => item.title), acknowledgements: ['missingCoverage'],
    workloadSummary: Object.fromEntries(input.draft.report.employeeSummaries.map((item) => [item.employeeId, item.scheduledHours])), coverageSummary: { totalRequirements: input.draft.report.minimumRequiredShifts, totalAssignments: input.draft.assignments.length, missingCoverageItems: input.draft.report.coverage.filter((item) => item.minimumShortage > 0).length },
    generatedAt: input.draft.createdAt, generatedBy: input.actor.employeeId || input.actor.email, engineVersion: input.draft.generatorVersion,
    schemaVersion: 2, inputSnapshot: input.draft.snapshot, productionReport: input.draft.report, generationSeed: input.draft.generationSeed, manualEdits: input.draft.manualEdits,
  } as SchedulingDraftRecord;
  return saveSchedulingDraft(record, input.actor as SchedulingOwnerActor, { allowConflictsForReview: true });
}

export async function publishScheduleBuilderDraft(draftId: string, actor: AuditActor, typedConfirmation: string): Promise<string> {
  if (actor.role !== 'owner') throw new Error('Waiting for Owner approval. Only an Owner can approve and publish this schedule.');
  return publishSchedulingDraft(draftId, actor as SchedulingOwnerActor, typedConfirmation);
}

export async function rollbackScheduleBuilderPeriod(periodId: string, actor: AuditActor, typedConfirmation: string): Promise<void> {
  if (actor.role !== 'owner') throw new Error('Only an Owner can rollback a published schedule.');
  await rollbackActiveSchedule(periodId, actor as SchedulingOwnerActor, typedConfirmation);
}

export function describeLatestDraft(data: ScheduleBuilderData): string | null {
  if (!data.latestDraft) return null;
  if (isLegacySchedulingDraft(data.latestDraft)) return 'This draft was created with an older scheduling version. Some calculation details are unavailable.';
  return data.inputsChangedAfterDraft ? 'Inputs changed after this draft was generated.' : 'The latest saved draft matches the currently loaded inputs.';
}

export function restoreLatestScheduleBuilderDraft(data: ScheduleBuilderData): { draftId: string; draft: ProductionScheduleDraft } {
  const record = data.latestDraft;
  if (!record) throw new Error('No saved draft was found for this schedule period.');
  if (isLegacySchedulingDraft(record)) throw new Error('This draft was created with an older scheduling version. Some calculation details are unavailable, so it cannot be approved through the new Builder.');
  const snapshot = record.inputSnapshot || record.snapshot;
  const report = record.productionReport || record.report;
  if (!snapshot || !report || !Array.isArray(record.assignments)) throw new Error('The saved draft is incomplete and cannot be restored safely.');
  return {
    draftId: String(record.draftId || record.id),
    draft: {
      schemaVersion: 2,
      generatorVersion: String(record.engineVersion || snapshot.generatorVersion || PRODUCTION_GENERATOR_VERSION),
      generationSeed: String(record.generationSeed || snapshot.generationSeed),
      assignments: record.assignments as ScheduleAssignment[],
      report,
      snapshot,
      manualEdits: Array.isArray(record.manualEdits) ? record.manualEdits : [],
      createdAt: String(record.generatedAt || snapshot.generatedAt),
    },
  };
}
