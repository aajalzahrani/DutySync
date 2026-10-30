/**
 * Shared Dashboard projection for an exact server-validated Manpower Needed
 * source. It NEVER silently switches to Ideal when the source is missing.
 * This module is deliberately not called from the live Dashboard until the
 * unified production gate has verified official calendar and request routing.
 */
export const MANPOWER_DASHBOARD_ENABLED = true as boolean;

export type OperationalNeedProjection = Readonly<{
  state: 'ready' | 'upcoming' | 'awaiting_reply' | 'incomplete' | 'unresolved';
  source: 'department_chairperson' | 'load_stats' | 'none';
  value?: number;
  reason?: string;
}>;

export type OperationalCoverageResult = Readonly<{
  state: 'ready' | 'unavailable';
  source: 'department_chairperson' | 'load_stats' | 'none';
  finalNeed: number | null;
  gap: number | null;
  status: OperationalNeedProjection['state'];
}>;

/** The caller must use the same counted-staff value as the existing selector. */
export function projectOperationalCoverage(
  countedStaff: number,
  projection: OperationalNeedProjection | null | undefined,
): OperationalCoverageResult {
  const staffValid = Number.isFinite(countedStaff) && countedStaff >= 0;
  const need = projection?.value;
  if (!staffValid || !projection || projection.state !== 'ready'
    || (projection.source !== 'department_chairperson' && projection.source !== 'load_stats')
    || typeof need !== 'number' || !Number.isSafeInteger(need) || need < 0) {
    return Object.freeze({
      state: 'unavailable', source: 'none', finalNeed: null, gap: null,
      status: projection?.state || 'unresolved',
    });
  }
  return Object.freeze({state:'ready',source:projection.source,
    finalNeed:need,gap:countedStaff - need,status:'ready'});
}
