import { buildScheduleBuilderVisibleModel } from "./scheduleBuilderModel";
import type { SchedulingCapacityReport, SchedulingDraftGenerationResult } from "./schedulingCoreTypes";
import { buildSchedulingFeasibilityReport } from "./schedulingFeasibilityReport";

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(`Schedule Builder model smoke test failed: ${message}`);
}

const baseStaff = {
  totalProfiles: 2,
  readyProfiles: 2,
  missingAssignedTeam: 0,
  missingScheduleType: 0,
  unknownRamadanCategory: 0,
  inactiveStaff: 0,
};

const baseDemand = { demandSlots: 1, areasCovered: 1, shiftsCovered: 1, missingOrInvalidCount: 0 };
const baseAvailability = { unavailableStaff: 0, employeeExceptions: 0, codeExceptions: 0, periodOverrides: 0 };
const okCapacity: SchedulingCapacityReport = {
  slots: [],
  totalRequiredCount: 1,
  totalAvailableCandidates: 2,
  okSlots: 1,
  shortSlots: 0,
  surplusSlots: 0,
  blockedSlots: 0,
  missingDataSlots: 0,
  totalShortageCount: 0,
  profileIssues: [],
};
const draft: SchedulingDraftGenerationResult = {
  assignments: [{ assignmentId: "a1", date: "2026-07-10", shift: "Day", area: "CC", code: "D1", employeeId: "010044", employeeName: "Staff" }],
  unfilledSlots: [],
  warnings: [],
  violations: [],
  fairnessSummary: { assignedEmployees: 1, maxAssignments: 1, minAssignments: 1 },
  targetHourSummary: { "010044": 12 },
  coverageSummary: { totalDemandSlots: 1, totalRequiredCount: 1, totalAssignments: 1, unfilledSlotCount: 0 },
};

export function runScheduleBuilderModelSmokeTest(): void {
  const invalid = buildScheduleBuilderVisibleModel({
    startDate: "",
    endDate: "2026-07-10",
    staff: baseStaff,
    demand: baseDemand,
    availability: baseAvailability,
    capacity: null,
    feasibility: null,
    draft: null,
    draftSaved: false,
  });
  assert(invalid.primaryAction === "use_period", "invalid period should ask for Use Period.");

  const missingStaff = buildScheduleBuilderVisibleModel({
    startDate: "2026-07-10",
    endDate: "2026-07-11",
    staff: { ...baseStaff, totalProfiles: 0, readyProfiles: 0 },
    demand: baseDemand,
    availability: baseAvailability,
    capacity: null,
    feasibility: null,
    draft: null,
    draftSaved: false,
  });
  assert(missingStaff.primaryAction === "sync_staff", "missing staff should ask to sync staff.");

  const demandMissing = buildScheduleBuilderVisibleModel({
    startDate: "2026-07-10",
    endDate: "2026-07-11",
    staff: baseStaff,
    demand: { ...baseDemand, demandSlots: 0 },
    availability: baseAvailability,
    capacity: null,
    feasibility: null,
    draft: null,
    draftSaved: false,
  });
  assert(demandMissing.primaryAction === "plan_demand", "missing demand should ask to plan demand.");

  const runCapacity = buildScheduleBuilderVisibleModel({
    startDate: "2026-07-10",
    endDate: "2026-07-11",
    staff: baseStaff,
    demand: baseDemand,
    availability: baseAvailability,
    capacity: null,
    feasibility: null,
    draft: null,
    draftSaved: false,
  });
  assert(runCapacity.primaryAction === "run_capacity", "ready inputs should ask to run capacity.");

  const feasibility = buildSchedulingFeasibilityReport(okCapacity);
  const generate = buildScheduleBuilderVisibleModel({
    startDate: "2026-07-10",
    endDate: "2026-07-11",
    staff: baseStaff,
    demand: baseDemand,
    availability: baseAvailability,
    capacity: okCapacity,
    feasibility,
    draft: null,
    draftSaved: false,
  });
  assert(generate.primaryAction === "generate_draft", "capacity without blockers should allow draft generation.");
  assert(generate.oldAdvancedToolsAreMainFlow === false, "old advanced tools must not be main flow.");

  const save = buildScheduleBuilderVisibleModel({
    startDate: "2026-07-10",
    endDate: "2026-07-11",
    staff: baseStaff,
    demand: baseDemand,
    availability: baseAvailability,
    capacity: okCapacity,
    feasibility,
    draft,
    draftSaved: false,
  });
  assert(save.primaryAction === "save_draft", "generated draft should ask to save.");
  assert(save.draft?.assignments[0]?.employeeId === "010044", "leading-zero employee ID should be preserved.");

  const blockedCapacity = { ...okCapacity, blockedSlots: 1 };
  const blocked = buildScheduleBuilderVisibleModel({
    startDate: "2026-07-10",
    endDate: "2026-07-11",
    staff: baseStaff,
    demand: baseDemand,
    availability: baseAvailability,
    capacity: blockedCapacity,
    feasibility: buildSchedulingFeasibilityReport(blockedCapacity),
    draft: null,
    draftSaved: false,
  });
  assert(blocked.primaryAction === "fix_blockers", "blocked capacity should recommend fixing blockers.");
}
