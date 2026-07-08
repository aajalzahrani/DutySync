import {
  buildSchedulingRealAppReadSourcesBridgeInput,
  type SchedulingRealAppRawAvailabilityRecord,
  type SchedulingRealAppRawDemandRecord,
  type SchedulingRealAppRawEmployeeRecord,
  type SchedulingRealAppRawExceptionRecord,
  type SchedulingRealAppReadSourcesAdapterInput,
  type SchedulingRealAppReadinessReport,
} from './schedulingRealAppReadSourcesAdapter';

export interface SchedulingWorkbenchRealDataReader {
  loadEmployeeRecords(): Promise<readonly SchedulingRealAppRawEmployeeRecord[]>;
  loadDemandRecords(): Promise<readonly SchedulingRealAppRawDemandRecord[]>;
  loadAvailabilityRecords(): Promise<readonly SchedulingRealAppRawAvailabilityRecord[]>;
  loadExceptionRecords(): Promise<readonly SchedulingRealAppRawExceptionRecord[]>;
}

export interface SchedulingWorkbenchRealDataLoaderInput {
  reader: SchedulingWorkbenchRealDataReader;
  runId?: string;
  generatedAt?: string;
  isRamadanActive?: boolean;
}

export interface SchedulingWorkbenchRealDataLoaderResult {
  source: 'scheduling_workbench_real_data_loader_v1';
  realDataConnected: boolean;
  adapterInput: SchedulingRealAppReadSourcesAdapterInput;
  readiness: SchedulingRealAppReadinessReport;
}

export async function loadSchedulingWorkbenchRealData(
  input: SchedulingWorkbenchRealDataLoaderInput,
): Promise<SchedulingWorkbenchRealDataLoaderResult> {
  const [employeeRecords, demandRecords, availabilityRecords, exceptionRecords] = await Promise.all([
    input.reader.loadEmployeeRecords(),
    input.reader.loadDemandRecords(),
    input.reader.loadAvailabilityRecords(),
    input.reader.loadExceptionRecords(),
  ]);

  const adapterInput: SchedulingRealAppReadSourcesAdapterInput = {
    runId: input.runId,
    generatedAt: input.generatedAt,
    isRamadanActive: input.isRamadanActive,
    employeeRecords,
    demandRecords,
    availabilityRecords,
    exceptionRecords,
  };
  const adapterOutput = buildSchedulingRealAppReadSourcesBridgeInput(adapterInput);

  return {
    source: 'scheduling_workbench_real_data_loader_v1',
    realDataConnected: !adapterOutput.readiness.hasBlockingIssues,
    adapterInput,
    readiness: adapterOutput.readiness,
  };
}
