import { buildLoadStatsDocumentId, createLoadStatsSelection } from './loadStatsIdentity';
import { createDefaultLoadStatsSummary } from './loadStatsSelectors';
import type { LoadStatsReadResult, LoadStatsSelection } from './loadStatsTypes';

export type DashboardLoadStatsReader = (selection: LoadStatsSelection) => Promise<LoadStatsReadResult>;

export type DashboardLoadStatsRefreshResult = Readonly<{
  cycleId: number;
  isCurrentCycle: boolean;
  results: readonly LoadStatsReadResult[];
}>;

export type DashboardLoadStatsFreshnessTracker = ReturnType<typeof createDashboardLoadStatsFreshnessTracker>;

const savedSelections = new Map<string, LoadStatsSelection>();

export function notifyDashboardLoadStatsSaved(selectionInput: LoadStatsSelection) {
  const selection = createLoadStatsSelection(selectionInput);
  savedSelections.set(buildLoadStatsDocumentId(selection), selection);
}

export function consumeDashboardLoadStatsSavedSelections() {
  const selections = Array.from(savedSelections.values());
  savedSelections.clear();
  return Object.freeze(selections);
}

export function createDashboardLoadStatsFreshnessTracker(read: DashboardLoadStatsReader) {
  let currentCycleId = 0;
  let currentResults = new Map<string, LoadStatsReadResult>();
  const inFlight = new Map<string, Promise<LoadStatsReadResult>>();

  function beginCycle() {
    currentCycleId += 1;
    currentResults = new Map();
    return currentCycleId;
  }

  function getCurrentCycleId() {
    return currentCycleId;
  }

  function isCurrentCycle(cycleId: number) {
    return cycleId === currentCycleId;
  }

  function invalidate(selectionInput: LoadStatsSelection) {
    const selection = createLoadStatsSelection(selectionInput);
    currentResults.delete(buildLoadStatsDocumentId(selection));
  }

  function getCurrentResult(selectionInput: LoadStatsSelection) {
    const selection = createLoadStatsSelection(selectionInput);
    return currentResults.get(buildLoadStatsDocumentId(selection)) || null;
  }

  async function refreshSelections(
    selectionInputs: readonly LoadStatsSelection[],
    cycleId = currentCycleId,
  ): Promise<DashboardLoadStatsRefreshResult> {
    const uniqueSelections = new Map<string, LoadStatsSelection>();
    selectionInputs.forEach((selectionInput) => {
      const selection = createLoadStatsSelection(selectionInput);
      uniqueSelections.set(buildLoadStatsDocumentId(selection), selection);
    });

    const results = await Promise.all(Array.from(uniqueSelections.entries()).map(([key, selection]) => {
      const inFlightKey = `${cycleId}:${key}`;
      const existing = inFlight.get(inFlightKey);
      if (existing) return existing;

      const promise = read(selection).catch((error): LoadStatsReadResult => ({
        status: 'error',
        selection,
        documentId: key,
        documentData: null,
        summary: createDefaultLoadStatsSummary(selection),
        error: error instanceof Error ? error : new Error(String(error || 'Load Stats read failed.')),
      }));
      inFlight.set(inFlightKey, promise);
      void promise.finally(() => {
        if (inFlight.get(inFlightKey) === promise) inFlight.delete(inFlightKey);
      });
      return promise;
    }));

    const resultIsCurrent = isCurrentCycle(cycleId);
    if (resultIsCurrent) {
      results.forEach((result) => {
        const key = buildLoadStatsDocumentId(result.selection);
        if (result.status === 'error') currentResults.delete(key);
        else currentResults.set(key, result);
      });
    }

    return Object.freeze({
      cycleId,
      isCurrentCycle: resultIsCurrent,
      results: Object.freeze(results),
    });
  }

  return Object.freeze({
    beginCycle,
    getCurrentCycleId,
    isCurrentCycle,
    invalidate,
    getCurrentResult,
    refreshSelections,
  });
}
