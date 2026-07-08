import { expandSchedulingDemandTemplate, type SchedulingDemandTemplate } from "./schedulingDemandTemplates";
import { summarizeSchedulingDemandPlan, type SchedulingDemandPlan } from "./schedulingDemandTypes";
import { validateSchedulingDemandPlan } from "./schedulingDemandValidator";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Scheduling demand smoke test failed: ${message}`);
  }
}

export function runSchedulingDemandSmokeTest() {
  const template: SchedulingDemandTemplate = {
    id: "weekday-cc",
    kind: "weekday",
    label: "Weekday Critical Care",
    slots: [
      {
        shift: "day",
        homeGroup: "CC_SHIFTS",
        requiredCount: 3,
        minimumCount: 2,
        preferredCount: 4,
        codeId: "ICU",
        areaId: "AREA-ICU",
      },
    ],
  };

  const requirements = expandSchedulingDemandTemplate({
    template,
    startDate: "2026-07-12",
    endDate: "2026-07-16",
  });

  const plan: SchedulingDemandPlan = {
    id: "plan-001",
    label: "Demand smoke plan",
    startDate: "2026-07-12",
    endDate: "2026-07-16",
    requirements,
  };

  const summary = summarizeSchedulingDemandPlan(plan);
  const validation = validateSchedulingDemandPlan(plan);

  assert(requirements.length === 5, "Should expand five weekday demand rows for this range.");
  assert(summary.totalRequirements === 5, "Should count demand requirements.");
  assert(summary.totalRequiredCount === 15, "Should sum required count.");
  assert(summary.totalMinimumCount === 10, "Should sum minimum count.");
  assert(summary.totalPreferredCount === 20, "Should sum preferred count.");
  assert(summary.uniqueHomeGroups === 1, "Should count one home group.");
  assert(validation.canProceedToAnalyzer, "Valid demand should proceed to analyzer.");
  assert(validation.blockingIssues.length === 0, "Valid demand should have no blocking issues.");

  const brokenPlan: SchedulingDemandPlan = {
    ...plan,
    requirements: [
      {
        id: "broken-001",
        date: "2026-07-12",
        shift: "day",
        homeGroup: "",
        requiredCount: 1,
        minimumCount: 2,
        priority: "required",
      },
    ],
  };

  const brokenValidation = validateSchedulingDemandPlan(brokenPlan);
  assert(!brokenValidation.canProceedToAnalyzer, "Broken demand should not proceed to analyzer.");
  assert(brokenValidation.blockingIssues.length === 2, "Broken demand should have blocking issues.");
}
