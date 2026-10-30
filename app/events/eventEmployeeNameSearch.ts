import { normalizeIndexedEmployeeSearchId } from './eventQueryPagination';

export const EVENT_NAME_SEARCH_RESULT_LIMIT = 12;

export type EmployeeNameSearchResult = Readonly<{
  employeeId: string;
  employeeName: string;
}>;

// The projected directory already indexes fullNameKey. Do not scan raw
// employees or historical Event documents to resolve a name.
export function employeeNameSearchPrefix(value: unknown): string {
  const raw = String(value || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  if (raw.length < 2 || raw.length > 64 || /[\u0000-\u001f\u007f]/.test(raw)) return '';
  // Employee IDs are handled by the exact ID button, not a text prefix scan.
  if (/^\d+$/.test(raw)) return '';
  return raw;
}

export function normalizeEmployeeNameResult(documentId: string, raw: any): EmployeeNameSearchResult | null {
  const employeeId = normalizeIndexedEmployeeSearchId(raw?.employeeIdNormalized || raw?.employeeId);
  const employeeName = String(raw?.fullName || raw?.employeeName || '').normalize('NFKC').trim();
  if (!documentId || !employeeId || !employeeName) return null;
  return { employeeId, employeeName };
}
