import { dateRange } from './schedulingLeave';
import type { CoverageAdjustment, CoverageRange, DailyCoverageRequirement, IsoDate, SchedulingIssue, SchedulingShift } from './schedulingBusinessTypes';

export function normalizeCoverageRanges(records: Array<Record<string, any>>): CoverageRange[] {
  return records.flatMap((record) => {
    if (!record.unit || (record.workforceGroup !== 'CC' && record.workforceGroup !== 'GC')) return [];
    const dayMinimum = Math.max(0, Number(record.dayMinimum || 0));
    const dayMaximum = Math.max(dayMinimum, Number(record.dayMaximum ?? dayMinimum));
    const nightMinimum = Math.max(0, Number(record.nightMinimum || 0));
    const nightMaximum = Math.max(nightMinimum, Number(record.nightMaximum ?? nightMinimum));
    return [{ coverageId: String(record.coverageId || `${record.workforceGroup}:${record.unit}`), workforceGroup: record.workforceGroup, unit: String(record.unit), dayMinimum, dayMaximum, nightMinimum, nightMaximum }];
  });
}

export function normalizeCoverageAdjustments(records: Array<Record<string, any>>): CoverageAdjustment[] {
  return records.flatMap((record) => {
    if (record.active === false || record.recordKind && record.recordKind !== 'coverageAdjustment') return [];
    if (!record.startDate || !record.endDate || !record.unit || (record.workforceGroup !== 'CC' && record.workforceGroup !== 'GC')) return [];
    return [{
      adjustmentId: String(record.adjustmentId || record.id || 'adjustment'),
      startDate: String(record.startDate), endDate: String(record.endDate), workforceGroup: record.workforceGroup,
      unit: String(record.unit), shift: record.shift === 'Day' || record.shift === 'Night' ? record.shift : 'Both',
      adjustedMinimum: Math.max(0, Number(record.adjustedMinimum || 0)),
      adjustedMaximum: Math.max(Number(record.adjustedMinimum || 0), Number(record.adjustedMaximum ?? record.adjustedMinimum ?? 0)),
      reason: String(record.reason || 'Temporary coverage change'), notes: record.notes == null ? null : String(record.notes), active: true,
      createdBy: record.createdBy == null ? null : String(record.createdBy), createdAt: record.createdAt ?? null,
      updatedBy: record.updatedBy == null ? null : String(record.updatedBy), updatedAt: record.updatedAt ?? null,
    }];
  });
}

export function validateCoverageAdjustments(adjustments: CoverageAdjustment[]): SchedulingIssue[] {
  const issues: SchedulingIssue[] = [];
  const active = adjustments.filter((item) => item.active);
  for (let left = 0; left < active.length; left += 1) {
    for (let right = left + 1; right < active.length; right += 1) {
      const a = active[left]; const b = active[right];
      if (a.workforceGroup !== b.workforceGroup || a.unit !== b.unit || a.endDate < b.startDate || b.endDate < a.startDate) continue;
      if (a.shift !== 'Both' && b.shift !== 'Both' && a.shift !== b.shift) continue;
      issues.push({ issueId: `coverage-overlap:${a.adjustmentId}:${b.adjustmentId}`, severity: 'blocker', title: `Two temporary changes overlap for ${a.unit}.`, explanation: `${a.reason} and ${b.reason} cover the same dates and shift. Choose one effective change.`, actionLabel: 'Review Coverage Needed', step: 4, date: a.startDate, shift: a.shift === 'Both' ? null : a.shift, unit: a.unit, employeeId: null });
    }
  }
  return issues;
}

export function buildDailyCoverageRequirements(input: { startDate: IsoDate; endDate: IsoDate; ranges: CoverageRange[]; adjustments: CoverageAdjustment[] }): DailyCoverageRequirement[] {
  const result: DailyCoverageRequirement[] = [];
  dateRange(input.startDate, input.endDate).forEach((date) => input.ranges.forEach((range) => (['Day', 'Night'] as SchedulingShift[]).forEach((shift) => {
    const adjustment = input.adjustments.find((item) => item.active && item.workforceGroup === range.workforceGroup && item.unit === range.unit && date >= item.startDate && date <= item.endDate && (item.shift === 'Both' || item.shift === shift));
    const baseMinimum = shift === 'Day' ? range.dayMinimum : range.nightMinimum;
    const baseMaximum = shift === 'Day' ? range.dayMaximum : range.nightMaximum;
    result.push({ requirementId: `${date}:${shift}:${range.workforceGroup}:${range.unit}`, date, shift, workforceGroup: range.workforceGroup, unit: range.unit, minimum: adjustment?.adjustedMinimum ?? baseMinimum, maximum: adjustment?.adjustedMaximum ?? baseMaximum, effectiveAdjustmentId: adjustment?.adjustmentId || null });
  })));
  return result;
}
