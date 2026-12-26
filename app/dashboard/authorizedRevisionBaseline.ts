import type { DashboardCoverageProjection } from './dashboardCoverageService';

export type VerifiedRevisionBaseline = Readonly<{
  scopeKey: string;
  revisions: Readonly<Record<string, number>>;
}>;

/** Combine only verified server projections for the same authenticated scope.
 * Missing dates are never silently interpreted as a zero revision.
 */
export function mergeVerifiedRevisionBaseline(
  existing: VerifiedRevisionBaseline | null,
  projection: Pick<DashboardCoverageProjection, 'scopeKey' | 'eventRevision' | 'authorizedSlots'>,
): VerifiedRevisionBaseline {
  const expectedDates = new Set(projection.authorizedSlots.map(slot => slot.date));
  const revisions = projection.eventRevision;
  if (!projection.scopeKey || expectedDates.size !== Object.keys(revisions).length
    || [...expectedDates].some(date => !Number.isSafeInteger(revisions[date]) || revisions[date] < 0)
    || Object.keys(revisions).some(date => !expectedDates.has(date))) {
    throw new Error('Dashboard revision evidence is incomplete.');
  }
  const previous = existing?.scopeKey === projection.scopeKey ? existing.revisions : {};
  const merged: Record<string, number> = { ...previous };
  for (const [date, revision] of Object.entries(revisions)) {
    merged[date] = Math.max(merged[date] ?? 0, revision);
  }
  return { scopeKey: projection.scopeKey, revisions: merged };
}

export function verifiedRevisionDates(
  dates: readonly string[],
  baseline: VerifiedRevisionBaseline | null,
): string[] {
  if (!baseline) return [];
  return [...new Set(dates)].filter(date => Object.hasOwn(baseline.revisions, date));
}
