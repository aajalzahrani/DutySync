import {
  loadLatestSchedulingDraftForPeriod,
  loadSchedulingRepositoryData,
  saveSchedulingOtherPlan,
  saveSchedulingCoverageAdjustment,
  saveSchedulingBuilderInputs,
  saveSchedulingExceptionRecord,
} from './schedulingRepository';
import {
  approveSchedulingDraft,
  loadSchedulingDraft,
  publishSchedulingDraft,
  requestSchedulingDraftChanges,
  rollbackActiveSchedule,
  saveSchedulingDraft,
  submitSchedulingDraftForOwnerReview,
  type SchedulingChangeRequestCategory,
  type SchedulingDraftRecord,
  type SchedulingOwnerActor,
} from './schedulingOwnerWorkflowRuntime';
import { buildRecommendedCodeCatalog, catalogUnits, validateCodeCatalog } from './schedulingEngine/production/schedulingCodeCatalog';
import { calculateEmployeeCapacities } from './schedulingEngine/production/schedulingCapacity';
import { buildDailyCoverageRequirements, validateCoverageAdjustments } from './schedulingEngine/production/schedulingCoverage';
import { schedulingInputSignature, isLegacySchedulingDraft } from './schedulingEngine/production/schedulingDraftSnapshot';
import { generateProductionSchedule, PRODUCTION_GENERATOR_VERSION } from './schedulingEngine/production/schedulingGenerationEngine';
import { assertGeneratedScheduleIsSafe, ScheduleGenerationSafetyError } from './schedulingEngine/production/schedulingGenerationSafety';
import { addManualAssignment, applyManualAssignmentEdit, undoManualAssignmentEdit } from './schedulingEngine/production/schedulingManualEdits';
import { findOverlappingPlanSegments } from './schedulingEngine/production/schedulingPlans';
import { ledgerBlocksAssignment } from './schedulingEngine/production/schedulingAvailabilityLedger';
import { evaluateAssignmentExceptions } from './schedulingEngine/production/schedulingExceptions';
import { emptyPreviousScheduleContext, mergePreviousScheduleContexts, parsePreviousScheduleRows, parsePreviousScheduleWorkbook, type PreviousScheduleWorkbookSheet } from './schedulingEngine/production/schedulingPreviousContext';
import { classifyPreviousContextIssues, type PreviousContextIssue } from './schedulingEngine/production/schedulingPreviousContextIssues';
import { buildSchedulingReport } from './schedulingEngine/production/schedulingReport';
import { normalizeSchedulingSettings, validateSchedulingSettings } from './schedulingEngine/production/schedulingSettings';
import { isNonOverridableSchedulingIssue, validateProductionSchedule } from './schedulingEngine/production/schedulingValidation';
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
  EmployeeAvailabilityLedger,
} from './schedulingEngine/production/schedulingBusinessTypes';
import { syncSchedulingProfilesFromStaffDirectory } from './schedulingProfileService';

export { ScheduleGenerationSafetyError };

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
  availabilityLedgers: Record<string, EmployeeAvailabilityLedger>;
  otherPlans: any[];
  exceptions: any[];
  previousSchedule: PreviousScheduleContext;
  previousContextIssues: PreviousContextIssue[];
  activePreviousSchedule: PreviousScheduleContext;
  syncedPreviousSchedule: PreviousScheduleContext;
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

function calculateData(base: Omit<ScheduleBuilderData, 'capacities' | 'leaveImpacts' | 'availabilityLedgers' | 'previousContextIssues' | 'requirements' | 'issues' | 'inputsChangedAfterDraft'>): ScheduleBuilderData {
  const { capacities, leaveImpacts, availabilityLedgers } = calculateEmployeeCapacities({ employees: base.workforce.included, settings: base.settings, bookings: base.bookings, otherPlans: base.otherPlans, startDate: base.startDate, endDate: base.endDate });
  const requirements = buildDailyCoverageRequirements({ startDate: base.startDate, endDate: base.endDate, ranges: base.coverageRanges, adjustments: base.coverageAdjustments });
  const issues: SchedulingIssue[] = [];
  const previousContextIssues = classifyPreviousContextIssues(base.previousSchedule, base.workforce.included.map((employee) => employee.employeeId));
  validateSchedulingSettings(base.settings).forEach((message, index) => issues.push(friendlyIssue(`settings:${index}`, 'blocker', 'Working hours and rules need attention.', message, 'Review Working Hours & Rules', 3)));
  validateCodeCatalog(base.catalog).forEach((message, index) => issues.push(friendlyIssue(`catalog:${index}`, 'blocker', 'The accepted Code Catalog is not ready.', message, 'Open Scheduling Settings', 3)));
  issues.push(...validateCoverageAdjustments(base.coverageAdjustments));
  if (!base.workforce.included.length) issues.push(friendlyIssue('workforce:none', 'blocker', 'No CC or GC employees were found.', 'Working Area in Employee Directory must resolve to CC or GC before a schedule can be built.', 'Review Employees', 2));
  if (base.workforce.needsReview.length) issues.push(friendlyIssue('workforce:review', 'warning', `${base.workforce.needsReview.length} employee profile(s) have a recommended review.`, 'Employees with a valid Home Area remain available at Home. Unresolved Cross Coverage is excluded only from borrowing; records without a valid Home Area remain excluded.', 'Review Employees', 2));
  if (!base.coverageRanges.some((item) => item.dayMinimum > 0 || item.nightMinimum > 0)) issues.push(friendlyIssue('coverage:none', 'blocker', 'Coverage needs have not been entered.', 'Add minimum and maximum staff for Day and Night for each Unit before generating.', 'Set Coverage', 4));
  previousContextIssues.forEach((item) => issues.push(friendlyIssue(item.issueId, item.severity, item.message, `${item.suggestedAction} ${item.blocksGeneration ? 'This must be resolved before generation.' : 'This does not block generation.'}`, item.requiresUserResolution ? 'Review Previous Schedule' : 'View Information', 7)));
  const graduationConflicts = base.workforce.included.filter((employee) => base.previousSchedule.employees[employee.employeeId]?.graduationDate && employee.schedulingCategory !== 'Trainee / Student');
  if (graduationConflicts.length) issues.push(friendlyIssue('previous:graduation', 'warning', `${graduationConflicts.length} employee(s) have a Graduation history conflict.`, 'Review the employee category and employment dates. Historical Graduation does not silently change Directory data or block an otherwise valid current employee.', 'Review Employees', 2));
  findOverlappingPlanSegments(base.otherPlans).forEach((message, index) => issues.push(friendlyIssue(`plans:${index}`, 'warning', 'Overlapping Other Plan segments were found.', message, 'Review Other Plans', 5)));
  const totalCapacity = capacities.reduce((sum, item) => sum + item.roundedTargetShifts, 0);
  const minimumNeed = requirements.reduce((sum, item) => sum + item.minimum, 0);
  if (totalCapacity < minimumNeed) issues.push(friendlyIssue('capacity:short', 'warning', `Expected capacity is short by ${minimumNeed - totalCapacity} shifts.`, 'The generator will spread unavoidable gaps across the period and explain each shortage.', 'Review Ready to Build', 8));
  const availableSurplus = Math.max(0, totalCapacity - minimumNeed);
  const allocatedSurplus = base.surplusAllocation.plannedLeaveShifts + base.surplusAllocation.otherPlanShifts + base.surplusAllocation.bufferShifts;
  if (allocatedSurplus > availableSurplus) issues.push(friendlyIssue('surplus:over', 'blocker', 'Surplus allocation exceeds available capacity.', `Allocated ${allocatedSurplus} shifts, but only ${availableSurplus} surplus shifts are available.`, 'Review Planned Leave & Other Plans', 5));
  else if (availableSurplus > 0 && !base.surplusAllocation.confirmed) issues.push(friendlyIssue('surplus:confirm', 'warning', `${availableSurplus} surplus shifts need an allocation decision.`, 'Confirm how much is reserved for planned leave, Other Plans, and operational buffer.', 'Review Planned Leave & Other Plans', 5));
  const signature = schedulingInputSignature({ schemaVersion: 2, period: { startDate: base.startDate, endDate: base.endDate }, generatorVersion: PRODUCTION_GENERATOR_VERSION, generationSeed: `schedule-${base.startDate}-${base.endDate}`, workforce: base.workforce, capacities, settings: base.settings, coverageRanges: base.coverageRanges, coverageRequirements: requirements, coverageAdjustments: base.coverageAdjustments, bookings: base.bookings, leaveImpacts, availabilityLedgers, otherPlans: base.otherPlans, exceptions: base.exceptions, codeCatalog: base.catalog, previousSchedule: base.previousSchedule, lockedAssignments: base.lockedAssignments, surplusAllocation: base.surplusAllocation });
  const oldSignature = base.latestDraft?.inputSnapshot?.inputSignature || base.latestDraft?.snapshot?.inputSignature;
  return { ...base, capacities, leaveImpacts, availabilityLedgers, previousContextIssues, requirements, issues, inputsChangedAfterDraft: Boolean(base.latestDraft && oldSignature && oldSignature !== signature) };
}

export async function loadScheduleBuilderData(startDate: string, endDate: string): Promise<ScheduleBuilderData> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate > endDate) throw new Error('Choose valid schedule start and end dates.');
  const repository = await loadSchedulingRepositoryData(startDate, endDate);
  const displayCatalog = repository.catalog.length ? repository.catalog : buildRecommendedCodeCatalog();
  const workforce = classifySchedulingWorkforce({ directory: repository.directory, profiles: repository.profiles, settings: repository.settings, startDate, endDate, otherPlans: repository.otherPlans, exceptions: repository.exceptions });
  const coverageRanges = repository.coverageRanges.length ? repository.coverageRanges : catalogUnits(displayCatalog).map((item) => ({ coverageId: `${item.workforceGroup}:${item.unit}`, ...item, dayMinimum: 0, dayMaximum: 0, nightMinimum: 0, nightMaximum: 0 }));
  const latestDraft = await loadLatestSchedulingDraftForPeriod(`period_${startDate}_${endDate}`);
  const recommendedPreviousSchedule = repository.activePreviousSchedule.source !== 'none'
    ? repository.activePreviousSchedule
    : repository.syncedPreviousSchedule;
  return calculateData({ startDate, endDate, settings: repository.settings, catalog: repository.catalog, displayCatalog, workforce, coverageRanges, coverageAdjustments: repository.coverageAdjustments, bookings: repository.bookings, otherPlans: repository.otherPlans, exceptions: repository.exceptions, previousSchedule: recommendedPreviousSchedule, activePreviousSchedule: repository.activePreviousSchedule, syncedPreviousSchedule: repository.syncedPreviousSchedule, lockedAssignments: [], manualEdits: [], latestDraft, rawUpdatedAtSignature: repository.rawUpdatedAtSignature, surplusAllocation: { plannedLeaveShifts: 0, otherPlanShifts: 0, bufferShifts: 0, confirmed: false } });
}

export function updateScheduleBuilderData(data: ScheduleBuilderData, patch: Partial<Pick<ScheduleBuilderData, 'settings' | 'coverageRanges' | 'previousSchedule' | 'lockedAssignments' | 'manualEdits' | 'surplusAllocation' | 'coverageAdjustments' | 'otherPlans' | 'exceptions'>>): ScheduleBuilderData {
  return calculateData({ ...data, ...patch, settings: normalizeSchedulingSettings(patch.settings || data.settings) });
}

function scheduleBuilderDirectoryEmployeeIds(data: ScheduleBuilderData): string[] {
  return [...new Set([
    ...data.workforce.included.map((item) => item.employeeId),
    ...data.workforce.needsReview.map((item) => item.employeeId),
    ...data.workforce.excluded.map((item) => item.employeeId),
  ].filter(Boolean))];
}

export function connectPreviousExcelRows(data: ScheduleBuilderData, rows: Array<Record<string, unknown>>, sourceLabel: string): ScheduleBuilderData {
  return updateScheduleBuilderData(data, { previousSchedule: parsePreviousScheduleRows({ rows, workforceEmployeeIds: scheduleBuilderDirectoryEmployeeIds(data), sourceLabel }) });
}

export function connectPreviousExcelWorkbooks(data: ScheduleBuilderData, workbooks: Array<{ sourceLabel: string; sheets: PreviousScheduleWorkbookSheet[] }>): ScheduleBuilderData {
  const contexts = workbooks.map((workbook) => parsePreviousScheduleWorkbook({ sheets: workbook.sheets, workforceEmployeeIds: scheduleBuilderDirectoryEmployeeIds(data), sourceLabel: workbook.sourceLabel }));
  return updateScheduleBuilderData(data, { previousSchedule: mergePreviousScheduleContexts(contexts, workbooks.map((item) => item.sourceLabel).join(' + ')) });
}

export function connectActivePreviousSchedule(data: ScheduleBuilderData): ScheduleBuilderData {
  if (data.activePreviousSchedule.source === 'none') throw new Error('No compatible previous published Scheduling Engine schedule was found.');
  return updateScheduleBuilderData(data, { previousSchedule: data.activePreviousSchedule });
}

export function connectSyncedPreviousSchedule(data: ScheduleBuilderData): ScheduleBuilderData {
  if (data.syncedPreviousSchedule.source === 'none') throw new Error('No completed CC or GC OneDrive synchronization with usable dates before this schedule was found.');
  return updateScheduleBuilderData(data, { previousSchedule: data.syncedPreviousSchedule });
}

export function connectBestPreviousSchedule(data: ScheduleBuilderData): ScheduleBuilderData {
  if (data.activePreviousSchedule.source !== 'none') return connectActivePreviousSchedule(data);
  return connectSyncedPreviousSchedule(data);
}

export function confirmPreviousScheduleEmployee(data: ScheduleBuilderData, employeeId: string, shift: 'Day' | 'Night' | 'No usable previous context'): ScheduleBuilderData {
  const current = data.previousSchedule.employees[employeeId];
  if (!current) throw new Error('The previous-schedule employee could not be found.');
  const noContext = shift === 'No usable previous context';
  return updateScheduleBuilderData(data, { previousSchedule: { ...data.previousSchedule, employees: { ...data.previousSchedule.employees, [employeeId]: { ...current, lastShift: noContext ? null : shift, expectedNextShift: noContext ? null : shift, unresolvedTrailingActivities: [], requiresManualReview: false, historyConfidence: noContext ? 'no_usable_context' : 'user_confirmed', userConfirmedShift: !noContext, userConfirmedNoContext: noContext } } } });
}

export async function saveScheduleBuilderInputs(data: ScheduleBuilderData, actor: AuditActor): Promise<void> {
  await saveSchedulingBuilderInputs({ startDate: data.startDate, endDate: data.endDate, settings: data.settings, coverageRanges: data.coverageRanges, actor });
}

export async function addScheduleBuilderCoverageAdjustment(data: ScheduleBuilderData, adjustment: CoverageAdjustment, actor: AuditActor): Promise<ScheduleBuilderData> {
  await saveSchedulingCoverageAdjustment(adjustment, actor);
  return updateScheduleBuilderData(data, { coverageAdjustments: [...data.coverageAdjustments.filter((item) => item.adjustmentId !== adjustment.adjustmentId), adjustment] });
}

export async function replaceScheduleBuilderOtherPlan(data: ScheduleBuilderData, plan: OtherPlan, actor: AuditActor): Promise<ScheduleBuilderData> {
  const saved = await saveSchedulingOtherPlan(plan, actor, data.startDate, data.endDate);
  return updateScheduleBuilderData(data, { otherPlans: [...data.otherPlans.filter((item) => item.planId !== saved.planId), saved] });
}

export async function addScheduleBuilderException(data: ScheduleBuilderData, exception: SchedulingException, actor: AuditActor): Promise<ScheduleBuilderData> {
  await saveSchedulingExceptionRecord(exception, actor);
  return updateScheduleBuilderData(data, { exceptions: [...data.exceptions.filter((item) => item.exceptionId !== exception.exceptionId), exception] });
}

export function generateScheduleBuilderDraft(data: ScheduleBuilderData, seed = `schedule-${data.startDate}-${data.endDate}`): ProductionScheduleDraft {
  const blockers = data.issues.filter((item) => item.severity === 'blocker');
  if (blockers.length) throw new Error(blockers[0].explanation);
  const generated = generateProductionSchedule({ startDate: data.startDate, endDate: data.endDate, seed, settings: data.settings, employees: data.workforce.included, capacities: data.capacities, requirements: data.requirements, catalog: data.catalog, leaveImpacts: data.leaveImpacts, availabilityLedgers: data.availabilityLedgers, otherPlans: data.otherPlans, exceptions: data.exceptions, previousSchedule: data.previousSchedule, lockedAssignments: data.lockedAssignments });
  const validationIssues = validateProductionSchedule({ assignments: generated.assignments, employees: data.workforce.included, requirements: data.requirements, leaveImpacts: data.leaveImpacts, otherPlans: data.otherPlans, exceptions: data.exceptions, settings: data.settings, catalog: data.catalog, previousSchedule: data.previousSchedule, startDate: data.startDate, endDate: data.endDate, availabilityLedgers: data.availabilityLedgers });
  generated.warnings.forEach((message, index) => validationIssues.push(friendlyIssue(`generator:${index}`, 'warning', 'An employee could not receive all expected shifts.', message, 'Review by Employee', 10)));
  assertGeneratedScheduleIsSafe(validationIssues);
  const generatedAt = new Date().toISOString();
  const snapshotWithoutSignature: any = { schemaVersion: 2, period: { startDate: data.startDate, endDate: data.endDate }, generatorVersion: PRODUCTION_GENERATOR_VERSION, generationSeed: seed, workforce: data.workforce, capacities: data.capacities, settings: data.settings, coverageRanges: data.coverageRanges, coverageRequirements: data.requirements, coverageAdjustments: data.coverageAdjustments, bookings: data.bookings, leaveImpacts: data.leaveImpacts, availabilityLedgers: data.availabilityLedgers, otherPlans: data.otherPlans, exceptions: data.exceptions, codeCatalog: data.catalog, previousSchedule: data.previousSchedule, preCrossCoverageAssignments: generated.preCrossCoverageAssignments, lockedAssignments: data.lockedAssignments, manualEdits: data.manualEdits, surplusAllocation: data.surplusAllocation, sourceRevision: data.rawUpdatedAtSignature };
  const { sourceRevision: _sourceRevision, manualEdits: _manualEdits, ...signatureFields } = snapshotWithoutSignature;
  const snapshot = { ...snapshotWithoutSignature, generatedAt, inputSignature: schedulingInputSignature(signatureFields) };
  const report = buildSchedulingReport({ workforce: data.workforce, capacities: data.capacities, assignments: generated.assignments, preCrossCoverageAssignments: generated.preCrossCoverageAssignments, requirements: data.requirements, settings: data.settings, issues: validationIssues, manualEdits: data.manualEdits, startDate: data.startDate, endDate: data.endDate, availabilityLedgers: data.availabilityLedgers, surplusAllocation: data.surplusAllocation, rejectedCrossCoverageReasons: generated.crossCoverage.rejectedCandidateReasons });
  return { schemaVersion: 2, generatorVersion: PRODUCTION_GENERATOR_VERSION, generationSeed: seed, assignments: generated.assignments, report, snapshot, manualEdits: data.manualEdits, createdAt: generatedAt };
}

export function applyScheduleBuilderManualEdit(input: { data: ScheduleBuilderData; draft: ProductionScheduleDraft; assignmentId: string; patch: Parameters<typeof applyManualAssignmentEdit>[0]['patch']; reason: string; actor: AuditActor }): ProductionScheduleDraft {
  const current = input.draft.assignments.find((item) => item.assignmentId === input.assignmentId);
  if (!current) throw new Error('The assignment could not be found.');
  const employee = input.data.workforce.included.find((item) => item.employeeId === (input.patch.employeeId || current.employeeId));
  if (!employee) throw new Error('Choose a valid scheduling employee.');
  const assignedArea = input.patch.assignedArea || input.patch.workforceGroup || current.assignedArea || current.workforceGroup;
  const crossCoverage = employee.homeArea !== assignedArea;
  const patch = { ...input.patch, employeeName: input.patch.employeeName || employee.employeeName, homeArea: employee.homeArea, assignedArea, workforceGroup: assignedArea, isCrossCoverage: crossCoverage, crossCoverageDirection: crossCoverage ? `${employee.homeArea} to ${assignedArea}` as ScheduleAssignment['crossCoverageDirection'] : null, crossCoverageReason: crossCoverage ? input.reason.trim() || 'Manual Cross Coverage' : null };
  const previewAssignments = input.draft.assignments.map((item) => item.assignmentId === input.assignmentId ? { ...item, ...patch } : item);
  const previewIssues = validateProductionSchedule({ assignments: previewAssignments, employees: input.data.workforce.included, requirements: input.data.requirements, leaveImpacts: input.data.leaveImpacts, otherPlans: input.data.otherPlans, exceptions: input.data.exceptions, settings: input.data.settings, catalog: input.data.catalog, previousSchedule: input.data.previousSchedule, startDate: input.data.startDate, endDate: input.data.endDate, availabilityLedgers: input.data.availabilityLedgers });
  const newBlockers = previewIssues.filter((item) => item.severity === 'blocker' && !input.draft.report.issues.some((existing) => existing.issueId === item.issueId));
  const hardBlocker = newBlockers.find(isNonOverridableSchedulingIssue);
  if (hardBlocker) throw new Error(hardBlocker.title);
  if (newBlockers.length && !input.reason.trim()) throw new Error('This change breaks a scheduling rule. Choose an override reason before applying it.');
  const changed = applyManualAssignmentEdit({ assignments: input.draft.assignments, assignmentId: input.assignmentId, patch, reason: input.reason.trim() || 'Schedule adjustment', actor: input.actor });
  const manualEdits = [...input.draft.manualEdits, changed.edit];
  const issues = validateProductionSchedule({ assignments: changed.assignments, employees: input.data.workforce.included, requirements: input.data.requirements, leaveImpacts: input.data.leaveImpacts, otherPlans: input.data.otherPlans, exceptions: input.data.exceptions, settings: input.data.settings, catalog: input.data.catalog, previousSchedule: input.data.previousSchedule, startDate: input.data.startDate, endDate: input.data.endDate, availabilityLedgers: input.data.availabilityLedgers });
  return { ...input.draft, assignments: changed.assignments, manualEdits, snapshot: { ...input.draft.snapshot, manualEdits }, report: buildSchedulingReport({ workforce: input.data.workforce, capacities: input.data.capacities, assignments: changed.assignments, preCrossCoverageAssignments: input.draft.snapshot.preCrossCoverageAssignments, requirements: input.data.requirements, settings: input.data.settings, issues, manualEdits, startDate: input.data.startDate, endDate: input.data.endDate, availabilityLedgers: input.data.availabilityLedgers, surplusAllocation: input.data.surplusAllocation, rejectedCrossCoverageReasons: input.draft.report.crossCoverage?.rejectedCandidateReasons }) };
}

export type ScheduleBuilderCandidate = {
  employeeId: string;
  employeeName: string;
  status: 'Recommended' | 'Review' | 'Not available' | 'Restricted' | 'Override required';
  explanation: string;
  eligible: boolean;
};

export function getScheduleBuilderCandidates(data: ScheduleBuilderData, draft: ProductionScheduleDraft, requirementId: string): ScheduleBuilderCandidate[] {
  const requirement = data.requirements.find((item) => item.requirementId === requirementId);
  if (!requirement) return [];
  return data.workforce.included.map((employee) => {
    const capacity = data.capacities.find((item) => item.employeeId === employee.employeeId);
    const current = draft.assignments.filter((item) => item.employeeId === employee.employeeId);
    if (current.some((item) => item.date === requirement.date)) return { employeeId: employee.employeeId, employeeName: employee.employeeName, status: 'Not available' as const, explanation: 'Already assigned on this date.', eligible: false };
    if (!data.availabilityLedgers[employee.employeeId] && data.leaveImpacts.find((item) => item.employeeId === employee.employeeId)?.dates.includes(requirement.date)) return { employeeId: employee.employeeId, employeeName: employee.employeeName, status: 'Not available' as const, explanation: 'Planned leave.', eligible: false };
    if (requirement.date < employee.activeStart || requirement.date > employee.activeEnd) return { employeeId: employee.employeeId, employeeName: employee.employeeName, status: 'Not available' as const, explanation: 'Outside active employment dates.', eligible: false };
    const catalog = data.catalog.find((item) => item.workforceGroup === requirement.workforceGroup && item.unit === requirement.unit && item.active && item.roleType === 'normal_coverage');
    if (!catalog) return { employeeId: employee.employeeId, employeeName: employee.employeeName, status: 'Restricted' as const, explanation: 'No active normal coverage code is available for this Unit.', eligible: false };
    const code = requirement.shift === 'Day' ? catalog.dayCode : catalog.nightCode;
    const exception = evaluateAssignmentExceptions({ exceptions: data.exceptions, employeeId: employee.employeeId, employeeGender: employee.gender, employeeQualifications: employee.qualifications, employeePatientAgeGroups: employee.patientAgeGroups, workforceGroup: requirement.workforceGroup, date: requirement.date, shift: requirement.shift, code, unit: requirement.unit });
    if (exception.blocked) return { employeeId: employee.employeeId, employeeName: employee.employeeName, status: 'Not available' as const, explanation: exception.reason || 'An explicit scheduling restriction blocks this assignment.', eligible: false };
    const scopedLedgerReason = ledgerBlocksAssignment({ ledger: data.availabilityLedgers[employee.employeeId], date: requirement.date, shift: requirement.shift, code, unit: requirement.unit });
    if (scopedLedgerReason) return { employeeId: employee.employeeId, employeeName: employee.employeeName, status: 'Not available' as const, explanation: scopedLedgerReason, eligible: false };
    const crossCoverage = employee.homeArea !== requirement.workforceGroup;
    if (crossCoverage && (employee.crossCoverageEligible !== 'Yes' || !employee.allowedCoverageAreas.includes(requirement.workforceGroup))) return { employeeId: employee.employeeId, employeeName: employee.employeeName, status: 'Restricted' as const, explanation: 'Cross Coverage is not approved for this employee and receiving area.', eligible: false };
    const assignment: ScheduleAssignment = { assignmentId: 'candidate', date: requirement.date, shift: requirement.shift, workforceGroup: requirement.workforceGroup, homeArea: employee.homeArea, assignedArea: requirement.workforceGroup, isCrossCoverage: crossCoverage, crossCoverageDirection: crossCoverage ? `${employee.homeArea} to ${requirement.workforceGroup}` as ScheduleAssignment['crossCoverageDirection'] : null, crossCoverageReason: crossCoverage ? 'Manual Cross Coverage' : null, unit: requirement.unit, code, employeeId: employee.employeeId, employeeName: employee.employeeName, source: 'manual', locked: false, overrideReason: null, updatedBy: null, updatedAt: null };
    const issues = validateProductionSchedule({ assignments: [...draft.assignments, assignment], employees: data.workforce.included, requirements: data.requirements, leaveImpacts: data.leaveImpacts, otherPlans: data.otherPlans, exceptions: data.exceptions, settings: data.settings, catalog: data.catalog, previousSchedule: data.previousSchedule, startDate: data.startDate, endDate: data.endDate, availabilityLedgers: data.availabilityLedgers });
    const blockers = issues.filter((item) => item.severity === 'blocker' && item.employeeId === employee.employeeId && !draft.report.issues.some((existing) => existing.issueId === item.issueId));
    if (blockers.length || (crossCoverage && data.settings.crossCoverageMode === 'Disabled')) return { employeeId: employee.employeeId, employeeName: employee.employeeName, status: 'Override required' as const, explanation: blockers[0]?.title || 'Cross Coverage is disabled for automatic generation.', eligible: true };
    const underTarget = current.length < (capacity?.roundedTargetShifts || 0);
    return { employeeId: employee.employeeId, employeeName: employee.employeeName, status: underTarget ? 'Recommended' as const : 'Review' as const, explanation: underTarget ? `Under target and available for ${requirement.unit} ${requirement.shift}.` : 'Available, but already at the rounded target.', eligible: true };
  }).sort((a, b) => ({ Recommended: 0, Review: 1, 'Override required': 2, Restricted: 3, 'Not available': 4 }[a.status] - { Recommended: 0, Review: 1, 'Override required': 2, Restricted: 3, 'Not available': 4 }[b.status]) || a.employeeName.localeCompare(b.employeeName));
}

export function addScheduleBuilderManualAssignment(input: { data: ScheduleBuilderData; draft: ProductionScheduleDraft; requirementId: string; employeeId: string; reason: string; locked: boolean; actor: AuditActor }): ProductionScheduleDraft {
  const requirement = input.data.requirements.find((item) => item.requirementId === input.requirementId);
  const employee = input.data.workforce.included.find((item) => item.employeeId === input.employeeId);
  const catalog = requirement && input.data.catalog.find((item) => item.workforceGroup === requirement.workforceGroup && item.unit === requirement.unit && item.active && item.roleType === 'normal_coverage');
  if (!requirement || !employee || !catalog) throw new Error('The selected coverage slot or employee is no longer available.');
  const candidate = getScheduleBuilderCandidates(input.data, input.draft, input.requirementId).find((item) => item.employeeId === input.employeeId);
  if (!candidate?.eligible) throw new Error(candidate?.explanation || 'This employee is not available for the selected slot.');
  if (candidate.status === 'Override required' && !input.reason.trim()) throw new Error('Choose an override reason before applying this rule-breaking assignment.');
  const code = requirement.shift === 'Day' ? catalog.dayCode : catalog.nightCode;
  const crossCoverage = employee.homeArea !== requirement.workforceGroup;
  const assignment: ScheduleAssignment = { assignmentId: `manual:${requirement.requirementId}:${employee.employeeId}:${Date.now()}`, date: requirement.date, shift: requirement.shift, workforceGroup: requirement.workforceGroup, homeArea: employee.homeArea, assignedArea: requirement.workforceGroup, isCrossCoverage: crossCoverage, crossCoverageDirection: crossCoverage ? `${employee.homeArea} to ${requirement.workforceGroup}` as ScheduleAssignment['crossCoverageDirection'] : null, crossCoverageReason: crossCoverage ? `Manual coverage for ${requirement.requirementId}` : null, unit: requirement.unit, code, employeeId: employee.employeeId, employeeName: employee.employeeName, source: 'manual', locked: input.locked, overrideReason: null, updatedBy: null, updatedAt: null };
  const changed = addManualAssignment({ assignments: input.draft.assignments, assignment, reason: input.reason.trim() || 'Schedule adjustment', actor: input.actor });
  const manualEdits = [...input.draft.manualEdits, changed.edit];
  const issues = validateProductionSchedule({ assignments: changed.assignments, employees: input.data.workforce.included, requirements: input.data.requirements, leaveImpacts: input.data.leaveImpacts, otherPlans: input.data.otherPlans, exceptions: input.data.exceptions, settings: input.data.settings, catalog: input.data.catalog, previousSchedule: input.data.previousSchedule, startDate: input.data.startDate, endDate: input.data.endDate, availabilityLedgers: input.data.availabilityLedgers });
  return { ...input.draft, assignments: changed.assignments, manualEdits, snapshot: { ...input.draft.snapshot, manualEdits }, report: buildSchedulingReport({ workforce: input.data.workforce, capacities: input.data.capacities, assignments: changed.assignments, preCrossCoverageAssignments: input.draft.snapshot.preCrossCoverageAssignments, requirements: input.data.requirements, settings: input.data.settings, issues, manualEdits, startDate: input.data.startDate, endDate: input.data.endDate, availabilityLedgers: input.data.availabilityLedgers, surplusAllocation: input.data.surplusAllocation, rejectedCrossCoverageReasons: input.draft.report.crossCoverage?.rejectedCandidateReasons }) };
}

export function undoScheduleBuilderManualEdit(data: ScheduleBuilderData, draft: ProductionScheduleDraft): ProductionScheduleDraft {
  const edit = draft.manualEdits[draft.manualEdits.length - 1]; if (!edit) return draft;
  const assignments = undoManualAssignmentEdit(draft.assignments, edit); const manualEdits = draft.manualEdits.slice(0, -1);
  const issues = validateProductionSchedule({ assignments, employees: data.workforce.included, requirements: data.requirements, leaveImpacts: data.leaveImpacts, otherPlans: data.otherPlans, exceptions: data.exceptions, settings: data.settings, catalog: data.catalog, previousSchedule: data.previousSchedule, startDate: data.startDate, endDate: data.endDate, availabilityLedgers: data.availabilityLedgers });
  return { ...draft, assignments, manualEdits, snapshot: { ...draft.snapshot, manualEdits }, report: buildSchedulingReport({ workforce: data.workforce, capacities: data.capacities, assignments, preCrossCoverageAssignments: draft.snapshot.preCrossCoverageAssignments, requirements: data.requirements, settings: data.settings, issues, manualEdits, startDate: data.startDate, endDate: data.endDate, availabilityLedgers: data.availabilityLedgers, surplusAllocation: data.surplusAllocation, rejectedCrossCoverageReasons: draft.report.crossCoverage?.rejectedCandidateReasons }) };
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

export async function publishScheduleBuilderDraft(draftId: string, actor: AuditActor, typedConfirmation: string, replaceOverlappingActivePeriods = false): Promise<string> {
  if (actor.role !== 'owner') throw new Error('Waiting for Owner approval. Only an Owner can approve and publish this schedule.');
  return publishSchedulingDraft(draftId, actor as SchedulingOwnerActor, typedConfirmation, replaceOverlappingActivePeriods);
}

export async function submitScheduleBuilderForOwnerReview(draftId: string, actor: AuditActor): Promise<void> {
  await submitSchedulingDraftForOwnerReview(draftId, actor as SchedulingOwnerActor);
}

export async function approveScheduleBuilderDraft(draftId: string, actor: AuditActor): Promise<string> {
  if (actor.role !== 'owner') throw new Error('Only an Owner can approve this schedule.');
  return approveSchedulingDraft(draftId, actor as SchedulingOwnerActor);
}

export async function requestScheduleBuilderChanges(draftId: string, actor: AuditActor, category: SchedulingChangeRequestCategory, note: string): Promise<void> {
  if (actor.role !== 'owner') throw new Error('Only an Owner can request changes to a submitted schedule.');
  await requestSchedulingDraftChanges(draftId, actor as SchedulingOwnerActor, category, note);
}

export async function loadScheduleBuilderWorkflow(draftId: string): Promise<SchedulingDraftRecord> {
  const draft = await loadSchedulingDraft(draftId);
  if (!draft) throw new Error('Saved schedule revision was not found.');
  return draft;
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

export function restoreLatestScheduleBuilderDraft(data: ScheduleBuilderData): { draftId: string; draft: ProductionScheduleDraft; workflowStatus: string; revisionNumber: number; latestChangeRequest: { category: string; note: string | null } | null } {
  const record = data.latestDraft;
  if (!record) throw new Error('No saved draft was found for this schedule period.');
  if (isLegacySchedulingDraft(record)) throw new Error('This draft was created with an older scheduling version. Some calculation details are unavailable, so it cannot be approved through the new Builder.');
  const snapshot = record.inputSnapshot || record.snapshot;
  const report = record.productionReport || record.report;
  if (!snapshot || !report || !Array.isArray(record.assignments)) throw new Error('The saved draft is incomplete and cannot be restored safely.');
  return {
    draftId: String(record.draftId || record.id),
    workflowStatus: String(record.status || 'draft'),
    revisionNumber: Number(record.revisionNumber) || 1,
    latestChangeRequest: Array.isArray(record.changeRequests) && record.changeRequests.length ? record.changeRequests[record.changeRequests.length - 1] : null,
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
