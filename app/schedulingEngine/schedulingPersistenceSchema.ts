export type SchedulingPersistencePhase = "design_only";

export type SchedulingFutureCollectionName =
  | "schedulingV1_coverageDrafts"
  | "schedulingV1_manualPlanningDrafts"
  | "schedulingV1_auditEvents"
  | "schedulingV1_settings";

export interface SchedulingFutureCollectionSpec {
  name: SchedulingFutureCollectionName;
  purpose: string;
  designOnly: true;
  enabled: false;
  readsEnabled: false;
  writesEnabled: false;
  assignmentCreationEnabled: false;
  publishEnabled: false;
  notes: readonly string[];
}

export interface CoverageTargetDraftPersistenceShape {
  id: string;
  ownerId: string;
  periodId: string;
  version: number;
  status: "draft_only" | "locally_review_needed";
  employeeIdPolicy: "employee_ids_remain_strings";
  localOnlySource: true;
  createdAtIsoPlaceholder: string;
  updatedAtIsoPlaceholder: string;
  cells: readonly {
    dateIso: string;
    shiftName: "Day" | "Night" | "Admin";
    requiredStaff: number;
    optionalStaff: number;
  }[];
}

export interface SchedulingPersistenceSchemaDesign {
  phase: SchedulingPersistencePhase;
  designOnly: true;
  firebaseImportsAllowed: false;
  readsEnabled: false;
  writesEnabled: false;
  collections: readonly SchedulingFutureCollectionSpec[];
  coverageDraftShape: CoverageTargetDraftPersistenceShape;
  safetyLines: readonly string[];
}

export function buildSchedulingPersistenceSchemaDesign(): SchedulingPersistenceSchemaDesign {
  return {
    phase: "design_only",
    designOnly: true,
    firebaseImportsAllowed: false,
    readsEnabled: false,
    writesEnabled: false,
    collections: [
      {
        name: "schedulingV1_coverageDrafts",
        purpose: "Future owner-only coverage target draft storage.",
        designOnly: true,
        enabled: false,
        readsEnabled: false,
        writesEnabled: false,
        assignmentCreationEnabled: false,
        publishEnabled: false,
        notes: ["Design only. No Firestore import or write path exists."],
      },
      {
        name: "schedulingV1_manualPlanningDrafts",
        purpose: "Future manual planning draft storage after coverage drafts are proven.",
        designOnly: true,
        enabled: false,
        readsEnabled: false,
        writesEnabled: false,
        assignmentCreationEnabled: false,
        publishEnabled: false,
        notes: ["Not enabled in this phase.", "No assignment creation path exists."],
      },
      {
        name: "schedulingV1_auditEvents",
        purpose: "Future audit trail for owner scheduling actions.",
        designOnly: true,
        enabled: false,
        readsEnabled: false,
        writesEnabled: false,
        assignmentCreationEnabled: false,
        publishEnabled: false,
        notes: ["Design only.", "No audit writes in this phase."],
      },
      {
        name: "schedulingV1_settings",
        purpose: "Future scheduling settings after owner approval.",
        designOnly: true,
        enabled: false,
        readsEnabled: false,
        writesEnabled: false,
        assignmentCreationEnabled: false,
        publishEnabled: false,
        notes: ["Design only.", "Settings remain local/static in this phase."],
      },
    ],
    coverageDraftShape: {
      id: "coverage-draft-placeholder",
      ownerId: "owner-id-placeholder",
      periodId: "period-placeholder",
      version: 1,
      status: "draft_only",
      employeeIdPolicy: "employee_ids_remain_strings",
      localOnlySource: true,
      createdAtIsoPlaceholder: "not-written",
      updatedAtIsoPlaceholder: "not-written",
      cells: [
        {
          dateIso: "2026-01-01",
          shiftName: "Day",
          requiredStaff: 2,
          optionalStaff: 1,
        },
      ],
    },
    safetyLines: [
      "This file defines future persistence shapes only.",
      "No Firebase SDK import is allowed.",
      "No read function exists.",
      "No write function exists.",
      "No assignment draft is created.",
      "No publish integration exists.",
      "Employee IDs must remain strings when added later.",
    ],
  };
}
