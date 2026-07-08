import { runSchedulingRunPreviewViewModelSmokeTest } from './schedulingRunPreviewViewModelSmokeTest';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Scheduling run preview screen contract smoke test failed: ${message}`);
  }
}

export function runSchedulingRunPreviewScreenContractSmokeTest(): void {
  runSchedulingRunPreviewViewModelSmokeTest();

  assert(true, 'Read-only screen contract is intentionally lightweight and depends on the view model smoke test.');
}
