import { canUseDashboard } from '../roles';
import { isValidLoadStatsNumberEntry, normalizeLoadStatsNumberEntry } from './loadStatsNumberInput';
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
export const LOAD_STATS_SUBMISSION_STATUS_IN_PROGRESS = 'in_progress';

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
    verifiedInputAreas: Array.isArray(data?.verifiedInputAreas)
      ? data.verifiedInputAreas.filter((area): area is string => typeof area === 'string') : undefined,
    submissionStatus: data?.submissionStatus == null ? undefined : String(data.submissionStatus),
    explicitInputSchemaVersion: data?.explicitInputSchemaVersion === 1 ? 1 : undefined,
    explicitAreas: data?.explicitInputSchemaVersion === 1 && Array.isArray(data?.explicitAreas)
      ? data.explicitAreas.filter((item): item is string => typeof item === 'string')
      : undefined,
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
    const rawClinicValue = source.patientCount ?? '';
    // Previous Clinic saves converted a blank to 0. Without an explicit-input
    // marker there is no way to tell a real 0 from a missing response.
    const clinicInputConfirmed = data?.explicitInputSchemaVersion === 1
      ? Array.isArray(data?.explicitAreas) && data.explicitAreas.includes(area)
      : rawClinicValue !== 0;
    const raw = selection.group === 'clinics'
      ? (clinicInputConfirmed ? rawClinicValue : '')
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
  const values = Object.fromEntries(input.areas.map(area => [
    area, normalizeLoadStatsNumberEntry(String(input.values[area] ?? '')).trim(),
  ]));
  const explicitClinicAreas = selection.group === 'clinics'
    ? input.areas.filter((area) => {
        const raw = values[area];
        return raw !== '' && raw !== null && raw !== undefined
          && /^\d+$/.test(String(raw).trim())
          && Number.isSafeInteger(Number(raw));
      })
    : [];
  const allAreasComplete = selection.group === 'clinics'
    ? explicitClinicAreas.length === input.areas.length
    : findIncompleteLoadStatsAreas({
        areas: input.areas,
        values,
        operationalStates: input.operationalStates || {},
      }).length === 0;

  type SaveRow = {
    area: string;
    actual: number;
    ideal: number;
    required: number;
    operationalStatus: LoadStatsOperationalStatus | '';
  };
  const rows: SaveRow[] = [];

  input.areas.forEach((area) => {
    const rawValue = values[area];
    const hasRawValue = rawValue !== null && rawValue !== undefined
      && String(rawValue).trim() !== '';
    const parsed = Number(hasRawValue ? rawValue : 0);
    const ideal = Number(input.ideals[area] || 0);

    if (hasRawValue && !isValidLoadStatsNumberEntry(String(rawValue), selection.group === 'clinics')) {
      throw new Error(selection.group === 'clinics' ? `INVALID_CLINIC_STAFF_COUNT:${area}` : 'INVALID_LOAD_STATS_VALUE');
    }

    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new Error('INVALID_LOAD_STATS_VALUE');
    }

    if (selection.group === 'clinics') {
      // A blank is unresolved, never a deliberate zero. Intentionally entered
      // zero is persisted as 0 together with explicitAreas evidence.
      if (!hasRawValue) return;
      if (!Number.isSafeInteger(parsed)) throw new Error(`INVALID_CLINIC_STAFF_COUNT:${area}`);
      rows.push({ area, actual: parsed, ideal, required: 0, operationalStatus: '' });
      return;
    }

    const explicitStatus = normalizeLoadStatsOperationalStatus(input.operationalStates?.[area]);
    const operationalStatus: LoadStatsOperationalStatus | '' = explicitStatus || (parsed > 0 ? 'active' : '');

    // Partial-save contract: unresolved areas are intentionally omitted from the
    // merge payload. Existing saved rows stay intact and can be completed later.
    if (!operationalStatus) return;

    if (operationalStatus === 'active' && parsed <= 0) {
      throw new Error(`ACTIVE_LOAD_STATS_REQUIRES_POSITIVE_HOURS:${area}`);
    }

    const actual = operationalStatus === 'active' ? parsed : 0;
    rows.push({
      area,
      actual,
      ideal,
      operationalStatus,
      required: ideal > 0 ? actual / ideal : 0,
    });
  });

  const submissionStatus = allAreasComplete
    ? LOAD_STATS_SUBMISSION_STATUS_COMPLETE
    : LOAD_STATS_SUBMISSION_STATUS_IN_PROGRESS;

  return {
    date: selection.dateKey,
    shift: selection.shift,
    group: selection.group,
    schemaVersion: LOAD_STATS_SCHEMA_VERSION,
    ...(selection.group === 'clinics' ? { explicitInputSchemaVersion: 1, explicitAreas: explicitClinicAreas } : {}),
    submissionStatus,
    ...(submissionStatus === LOAD_STATS_SUBMISSION_STATUS_COMPLETE ? { submittedAt: input.updatedAt } : {}),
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
