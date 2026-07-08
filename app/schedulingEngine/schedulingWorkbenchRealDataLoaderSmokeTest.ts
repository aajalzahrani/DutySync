import { loadSchedulingWorkbenchRealData } from './schedulingWorkbenchRealDataLoader';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Scheduling workbench real data loader smoke test failed: ${message}`);
  }
}

export async function runSchedulingWorkbenchRealDataLoaderSmokeTest(): Promise<void> {
  const result = await loadSchedulingWorkbenchRealData({
    runId: 'loader-smoke',
    generatedAt: '2026-07-08T00:00:00.000Z',
    reader: {
      async loadEmployeeRecords() {
        return [
          {
            employeeId: '007838',
            fullName: 'Owner Staff',
            staffProfile: {
              displayName: 'Owner Staff',
              employeeId: '007838',
            },
            schedulingProfile: {
              homeGroup: 'CC_SHIFTS',
            },
            religion: 'Muslim',
            staffActive: true,
          },
        ];
      },
      async loadDemandRecords() {
        return [];
      },
      async loadAvailabilityRecords() {
        return [];
      },
      async loadExceptionRecords() {
        return [];
      },
    },
  });

  assert(result.source === 'scheduling_workbench_real_data_loader_v1', 'Loader source should be stable.');
  assert(result.adapterInput.employeeRecords[0]?.employeeId === '007838', 'Employee ID should remain a string with leading zeros.');
  assert(result.readiness.employeeCount === 1, 'One employee should be available to the adapter.');
  assert(result.readiness.demandCount === 0, 'Missing demand should be visible.');
  assert(result.readiness.hasBlockingIssues === true, 'Missing demand should block preview execution.');
  assert(result.realDataConnected === false, 'Connected flag should stay false while readiness has blockers.');
}
