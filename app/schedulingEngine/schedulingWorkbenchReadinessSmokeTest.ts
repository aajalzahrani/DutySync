import { buildSchedulingWorkbenchReadiness } from './schedulingWorkbenchReadiness';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Scheduling workbench readiness smoke test failed: ${message}`);
  }
}

const completeMasterData = {
  codeCount: 5,
  codeTotal: 5,
  groupCount: 9,
  groupTotal: 9,
  workingAreaCount: 6,
  workingAreaTotal: 6,
  ruleSetExists: true,
};

export function runSchedulingWorkbenchReadinessSmokeTest(): void {
  const empty = buildSchedulingWorkbenchReadiness({
    profiles: null,
    masterData: null,
    demand: null,
    draft: null,
    activeSchedule: null,
  });

  assert(empty.steps.length === 9, 'Workbench model should return 9 owner-friendly steps.');
  assert(empty.totalRequiredCount === 8, 'Rollback should be excluded from required progress.');
  assert(empty.nextStep.key === 'employeeProfiles', 'Unknown readiness should continue to Prepare Staff.');
  assert(empty.steps.find((step) => step.key === 'employeeProfiles')?.status === 'Not Started', 'Prepare Staff should be Not Started without profiles.');
  assert(empty.advancedCards.every((card) => !card.requiredForProgress), 'Advanced diagnostics should not count in progress.');

  const partial = buildSchedulingWorkbenchReadiness({
    profiles: {
      totalProfiles: 219,
      ready: 6,
      needsReview: 213,
      missingHomeGroup: 12,
      missingScheduleType: 4,
      unknownReligion: 42,
    },
    masterData: { ...completeMasterData, ruleSetExists: false },
    demand: { exists: false, requirementCount: 0 },
    draft: null,
    activeSchedule: null,
  });

  assert(partial.steps.find((step) => step.key === 'employeeProfiles')?.status === 'Needs Review', 'Prepare Staff should use real profile counts.');
  assert(partial.steps.find((step) => step.key === 'settings')?.status === 'Needs Review', 'Rules & Codes should detect partial setup.');
  assert(partial.steps.find((step) => step.key === 'demand')?.status === 'Not Started', 'Plan Demand should detect no demand.');
  assert(partial.steps.find((step) => step.key === 'analyzer')?.status === 'Blocked', 'Analyze should be blocked until prerequisites are ready.');
  assert(partial.nextStep.key === 'employeeProfiles', 'Continue should point to the first actionable non-ready step.');

  const readyForAnalyze = buildSchedulingWorkbenchReadiness({
    profiles: {
      totalProfiles: 219,
      ready: 219,
      needsReview: 0,
      missingHomeGroup: 0,
      missingScheduleType: 0,
      unknownReligion: 8,
    },
    masterData: completeMasterData,
    demand: { exists: true, requirementCount: 88 },
    draft: null,
    activeSchedule: null,
  });

  assert(readyForAnalyze.steps.find((step) => step.key === 'employeeProfiles')?.status === 'Ready', 'Unknown religion should not block Prepare Staff readiness.');
  assert(readyForAnalyze.steps.find((step) => step.key === 'settings')?.status === 'Ready', 'Rules & Codes should be ready when defaults exist.');
  assert(readyForAnalyze.steps.find((step) => step.key === 'demand')?.status === 'Ready', 'Plan Demand should be ready when requirements exist.');
  assert(readyForAnalyze.steps.find((step) => step.key === 'analyzer')?.status === 'Ready', 'Analyze should become available when prerequisites are ready.');
  assert(readyForAnalyze.steps.find((step) => step.key === 'draftScheduler')?.status === 'Not Started', 'Generate Draft should be ready to start before a draft exists.');
  assert(readyForAnalyze.nextStep.key === 'draftScheduler', 'Continue should move to Generate Draft after prerequisites are ready.');

  const draftCreated = buildSchedulingWorkbenchReadiness({
    profiles: {
      totalProfiles: 219,
      ready: 219,
      needsReview: 0,
      missingHomeGroup: 0,
      missingScheduleType: 0,
      unknownReligion: 0,
    },
    masterData: completeMasterData,
    demand: { exists: true, requirementCount: 88 },
    draft: { exists: true, status: 'generated', publishStatus: 'notPublished' },
    activeSchedule: null,
  });

  assert(draftCreated.steps.find((step) => step.key === 'reviewDraft')?.status === 'Needs Review', 'Review Draft should need review when draft exists but is not saved.');
  assert(draftCreated.steps.find((step) => step.key === 'publish')?.status === 'Blocked', 'Publish should be blocked until reviewed/saved draft exists.');

  const savedDraft = buildSchedulingWorkbenchReadiness({
    profiles: {
      totalProfiles: 219,
      ready: 219,
      needsReview: 0,
      missingHomeGroup: 0,
      missingScheduleType: 0,
      unknownReligion: 0,
    },
    masterData: completeMasterData,
    demand: { exists: true, requirementCount: 88 },
    draft: { exists: true, status: 'savedDraft', publishStatus: 'notPublished' },
    activeSchedule: { exists: true },
  });

  assert(savedDraft.steps.find((step) => step.key === 'reviewDraft')?.status === 'Ready', 'Review Draft should be ready after save.');
  assert(savedDraft.steps.find((step) => step.key === 'publish')?.status === 'Needs Review', 'Publish should need final owner review after saved draft.');
  assert(savedDraft.steps.find((step) => step.key === 'rollback')?.requiredForProgress === false, 'Rollback should never block progress.');
}
