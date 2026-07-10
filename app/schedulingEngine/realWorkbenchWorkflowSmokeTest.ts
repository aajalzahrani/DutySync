import { canOwnerPreviewSchedulingEngine } from './features';
import {
  ADVANCED_WORKBENCH_CARDS,
  REAL_WORKBENCH_CARDS,
  getAdvancedWorkbenchCards,
  getMainWorkbenchSteps,
  getNextOwnerWorkbenchStep,
  getWorkbenchCardByKey,
  getWorkbenchProgressSummary,
} from './realWorkbenchWorkflow';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Real workbench workflow smoke test failed: ${message}`);
  }
}

export function runRealWorkbenchWorkflowSmokeTest(): void {
  const mainSteps = getMainWorkbenchSteps();

  assert(mainSteps.length === 9, 'Workbench should expose 9 owner-friendly main steps.');
  assert(mainSteps[0]?.key === 'employeeProfiles', 'Continue should start with Prepare Staff.');
  assert(mainSteps[0]?.title === 'Prepare Staff', 'Employee Profiles should be labeled Prepare Staff.');
  assert(mainSteps[1]?.title === 'Rules & Requirements', 'Scheduling Settings should be labeled Rules & Requirements.');
  assert(mainSteps[2]?.title === 'Plan Demand', 'Demand should be labeled Plan Demand.');
  assert(mainSteps[3]?.title === 'Availability & Exceptions', 'Availability step should group exceptions.');
  assert(mainSteps[4]?.title === 'Capacity & Feasibility Report', 'Analyzer should be labeled Capacity & Feasibility Report.');
  assert(mainSteps[5]?.title === 'Generate Draft Schedule', 'Draft Scheduler should be labeled Generate Draft Schedule.');
  assert(mainSteps[7]?.title === 'Publish Schedule', 'Publish should be labeled Publish Schedule.');
  assert(mainSteps[8]?.title === 'Rollback Schedule', 'Rollback should be labeled Rollback Schedule.');

  const nextStep = getNextOwnerWorkbenchStep();
  assert(nextStep.key === 'employeeProfiles', 'Unknown readiness should continue to Prepare Staff.');

  const progress = getWorkbenchProgressSummary();
  assert(progress.totalCount === 9, 'Progress should count all 9 owner workflow steps.');
  assert(progress.label === 'Step 1 of 9', 'Progress should be conservative before readiness exists.');

  const advancedCards = getAdvancedWorkbenchCards();
  assert(advancedCards.length === ADVANCED_WORKBENCH_CARDS.length, 'Advanced cards should be exposed separately.');
  assert(
    advancedCards.every((card) => !card.isMainFlow && card.status === 'Advanced'),
    'Advanced diagnostics should not be part of the required owner flow.',
  );

  const preservedKeys = [
    'employeeProfiles',
    'settings',
    'demand',
    'availability',
    'exceptions',
    'periodOverrides',
    'analyzer',
    'draftScheduler',
    'reviewDraft',
    'publish',
    'activeSchedule',
    'rollback',
  ] as const;

  preservedKeys.forEach((key) => {
    assert(getWorkbenchCardByKey(key), `Existing route key should remain available: ${key}`);
  });

  assert(REAL_WORKBENCH_CARDS.every((card) => card.isMainFlow), 'Main workbench cards should be main-flow only.');
  assert(canOwnerPreviewSchedulingEngine(true), 'Owner-only scheduling gate should remain enabled for owners.');
  assert(!canOwnerPreviewSchedulingEngine(false), 'Owner-only scheduling gate should block non-owners.');
}
