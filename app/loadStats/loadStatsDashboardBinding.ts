import {
  buildLoadStatsDocumentId,
  createLoadStatsSelection,
  isExactLoadStatsSelection,
} from './loadStatsIdentity';
import { createDefaultLoadStatsSummary } from './loadStatsSelectors';
import type {
  LoadStatsGroupSummary,
  LoadStatsReadResult,
  LoadStatsReadStatus,
  LoadStatsSelection,
} from './loadStatsTypes';

export const DASHBOARD_LOAD_STATS_CACHE_SCHEMA_VERSION = 'exact-v1';

export type DashboardLoadStatsSnapshot = Readonly<{
  schemaVersion: typeof DASHBOARD_LOAD_STATS_CACHE_SCHEMA_VERSION;
  selectionKeys: readonly string[];
  statusBySelection: Readonly<Record<string, Exclude<LoadStatsReadStatus, 'loading'>>>;
  valuesBySelection: Readonly<Record<string, LoadStatsGroupSummary>>;
}>;

export function createDashboardLoadStatsSelections(
  blocks: readonly Readonly<{ date: string; shift: string }>[]
) {
  const selections = new Map<string, LoadStatsSelection>();
  blocks.forEach((block) => {
    (['cc', 'gc', 'er'] as const).forEach((group) => {
      const selection = createLoadStatsSelection({
        dateKey: block.date,
        shift: String(block.shift || '').toUpperCase() === 'NIGHT' ? 'NIGHT' : 'DAY',
        group,
      });
      selections.set(buildLoadStatsDocumentId(selection), selection);
    });
  });
  return Object.freeze(Array.from(selections.values()));
}

export function createDashboardLoadStatsSnapshot(
  results: readonly LoadStatsReadResult[]
): DashboardLoadStatsSnapshot {
  const selectionKeys: string[] = [];
  const statusBySelection: Record<string, Exclude<LoadStatsReadStatus, 'loading'>> = {};
  const valuesBySelection: Record<string, LoadStatsGroupSummary> = {};
  results.forEach((result) => {
    const selection = createLoadStatsSelection(result.selection);
    const key = buildLoadStatsDocumentId(selection);
    selectionKeys.push(key);
    statusBySelection[key] = result.status;
    if (result.status === 'submitted') valuesBySelection[key] = result.summary;
  });
  return Object.freeze({
    schemaVersion: DASHBOARD_LOAD_STATS_CACHE_SCHEMA_VERSION,
    selectionKeys: Object.freeze(selectionKeys),
    statusBySelection: Object.freeze(statusBySelection),
    valuesBySelection: Object.freeze(valuesBySelection),
  });
}

export function isValidDashboardLoadStatsSnapshot(
  value: unknown,
  expectedSelections: readonly LoadStatsSelection[]
) {
  if (!value || typeof value !== 'object') return false;
  const snapshot = value as Partial<DashboardLoadStatsSnapshot>;
  if (snapshot.schemaVersion !== DASHBOARD_LOAD_STATS_CACHE_SCHEMA_VERSION) return false;
  if (!Array.isArray(snapshot.selectionKeys) || !snapshot.statusBySelection || !snapshot.valuesBySelection) return false;

  const expectedKeys = expectedSelections.map((selection) => buildLoadStatsDocumentId(selection));
  if (snapshot.selectionKeys.length !== expectedKeys.length) return false;
  if (new Set(snapshot.selectionKeys).size !== snapshot.selectionKeys.length) return false;
  if (expectedKeys.some((key) => !snapshot.selectionKeys?.includes(key))) return false;
  if (Object.keys(snapshot.statusBySelection).length !== expectedKeys.length) return false;

  for (const selection of expectedSelections) {
    const key = buildLoadStatsDocumentId(selection);
    const status = snapshot.statusBySelection[key];
    const summary = snapshot.valuesBySelection[key];
    if (status !== 'submitted' && status !== 'not_submitted') return false;
    if (status === 'submitted') {
      if (!summary || !isExactLoadStatsSelection(summary, selection)) return false;
    } else if (summary !== undefined) {
      return false;
    }
  }

  return Object.keys(snapshot.valuesBySelection).every((key) => {
    if (!expectedKeys.includes(key)) return false;
    return snapshot.statusBySelection?.[key] === 'submitted';
  });
}

export function selectDashboardLoadStatsResult(
  snapshot: DashboardLoadStatsSnapshot | null | undefined,
  selectionInput: LoadStatsSelection
) {
  const selection = createLoadStatsSelection(selectionInput);
  const documentId = buildLoadStatsDocumentId(selection);
  if (snapshot?.schemaVersion !== DASHBOARD_LOAD_STATS_CACHE_SCHEMA_VERSION
    || !snapshot.selectionKeys?.includes(documentId)) {
    return Object.freeze({
      status: 'error' as const,
      selection,
      documentId,
      summary: createDefaultLoadStatsSummary(selection),
    });
  }
  const status = snapshot?.statusBySelection?.[documentId];
  const summary = snapshot?.valuesBySelection?.[documentId];
  if (status === 'submitted' && summary && isExactLoadStatsSelection(summary, selection)) {
    return Object.freeze({ status: 'submitted' as const, selection, documentId, summary });
  }
  if (status === 'not_submitted' && summary === undefined) {
    return Object.freeze({
      status: 'not_submitted' as const,
      selection,
      documentId,
      summary: createDefaultLoadStatsSummary(selection),
    });
  }
  return Object.freeze({
    status: 'error' as const,
    selection,
    documentId,
    summary: createDefaultLoadStatsSummary(selection),
  });
}

export function replaceDashboardLoadStatsResult(
  snapshot: DashboardLoadStatsSnapshot | null | undefined,
  result: LoadStatsReadResult,
  expectedSelections: readonly LoadStatsSelection[],
): DashboardLoadStatsSnapshot | null {
  if (!snapshot || !isValidSnapshotShapeForSelections(snapshot, expectedSelections)) return null;
  const selection = createLoadStatsSelection(result.selection);
  const key = buildLoadStatsDocumentId(selection);
  const expectedKeys = expectedSelections.map((item) => buildLoadStatsDocumentId(item));
  if (!expectedKeys.includes(key)) return null;

  const statusBySelection = { ...snapshot.statusBySelection, [key]: result.status };
  const valuesBySelection = { ...snapshot.valuesBySelection };
  if (result.status === 'submitted') valuesBySelection[key] = result.summary;
  else delete valuesBySelection[key];

  return Object.freeze({
    schemaVersion: DASHBOARD_LOAD_STATS_CACHE_SCHEMA_VERSION,
    selectionKeys: Object.freeze([...expectedKeys]),
    statusBySelection: Object.freeze(statusBySelection),
    valuesBySelection: Object.freeze(valuesBySelection),
  });
}

function isValidSnapshotShapeForSelections(
  snapshot: DashboardLoadStatsSnapshot,
  expectedSelections: readonly LoadStatsSelection[],
) {
  const expectedKeys = expectedSelections.map((selection) => buildLoadStatsDocumentId(selection));
  return snapshot.schemaVersion === DASHBOARD_LOAD_STATS_CACHE_SCHEMA_VERSION
    && snapshot.selectionKeys.length === expectedKeys.length
    && expectedKeys.every((key) => snapshot.selectionKeys.includes(key));
}

export function createDashboardTileLoadStatsSelection(input: Readonly<{
  date: unknown;
  shift: unknown;
  area: unknown;
}>): LoadStatsSelection | null {
  const dateKey = String(input.date || '').trim();
  const area = String(input.area || '').trim().toLowerCase();
  try {
    if (area === 'cc' || area === 'gc' || area === 'er') {
      return createLoadStatsSelection({ dateKey, shift: input.shift, group: area });
    }
    if (area === 'pft' || area === 'pr' || area === 'bronchoscopy') {
      return createLoadStatsSelection({ dateKey, shift: 'CLINIC', group: 'clinics' });
    }
  } catch {
    return null;
  }
  return null;
}

export function createLoadStatsNavigationParams(
  selectionInput: LoadStatsSelection,
  displayLabel = ''
) {
  const selection = createLoadStatsSelection(selectionInput);
  return Object.freeze({
    loadStatsSelection: selection,
    date: selection.dateKey,
    shift: selection.shift,
    group: selection.group,
    initialGroup: selection.group,
    displayLabel: String(displayLabel || '').trim(),
  });
}

export function readLoadStatsSelectionFromRouteParams(params: unknown): LoadStatsSelection | null {
  if (!params || typeof params !== 'object') return null;
  const source = params as Record<string, unknown>;
  const embedded = source.loadStatsSelection;
  try {
    if (embedded && typeof embedded === 'object') {
      return createLoadStatsSelection(embedded as unknown as LoadStatsSelection);
    }
    return createLoadStatsSelection({
      dateKey: source.date,
      shift: source.shift,
      group: source.group || source.initialGroup,
    });
  } catch {
    return null;
  }
}
