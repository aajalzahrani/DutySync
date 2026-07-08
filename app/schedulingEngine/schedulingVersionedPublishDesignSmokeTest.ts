import { buildSchedulingVersionedPublishDesign } from "./schedulingVersionedPublishDesign";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling versioned publish design smoke test failed: ${message}`);
  }
}

export function runSchedulingVersionedPublishDesignSmokeTest(): void {
  const design = buildSchedulingVersionedPublishDesign();
  assert(design.versionCollectionPath === "scheduleVersions", "Versioned publish should propose scheduleVersions.");
  assert(design.livePublishEnabled === false, "Design object itself should not execute publish.");
  assert(design.livePublishPathVerified === true, "Approved live publish path should be verified.");
  assert(design.writeOrder[0] === "create rollback snapshot", "Rollback snapshot must be first.");
  assert(design.writeOrder.some((step) => step.includes("active pointer")), "Design should document active pointer decision.");
  assert(design.blockers.length === 0, "Approved publish design should have no path blockers.");
}
