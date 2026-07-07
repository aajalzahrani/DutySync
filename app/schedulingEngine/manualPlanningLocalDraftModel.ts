export type ManualPlanningLocalDraftStatus =
  | "not_started"
  | "coverage_review_ready"
  | "candidate_notes_ready"
  | "blocked_from_assignment";

export type ManualPlanningLocalShiftName = "Day" | "Night" | "Admin";

export interface ManualPlanningLocalSlotPreview {
  id: string;
  dateIso: string;
  shiftName: ManualPlanningLocalShiftName;
  requiredStaff: number;
  localCoverageGap: number;
  selectedEmployeeIds: readonly string[];
  assignmentCreationEnabled: false;
  workspaceMutationEnabled: false;
  firebasePersistenceEnabled: false;
  notes: readonly string[];
}

export interface ManualPlanningLocalDraft {
  id: string;
  status: ManualPlanningLocalDraftStatus;
  localOnly: true;
  dryRunOnly: true;
  assignmentDraftCreationEnabled: false;
  assignmentCreationEnabled: false;
  workspaceMutationEnabled: false;
  firebasePersistenceEnabled: false;
  approvalActionEnabled: false;
  publishEnabled: false;
  autoSchedulingEnabled: false;
  slots: readonly ManualPlanningLocalSlotPreview[];
}

export function createManualPlanningLocalDraftPreview(): ManualPlanningLocalDraft {
  return {
    id: "manual-planning-local-draft-preview",
    status: "coverage_review_ready",
    localOnly: true,
    dryRunOnly: true,
    assignmentDraftCreationEnabled: false,
    assignmentCreationEnabled: false,
    workspaceMutationEnabled: false,
    firebasePersistenceEnabled: false,
    approvalActionEnabled: false,
    publishEnabled: false,
    autoSchedulingEnabled: false,
    slots: [
      {
        id: "slot-2026-01-01-day",
        dateIso: "2026-01-01",
        shiftName: "Day",
        requiredStaff: 2,
        localCoverageGap: 2,
        selectedEmployeeIds: [],
        assignmentCreationEnabled: false,
        workspaceMutationEnabled: false,
        firebasePersistenceEnabled: false,
        notes: ["Preview slot only. No employee assignment can be created."],
      },
      {
        id: "slot-2026-01-01-night",
        dateIso: "2026-01-01",
        shiftName: "Night",
        requiredStaff: 2,
        localCoverageGap: 2,
        selectedEmployeeIds: [],
        assignmentCreationEnabled: false,
        workspaceMutationEnabled: false,
        firebasePersistenceEnabled: false,
        notes: ["Preview slot only. No workspace mutation is allowed."],
      },
      {
        id: "slot-2026-01-01-admin",
        dateIso: "2026-01-01",
        shiftName: "Admin",
        requiredStaff: 1,
        localCoverageGap: 1,
        selectedEmployeeIds: [],
        assignmentCreationEnabled: false,
        workspaceMutationEnabled: false,
        firebasePersistenceEnabled: false,
        notes: ["Preview slot only. No Firebase persistence is allowed."],
      },
    ],
  };
}

export function summarizeManualPlanningLocalDraft(draft: ManualPlanningLocalDraft): {
  slotCount: number;
  requiredStaffTotal: number;
  localCoverageGapTotal: number;
  selectedEmployeeCount: number;
  assignmentEnabled: false;
  persistenceEnabled: false;
} {
  return {
    slotCount: draft.slots.length,
    requiredStaffTotal: draft.slots.reduce((sum, slot) => sum + slot.requiredStaff, 0),
    localCoverageGapTotal: draft.slots.reduce((sum, slot) => sum + slot.localCoverageGap, 0),
    selectedEmployeeCount: draft.slots.reduce((sum, slot) => sum + slot.selectedEmployeeIds.length, 0),
    assignmentEnabled: false,
    persistenceEnabled: false,
  };
}
