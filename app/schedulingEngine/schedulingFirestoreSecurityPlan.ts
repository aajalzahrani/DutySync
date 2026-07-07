import type { SchedulingFutureCollectionName } from "./schedulingPersistenceSchema";

export type SchedulingFirestoreRuleStatus = "draft_not_deployed";

export interface SchedulingFirestoreRuleBoundary {
  collection: SchedulingFutureCollectionName;
  status: SchedulingFirestoreRuleStatus;
  ownerReadPlanned: boolean;
  ownerWritePlanned: boolean;
  adminReadPlanned: boolean;
  adminWritePlanned: boolean;
  employeeReadPlanned: false;
  employeeWritePlanned: false;
  deployed: false;
  notes: readonly string[];
}

export interface SchedulingFirestoreSecurityPlan {
  designOnly: true;
  deployed: false;
  rulesWrittenToFirebase: false;
  boundaries: readonly SchedulingFirestoreRuleBoundary[];
  safetyLines: readonly string[];
}

export function buildSchedulingFirestoreSecurityPlan(): SchedulingFirestoreSecurityPlan {
  return {
    designOnly: true,
    deployed: false,
    rulesWrittenToFirebase: false,
    boundaries: [
      {
        collection: "schedulingV1_coverageDrafts",
        status: "draft_not_deployed",
        ownerReadPlanned: true,
        ownerWritePlanned: true,
        adminReadPlanned: true,
        adminWritePlanned: false,
        employeeReadPlanned: false,
        employeeWritePlanned: false,
        deployed: false,
        notes: ["Future owner-only coverage draft persistence.", "Not deployed in this phase."],
      },
      {
        collection: "schedulingV1_manualPlanningDrafts",
        status: "draft_not_deployed",
        ownerReadPlanned: true,
        ownerWritePlanned: true,
        adminReadPlanned: true,
        adminWritePlanned: false,
        employeeReadPlanned: false,
        employeeWritePlanned: false,
        deployed: false,
        notes: ["Future manual draft persistence after separate approval.", "No assignments in this phase."],
      },
      {
        collection: "schedulingV1_auditEvents",
        status: "draft_not_deployed",
        ownerReadPlanned: true,
        ownerWritePlanned: false,
        adminReadPlanned: true,
        adminWritePlanned: false,
        employeeReadPlanned: false,
        employeeWritePlanned: false,
        deployed: false,
        notes: ["Future server-side audit events only.", "No client writes in this phase."],
      },
      {
        collection: "schedulingV1_settings",
        status: "draft_not_deployed",
        ownerReadPlanned: true,
        ownerWritePlanned: true,
        adminReadPlanned: true,
        adminWritePlanned: false,
        employeeReadPlanned: false,
        employeeWritePlanned: false,
        deployed: false,
        notes: ["Future owner-controlled scheduling settings.", "Not deployed in this phase."],
      },
    ],
    safetyLines: [
      "Security plan is documentation/model only.",
      "No Firestore rules are deployed by this code.",
      "Employees must not write scheduling collections.",
      "Admin write boundaries remain disabled until owner approval.",
      "Manual planning and publish remain separate future phases.",
    ],
  };
}
