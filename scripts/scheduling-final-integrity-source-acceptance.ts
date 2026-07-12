import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');
const assert = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };

const builder = read('app/ScheduleBuilderScreen.tsx');
const service = read('app/scheduleBuilderService.ts');
const approvedExport = read('app/schedulingApprovedExport.ts');
const runtime = read('app/schedulingOwnerWorkflowRuntime.ts');
const repository = read('app/schedulingRepository.ts');
const profiles = read('app/schedulingProfileService.ts');
const publishedCalendar = read('app/schedulingPublishedCalendar.ts');
const productionFiles = fs.readdirSync(path.join(root, 'app', 'schedulingEngine', 'production')).filter((name) => name.endsWith('.ts')).map((name) => read(path.join('app', 'schedulingEngine', 'production', name)));
const productionSource = [builder, service, approvedExport, runtime, repository, profiles, publishedCalendar, ...productionFiles].join('\n');

for (let step = 1; step <= 11; step += 1) {
  const count = [...builder.matchAll(new RegExp(`if \\(step === ${step}(?: \\&\\& draft)?\\)`, 'g'))].length;
  assert(count === 1, `Schedule Builder step ${step} must have exactly one branch; found ${count}.`);
}
assert(builder.includes('previousBlockers.length > 0') && !/disabled=\{[^}]*unresolvedEmployeeIds\.length/.test(builder), 'Previous Schedule Continue must use canonical blocking issues.');
assert(approvedExport.includes('loadApprovedVersionForExport') && !approvedExport.includes('loadSchedulingDraft'), 'Approved export must hydrate the immutable approved version only.');
assert(runtime.includes('buildImmutableApprovedExportRecord') && runtime.includes('approvedSnapshotHash'), 'Approved version ID and hash verification must remain wired.');
assert(repository.includes('collectPaginatedResults') && profiles.includes('collectPaginatedResults') && publishedCalendar.includes('startAfter'), 'Scheduling collection reads must be paginated.');
assert(!/limit\((?:500|800|1000)\)|READ_LIMIT/.test([runtime, repository, profiles, publishedCalendar].join('\n')), 'Fixed scheduling read limits must not return.');
assert(profiles.includes('executeSchedulingWriteBatches') && profiles.includes('failedEmployeeIds'), 'Bulk profile writes must report batch failures.');
assert(runtime.includes('replaceOverlappingActivePeriods') && runtime.includes('replacedPointers') && runtime.includes('rollbackCompleted'), 'Overlap replacement and rollback restoration must remain explicit.');
assert(!/(?:node:fs|node:path|from ['"]fs['"]|from ['"]path['"]|require\(['"]fs['"]\)|require\(['"]path['"]\))/.test(productionSource), 'Node-only imports are forbidden in the production scheduling graph.');
const legacyCollections = ['employeeRosters', 'rosterDailyCoverage', 'rosterUploads', 'swapAvailabilityIndex', 'onCallDaily'];
const productionSources = [
  ['app/ScheduleBuilderScreen.tsx', builder],
  ['app/scheduleBuilderService.ts', service],
  ['app/schedulingApprovedExport.ts', approvedExport],
  ['app/schedulingOwnerWorkflowRuntime.ts', runtime],
  ['app/schedulingRepository.ts', repository],
  ['app/schedulingProfileService.ts', profiles],
  ['app/schedulingPublishedCalendar.ts', publishedCalendar],
  ...fs.readdirSync(path.join(root, 'app', 'schedulingEngine', 'production'))
    .filter((name) => name.endsWith('.ts'))
    .map((name) => [path.join('app', 'schedulingEngine', 'production', name), read(path.join('app', 'schedulingEngine', 'production', name))] as const),
] as const;
for (const [relative, source] of productionSources) {
  const readOnlySyncedRosterRepository = relative === 'app/schedulingRepository.ts';
  for (const collection of legacyCollections) {
    if (!source.includes(collection)) continue;
    if (readOnlySyncedRosterRepository && (collection === 'employeeRosters' || collection === 'rosterUploads')) continue;
    throw new Error(`Production Scheduling Engine must not reference legacy collection ${collection} in ${relative}.`);
  }
  if (readOnlySyncedRosterRepository) {
    assert(
      !/(setDoc|addDoc|updateDoc|deleteDoc)\s*\([^\n]*(employeeRosters|rosterUploads)|writeBatch[\s\S]{0,500}(employeeRosters|rosterUploads)/.test(source),
      'Scheduling repository may read synced roster collections for previous context, but must never write them.',
    );
  }
}

console.log(JSON.stringify({ accepted: true, scheduleBuilderSteps: 11, immutableApprovedExport: true, paginatedSchedulingReads: true, bulkFailureReporting: true, overlapRollbackRestoration: true, nodeOnlyImports: 0, readOnlySyncedRosterCollectionReferences: 2, forbiddenLegacyCollectionReferences: 0 }, null, 2));
