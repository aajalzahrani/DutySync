import { buildSchedulingDisabledPersistenceCommandPlan } from "./schedulingDisabledPersistenceCommand";
import { buildSchedulingDraftVersioningReadiness } from "./schedulingDraftVersioningReadiness";
import { buildSchedulingDryRunPersistencePayload } from "./schedulingDryRunPersistencePayload";
import { buildSchedulingDryRunSaveSimulation } from "./schedulingDryRunSaveSimulation";
import { buildSchedulingSafePersistencePrepReviewModel } from "./schedulingSafePersistencePrepReviewModel";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling safe persistence prep smoke test failed: ${message}`);
  }
}

export function runSchedulingSafePersistencePrepSmokeTest(): void {
  const payload = buildSchedulingDryRunPersistencePayload();

  assert(payload.designOnly, "Payload should be design-only.");
  assert(payload.dryRunOnly, "Payload should be dry-run only.");
  assert(!payload.firebaseImportsAllowed, "Firebase imports should not be allowed.");
  assert(!payload.writeEnabled, "Writes should be disabled.");
  assert(!payload.deleteEnabled, "Deletes should be disabled.");
  assert(!payload.approvalEnabled, "Approval should be disabled.");
  assert(!payload.assignmentCreationEnabled, "Assignments should be disabled.");
  assert(!payload.publishEnabled, "Publish should be disabled.");
  assert(payload.payload.employeeIdPolicy === "employee_ids_remain_strings", "Employee ID policy should preserve strings.");

  const simulation = buildSchedulingDryRunSaveSimulation();

  assert(simulation.dryRunOnly, "Simulation should be dry-run only.");
  assert(!simulation.canExecuteWrite, "Simulation should not execute writes.");
  assert(!simulation.canReadBack, "Simulation should not read back.");
  assert(!simulation.canDelete, "Simulation should not delete.");
  assert(!simulation.canApprove, "Simulation should not approve.");
  assert(!simulation.canAssign, "Simulation should not assign.");
  assert(!simulation.canPublish, "Simulation should not publish.");

  const commandPlan = buildSchedulingDisabledPersistenceCommandPlan();

  assert(commandPlan.dryRunOnly, "Command plan should be dry-run only.");
  assert(commandPlan.safeToShowInPreview, "Command plan should be safe to show in preview.");
  assert(!commandPlan.safeToExecute, "Command plan should not be executable.");
  assert(commandPlan.commands.every((command) => !command.enabled && command.executionBlocked), "All commands should be disabled and blocked.");
  assert(commandPlan.commands.every((command) => !command.firebaseWriteAllowed), "No command should allow Firebase writes.");

  const versioning = buildSchedulingDraftVersioningReadiness();

  assert(versioning.dryRunOnly, "Versioning readiness should be dry-run only.");
  assert(versioning.versioningModelReady, "Versioning model should be ready for preview.");
  assert(!versioning.canIncrementVersion, "Version increment should be disabled.");
  assert(!versioning.canPersistVersion, "Version persistence should be disabled.");
  assert(!versioning.canRollback, "Rollback should be disabled.");
  assert(!versioning.canReadHistory, "Read history should be disabled.");

  const review = buildSchedulingSafePersistencePrepReviewModel();

  assert(review.dryRunOnly, "Review model should be dry-run only.");
  assert(!review.canExecuteWrite, "Review should not execute writes.");
  assert(!review.canReadBack, "Review should not read back.");
  assert(!review.canDelete, "Review should not delete.");
  assert(!review.canApprove, "Review should not approve.");
  assert(!review.canAssign, "Review should not assign.");
  assert(!review.canPublish, "Review should not publish.");
}
