import {
  getAdvancedWorkbenchCards,
  getMainWorkbenchSteps,
  type RealWorkbenchCard,
  type RealWorkbenchStatus,
} from './realWorkbenchWorkflow';

export type SchedulingWorkbenchReadinessInput = {
  profiles: {
    totalProfiles: number;
    ready: number;
    needsReview: number;
    missingHomeGroup: number;
    missingScheduleType: number;
    unknownReligion: number;
  } | null;
  masterData: {
    codeCount: number;
    codeTotal: number;
    groupCount: number;
    groupTotal: number;
    workingAreaCount: number;
    workingAreaTotal: number;
    ruleSetExists: boolean;
  } | null;
  demand: {
    exists: boolean;
    requirementCount: number;
    periodLabel?: string | null;
  } | null;
  draft: {
    exists: boolean;
    status?: string | null;
    publishStatus?: string | null;
  } | null;
  activeSchedule: {
    exists: boolean;
  } | null;
};

export type SchedulingWorkbenchReadinessStep = RealWorkbenchCard & {
  reason: string;
  requiredForProgress: boolean;
};

export type SchedulingWorkbenchReadinessViewModel = {
  steps: SchedulingWorkbenchReadinessStep[];
  advancedCards: SchedulingWorkbenchReadinessStep[];
  nextStep: SchedulingWorkbenchReadinessStep;
  readyRequiredCount: number;
  totalRequiredCount: number;
  progressLabel: string;
  progressHelper: string;
};

function overrideStep(
  key: RealWorkbenchCard['key'],
  status: RealWorkbenchStatus,
  reason: string,
  actionLabel?: RealWorkbenchCard['actionLabel'],
): Partial<SchedulingWorkbenchReadinessStep> & { key: RealWorkbenchCard['key'] } {
  return { key, status, reason, ...(actionLabel ? { actionLabel } : {}) };
}

function isMasterDataReady(input: SchedulingWorkbenchReadinessInput['masterData']) {
  return Boolean(
    input &&
      input.codeCount >= input.codeTotal &&
      input.groupCount >= input.groupTotal &&
      input.workingAreaCount >= input.workingAreaTotal &&
      input.ruleSetExists,
  );
}

function masterDataExists(input: SchedulingWorkbenchReadinessInput['masterData']) {
  return Boolean(input && (input.codeCount > 0 || input.groupCount > 0 || input.workingAreaCount > 0 || input.ruleSetExists));
}

function isPrepareStaffReady(profiles: SchedulingWorkbenchReadinessInput['profiles']) {
  return Boolean(
    profiles &&
      profiles.totalProfiles > 0 &&
      profiles.missingHomeGroup === 0 &&
      profiles.missingScheduleType === 0 &&
      profiles.needsReview === 0,
  );
}

function buildOverrides(input: SchedulingWorkbenchReadinessInput) {
  const staffReady = isPrepareStaffReady(input.profiles);
  const rulesReady = isMasterDataReady(input.masterData);
  const demandReady = Boolean(input.demand?.exists && input.demand.requirementCount > 0);
  const analyzeAvailable = staffReady && rulesReady && demandReady;
  const draftExists = Boolean(input.draft?.exists);
  const draftSaved = input.draft?.status === 'savedDraft' || input.draft?.status === 'published';
  const published = input.draft?.publishStatus === 'published' || input.draft?.status === 'published';

  const profileReason = !input.profiles || input.profiles.totalProfiles === 0
    ? 'Start by syncing from Staff Directory.'
    : staffReady
      ? input.profiles.unknownReligion > 0
        ? `${input.profiles.ready}/${input.profiles.totalProfiles} ready. ${input.profiles.unknownReligion} Ramadan category warning(s).`
        : `${input.profiles.ready}/${input.profiles.totalProfiles} staff profiles ready.`
      : `${input.profiles.needsReview} staff still need review.`;

  const rulesReason = !input.masterData || !masterDataExists(input.masterData)
    ? 'Create the RCA default rules and codes.'
    : rulesReady
      ? 'Default RCA rules and codes exist.'
      : 'Some rules, codes, groups, or working areas are missing.';

  const demandReason = !input.demand?.exists
    ? 'Choose a schedule period and define coverage needs.'
    : input.demand.requirementCount > 0
      ? `${input.demand.requirementCount} coverage need(s) found.`
      : 'Demand plan exists but has no coverage needs.';

  return [
    overrideStep(
      'employeeProfiles',
      !input.profiles || input.profiles.totalProfiles === 0 ? 'Not Started' : staffReady ? 'Ready' : 'Needs Review',
      profileReason,
      staffReady ? 'Review' : 'Fix Issues',
    ),
    overrideStep(
      'settings',
      !input.masterData || !masterDataExists(input.masterData) ? 'Not Started' : rulesReady ? 'Ready' : 'Needs Review',
      rulesReason,
      rulesReady ? 'Review' : 'Start',
    ),
    overrideStep(
      'demand',
      !input.demand?.exists ? 'Not Started' : demandReady ? 'Ready' : 'Needs Review',
      demandReason,
      demandReady ? 'Review' : 'Start',
    ),
    overrideStep(
      'availability',
      'Ready',
      'Optional unless staff availability or exceptions need review.',
      'Open',
    ),
    overrideStep(
      'analyzer',
      analyzeAvailable ? 'Ready' : 'Blocked',
      analyzeAvailable ? 'Ready to check blockers before draft generation.' : 'Blocked until staff, rules, and demand are ready.',
      'Review',
    ),
    overrideStep(
      'draftScheduler',
      !analyzeAvailable ? 'Blocked' : draftExists ? 'Needs Review' : 'Not Started',
      !analyzeAvailable ? 'Blocked until Analyze Readiness is available.' : draftExists ? 'A draft exists and needs review.' : 'Ready to generate a first draft.',
      draftExists ? 'Review' : 'Continue',
    ),
    overrideStep(
      'reviewDraft',
      !draftExists ? 'Blocked' : draftSaved ? 'Ready' : 'Needs Review',
      !draftExists ? 'Blocked until a draft exists.' : draftSaved ? 'Draft is saved for publish review.' : 'Review coverage and save the draft before publishing.',
      'Review',
    ),
    overrideStep(
      'publish',
      !draftSaved ? 'Blocked' : published ? 'Ready' : 'Needs Review',
      !draftSaved ? 'Blocked until a reviewed draft is saved.' : published ? 'Schedule has been published.' : 'Saved draft is ready for final Owner approval.',
      'Review',
    ),
    overrideStep(
      'rollback',
      input.activeSchedule?.exists ? 'Advanced' : 'Advanced',
      input.activeSchedule?.exists ? 'Available if a published schedule needs recovery.' : 'Available after a schedule version is active.',
      'Advanced',
    ),
  ];
}

export function buildSchedulingWorkbenchReadiness(
  input: SchedulingWorkbenchReadinessInput,
): SchedulingWorkbenchReadinessViewModel {
  const overrides = buildOverrides(input);
  const steps = getMainWorkbenchSteps().map<SchedulingWorkbenchReadinessStep>((step) => {
    const override = overrides.find((item) => item.key === step.key);
    return {
      ...step,
      ...override,
      requiredForProgress: step.key !== 'rollback',
      reason: override?.reason ?? step.helperText ?? step.subtitle,
    };
  });

  const advancedCards = getAdvancedWorkbenchCards().map<SchedulingWorkbenchReadinessStep>((step) => ({
    ...step,
    reason: 'Validation and troubleshooting tool.',
    requiredForProgress: false,
  }));

  const required = steps.filter((step) => step.requiredForProgress);
  const readyRequiredCount = required.filter((step) => step.status === 'Ready').length;
  const actionable =
    required.find((step) => step.status === 'Not Started' || step.status === 'Needs Review') ??
    required.find((step) => step.status === 'Blocked') ??
    required[0];

  return {
    steps,
    advancedCards,
    nextStep: actionable,
    readyRequiredCount,
    totalRequiredCount: required.length,
    progressLabel: `${readyRequiredCount} of ${required.length} required steps ready`,
    progressHelper:
      actionable.status === 'Blocked'
        ? `${actionable.title} is waiting on earlier steps.`
        : `Next: ${actionable.title}`,
  };
}
