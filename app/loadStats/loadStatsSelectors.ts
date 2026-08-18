import { canUseDashboard } from '../roles';
import {
  buildLoadStatsDocumentId,
  createLoadStatsSelection,
  isExactLoadStatsSelection,
} from './loadStatsIdentity';
import type {
  LoadStatsActor,
  LoadStatsEditableOperationalStates,
  LoadStatsEditableValues,
  LoadStatsGroupSummary,
  LoadStatsOperationalStatus,
  LoadStatsPersistedData,
  LoadStatsSelection,
} from './loadStatsTypes';

export const LOAD_STATS_SCHEMA_VERSION = 2;
export const LOAD_STATS_SUBMISSION_STATUS_COMPLETE = 'complete';

const OPERATIONAL_STATUSES = new Set<LoadStatsOperationalStatus>(['active', 'no_patients', 'closed']);

export function normalizeLoadStatsNumber(value: unknown) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

export function normalizeLoadStatsOperationalStatus(value: unknown): LoadStatsOperationalStatus | '' {
  const normalized = String(value || '').trim().toLowerCase();
  return OPERATIONAL_STATUSES.has(normalized as LoadStatsOperationalStatus)
    ? normalized as LoadStatsOperationalStatus
    : '';
}

export function createDefaultLoadStatsSummary(selectionInput: LoadStatsSelection): LoadStatsGroupSummary {
  const selection = createLoadStatsSelection(selectionInput);
  return {
    group: selection.group,
    date: selection.dateKey,
    shift: selection.shift,
    totalHours: 0,
    totalRequiredStaff: 0,
    totalPatients: 0,
    areas: {},
  };
}

export function normalizeLoadStatsSummary(
  data: LoadStatsPersistedData,
  selectionInput: LoadStatsSelection,
): LoadStatsGroupSummary {
  const selection = createLoadStatsSelection(selectionInput);
  const rawAreas = data?.areas && typeof data.areas === 'object' ? data.areas : {};
  const areas = Object.fromEntries(Object.keys(rawAreas).map((area) => {
    const rawArea = rawAreas[area] || {};
    const hours = normalizeLoadStatsNumber(rawArea.hours ?? rawArea.actualHours);
    const explicitStatus = normalizeLoadStatsOperationalStatus(rawArea.operationalStatus);
    const operationalStatus = explicitStatus || (selection.group !== 'clinics' && hours > 0 ? 'active' : undefined);
    return [area, {
      hours,
      requiredStaff: normalizeLoadStatsNumber(rawArea.requiredStaff),
      patientCount: normalizeLoadStatsNumber(rawArea.patientCount),
      operationalStatus,
    }];
  }));
  const areaValues = Object.values(areas);
  const rawSchemaVersion = Number(data?.schemaVersion);
  return {
    group: selection.group,
    date: String(data?.date || selection.dateKey),
    shift: selection.shift,
    totalHours: normalizeLoadStatsNumber(data?.totalHours)
      || areaValues.reduce((sum, item) => sum + normalizeLoadStatsNumber(item.hours), 0),
    totalRequiredStaff: normalizeLoadStatsNumber(data?.totalRequiredStaff)
      || areaValues.reduce((sum, item) => sum + normalizeLoadStatsNumber(item.requiredStaff), 0),
    totalPatients: normalizeLoadStatsNumber(data?.totalPatients)
      || areaValues.reduce((sum, item) => sum + normalizeLoadStatsNumber(item.patientCount), 0),
    schemaVersion: Number.isFinite(rawSchemaVersion) && rawSchemaVersion > 0 ? rawSchemaVersion : undefined,
    submissionStatus: data?.submissionStatus == null ? undefined : String(data.submissionStatus),
    submittedAt: data?.submittedAt,
    updatedAt: data?.updatedAt,
    updatedBy: data?.updatedBy == null ? undefined : String(data.updatedBy),
    updatedByName: data?.updatedByName == null ? undefined : String(data.updatedByName),
    areas,
  };
}

export function projectLoadStatsFormValues(
  data: LoadStatsPersistedData | null,
  selectionInput: LoadStatsSelection,
  areas: readonly string[],
): LoadStatsEditableValues {
  const selection = createLoadStatsSelection(selectionInput);
  const sourceAreas = data?.areas && typeof data.areas === 'object' ? data.areas : {};
  return Object.freeze(Object.fromEntries(areas.map((area) => {
    const source = sourceAreas[area] || {};
    const raw = selection.group === 'clinics'
      ? source.patientCount ?? ''
      : source.hours ?? source.actualHours ?? '';
    if (selection.group !== 'clinics') {
      const explicitStatus = normalizeLoadStatsOperationalStatus(source.operationalStatus);
      const numeric = Number(raw);
      if (!explicitStatus && Number.isFinite(numeric) && numeric <= 0) return [area, ''];
    }
    return [area, raw === '' || raw === null || raw === undefined ? '' : String(raw)];
  })));
}

export function projectLoadStatsOperationalStates(
  data: LoadStatsPersistedData | null,
  selectionInput: LoadStatsSelection,
  areas: readonly string[],
): LoadStatsEditableOperationalStates {
  const selection = createLoadStatsSelection(selectionInput);
  const operationalStates: Record<string, LoadStatsOperationalStatus | ''> = {};

  if (selection.group === 'clinics') {
    areas.forEach((area) => {
      operationalStates[area] = '';
    });
    return Object.freeze(operationalStates);
  }

  const sourceAreas = data?.areas && typeof data.areas === 'object' ? data.areas : {};
  areas.forEach((area) => {
    const source = sourceAreas[area] || {};
    const explicit = normalizeLoadStatsOperationalStatus(source.operationalStatus);
    if (explicit) {
      operationalStates[area] = explicit;
      return;
    }

    const raw = source.hours ?? source.actualHours;
    const numeric = Number(raw);
    operationalStates[area] = Number.isFinite(numeric) && numeric > 0 ? 'active' : '';
  });

  return Object.freeze(operationalStates);
}

export function isLoadStatsOperationalAreaComplete(
  statusInput: unknown,
  valueInput: unknown,
) {
  const status = normalizeLoadStatsOperationalStatus(statusInput);
  if (status === 'no_patients' || status === 'closed') return true;
  if (status !== 'active') return false;
  const value = Number(valueInput);
  return Number.isFinite(value) && value > 0;
}

export function findIncompleteLoadStatsAreas(input: {
  areas: readonly string[];
  values: LoadStatsEditableValues;
  operationalStates: LoadStatsEditableOperationalStates;
}) {
  return Object.freeze(input.areas.filter((area) => !isLoadStatsOperationalAreaComplete(
    input.operationalStates[area],
    input.values[area],
  )));
}

export function isSubmittedLoadStatsData(data: unknown, selection: LoadStatsSelection) {
  return isExactLoadStatsSelection(data, selection);
}

export function selectExactLoadStats<T>(
  valuesBySelection: Readonly<Record<string, T>> | null | undefined,
  selectionInput: LoadStatsSelection,
): T | null {
  const selection = createLoadStatsSelection(selectionInput);
  const value = valuesBySelection?.[buildLoadStatsDocumentId(selection)] || null;
  return value && isExactLoadStatsSelection(value, selection) ? value : null;
}

export function buildLoadStatsSavePayload(input: {
  selection: LoadStatsSelection;
  areas: readonly string[];
  values: LoadStatsEditableValues;
  operationalStates?: LoadStatsEditableOperationalStates;
  ideals: Readonly<Record<string, number>>;
  actor: LoadStatsActor;
  updatedAt: unknown;
}) {
  const selection = createLoadStatsSelection(input.selection);
  const rows = input.areas.map((area) => {
    const rawValue = input.values[area];
    const parsed = Number(rawValue === '' || rawValue == null ? 0 : rawValue);
    const ideal = Number(input.ideals[area] || 0);

    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new Error('INVALID_LOAD_STATS_VALUE');
    }

    if (selection.group === 'clinics') {
      return { area, actual: parsed, ideal, required: 0, operationalStatus: '' as const };
    }

    const explicitStatus = normalizeLoadStatsOperationalStatus(input.operationalStates?.[area]);
    const operationalStatus = explicitStatus || (parsed > 0 ? 'active' : '');
    if (!operationalStatus) throw new Error(`INCOMPLETE_LOAD_STATS_AREA_STATE:${area}`);

    if (operationalStatus === 'active' && parsed <= 0) {
      throw new Error(`ACTIVE_LOAD_STATS_REQUIRES_POSITIVE_HOURS:${area}`);
    }

    const actual = operationalStatus === 'active' ? parsed : 0;
    return {
      area,
      actual,
      ideal,
      operationalStatus,
      required: ideal > 0 ? actual / ideal : 0,
    };
  });

  return {
    date: selection.dateKey,
    shift: selection.shift,
    group: selection.group,
    schemaVersion: LOAD_STATS_SCHEMA_VERSION,
    submissionStatus: LOAD_STATS_SUBMISSION_STATUS_COMPLETE,
    submittedAt: input.updatedAt,
    areas: Object.fromEntries(rows.map((row) => [
      row.area,
      selection.group === 'clinics'
        ? { patientCount: row.actual }
        : {
            hours: row.actual,
            requiredStaff: row.required,
            operationalStatus: row.operationalStatus,
          },
    ])),
    totalHours: selection.group === 'clinics' ? 0 : rows.reduce((sum, row) => sum + row.actual, 0),
    totalRequiredStaff: selection.group === 'clinics' ? 0 : rows.reduce((sum, row) => sum + row.required, 0),
    totalPatients: selection.group === 'clinics' ? rows.reduce((sum, row) => sum + row.actual, 0) : 0,
    updatedAt: input.updatedAt,
    updatedBy: String(input.actor.employeeId || input.actor.email || ''),
    updatedByName: String(input.actor.fullName || input.actor.name || ''),
  };
}

export function canEditLoadStats(role: unknown) {
  return canUseDashboard(role);
}
