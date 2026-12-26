import { canonicalEmployeeId } from '../employeeAccess';

export type ViewAsEmployeeSelection = Readonly<{ documentId: string; employeeId: string }>;

/** A document reference identifies the row; the personnel ID identifies its subject. */
export function resolveViewAsEmployeeSelection(target: any): ViewAsEmployeeSelection | null {
  if (!target || typeof target !== 'object') return null;
  const documentId = String(target.employeeDocumentId || target.documentId || target.id || '').trim();
  if (!documentId || documentId.includes('/')) return null;
  const candidates = [
    target.employeeIdNormalized,
    target.employeeId,
    target.employeeIdExact,
    target.staffProfile?.employeeId,
    target.orienteeProfileSummary?.employeeId,
    target.orienteeProfileSummary?.orienteeId,
  ];
  const resolved = new Set<string>();
  for (const candidate of candidates) {
    try {
      const employeeId = canonicalEmployeeId(candidate);
      if (employeeId) resolved.add(employeeId);
    } catch {
      // An outdated optional identifier must not mask another valid identifier.
    }
  }
  return resolved.size === 1 ? { documentId, employeeId: [...resolved][0] } : null;
}
