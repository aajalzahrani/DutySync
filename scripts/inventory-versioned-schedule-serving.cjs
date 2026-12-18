'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const [liveFile, candidateFile, evidenceDirectory] = process.argv.slice(2);
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const live = read(liveFile);
const previous = new Map(read(candidateFile).map(row => [row.export, row]));
const writeRoute = /^(?:activateEmployeeAccount|backfillEmployeeAccessPrincipals|deleteEmployeeAccount|deleteMyAccount|reviewAccessRequest|(?:create|respondTo|finalize|reconcile|closeStarted).*Swap|mutate(?:EmployeeDirectory|ShiftEventOperational|LoadStatsShift)|personnelFileControlApi|purgeInactivePersonnelFileOnEmployeeInactive|(?:process|request|clear|cancel|import|oneDrive|googleDrive).*?(?:Schedule|Roster)|(?:dutysyncWorkbookPortal|processGoogleDrivePortalReceipt))/i;
const relevantName = /(?:schedule|workbook|roster|coverage|slot|timeback|event|employee|personnel|planbaseline|manpower|loadstats|actingSupervisor|education|educator|orientee|preceptor|attendance|shift|swap|prediction|broadcast|notification)/i;
const previousGoogleStages = { processGoogleDriveScheduleSync: 'processgoogledriveschedulesync', googleDriveScheduleSyncApi: 'googledriveschedulesyncapi' };
const swapStages = { createSwapRequest: 'createswaprequest', respondToSwap: 'respondtoswap', finalizeSwapDecision: 'finalizeswapdecision' };
const stages = { ...previousGoogleStages, ...swapStages };
const functions = live.map(route => {
  const archive = previous.get(route.name);
  const stagePath = stages[route.name] && path.join(evidenceDirectory, stages[route.name] + '-versioned-stage-evidence.json');
  const candidate = stagePath && fs.existsSync(stagePath) ? read(stagePath) : null;
  const writer = writeRoute.test(route.name);
  const declared = Boolean(archive?.liveExists);
  return { name: route.name, environment: route.environment, runtime: route.runtime,
    priority: writer ? 'writer_or_mutating_entrypoint_review' : declared ? 'candidate_inventory_consumer_review' :
      relevantName.test(route.name) ? 'name_matches_schedule_dependency_review' : 'serving_source_classification_required',
    archiveExportLoaded: declared && archive.archiveLoad === 'export_loaded',
    stagedRevision: candidate?.ready === true ? candidate.staged : null,
    productionFenceAndJournalProven: false };
});
assert.equal(new Set(functions.map(route => route.name)).size, live.length);
const priorityCounts = {};
for (const route of functions) priorityCounts[route.priority] = (priorityCounts[route.priority] || 0) + 1;
console.log(JSON.stringify({ totalLive: functions.length, priorityCounts, fullSourceDependencyClosureProven: false, functions }, null, 2));
