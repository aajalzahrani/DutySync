import type { SchedulingCapacityReport, SchedulingDraftGenerationResult } from "./schedulingCoreTypes";
import type { SchedulingFeasibilityReport } from "./schedulingFeasibilityReport";
import { validateSchedulingPeriod } from "./schedulingPeriodUtils";

export type ScheduleBuilderPrimaryAction =
  | "use_period"
  | "sync_staff"
  | "prepare_staff"
  | "plan_demand"
  | "review_availability"
  | "run_capacity"
  | "fix_blockers"
  | "generate_draft"
  | "save_draft"
  | "publish_schedule";

export interface ScheduleBuilderStaffSummary {
  totalProfiles: number;
  readyProfiles: number;
  missingAssignedTeam: number;
  missingScheduleType: number;
  unknownRamadanCategory: number;
  inactiveStaff: number;
}

export interface ScheduleBuilderDemandSummary {
  demandSlots: number;
  areasCovered: number;
  shiftsCovered: number;
  missingOrInvalidCount: number;
}

export interface ScheduleBuilderAvailabilitySummary {
  unavailableStaff: number;
  employeeExceptions: number;
  codeExceptions: number;
  periodOverrides: number;
}

export interface ScheduleBuilderVisibleModel {
  periodValid: boolean;
  periodIssues: string[];
  staff: ScheduleBuilderStaffSummary;
  demand: ScheduleBuilderDemandSummary;
  availability: ScheduleBuilderAvailabilitySummary;
  capacity: SchedulingCapacityReport | null;
  feasibility: SchedulingFeasibilityReport | null;
  draft: SchedulingDraftGenerationResult | null;
  draftSaved: boolean;
  primaryAction: ScheduleBuilderPrimaryAction;
  primaryActionLabel: string;
  canGenerateDraft: boolean;
  oldAdvancedToolsAreMainFlow: false;
}

function primaryLabel(action: ScheduleBuilderPrimaryAction): string {
  switch (action) {
    case "use_period":
      return "Use Period";
    case "sync_staff":
      return "Sync Staff from Directory";
    case "prepare_staff":
      return "Prepare Staff";
    case "plan_demand":
      return "Plan Demand";
    case "review_availability":
      return "Review Availability";
    case "run_capacity":
      return "Run Capacity Report";
    case "fix_blockers":
      return "Fix Blockers";
    case "generate_draft":
      return "Generate Draft Schedule";
    case "save_draft":
      return "Save Draft";
    case "publish_schedule":
      return "Publish Schedule";
    default:
      return "Continue";
  }
}

export function buildScheduleBuilderVisibleModel(input: {
  startDate: string;
  endDate: string;
  staff: ScheduleBuilderStaffSummary;
  demand: ScheduleBuilderDemandSummary;
  availability: ScheduleBuilderAvailabilitySummary;
  capacity: SchedulingCapacityReport | null;
  feasibility: SchedulingFeasibilityReport | null;
  draft: SchedulingDraftGenerationResult | null;
  draftSaved: boolean;
}): ScheduleBuilderVisibleModel {
  const periodIssues = validateSchedulingPeriod({ startDate: input.startDate, endDate: input.endDate });
  const periodValid = periodIssues.length === 0;
  const staffMissing = input.staff.totalProfiles === 0;
  const staffNeedsReview =
    input.staff.missingAssignedTeam > 0 ||
    input.staff.missingScheduleType > 0 ||
    input.staff.readyProfiles === 0;
  const demandMissing = input.demand.demandSlots === 0 || input.demand.missingOrInvalidCount > 0;
  const hasHardBlockers = Boolean(input.feasibility?.blockers.length);

  const primaryAction: ScheduleBuilderPrimaryAction = !periodValid
    ? "use_period"
    : staffMissing
      ? "sync_staff"
      : staffNeedsReview
        ? "prepare_staff"
        : demandMissing
          ? "plan_demand"
          : !input.capacity
            ? "run_capacity"
            : hasHardBlockers
              ? "fix_blockers"
              : !input.draft
                ? "generate_draft"
                : !input.draftSaved
                  ? "save_draft"
                  : "publish_schedule";

  return {
    periodValid,
    periodIssues,
    staff: input.staff,
    demand: input.demand,
    availability: input.availability,
    capacity: input.capacity,
    feasibility: input.feasibility,
    draft: input.draft,
    draftSaved: input.draftSaved,
    primaryAction,
    primaryActionLabel: primaryLabel(primaryAction),
    canGenerateDraft: periodValid && !staffMissing && !staffNeedsReview && !demandMissing && Boolean(input.capacity) && !hasHardBlockers,
    oldAdvancedToolsAreMainFlow: false,
  };
}
