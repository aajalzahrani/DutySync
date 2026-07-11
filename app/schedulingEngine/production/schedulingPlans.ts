import { dateRange, overlapDateRange } from './schedulingLeave';
import type { IsoDate, OtherPlan, OtherPlanSegment, SchedulingShift } from './schedulingBusinessTypes';

function textList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item || '').trim()).filter(Boolean) : [];
}

export function validateOtherPlan(plan: OtherPlan, periodStart: IsoDate, periodEnd: IsoDate): string[] {
  const issues: string[] = [];
  if (!String(plan.employeeId || '').trim()) issues.push('Select an employee so the plan has a scheduling subject.');
  if (!String(plan.title || '').trim()) issues.push('Name the plan so its segments can be reviewed together.');
  if (!String(plan.reason || '').trim()) issues.push('Choose a structured operational reason.');
  if (!plan.segments.length) issues.push('Add at least one segment; an empty plan has no scheduling effect.');
  if (!plan.active && !plan.segments.some((segment) => segment.active)) issues.push('An inactive plan with no active segment has no scheduling effect.');
  plan.segments.forEach((segment, index) => {
    const label = `Segment ${index + 1}`;
    if (!dateRange(segment.startDate, segment.endDate).length) issues.push(`${label}: end date must be on or after the start date.`);
    if (segment.startDate > periodEnd || segment.endDate < periodStart) issues.push(`${label}: choose dates that overlap the selected schedule period.`);
    if (segment.effectType === 'CAPACITY_REDUCTION' && !((segment.deductedHours || 0) > 0 || (segment.deductedShifts || 0) > 0)) issues.push(`${label}: enter positive reduction hours or shifts.`);
    if (segment.effectType === 'CODE_RESTRICTION' && !segment.affectedCodes.length && !segment.affectedAreas.length) issues.push(`${label}: select at least one code or Unit so the restriction has an effect.`);
    if (segment.effectType === 'SHIFT_RESTRICTION' && !['Day', 'Night', 'Both'].includes(segment.shift)) issues.push(`${label}: select Day, Night, or Both.`);
    if (segment.effectType === 'FULL_EXCLUSION' && segment.shift !== 'Both') issues.push(`${label}: Full Exclusion applies to the full calendar day. Use Shift Restriction for Day-only or Night-only limits.`);
  });
  return issues;
}
export function normalizeOtherPlans(records: Array<Record<string, any>>, periodStart: IsoDate, periodEnd: IsoDate): OtherPlan[] {
  return records.flatMap((record) => {
    const employeeId = String(record.employeeId || '').trim();
    const rawSegments = Array.isArray(record.segments) ? record.segments : [];
    if (!employeeId || record.active === false || record.recordKind && record.recordKind !== 'otherPlan') return [];
    const segments: OtherPlanSegment[] = rawSegments.flatMap((segment: any, index: number) => {
      const startDate = String(segment.startDate || '').slice(0, 10);
      const endDate = String(segment.endDate || '').slice(0, 10);
      const effectType = String(segment.effectType || '').toUpperCase();
      if (!dateRange(startDate, endDate).length || startDate > periodEnd || endDate < periodStart) return [];
      if (!['FULL_EXCLUSION', 'CAPACITY_REDUCTION', 'CODE_RESTRICTION', 'SHIFT_RESTRICTION'].includes(effectType)) return [];
      return [{
        segmentId: String(segment.segmentId || `${record.id || record.planId || 'plan'}:${index}`),
        startDate,
        endDate,
        shift: effectType === 'FULL_EXCLUSION' ? 'Both' : segment.shift === 'Day' || segment.shift === 'Night' ? segment.shift : 'Both',
        effectType: effectType as OtherPlanSegment['effectType'],
        deductedHours: typeof segment.deductedHours === 'number' ? Math.max(0, segment.deductedHours) : null,
        deductedShifts: typeof segment.deductedShifts === 'number' ? Math.max(0, segment.deductedShifts) : null,
        affectedCodes: textList(segment.affectedCodes),
        affectedAreas: textList(segment.affectedAreas),
        notes: segment.notes == null ? null : String(segment.notes),
        active: segment.active !== false,
      }];
    });
    return segments.length ? [{
      planId: String(record.planId || record.id || `plan:${employeeId}`),
      employeeId,
      title: String(record.title || 'Other plan'),
      reason: String(record.reason || 'Operational plan'),
      details: String(record.details || ''),
      active: true,
      segments,
      createdBy: record.createdBy == null ? null : String(record.createdBy),
      createdAt: record.createdAt ?? null,
      updatedBy: record.updatedBy == null ? null : String(record.updatedBy),
      updatedAt: record.updatedAt ?? null,
    }] : [];
  });
}

export function calculateOtherPlanHours(input: {
  plans: OtherPlan[];
  employeeId: string;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  dailyTargetHours: number;
  shiftDurationHours: number;
}): number {
  const excludedDates = new Set<IsoDate>();
  let explicitReduction = 0;
  input.plans.filter((plan) => plan.employeeId === input.employeeId && plan.active).forEach((plan) => {
    plan.segments.filter((segment) => segment.active).forEach((segment) => {
      if (segment.effectType === 'FULL_EXCLUSION') {
        overlapDateRange(segment.startDate, segment.endDate, input.periodStart, input.periodEnd).forEach((date) => excludedDates.add(date));
      } else if (segment.effectType === 'CAPACITY_REDUCTION') {
        explicitReduction += segment.deductedHours ?? (segment.deductedShifts ?? 0) * input.shiftDurationHours;
      }
    });
  });
  return Math.max(0, excludedDates.size * input.dailyTargetHours + explicitReduction);
}

export function planBlocksAssignment(input: {
  plans: OtherPlan[];
  employeeId: string;
  date: IsoDate;
  shift: SchedulingShift;
  code: string;
  unit: string;
}): string | null {
  for (const plan of input.plans) {
    if (!plan.active || plan.employeeId !== input.employeeId) continue;
    for (const segment of plan.segments) {
      if (!segment.active || input.date < segment.startDate || input.date > segment.endDate) continue;
      if (segment.effectType === 'FULL_EXCLUSION') return `${plan.title}: full exclusion`;
      if (segment.shift !== 'Both' && segment.shift !== input.shift) continue;
      if (segment.effectType === 'SHIFT_RESTRICTION') return `${plan.title}: ${input.shift} restriction`;
      if (segment.effectType === 'CODE_RESTRICTION' && (segment.affectedCodes.includes(input.code) || segment.affectedAreas.includes(input.unit))) {
        return `${plan.title}: code or area restriction`;
      }
    }
  }
  return null;
}

export function findOverlappingPlanSegments(plans: OtherPlan[]): string[] {
  const warnings: string[] = [];
  plans.forEach((plan) => {
    const segments = plan.segments.filter((item) => item.active).sort((a, b) => a.startDate.localeCompare(b.startDate));
    for (let index = 1; index < segments.length; index += 1) {
      if (segments[index].startDate <= segments[index - 1].endDate) warnings.push(`${plan.title} has overlapping segments that were normalized without duplicate deduction.`);
    }
  });
  return warnings;
}
