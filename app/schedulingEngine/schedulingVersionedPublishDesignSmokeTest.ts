import { buildSchedulingVersionedPublishDesign } from "./schedulingVersionedPublishDesign";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling versioned publish design smoke test failed: ${message}`);
  }
}

export function runSchedulingVersionedPublishDesignSmokeTest(): void {
  const design = buildSchedulingVersionedPublishDesign();
  assert(design.versionCollectionPath === "scheduleVersions", "Versioned publish should propose scheduleVersions.");
  assert(design.livePublishEnabled === false, "Live publish should stay disabled.");
  assert(design.livePublishPathVerified === false, "Live publish path should remain unverified.");
  assert(design.writeOrder[0] === "create rollback snapshot", "Rollback snapshot must be first.");
  assert(design.writeOrder.some((step) => step.includes("active pointer")), "Design should document active pointer decision.");
  assert(design.blockers.length > 0, "Unverified publish path should produce blockers.");
}
