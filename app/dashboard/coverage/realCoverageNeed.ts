/** Current DutySync Coverage tiles. No minimum/ideal count can become demand. */
import { CC_AREA_ORDER, GC_AREA_ORDER } from '../../coverageSettings';
import type { LoadStatsGroupSummary } from '../../loadStats/loadStatsTypes';
import type { ManpowerDailyCoverage } from '../../manpower/manpowerOperationalService';

type Group = 'cc' | 'gc' | 'er';
const AREAS = { cc: CC_AREA_ORDER, gc: GC_AREA_ORDER, er: ['ER'] as const };

export type RealCoverageNeed = Readonly<{
  finalNeed: number | null;
  needByHours: number | null;
  chairNeed: number | null;
  needSource: 'chair_acting' | 'load_stats' | 'unavailable';
  provisional: boolean;
  gap: number | null;
  pendingReply: boolean;
}>;

/** Exact-schema, complete explicit input only; blanks never mean zero.
 * Same final rounding / GC combined CCRT floor as the server policy. */
export function completeHoursNeed(group: Group, data: LoadStatsGroupSummary | null | undefined): number | null {
  if (!data || data.group !== group || data.submissionStatus !== 'complete'
    || (typeof data.schemaVersion !== 'number' || !Number.isFinite(data.schemaVersion)) || (data.schemaVersion || 0) < 2) return null;
  const expected = AREAS[group];
  // A complete historical record is not automatically a verified record.
  // The protected save stamps exact input areas; projected blanks are ineligible.
  if (!Array.isArray(data.verifiedInputAreas) || !expected.every(area => data.verifiedInputAreas?.includes(area))) return null;
  let total = 0;
  for (const area of expected) {
    const row = data.areas?.[area];
    if (!row || !['active', 'closed', 'no_patients'].includes(String(row.operationalStatus || ''))
      || typeof row.hours !== 'number' || !Number.isFinite(row.hours) || row.hours < 0
      || typeof row.requiredStaff !== 'number' || !Number.isFinite(row.requiredStaff) || row.requiredStaff < 0
      || (row.operationalStatus === 'active' ? row.hours <= 0 : row.hours !== 0 || row.requiredStaff !== 0)) return null;
    total += row.requiredStaff;
  }
  if (group === 'gc') {
    const combined = (data.areas['Adult CCRT']?.requiredStaff || 0)
      + (data.areas['Peds CCRT']?.requiredStaff || 0);
    total += Math.max(0, 2 - combined);
  }
  const result = Math.ceil(total);
  return Number.isSafeInteger(result) && result >= 0 ? result : null;
}

export function selectRealCoverageNeed(input: {
  group: Group;
  dateKey: string;
  shift: 'DAY' | 'NIGHT';
  scheduled: number;
  loadStats: LoadStatsGroupSummary | null | undefined;
  operationalModel?: ManpowerDailyCoverage | null;
}): RealCoverageNeed {
  const { group, dateKey, shift, scheduled, loadStats, operationalModel } = input;
  const needByHours = loadStats?.date === dateKey && loadStats?.shift === shift
    ? completeHoursNeed(group, loadStats) : null;
  const exactModel = operationalModel?.dateKey === dateKey && operationalModel?.shift === shift
    && ['workday','non_workday','unknown'].includes(operationalModel.calendarStatus)
    ? operationalModel : null;
  const projected = exactModel?.areas?.[group];
  const chairNeed = exactModel?.calendarStatus !== 'unknown' && projected?.state === 'ready' && projected.source === 'department_chairperson'
    && typeof projected.value === 'number' && Number.isSafeInteger(projected.value) && projected.value >= 0
    ? projected.value : null;
  const certifiedHours = projected?.state === 'ready' && projected.source === 'load_stats'
    && typeof projected.value === 'number' && Number.isSafeInteger(projected.value) && projected.value >= 0
    ? projected.value : null;
  const provisionalHours = typeof projected?.hoursValue === 'number' && Number.isSafeInteger(projected.hoursValue) && projected.hoursValue >= 0 ? projected.hoursValue : null;
  // A fresh exact-slot server response is authoritative even when it rejects
  // workload proof. Do not resurrect a tampered/stale local row behind it.
  const eligibleLocalHours = exactModel ? null : needByHours;
  const finalNeed = chairNeed ?? certifiedHours ?? provisionalHours ?? eligibleLocalHours;
  const needSource = chairNeed !== null ? 'chair_acting' : finalNeed !== null ? 'load_stats' : 'unavailable';
  const scheduledValid = Number.isSafeInteger(scheduled) && scheduled >= 0;
  return Object.freeze({
    finalNeed,
    chairNeed,
    needByHours: certifiedHours ?? provisionalHours ?? eligibleLocalHours,
    needSource,
    provisional: needSource === 'load_stats' && certifiedHours === null,
    pendingReply: projected?.state === 'awaiting_reply',
    gap: scheduledValid && finalNeed !== null ? scheduled - finalNeed : null,
  });
}

/** Clinics counts are explicit entries, not hypothetical targets from Profile. */
export function explicitClinicNeed(data: LoadStatsGroupSummary | null | undefined, area: 'PFT' | 'PR' | 'BRONCH'): number | null {
  if (!data || data.group !== 'clinics' || data.explicitInputSchemaVersion !== 1
    || !Array.isArray(data.explicitAreas) || !data.explicitAreas.includes(area)) return null;
  const count = data.areas?.[area]?.patientCount;
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : null;
}

/**
 * Clinics staffing target uses the ACCEPTED protected Chair/Acting answer
 * for the exact CLINIC target date. Unanswered/invalid targets retain the
 * legacy explicit Load Stats fallback without modifying its stored values.
 * Never use patient counts or historical replies as a substitute for an
 * accepted request of another day.
 */
export function selectClinicStaffNeed(input: {
  dateKey: string;
  area: 'PFT' | 'PR' | 'BRONCH';
  model?: ManpowerDailyCoverage | null;
  loadStats?: LoadStatsGroupSummary | null;
}): Readonly<{ need: number | null; source: 'chair_acting' | 'load_stats' | 'unavailable' }> {
  const {dateKey,area,model,loadStats} = input;
  const clinic = model?.dateKey === dateKey && model.shift === 'DAY'
    && model.calendarStatus === 'workday' && model.clinicNeed?.dateKey === dateKey
    ? model.clinicNeed : null;
  const parts = clinic?.breakdown;
  const accepted = clinic?.state === 'ready' && clinic.source === 'department_chairperson'
    && parts && typeof clinic.value === 'number' && Number.isSafeInteger(clinic.value)
    && clinic.value >= 0
    && [parts.PFT,parts.PR,parts.BRONCH].every(value => Number.isSafeInteger(value) && value >= 0)
    && parts.PFT + parts.PR + parts.BRONCH === clinic.value;
  if (accepted && parts) return Object.freeze({need:parts[area],source:'chair_acting' as const});
  const fallback = explicitClinicNeed(loadStats?.date === dateKey && loadStats?.shift === 'CLINIC'
    ? loadStats : null,area);
  return Object.freeze({need:fallback,source:fallback === null ? 'unavailable' as const : 'load_stats' as const});
}
