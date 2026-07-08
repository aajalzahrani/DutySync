export type SchedulingDemandShift = "day" | "evening" | "night" | "custom";

export type SchedulingDemandPriority = "required" | "preferred" | "optional";

export interface SchedulingDemandRequirement {
  id: string;
  date: string;
  shift: SchedulingDemandShift;
  homeGroup: string;
  requiredCount: number;
  minimumCount: number;
  preferredCount?: number;
  codeId?: string;
  areaId?: string;
  skillIds?: readonly string[];
  priority: SchedulingDemandPriority;
  note?: string;
}

export interface SchedulingDemandPlan {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  requirements: readonly SchedulingDemandRequirement[];
}

export interface SchedulingDemandSummary {
  totalRequirements: number;
  totalRequiredCount: number;
  totalMinimumCount: number;
  totalPreferredCount: number;
  uniqueDates: number;
  uniqueHomeGroups: number;
  uniqueAreas: number;
  uniqueCodes: number;
}

export function summarizeSchedulingDemandPlan(plan: SchedulingDemandPlan): SchedulingDemandSummary {
  const uniqueDates = new Set(plan.requirements.map((requirement) => requirement.date));
  const uniqueHomeGroups = new Set(plan.requirements.map((requirement) => requirement.homeGroup));
  const uniqueAreas = new Set(
    plan.requirements.map((requirement) => requirement.areaId).filter((value): value is string => Boolean(value)),
  );
  const uniqueCodes = new Set(
    plan.requirements.map((requirement) => requirement.codeId).filter((value): value is string => Boolean(value)),
  );

  return {
    totalRequirements: plan.requirements.length,
    totalRequiredCount: plan.requirements.reduce((sum, requirement) => sum + requirement.requiredCount, 0),
    totalMinimumCount: plan.requirements.reduce((sum, requirement) => sum + requirement.minimumCount, 0),
    totalPreferredCount: plan.requirements.reduce(
      (sum, requirement) => sum + (requirement.preferredCount ?? requirement.requiredCount),
      0,
    ),
    uniqueDates: uniqueDates.size,
    uniqueHomeGroups: uniqueHomeGroups.size,
    uniqueAreas: uniqueAreas.size,
    uniqueCodes: uniqueCodes.size,
  };
}
