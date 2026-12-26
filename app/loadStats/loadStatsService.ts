import { buildLoadStatsDocumentId, createLoadStatsSelection } from './loadStatsIdentity';
import {
  buildLoadStatsSavePayload,
  createDefaultLoadStatsSummary,
  isSubmittedLoadStatsData,
  normalizeLoadStatsSummary,
} from './loadStatsSelectors';
import type {
  LoadStatsPersistedData,
  LoadStatsReadResult,
  LoadStatsSaveInput,
  LoadStatsSaveResult,
  LoadStatsSelection,
} from './loadStatsTypes';

export const LOAD_STATS_COLLECTION = 'loadStatsShifts';

export type LoadStatsDocumentSnapshot = Readonly<{
  exists: boolean;
  data?: LoadStatsPersistedData;
}>;

export type LoadStatsServiceAdapter = Readonly<{
  readDocument: (collectionName: string, documentId: string) => Promise<LoadStatsDocumentSnapshot>;
  writeDocument: (
    collectionName: string,
    documentId: string,
    payload: Record<string, unknown>,
    options: Readonly<{ merge: true; expectedRevision?: number }>,
  ) => Promise<void>;
  serverTimestamp: () => unknown;
}>;

export function createLoadStatsService(adapter: LoadStatsServiceAdapter) {
  async function readLoadStats(selectionInput: LoadStatsSelection): Promise<LoadStatsReadResult> {
    const selection = createLoadStatsSelection(selectionInput);
    const documentId = buildLoadStatsDocumentId(selection);
    const snapshot = await adapter.readDocument(LOAD_STATS_COLLECTION, documentId);
    if (!snapshot.exists) {
      return {
        status: 'not_submitted',
        selection,
        documentId,
        documentData: null,
        summary: createDefaultLoadStatsSummary(selection),
        error: null,
      };
    }
    const data = snapshot.data || {};
    if (!isSubmittedLoadStatsData(data, selection)) {
      return {
        status: 'error',
        selection,
        documentId,
        documentData: null,
        summary: createDefaultLoadStatsSummary(selection),
        error: new Error(`Load Stats document ${documentId} does not match its selection.`),
      };
    }
    return {
      status: 'submitted',
      selection,
      documentId,
      documentData: data,
      summary: normalizeLoadStatsSummary(data, selection),
      error: null,
    };
  }

  async function saveLoadStats(input: LoadStatsSaveInput): Promise<LoadStatsSaveResult> {
    const selection = createLoadStatsSelection(input.selection);
    const documentId = buildLoadStatsDocumentId(selection);
    const payload = buildLoadStatsSavePayload({
      ...input,
      selection,
      updatedAt: adapter.serverTimestamp(),
    });
    await adapter.writeDocument(LOAD_STATS_COLLECTION, documentId, payload, { merge: true, expectedRevision: input.expectedRevision ?? 0 });
    return Object.freeze({ selection, documentId });
  }

  return Object.freeze({ readLoadStats, saveLoadStats });
}
