import { listAvailabilityDateRange } from "./availabilityRangeEvaluator";
import type { SchedulingDemandRequirement, SchedulingDemandShift } from "./schedulingDemandTypes";

export type SchedulingDemandTemplateKind = "weekday" | "weekend" | "ramadan" | "holiday" | "custom";

export interface SchedulingDemandTemplateSlot {
  shift: SchedulingDemandShift;
  homeGroup: string;
  requiredCount: number;
  minimumCount: number;
  preferredCount?: number;
  codeId?: string;
  areaId?: string;
  skillIds?: readonly string[];
}

export interface SchedulingDemandTemplate {
  id: string;
  kind: SchedulingDemandTemplateKind;
  label: string;
  slots: readonly SchedulingDemandTemplateSlot[];
}

export interface ExpandSchedulingDemandTemplateInput {
  template: SchedulingDemandTemplate;
  startDate: string;
  endDate: string;
}

function isWeekend(date: string): boolean {
  const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return day === 5 || day === 6;
}

function shouldApplyTemplate(kind: SchedulingDemandTemplateKind, date: string): boolean {
  if (kind === "weekday") return !isWeekend(date);
  if (kind === "weekend") return isWeekend(date);
  return true;
}

export function expandSchedulingDemandTemplate(
  input: ExpandSchedulingDemandTemplateInput,
): SchedulingDemandRequirement[] {
  const dates = listAvailabilityDateRange(input.startDate, input.endDate);
  const requirements: SchedulingDemandRequirement[] = [];

  for (const date of dates) {
    if (!shouldApplyTemplate(input.template.kind, date)) continue;

    input.template.slots.forEach((slot, index) => {
      requirements.push({
        id: `${input.template.id}-${date}-${index + 1}`,
        date,
        shift: slot.shift,
        homeGroup: slot.homeGroup,
        requiredCount: slot.requiredCount,
        minimumCount: slot.minimumCount,
        preferredCount: slot.preferredCount,
        codeId: slot.codeId,
        areaId: slot.areaId,
        skillIds: slot.skillIds,
        priority: "required",
      });
    });
  }

  return requirements;
}
