/** Date-only plan window; the server remains authoritative. */
function dateOf(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? parsed : null;
}
export function shiftAssessmentDate(value: string, days: number): string {
  const date = dateOf(value);
  if (!date || !Number.isInteger(days) || Math.abs(days) > 365) return '';
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function assessmentDateWithinWindow(planned: string, actual: string, today: string): boolean {
  const before = shiftAssessmentDate(planned, -2), after = shiftAssessmentDate(planned, 2);
  return !!before && !!dateOf(actual) && !!dateOf(today) && actual >= before && actual <= after && actual <= today;
}
export function assessmentLocalDate(value: string): Date | undefined {
  const iso = dateOf(value);
  if (!iso) return undefined;
  return new Date(iso.getUTCFullYear(), iso.getUTCMonth(), iso.getUTCDate(), 12);
}
export function assessmentDateKey(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`;
}
