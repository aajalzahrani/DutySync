export type EmployeeIdMatchStatus = 'matched_exact' | 'matched_numeric_alias' | 'ambiguous' | 'unmatched' | 'invalid';

export type EmployeeIdMatchResult = {
  status: EmployeeIdMatchStatus;
  canonicalEmployeeId: string | null;
  comparisonKey: string | null;
};

export function employeeIdText(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isSafeInteger(value)) return null;
    return value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 0 });
  }
  const text = String(value ?? '').trim();
  return text || null;
}

export function employeeIdComparisonKey(value: unknown): string | null {
  const text = employeeIdText(value);
  if (!text) return null;
  if (/^\d+$/.test(text)) return `numeric:${text.replace(/^0+(?=\d)/, '') || '0'}`;
  return `literal:${text.toUpperCase()}`;
}

export function employeeDirectoryDocumentId(value: unknown): string | null {
  const key = employeeIdComparisonKey(value);
  return key ? key.replace(/^(numeric|literal):/, '') : null;
}

export function buildEmployeeIdMatcher(canonicalIds: string[]) {
  const exact = new Map<string, string[]>();
  const aliases = new Map<string, string[]>();
  canonicalIds.forEach((value) => {
    const canonical = employeeIdText(value);
    const key = employeeIdComparisonKey(value);
    if (!canonical || !key) return;
    exact.set(canonical, [...new Set([...(exact.get(canonical) || []), canonical])]);
    aliases.set(key, [...new Set([...(aliases.get(key) || []), canonical])]);
  });
  return (value: unknown): EmployeeIdMatchResult => {
    const raw = employeeIdText(value);
    const key = employeeIdComparisonKey(value);
    if (!raw || !key) return { status: 'invalid', canonicalEmployeeId: null, comparisonKey: key };
    const exactCandidates = exact.get(raw) || [];
    if (exactCandidates.length === 1) return { status: 'matched_exact', canonicalEmployeeId: exactCandidates[0], comparisonKey: key };
    if (exactCandidates.length > 1) return { status: 'ambiguous', canonicalEmployeeId: null, comparisonKey: key };
    const candidates = aliases.get(key) || [];
    if (candidates.length === 1) return { status: /^\d+$/.test(raw) ? 'matched_numeric_alias' : 'matched_exact', canonicalEmployeeId: candidates[0], comparisonKey: key };
    if (candidates.length > 1) return { status: 'ambiguous', canonicalEmployeeId: null, comparisonKey: key };
    return { status: 'unmatched', canonicalEmployeeId: null, comparisonKey: key };
  };
}

export function canonicalizeEmployeeId(value: unknown, canonicalIds: string[]): EmployeeIdMatchResult {
  return buildEmployeeIdMatcher(canonicalIds)(value);
}
