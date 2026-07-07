import { createDisabledSchedulingDraftStorageAdapter } from "./schedulingDraftStorageDisabledAdapter";
import { buildDisabledStorageCapability } from "./schedulingDraftStorageContract";
import { buildSchedulingFirestoreSecurityPlan } from "./schedulingFirestoreSecurityPlan";
import { buildSchedulingPersistenceDesignReviewModel } from "./schedulingPersistenceDesignReviewModel";
import { buildSchedulingPersistenceSchemaDesign } from "./schedulingPersistenceSchema";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling persistence design smoke test failed: ${message}`);
  }
}

export async function runSchedulingPersistenceDesignSmokeTest(): Promise<void> {
  const schema = buildSchedulingPersistenceSchemaDesign();

  assert(schema.designOnly, "Schema should be design-only.");
  assert(!schema.firebaseImportsAllowed, "Firebase imports should not be allowed.");
  assert(!schema.readsEnabled, "Reads should be disabled.");
  assert(!schema.writesEnabled, "Writes should be disabled.");
  assert(schema.collections.length >= 4, "Expected planned future collection specs.");
  assert(
    schema.collections.every((collection) => !collection.enabled && !collection.readsEnabled && !collection.writesEnabled),
    "All future collections should remain disabled."
  );
  assert(
    schema.coverageDraftShape.employeeIdPolicy === "employee_ids_remain_strings",
    "Employee ID policy should preserve strings."
  );

  const capability = buildDisabledStorageCapability();
  assert(capability.designOnly, "Capability should be design-only.");
  assert(!capability.readsEnabled, "Capability reads should be disabled.");
  assert(!capability.writesEnabled, "Capability writes should be disabled.");
  assert(!capability.ownerApprovalEnabled, "Capability approval should be disabled.");
  assert(!capability.assignmentCreationEnabled, "Capability assignments should be disabled.");
  assert(!capability.publishEnabled, "Capability publish should be disabled.");

  const adapter = createDisabledSchedulingDraftStorageAdapter();
  const readResult = await adapter.readCoverageDraft("draft");
  const writeResult = await adapter.writeCoverageDraft(schema.coverageDraftShape);
  const deleteResult = await adapter.deleteCoverageDraft("draft");

  assert(!readResult.ok, "Disabled adapter should reject reads.");
  assert(!writeResult.ok, "Disabled adapter should reject writes.");
  assert(!deleteResult.ok, "Disabled adapter should reject deletes.");

  const security = buildSchedulingFirestoreSecurityPlan();
  assert(security.designOnly, "Security plan should be design-only.");
  assert(!security.deployed, "Security rules should not be deployed.");
  assert(!security.rulesWrittenToFirebase, "Security rules should not be written to Firebase.");
  assert(
    security.boundaries.every((boundary) => !boundary.employeeReadPlanned && !boundary.employeeWritePlanned && !boundary.deployed),
    "Employee scheduling access should remain blocked in the plan."
  );

  const review = buildSchedulingPersistenceDesignReviewModel();
  assert(review.designOnly, "Review model should be design-only.");
  assert(!review.readsEnabled, "Review reads should be disabled.");
  assert(!review.writesEnabled, "Review writes should be disabled.");
  assert(!review.ownerApprovalEnabled, "Review approval should be disabled.");
  assert(!review.assignmentsEnabled, "Review assignments should be disabled.");
  assert(!review.publishEnabled, "Review publish should be disabled.");
}
