import { executeSchedulingRealDataBridgeTrialRun } from './schedulingRealDataBridge';
import {
  buildSchedulingRealAppReadSourcesBridgeInput,
  normalizeSchedulingRealAppHomeGroup,
  normalizeSchedulingRealAppReligion,
} from './schedulingRealAppReadSourcesAdapter';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling real app read sources adapter smoke test failed: ${message}`);
  }
}

export function runSchedulingRealAppReadSourcesAdapterSmokeTest(): void {
  assert(normalizeSchedulingRealAppReligion('Muslim') === 'Muslim', 'Muslim religion should normalize.');
  assert(normalizeSchedulingRealAppReligion('Non Muslim') === 'Non-Muslim', 'Non-Muslim religion should normalize.');
  assert(normalizeSchedulingRealAppReligion('') === 'Unknown', 'Missing religion should normalize to Unknown.');
  assert(normalizeSchedulingRealAppHomeGroup('CC') === 'CC_SHIFTS', 'CC should map to CC_SHIFTS.');
  assert(normalizeSchedulingRealAppHomeGroup('Respiratory Education') === 'RESPIRATORY_EDUCATION', 'Education should map.');

  const output = buildSchedulingRealAppReadSourcesBridgeInput({
    runId: 'smoke-real-app-sources',
    generatedAt: '2026-06-21T10:00:00.000Z',
    isRamadanActive: true,
    employeeRecords: [
      {
        employeeId: '007838',
        fullName: 'Owner Staff',
        staffProfile: {
          religion: 'Muslim',
          workingAreas: '(CC);#(Education)',
        },
        schedulingProfile: {
          homeGroup: 'CC_SHIFTS',
          skillIds: ['AICU'],
          maxAssignments: 2,
        },
        isActive: true,
      },
      {
        employeeId: '001306',
        employeeName: 'Night Staff',
        religionGroup: 'Non-Muslim',
        homeGroup: 'GC',
        skillIds: ['GC'],
      },
      {
        employeeId: '000777',
        employeeName: 'Needs Review',
        staffProfile: {
          displayName: 'Needs Review',
        },
      },
    ],
    demandRecords: [
      {
        id: 'cc-day-2026-06-21',
        date: '2026-06-21',
        shiftCode: 'D',
        requiredCount: 1,
        minimumCount: 1,
        requiredSkillIds: ['CC_SHIFTS'],
      },
      {
        id: 'gc-night-2026-06-21',
        date: '21/06/2026',
        shift: 'N',
        required: 1,
        minimum: 1,
        eligibleEmployeeIds: ['001306'],
      },
    ],
    availabilityRecords: [
      {
        employeeId: '007838',
        date: '2026-06-22',
        reason: 'Annual Leave',
      },
    ],
    exceptionRecords: [
      {
        employeeId: '001306',
        date: '2026-06-21',
        severity: 'warning',
        reason: 'Manual review',
      },
    ],
  });

  assert(output.bridgeInput.employeeRecords.length === 3, 'Employees should map into bridge input.');
  assert(output.bridgeInput.demandRecords.length === 2, 'Demand should map into bridge input.');
  assert(output.bridgeInput.availabilityRecords?.length === 1, 'Availability should map into bridge input.');
  assert(output.bridgeInput.exceptionRecords?.length === 1, 'Exceptions should map into bridge input.');
  assert(output.bridgeInput.employeeRecords[0].employeeId === '007838', 'Employee ID should preserve leading zeros.');
  assert(output.bridgeInput.employeeRecords[1].employeeId === '001306', 'Second employee ID should preserve leading zeros.');
  assert(output.bridgeInput.employeeRecords[2].homeGroup === 'UNASSIGNED', 'Missing scheduling profile should be UNASSIGNED.');
  assert(output.bridgeInput.employeeRecords[0].skillIds?.includes('CC_SHIFTS'), 'Home Group should be a skill hint.');
  assert(output.bridgeInput.demandRecords[1].date === '2026-06-21', 'Mixed date formats should normalize.');
  assert(output.readiness.hasBlockingIssues === true, 'Unknown religion during Ramadan should block readiness.');
  assert(output.readiness.isReadyForPreview === false, 'Blocking readiness should prevent ready state.');
  assert(output.readiness.religionCounts.Muslim === 1, 'Religion counts should include Muslim.');
  assert(output.readiness.religionCounts['Non-Muslim'] === 1, 'Religion counts should include Non-Muslim.');
  assert(output.readiness.religionCounts.Unknown === 1, 'Religion counts should include Unknown.');
  assert(
    output.readiness.issues.some((issue) => issue.id === 'employee_unknown_religion_ramadan' && issue.severity === 'blocking'),
    'Ramadan Unknown religion should be a blocking issue.',
  );
  assert(
    output.readiness.issues.some((issue) => issue.id === 'employee_home_group_unassigned'),
    'Missing Home Group should be reported.',
  );

  const trialPackage = executeSchedulingRealDataBridgeTrialRun(output.bridgeInput);
  assert(trialPackage.safety.isReadOnly === true, 'Trial package must stay read-only.');
  assert(trialPackage.safety.connectedToFirebaseWrite === false, 'Trial package must not connect to Firebase writes.');
  assert(trialPackage.safety.connectedToCurrentSchedulePublish === false, 'Trial package must not publish current schedule.');
}
