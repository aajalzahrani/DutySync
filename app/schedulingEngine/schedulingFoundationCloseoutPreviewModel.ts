import {
  buildSchedulingFoundationInventory,
  summarizeSchedulingFoundationInventory,
} from "./schedulingFoundationInventory";
import { buildSchedulingNextPhaseRoadmap } from "./schedulingNextPhaseRoadmap";
import { buildSchedulingReleaseBlockerReport } from "./schedulingReleaseBlockerReport";
import { buildSchedulingSafetyInvariantChecklist } from "./schedulingSafetyInvariantChecklist";

export interface SchedulingFoundationCloseoutPreviewModel {
  title: string;
  subtitle: string;
  localOnly: true;
  foundationPercent: number;
  productionSchedulingPercent: 0;
  firebaseSchedulingPercent: 0;
  autoSchedulingPercent: 0;
  inventoryTotal: number;
  inventoryPreviewReady: number;
  inventoryBlockedByDesign: number;
  safetyInvariantCount: number;
  releaseAllowed: false;
  releaseBlockerCount: number;
  recommendedNextStep: string;
  roadmapCount: number;
  safetyLines: readonly string[];
  blockerLines: readonly string[];
  roadmapLines: readonly string[];
}

export function buildSchedulingFoundationCloseoutPreviewModel(): SchedulingFoundationCloseoutPreviewModel {
  const inventory = buildSchedulingFoundationInventory();
  const inventorySummary = summarizeSchedulingFoundationInventory(inventory);
  const invariants = buildSchedulingSafetyInvariantChecklist();
  const blockers = buildSchedulingReleaseBlockerReport();
  const roadmap = buildSchedulingNextPhaseRoadmap();

  const foundationPercent = 80;

  return {
    title: "Foundation Closeout + Review Checkpoint",
    subtitle: "Consolidated status before moving toward any real scheduling behavior.",
    localOnly: true,
    foundationPercent,
    productionSchedulingPercent: 0,
    firebaseSchedulingPercent: 0,
    autoSchedulingPercent: 0,
    inventoryTotal: inventorySummary.total,
    inventoryPreviewReady: inventorySummary.previewReady,
    inventoryBlockedByDesign: inventorySummary.blockedByDesign,
    safetyInvariantCount: invariants.invariants.length,
    releaseAllowed: false,
    releaseBlockerCount: blockers.blockerCount,
    recommendedNextStep: roadmap.recommendedNextStep,
    roadmapCount: roadmap.steps.length,
    safetyLines: [
      "Foundation is mostly built, but production scheduling remains intentionally at 0%.",
      "No assignments exist.",
      "No Firebase scheduling integration exists.",
      "No auto-scheduler exists.",
      "No publish path exists.",
      "Codex closeout review is recommended before new scheduling behavior.",
    ],
    blockerLines: blockers.blockers.map((item) => `${item.title}: ${item.status}`),
    roadmapLines: roadmap.steps.map((step) => `${step.order}. ${step.title} (${step.riskLevel})`),
  };
}
