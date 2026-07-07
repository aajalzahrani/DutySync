import {
  buildManualPlanningSandboxPreviewModel,
  formatManualPlanningSandboxPreviewModel,
} from "./manualPlanningSandboxPreviewModel";

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Manual planning sandbox preview model smoke test failed: ${message}`);
  }
}

export function runManualPlanningSandboxPreviewModelSmokeTest(): void {
  const model = buildManualPlanningSandboxPreviewModel();

  assert(model.readyForManualSandbox, "Manual sandbox preview should be structurally ready.");
  assert(!model.readyForAutoScheduling, "Auto scheduling should remain disabled.");
  assert(!model.readyForFirebase, "Firebase should remain disabled.");
  assert(model.planningDays > 0, "Preview should include planning days.");
  assert(model.demandCells > 0, "Preview should include demand cells.");
  assert(!model.coverageTargetsEntered, "Coverage targets should remain empty by default.");
  assert(model.safetyLines.some((line) => line.includes("No employee is assigned")), "Safety lines should block assignments.");

  const text = formatManualPlanningSandboxPreviewModel(model);
  assert(text.includes("Ready for auto scheduling: no"), "Formatted text should show auto scheduling disabled.");
}
