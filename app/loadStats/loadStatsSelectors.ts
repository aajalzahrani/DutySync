import { canUseDashboard } from '../roles';
import {
  buildLoadStatsDocumentId,
  createLoadStatsSelection,
  isExactLoadStatsSelection,
} from './loadStatsIdentity';
import type {
  LoadStatsActor,
  LoadStatsEditableValues,
  LoadStatsGroupSummary,
  LoadStatsPersistedData,
  LoadStatsSelection,
} from './loadStatsTypes';

export function normalizeLoadStatsNumber(value: unknown) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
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
    return [area, {
      hours: normalizeLoadStatsNumber(rawArea.hours ?? rawArea.actualHours),
      requiredStaff: normalizeLoadStatsNumber(rawArea.requiredStaff),
      patientCount: normalizeLoadStatsNumber(rawArea.patientCount),
    }];
  }));
  const areaValues = Object.values(areas);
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
    return [area, raw === '' || raw === null || raw === undefined ? '' : String(raw)];
  })));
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
  ideals: Readonly<Record<string, number>>;
  actor: LoadStatsActor;
  updatedAt: unknown;
}) {
  const selection = createLoadStatsSelection(input.selection);
  const rows = input.areas.map((area) => {
    const actual = Number(input.values[area] || 0);
    const ideal = Number(input.ideals[area] || 0);
    return {
      area,
      actual,
      ideal,
      required: selection.group === 'clinics' ? 0 : ideal > 0 ? actual / ideal : 0,
    };
  });
  if (rows.some((row) => !Number.isFinite(row.actual) || row.actual < 0)) {
    throw new Error('INVALID_LOAD_STATS_VALUE');
  }
  return {
    date: selection.dateKey,
    shift: selection.shift,
    group: selection.group,
    areas: Object.fromEntries(rows.map((row) => [
      row.area,
      selection.group === 'clinics'
        ? { patientCount: row.actual }
        : { hours: row.actual, requiredStaff: row.required },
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
