import type {
  SchedulingRealDataBridgeAvailabilityRecord,
  SchedulingRealDataBridgeDemandRecord,
  SchedulingRealDataBridgeEmployeeRecord,
  SchedulingRealDataBridgeExceptionRecord,
  SchedulingRealDataBridgeInput,
} from './schedulingRealDataBridge';
import type { ReligionGroup, SchedulingHomeGroupValue } from './types';

export type SchedulingRealAppReadinessSeverity = 'warning' | 'blocking';

export interface SchedulingRealAppReadinessIssue {
  id: string;
  severity: SchedulingRealAppReadinessSeverity;
  message: string;
  employeeId?: string;
  demandId?: string;
}

export interface SchedulingRealAppReadSourcesAdapterInput {
  runId?: string;
  generatedAt?: string;
  isRamadanActive?: boolean;
  employeeRecords: readonly SchedulingRealAppRawEmployeeRecord[];
  demandRecords: readonly SchedulingRealAppRawDemandRecord[];
  availabilityRecords?: readonly SchedulingRealAppRawAvailabilityRecord[];
  exceptionRecords?: readonly SchedulingRealAppRawExceptionRecord[];
}

export interface SchedulingRealAppReadSourcesAdapterOutput {
  bridgeInput: SchedulingRealDataBridgeInput;
  readiness: SchedulingRealAppReadinessReport;
}

export interface SchedulingRealAppReadinessReport {
  isReadyForPreview: boolean;
  hasBlockingIssues: boolean;
  employeeCount: number;
  demandCount: number;
  availabilityCount: number;
  exceptionCount: number;
  religionCounts: Record<ReligionGroup, number>;
  issues: readonly SchedulingRealAppReadinessIssue[];
}

export interface SchedulingRealAppRawEmployeeRecord {
  [key: string]: unknown;
}

export interface SchedulingRealAppRawDemandRecord {
  [key: string]: unknown;
}

export interface SchedulingRealAppRawAvailabilityRecord {
  [key: string]: unknown;
}

export interface SchedulingRealAppRawExceptionRecord {
  [key: string]: unknown;
}

type UnknownRecord = Record<string, unknown>;

const DEFAULT_RUN_ID = 'real-app-read-sources-preview';
const UNASSIGNED_HOME_GROUP: SchedulingHomeGroupValue = 'UNASSIGNED';

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asRecord(value: unknown): UnknownRecord {
  return isRecord(value) ? value : {};
}

function readPath(record: UnknownRecord, path: readonly string[]): unknown {
  let current: unknown = record;

  for (const key of path) {
    if (!isRecord(current)) {
      return undefined;
    }
    current = current[key];
  }

  return current;
}

function firstValue(record: UnknownRecord, paths: readonly (readonly string[])[]): unknown {
  for (const path of paths) {
    const value = readPath(record, path);
    if (value !== null && value !== undefined && String(value).trim().length > 0) {
      return value;
    }
  }

  return undefined;
}

function toTrimmedString(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }

  const text = String(value).trim();
  return text.length > 0 ? text : undefined;
}

function toFiniteNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') {
    return undefined;
  }

  const numberValue = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(numberValue) ? numberValue : undefined;
}

function toNonNegativeInteger(value: unknown): number | undefined {
  const numberValue = toFiniteNumber(value);
  if (numberValue === undefined || numberValue < 0) {
    return undefined;
  }

  return Math.floor(numberValue);
}

function normalizeStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return Array.from(
      new Set(
        value
          .map((item) => toTrimmedString(item))
          .filter((item): item is string => Boolean(item)),
      ),
    );
  }

  const text = toTrimmedString(value);
  if (!text) {
    return [];
  }

  return Array.from(
    new Set(
      text
        .replace(/\);#\(/g, '|')
        .replace(/^\(/, '')
        .replace(/\)$/, '')
        .split(/[|,;]+/)
        .map((item) => item.replace(/[()]/g, '').trim())
        .filter(Boolean),
    ),
  );
}

function normalizeDate(value: unknown): string | undefined {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }

  const text = toTrimmedString(value);
  if (!text) {
    return undefined;
  }

  const isoMatch = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  const dmyMatch = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }

  return undefined;
}

export function normalizeSchedulingRealAppReligion(value: unknown): ReligionGroup {
  const raw = (toTrimmedString(value) ?? '').toLowerCase().replace(/[_-]+/g, ' ');

  if (!raw) {
    return 'Unknown';
  }

  if (raw.includes('non') && raw.includes('muslim')) {
    return 'Non-Muslim';
  }

  if (raw === 'muslim' || raw.includes('islam')) {
    return 'Muslim';
  }

  return 'Unknown';
}

function normalizeStatus(record: UnknownRecord): SchedulingRealDataBridgeEmployeeRecord['status'] {
  const explicitInactive =
    record.isActive === false ||
    record.staffActive === false ||
    record.active === false ||
    readPath(record, ['staffProfile', 'staffActive']) === false ||
    readPath(record, ['staffProfile', 'active']) === false;

  if (explicitInactive) {
    return 'inactive';
  }

  const status = (toTrimmedString(firstValue(record, [
    ['staffProfile', 'status'],
    ['status'],
    ['accountStatus'],
  ])) ?? '').toLowerCase();

  if (['inactive', 'terminated', 'resigned', 'disabled', 'deactivated'].some((marker) => status.includes(marker))) {
    return 'inactive';
  }

  return 'active';
}

export function normalizeSchedulingRealAppHomeGroup(value: unknown): SchedulingHomeGroupValue {
  const raw = (toTrimmedString(value) ?? '').toUpperCase().replace(/[\s-]+/g, '_');

  if (!raw) {
    return UNASSIGNED_HOME_GROUP;
  }

  if (raw === 'CC' || raw === 'CRITICAL_CARE' || raw === 'CC_SHIFTS') {
    return 'CC_SHIFTS';
  }

  if (raw === 'GC' || raw === 'GENERAL_CARE' || raw === 'GC_SHIFTS') {
    return 'GC_SHIFTS';
  }

  if (raw === 'CC_SUPERVISOR' || raw === 'CC_SUPERVISORS') {
    return 'CC_SUPERVISORS';
  }

  if (raw === 'GC_SUPERVISOR' || raw === 'GC_SUPERVISORS') {
    return 'GC_SUPERVISORS';
  }

  if (raw === 'AMB' || raw === 'AMBULATORY' || raw === 'AMBULATORY_ED_TECH') {
    return 'AMBULATORY';
  }

  if (raw === 'EDUCATION' || raw === 'RESPIRATORY_EDUCATION' || raw === 'EDU') {
    return 'RESPIRATORY_EDUCATION';
  }

  if (raw === 'ASSISTANT' || raw === 'RESPIRATORY_ASSISTANT' || raw === 'RTA') {
    return 'RESPIRATORY_ASSISTANT';
  }

  if (raw === 'ADMIN' || raw === 'ADMIN_ON_CALL' || raw === 'OPERATIONS') {
    return 'ADMIN';
  }

  if (raw === UNASSIGNED_HOME_GROUP) {
    return UNASSIGNED_HOME_GROUP;
  }

  return UNASSIGNED_HOME_GROUP;
}

function collectEmployeeSkills(record: UnknownRecord, homeGroup: SchedulingHomeGroupValue): string[] {
  const directSkills = [
    ...normalizeStringList(firstValue(record, [
      ['schedulingProfile', 'skillIds'],
      ['scheduleProfile', 'skillIds'],
      ['skillIds'],
      ['skills'],
    ])),
    ...normalizeStringList(firstValue(record, [
      ['schedulingProfile', 'canWorkGroupsSuggested'],
      ['scheduleProfile', 'canWorkGroupsSuggested'],
      ['canWorkGroupsSuggested'],
      ['staffProfile', 'workingAreas'],
      ['workingAreas'],
    ])),
  ];

  if (homeGroup !== UNASSIGNED_HOME_GROUP) {
    directSkills.push(homeGroup);
  }

  return Array.from(new Set(directSkills.map((item) => item.trim()).filter(Boolean)));
}

function normalizeEmployeeRecord(
  rawRecord: SchedulingRealAppRawEmployeeRecord,
  input: SchedulingRealAppReadSourcesAdapterInput,
  issues: SchedulingRealAppReadinessIssue[],
): SchedulingRealDataBridgeEmployeeRecord | null {
  const record = asRecord(rawRecord);
  const employeeId = toTrimmedString(firstValue(record, [
    ['employeeId'],
    ['employeeIdRaw'],
    ['staffProfile', 'employeeId'],
    ['id'],
    ['kfmcId'],
    ['badgeId'],
    ['staffId'],
  ]));

  if (!employeeId) {
    issues.push({
      id: 'employee_missing_id',
      severity: 'blocking',
      message: 'Employee record is missing employeeId.',
    });
    return null;
  }

  const displayName = toTrimmedString(firstValue(record, [
    ['staffProfile', 'displayName'],
    ['displayName'],
    ['fullName'],
    ['employeeName'],
    ['name'],
  ]));
  const homeGroup = normalizeSchedulingRealAppHomeGroup(firstValue(record, [
    ['schedulingProfile', 'homeGroup'],
    ['scheduleProfile', 'homeGroup'],
    ['homeGroup'],
    ['schedulingHomeGroup'],
    ['group'],
    ['rosterType'],
    ['staffProfile', 'homeGroup'],
  ]));
  const religion = normalizeSchedulingRealAppReligion(firstValue(record, [
    ['schedulingProfile', 'religionGroup'],
    ['scheduleProfile', 'religionGroup'],
    ['religionGroup'],
    ['staffProfile', 'religion'],
    ['religion'],
  ]));

  if (homeGroup === UNASSIGNED_HOME_GROUP) {
    issues.push({
      id: 'employee_home_group_unassigned',
      severity: 'warning',
      message: 'Employee scheduling Home Group is unassigned and needs review.',
      employeeId,
    });
  }

  if (religion === 'Unknown') {
    issues.push({
      id: input.isRamadanActive ? 'employee_unknown_religion_ramadan' : 'employee_unknown_religion',
      severity: input.isRamadanActive ? 'blocking' : 'warning',
      message: input.isRamadanActive
        ? 'Employee religion is Unknown while Ramadan rules are active.'
        : 'Employee religion is Unknown and may need review.',
      employeeId,
    });
  }

  const maxAssignments = toNonNegativeInteger(firstValue(record, [
    ['schedulingProfile', 'maxAssignments'],
    ['scheduleProfile', 'maxAssignments'],
    ['maxAssignments'],
    ['quota', 'maxAssignments'],
  ]));

  return {
    employeeId,
    displayName,
    homeGroup,
    status: normalizeStatus(record),
    skillIds: collectEmployeeSkills(record, homeGroup),
    maxAssignments,
  };
}

function normalizeDemandRecord(
  rawRecord: SchedulingRealAppRawDemandRecord,
  issues: SchedulingRealAppReadinessIssue[],
  index: number,
): SchedulingRealDataBridgeDemandRecord | null {
  const record = asRecord(rawRecord);
  const id = toTrimmedString(firstValue(record, [['id'], ['requirementId'], ['codeId'], ['areaId']])) ?? `demand-${index + 1}`;
  const date = normalizeDate(firstValue(record, [['date'], ['scheduleDate'], ['day']]));
  const shiftCode = toTrimmedString(firstValue(record, [['shiftCode'], ['shift'], ['codeId'], ['code']]))?.toUpperCase();
  const requiredCount = toNonNegativeInteger(firstValue(record, [['requiredCount'], ['required'], ['need'], ['targetCount']]));

  if (!date || !shiftCode || requiredCount === undefined) {
    issues.push({
      id: 'demand_invalid_required_fields',
      severity: 'blocking',
      message: 'Demand record is missing date, shiftCode, or requiredCount.',
      demandId: id,
    });
    return null;
  }

  const minimumCount = toNonNegativeInteger(firstValue(record, [['minimumCount'], ['minCount'], ['minimum'], ['min']]));

  return {
    id,
    date,
    shiftCode,
    requiredCount,
    minimumCount,
    eligibleEmployeeIds: normalizeStringList(firstValue(record, [
      ['eligibleEmployeeIds'],
      ['employeeIds'],
      ['eligibleIds'],
    ])),
    requiredSkillIds: normalizeStringList(firstValue(record, [
      ['requiredSkillIds'],
      ['skillIds'],
      ['skills'],
      ['homeGroup'],
      ['group'],
    ])),
    label: toTrimmedString(firstValue(record, [['label'], ['name'], ['areaName']])),
  };
}

function normalizeAvailabilityRecord(rawRecord: SchedulingRealAppRawAvailabilityRecord): SchedulingRealDataBridgeAvailabilityRecord | null {
  const record = asRecord(rawRecord);
  const employeeId = toTrimmedString(firstValue(record, [['employeeId'], ['employeeIdRaw'], ['staffId']]));
  const date = normalizeDate(firstValue(record, [['date'], ['scheduleDate'], ['day']]));
  const reason = toTrimmedString(firstValue(record, [['reason'], ['type'], ['status'], ['leaveType']])) ?? 'Unavailable';

  if (!employeeId || !date) {
    return null;
  }

  return {
    employeeId,
    date,
    shiftCode: toTrimmedString(firstValue(record, [['shiftCode'], ['shift'], ['code']]))?.toUpperCase(),
    reason,
  };
}

function normalizeExceptionRecord(rawRecord: SchedulingRealAppRawExceptionRecord): SchedulingRealDataBridgeExceptionRecord | null {
  const record = asRecord(rawRecord);
  const employeeId = toTrimmedString(firstValue(record, [['employeeId'], ['employeeIdRaw'], ['staffId']]));
  const rawSeverity = (toTrimmedString(firstValue(record, [['severity'], ['level']])) ?? '').toLowerCase();
  const severity: SchedulingRealDataBridgeExceptionRecord['severity'] =
    rawSeverity === 'blocking' || rawSeverity === 'error' || rawSeverity === 'block' ? 'blocking' : 'warning';

  if (!employeeId) {
    return null;
  }

  return {
    employeeId,
    date: normalizeDate(firstValue(record, [['date'], ['scheduleDate'], ['day']])),
    shiftCode: toTrimmedString(firstValue(record, [['shiftCode'], ['shift'], ['code']]))?.toUpperCase(),
    severity,
    reason: toTrimmedString(firstValue(record, [['reason'], ['message'], ['type']])) ?? 'Scheduling exception',
  };
}

export function buildSchedulingRealAppReadSourcesBridgeInput(
  input: SchedulingRealAppReadSourcesAdapterInput,
): SchedulingRealAppReadSourcesAdapterOutput {
  const issues: SchedulingRealAppReadinessIssue[] = [];
  const employeeRecords = input.employeeRecords
    .map((record) => normalizeEmployeeRecord(record, input, issues))
    .filter((record): record is SchedulingRealDataBridgeEmployeeRecord => Boolean(record));
  const demandRecords = input.demandRecords
    .map((record, index) => normalizeDemandRecord(record, issues, index))
    .filter((record): record is SchedulingRealDataBridgeDemandRecord => Boolean(record));
  const availabilityRecords = (input.availabilityRecords ?? [])
    .map(normalizeAvailabilityRecord)
    .filter((record): record is SchedulingRealDataBridgeAvailabilityRecord => Boolean(record));
  const exceptionRecords = (input.exceptionRecords ?? [])
    .map(normalizeExceptionRecord)
    .filter((record): record is SchedulingRealDataBridgeExceptionRecord => Boolean(record));

  if (employeeRecords.length === 0) {
    issues.push({
      id: 'employees_missing',
      severity: 'blocking',
      message: 'No valid employee records are available for scheduling preview.',
    });
  }

  if (demandRecords.length === 0) {
    issues.push({
      id: 'demand_missing',
      severity: 'blocking',
      message: 'No valid demand records are available for scheduling preview.',
    });
  }

  if (!input.availabilityRecords || input.availabilityRecords.length === 0) {
    issues.push({
      id: 'availability_missing',
      severity: 'warning',
      message: 'No availability records were provided for this preview.',
    });
  }

  if (!input.exceptionRecords || input.exceptionRecords.length === 0) {
    issues.push({
      id: 'exceptions_missing',
      severity: 'warning',
      message: 'No exception records were provided for this preview.',
    });
  }

  const religionCounts: Record<ReligionGroup, number> = {
    Muslim: 0,
    'Non-Muslim': 0,
    Unknown: 0,
  };

  for (const rawRecord of input.employeeRecords) {
    const record = asRecord(rawRecord);
    const religion = normalizeSchedulingRealAppReligion(firstValue(record, [
      ['schedulingProfile', 'religionGroup'],
      ['scheduleProfile', 'religionGroup'],
      ['religionGroup'],
      ['staffProfile', 'religion'],
      ['religion'],
    ]));
    religionCounts[religion] += 1;
  }

  const hasBlockingIssues = issues.some((issue) => issue.severity === 'blocking');

  return {
    bridgeInput: {
      runId: input.runId ?? DEFAULT_RUN_ID,
      generatedAt: input.generatedAt ?? new Date(0).toISOString(),
      employeeRecords,
      demandRecords,
      availabilityRecords,
      exceptionRecords,
    },
    readiness: {
      isReadyForPreview: !hasBlockingIssues,
      hasBlockingIssues,
      employeeCount: employeeRecords.length,
      demandCount: demandRecords.length,
      availabilityCount: availabilityRecords.length,
      exceptionCount: exceptionRecords.length,
      religionCounts,
      issues,
    },
  };
}
