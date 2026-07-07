import { SCHEDULING_FEATURES } from "./features";
import { summarizeSchedulingPreviewPanelRegistry } from "./schedulingPreviewPanelRegistry";

export interface SchedulingFoundationSectionModel {
  title: string;
  subtitle: string;
  featureEnabled: boolean;
  localOnly: true;
  releaseBlocked: true;
  firebaseBlocked: true;
  assignmentsBlocked: true;
  publishBlocked: true;
  autoSchedulingBlocked: true;
  totalPreviewPanels: number;
  localInputPanels: number;
  closeoutStatus: string;
  safetyLines: readonly string[];
  blockerLines: readonly string[];
  roadmapLines: readonly string[];
}

export function buildSchedulingFoundationSectionModel(): SchedulingFoundationSectionModel {
  const registry = summarizeSchedulingPreviewPanelRegistry();

  return {
    title: "Scheduling Foundation",
    subtitle: "Foundation and safety closeout summary. This section is display-only.",
    featureEnabled: SCHEDULING_FEATURES.schedulingEngineV1,
    localOnly: true,
    releaseBlocked: true,
    firebaseBlocked: true,
    assignmentsBlocked: true,
    publishBlocked: true,
    autoSchedulingBlocked: true,
    totalPreviewPanels: registry.total,
    localInputPanels: registry.localInputPanels,
    closeoutStatus: "blocked_by_design",
    safetyLines: [
      `Feature flag schedulingEngineV1: ${SCHEDULING_FEATURES.schedulingEngineV1 ? "Enabled" : "Disabled"}`,
      "Existing roster behavior is untouched.",
      "Existing sync behavior is untouched.",
      "Existing publish behavior is untouched.",
      "No scheduling Firebase write path exists.",
      "No assignment creation path exists.",
      "No approval action exists.",
      "No auto scheduling path exists.",
    ],
    blockerLines: [
      "Production release remains blocked by design.",
      "Firebase persistence is not implemented.",
      "Owner approval action is not implemented.",
      "Assignment creation is not implemented.",
      "Publishing integration is not implemented.",
      "Auto scheduling is not implemented.",
    ],
    roadmapLines: [
      "Keep preview sections split before adding more inputs.",
      "Keep coverage target entry local-only.",
      "Do not add Firebase persistence yet.",
      "Do not add assignment creation yet.",
      "Do not enable auto scheduling yet.",
    ],
  };
}
