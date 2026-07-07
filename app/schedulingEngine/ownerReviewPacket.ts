import { buildSchedulingMilestoneReport, formatSchedulingMilestoneReport } from "./milestoneReport";
import { SCHEDULING_MANUAL_ACCESS_NOTES } from "./manualAccessNotes";
import { SCHEDULING_ACTIVATION_CHECKLIST } from "./activationChecklist";
import { SCHEDULING_FIREBASE_READ_ONLY_PLAN } from "./firebaseReadOnlyPlan";

export interface SchedulingOwnerReviewPacket {
  summary: string;
  safeToContinue: boolean;
  decisionsNeeded: string[];
  doNotDoYet: string[];
  recommendedNextSprint: string;
}

export function buildSchedulingOwnerReviewPacket(): SchedulingOwnerReviewPacket {
  const milestone = buildSchedulingMilestoneReport();

  return {
    summary: formatSchedulingMilestoneReport(milestone),
    safeToContinue: milestone.safeStatus,
    decisionsNeeded: [
      "Approve whether to expose hidden preview route.",
      "Choose hidden route location: Operations/Admin portal or standalone dev-only route.",
      "Confirm read-only Firebase integration timing.",
      "Confirm no writes until profile review workflow is approved.",
    ],
    doNotDoYet: [
      "Do not enable schedulingEngineV1 for production users.",
      "Do not connect Firebase writes.",
      "Do not create schedulingV1_employees.",
      "Do not modify current roster/sync/publish behavior.",
      "Do not build auto scheduler yet.",
    ],
    recommendedNextSprint: "Hidden preview route wiring behind gate, or pause for owner review.",
  };
}

export function formatSchedulingOwnerReviewPacket(packet: SchedulingOwnerReviewPacket = buildSchedulingOwnerReviewPacket()): string {
  return [
    "Scheduling Owner Review Packet",
    "",
    packet.summary,
    "",
    `Safe to continue: ${packet.safeToContinue ? "yes" : "no"}`,
    "",
    "Decisions needed:",
    ...packet.decisionsNeeded.map((item) => `- ${item}`),
    "",
    "Do not do yet:",
    ...packet.doNotDoYet.map((item) => `- ${item}`),
    "",
    `Recommended next sprint: ${packet.recommendedNextSprint}`,
    "",
    `Manual access status: ${SCHEDULING_MANUAL_ACCESS_NOTES.currentStatus}`,
    `Firebase read-only status: ${SCHEDULING_FIREBASE_READ_ONLY_PLAN.status}`,
    `Activation checklist items: ${SCHEDULING_ACTIVATION_CHECKLIST.length}`,
  ].join("\n");
}
