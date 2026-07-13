import { EquipmentIdentifierMatch, normalizeEquipmentIdentifier } from './equipmentIdentifierUtils';

export type EquipmentLookupRow = 'row_1' | 'row_2';

export type EquipmentLookupState<T> = {
  raw: string;
  normalized: string;
  loading: boolean;
  matches: EquipmentIdentifierMatch<T>[];
  error: string;
  noResult: boolean;
  lastSearchedIdentifier: string;
  requestSequence: number;
};

export function createEquipmentLookupState<T>(): EquipmentLookupState<T> {
  return {
    raw: '',
    normalized: '',
    loading: false,
    matches: [],
    error: '',
    noResult: false,
    lastSearchedIdentifier: '',
    requestSequence: 0,
  };
}

export function updateEquipmentLookupInput<T>(state: EquipmentLookupState<T>, raw: string): EquipmentLookupState<T> {
  return {
    ...state,
    raw,
    normalized: normalizeEquipmentIdentifier(raw),
    loading: false,
    matches: [],
    error: '',
    noResult: false,
    requestSequence: state.requestSequence + 1,
  };
}

export function clearEquipmentLookupState<T>(state: EquipmentLookupState<T>): EquipmentLookupState<T> {
  return { ...createEquipmentLookupState<T>(), requestSequence: state.requestSequence + 1 };
}

export function shouldRunEquipmentLookup(state: EquipmentLookupState<unknown>, raw: string): boolean {
  const normalized = normalizeEquipmentIdentifier(raw);
  return Boolean(normalized) && normalized !== state.lastSearchedIdentifier;
}

export function shouldCommitEquipmentLookupResponse(latestSequence: number, responseSequence: number): boolean {
  return latestSequence === responseSequence;
}

export function acceptEquipmentScan(locked: boolean, raw: string): { accepted: boolean; locked: boolean; value: string } {
  const value = String(raw || '').trim();
  if (locked || !value) return { accepted: false, locked, value: '' };
  return { accepted: true, locked: true, value };
}

export function applyEquipmentScanToRows<T>(
  rows: Record<EquipmentLookupRow, EquipmentLookupState<T>>,
  target: EquipmentLookupRow,
  value: string,
): Record<EquipmentLookupRow, EquipmentLookupState<T>> {
  return { ...rows, [target]: updateEquipmentLookupInput(rows[target], value) };
}
