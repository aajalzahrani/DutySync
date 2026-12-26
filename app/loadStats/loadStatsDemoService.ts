import { buildLoadStatsDocumentId, createLoadStatsSelection } from './loadStatsIdentity';
import { buildLoadStatsSavePayload, createDefaultLoadStatsSummary, isSubmittedLoadStatsData, normalizeLoadStatsSummary } from './loadStatsSelectors';
import type {
  LoadStatsPersistedData,
  LoadStatsReadResult,
  LoadStatsSaveInput,
  LoadStatsSelection,
} from './loadStatsTypes';

export type DemoLoadStatsStore = Readonly<Record<string, LoadStatsPersistedData | undefined>>;

export type DemoLoadStatsSaveRecord = Readonly<{
  selection: LoadStatsSelection;
  documentId: string;
  data: LoadStatsPersistedData;
}>;

export function readDemoLoadStats(
  store: DemoLoadStatsStore | null | undefined,
  selectionInput: LoadStatsSelection,
): LoadStatsReadResult {
  const selection = createLoadStatsSelection(selectionInput);
  const documentId = buildLoadStatsDocumentId(selection);
  const data = store?.[documentId];

  if (!data) {
    return {
      status: 'not_submitted',
      selection,
      documentId,
      documentData: null,
      summary: createDefaultLoadStatsSummary(selection),
      error: null,
    };
  }

  if (!isSubmittedLoadStatsData(data, selection)) {
    return {
      status: 'error',
      selection,
      documentId,
      documentData: null,
      summary: createDefaultLoadStatsSummary(selection),
      error: new Error(`Demo Load Stats document ${documentId} does not match its selection.`),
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

export function buildDemoLoadStatsSaveRecord(
  input: LoadStatsSaveInput,
  updatedAt = new Date().toISOString(),
): DemoLoadStatsSaveRecord {
  const selection = createLoadStatsSelection(input.selection);
  const documentId = buildLoadStatsDocumentId(selection);
  const data = buildLoadStatsSavePayload({
    ...input,
    selection,
    updatedAt,
  }) as LoadStatsPersistedData;
  return Object.freeze({ selection, documentId, data });
}
