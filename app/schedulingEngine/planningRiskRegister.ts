export type PlanningRiskSeverity =
  | "low"
  | "medium"
  | "high";

export interface PlanningRiskItem {
  id: string;
  title: string;
  severity: PlanningRiskSeverity;
  mitigated: boolean;
  mitigation: string;
}

export interface PlanningRiskRegister {
  localOnly: true;
  risks: PlanningRiskItem[];
}

export function buildPlanningRiskRegister(): PlanningRiskRegister {
  return {
    localOnly: true,
    risks: [
      {
        id: "coverage-targets-missing",
        title: "Coverage targets are not approved yet.",
        severity: "high",
        mitigated: true,
        mitigation: "Manual planning and auto scheduling remain blocked.",
      },
      {
        id: "candidate-review-needed",
        title: "Some candidates require owner review.",
        severity: "medium",
        mitigated: true,
        mitigation: "Candidate explanations show review signals and no assignment can be created.",
      },
      {
        id: "firebase-disabled",
        title: "No persistence layer exists for scheduling decisions.",
        severity: "low",
        mitigated: true,
        mitigation: "All models are local-only and no Firebase writes are available.",
      },
      {
        id: "publish-disabled",
        title: "No scheduling publish path exists.",
        severity: "low",
        mitigated: true,
        mitigation: "Existing roster/sync/publish flows are untouched.",
      },
      {
        id: "auto-scheduler-disabled",
        title: "No optimizer or auto-scheduler exists.",
        severity: "low",
        mitigated: true,
        mitigation: "This is intentional until all owner gates pass.",
      },
    ],
  };
}

export function summarizePlanningRiskRegister(register: PlanningRiskRegister = buildPlanningRiskRegister()): {
  total: number;
  high: number;
  medium: number;
  low: number;
  unmitigated: number;
} {
  return {
    total: register.risks.length,
    high: register.risks.filter((risk) => risk.severity === "high").length,
    medium: register.risks.filter((risk) => risk.severity === "medium").length,
    low: register.risks.filter((risk) => risk.severity === "low").length,
    unmitigated: register.risks.filter((risk) => !risk.mitigated).length,
  };
}
