import { evaluatePlanningGoNoGoGate } from "./planningGoNoGoGate";
import { buildSchedulingSafetyInvariantChecklist } from "./schedulingSafetyInvariantChecklist";

export interface SchedulingReleaseBlocker {
  id: string;
  title: string;
  requiredBeforeRelease: boolean;
  status: "open" | "blocked_by_design";
  notes: string[];
}

export interface SchedulingReleaseBlockerReport {
  localOnly: true;
  releaseAllowed: false;
  blockerCount: number;
  blockers: SchedulingReleaseBlocker[];
}

export function buildSchedulingReleaseBlockerReport(): SchedulingReleaseBlockerReport {
  const gate = evaluatePlanningGoNoGoGate();
  const invariants = buildSchedulingSafetyInvariantChecklist();

  const blockers: SchedulingReleaseBlocker[] = [
    {
      id: "coverage-target-entry",
      title: "Owner coverage target entry UI is not built.",
      requiredBeforeRelease: true,
      status: "open",
      notes: ["Coverage target placeholders are zero.", "Manual planning cannot start."],
    },
    {
      id: "manual-assignment-draft",
      title: "Manual assignment draft layer is not built.",
      requiredBeforeRelease: true,
      status: "open",
      notes: ["No assignment draft object exists.", "No slot mutation is allowed."],
    },
    {
      id: "firebase-read-only",
      title: "Firebase read-only integration is not built.",
      requiredBeforeRelease: true,
      status: "open",
      notes: ["All preview data is local sample data."],
    },
    {
      id: "owner-approval-actions",
      title: "Owner approval actions are disabled.",
      requiredBeforeRelease: true,
      status: "blocked_by_design",
      notes: ["Approval gates are informational only."],
    },
    {
      id: "go-no-go",
      title: "Planning governance returns NO_GO.",
      requiredBeforeRelease: true,
      status: "blocked_by_design",
      notes: gate.reasons,
    },
    {
      id: "safety-invariants",
      title: "Safety invariants intentionally block production scheduling.",
      requiredBeforeRelease: true,
      status: "blocked_by_design",
      notes: invariants.invariants.map((item) => `${item.label}: ${item.status}`),
    },
  ];

  return {
    localOnly: true,
    releaseAllowed: false,
    blockerCount: blockers.length,
    blockers,
  };
}
