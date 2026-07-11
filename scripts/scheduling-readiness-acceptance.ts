import { mergeStaffDirectorySchedulingProfile, suggestSchedulingProfileFromDirectory } from '../app/schedulingEngine/employeeSchedulingProfileBulkTools';
import { createInitialSchedulingProfileFromStaffDirectory, mapStaffDirectoryRowToEmployeeMaster } from '../app/schedulingEngine/staffDirectoryMapper';
import { RECOMMENDED_SCHEDULING_SETTINGS } from '../app/schedulingEngine/production/schedulingSettings';
import { classifySchedulingWorkforce, type DirectorySchedulingRecord } from '../app/schedulingEngine/production/schedulingWorkforce';

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

const sourceRow = {
  Status: 'Active',
  'Employee ID': '001234',
  'E mail Display Name': 'Anonymized Employee',
  Department: 'Respiratory Critical Care Department',
  Position: 'Respiratory Therapist',
  'Working Areas': '(CC);#(GC)',
  Religion: 'Muslim',
  'Respiratory Hiring Date': '2020-01-01',
};
const repositoryRoot = path.resolve(__dirname, '..');
const readinessServiceSource = fs.readFileSync(path.join(repositoryRoot, 'app', 'schedulingProfileService.ts'), 'utf8');
const builderSource = fs.readFileSync(path.join(repositoryRoot, 'app', 'ScheduleBuilderScreen.tsx'), 'utf8');
assert(readinessServiceSource.includes("orderBy(documentId())") && readinessServiceSource.includes('collectPaginatedResults') && !readinessServiceSource.includes("where('staffActive', '==', true)"), 'Readiness must page through all Directory records and classify status after loading.');
assert(builderSource.includes("{ user, startDate, endDate, fullExclusionEmployeeIds:") && builderSource.includes('historicalWorkbookOnlyCount:'), 'Schedule Builder must pass selected-period exclusion and historical context into Scheduling Readiness.');
const initial = createInitialSchedulingProfileFromStaffDirectory(sourceRow);
const suggestions = suggestSchedulingProfileFromDirectory(mapStaffDirectoryRowToEmployeeMaster(sourceRow));
assert(initial.profile.reviewStatus !== 'confirmed', 'Directory suggestions must not become silent final decisions.');
assert(suggestions.homeScheduleArea === 'CC' && suggestions.schedulingCategory === '12-Hour Shift Staff', 'CC Directory suggestion is missing.');
assert(suggestions.crossCoverageEligible === 'Yes', 'Multiple Working Areas should produce an unconfirmed Cross Coverage suggestion.');

const preserved = mergeStaffDirectorySchedulingProfile({ ...sourceRow, Department: 'Respiratory General Care Department' }, {
  ...initial.profile,
  homeGroup: 'CC_SHIFTS',
  homeScheduleArea: 'CC',
  schedulingCategory: '12-Hour Shift Staff',
  crossCoverageEligible: 'No',
  firstWorkingDateOverride: '2026-07-02',
  periodParticipation: { status: 'Excluded', reason: 'Training', startDate: '2026-07-04', endDate: '2026-07-05', note: null },
  reviewStatus: 'confirmed',
});
assert(preserved.homeScheduleArea === 'CC' && preserved.crossCoverageEligible === 'No' && preserved.periodParticipation?.reason === 'Training', 'Staff synchronization erased app-managed scheduling fields.');

const directory = (employeeId: string, active = true): DirectorySchedulingRecord => ({ id: employeeId, employeeId, employeeName: 'Anonymized Employee', workingArea: '(CC);#(GC)', department: 'Respiratory Critical Care Department', section: '', position: '', jobCategory: '', religionGroup: 'Muslim', status: active ? 'Active' : 'Inactive', active, respiratoryHiringDate: '2020-01-01', lastWorkingDate: null });
const rows = [directory('001234'), directory('001235'), directory('001236', false)];
const profiles = {
  '001234': { homeScheduleArea: 'CC', schedulingCategory: '12-Hour Shift Staff', crossCoverageEligible: 'Yes', reviewStatus: 'confirmed', periodParticipation: { status: 'Excluded', reason: 'Temporary Assignment', startDate: '2026-07-03', endDate: '2026-07-04', note: null } },
  '001235': { homeScheduleArea: 'GC', schedulingCategory: '12-Hour Shift Staff', crossCoverageEligible: 'No', reviewStatus: 'confirmed', periodParticipation: { status: 'Excluded', reason: 'External Plan', startDate: null, endDate: null, note: null } },
  '001236': { homeScheduleArea: 'CC', schedulingCategory: '12-Hour Shift Staff', crossCoverageEligible: 'Yes', reviewStatus: 'confirmed', periodParticipation: { status: 'Included', reason: null, startDate: null, endDate: null, note: null } },
};
const workforce = classifySchedulingWorkforce({ directory: rows, profiles, settings: RECOMMENDED_SCHEDULING_SETTINGS, startDate: '2026-07-01', endDate: '2026-07-07' });
assert(workforce.included.length === 1 && workforce.included[0].participationExcludedDates?.length === 2, 'Partial exclusion did not preserve only eligible dates.');
assert(workforce.excluded.some((row) => row.employeeId === '001235') && workforce.excluded.some((row) => row.employeeId === '001236'), 'Full-period or inactive exclusion failed.');

console.log(JSON.stringify({ accepted: true, evidence: 'Anonymized realistic fixture and production source trace', allDirectoryQueryGuard: true, selectedPeriodHandoffGuard: true, allDirectoryRowsReviewed: rows.length, included: workforce.included.length, excluded: workforce.excluded.length, partialExcludedDates: workforce.included[0].participationExcludedDates?.length || 0, suggestionsRemainUnconfirmed: true, appManagedFieldsPreserved: true }, null, 2));
import fs from 'node:fs';
import path from 'node:path';
