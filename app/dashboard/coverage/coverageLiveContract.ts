import type { SelectedCoverageTile } from './coverageTypes';

/** One same-slot snapshot drives the exterior and an already open detail. */
export function synchronizeCoverageDetail(selected: SelectedCoverageTile, updated: SelectedCoverageTile): SelectedCoverageTile {
  if (selected.date !== updated.date || selected.shift !== updated.shift || selected.area !== updated.area) return selected;
  const currentFields = Object.fromEntries(Object.keys(updated).map(key => [key, (selected as any)[key]]));
  if (JSON.stringify(currentFields) === JSON.stringify(updated)) return selected;
  return {...selected, ...updated,
    gap: typeof updated.finalNeed === 'number' ? updated.value - updated.finalNeed : null};
}

export function formatWorkloadHours(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString('en-US', {maximumFractionDigits: 20}) : '—';
}
