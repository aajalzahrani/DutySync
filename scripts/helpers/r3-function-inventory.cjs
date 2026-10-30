"use strict";
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const baseName="getMyNotificationHistory";
const blockedName="r3BridgeAuthenticatedClientNotification";
const newRows=Object.freeze([
  {name:"r3MutateClientWorkflow",version:"v2",trigger:"callable",location:"us-central1",memory:"256",runtime:"nodejs22"},
]);
const deferredNames=Object.freeze(["getManpowerFeatureAvailability", "getManpowerOperationalCoverage", "issueManpowerNeededAt1300", "manpowerOfficialCalendarApi", "mutateLoadStatsShift", "mutateManpowerVacationBooking", "readPublishedSchedulingCalendar", "reconcileManpowerBookingOnWrite", "submitManpowerNeededResponse"]);
// Patch 01 promotes management/transaction callables only. No dispatch,
// scheduler, background handoff trigger, or implicit operational activation.
const managementNames=Object.freeze(['getManpowerFeatureAvailability','manpowerOfficialCalendarApi','mutateManpowerVacationBooking']);
const coverageSaveNames=Object.freeze(['mutateLoadStatsShift']);
const educationReadRows=Object.freeze([{name:'readEducation9DCoverage',version:'v2',trigger:'callable',location:'us-central1',memory:'256',runtime:'nodejs22'}]);
function digest(items){return crypto.createHash("sha256").update(JSON.stringify(items.slice().sort((a,b)=>a.name.localeCompare(b.name)))).digest("hex");}
module.exports=function verify(contract){
 const m13=require("./reviewed-m13-production-delta.cjs");
 m13.verifyContract(contract);
 const all=contract.expectedFunctions.filter(x=>!m13.PROMOTED.includes(x.name));
 const dashboard=require('../dashboard-event-coverage-r3.contract.json').addedFunctions;
 const dashboardNames=new Set(dashboard.map(row=>row.name));
 assert.deepEqual([...dashboardNames].sort(),['readDashboardEventCoverage','dashboardCoverageOnEventWrite','dashboardCoverageOnBookingWrite','dashboardCoverageOnRosterWrite','dashboardCoverageOnRosterAssignmentWrite','dashboardCoverageOnEmployeeWrite','dashboardCoverageOnPrincipalWrite','dashboardCoverageOnScopeWrite'].sort());
 assert.equal(digest(all.filter(row=>!dashboardNames.has(row.name))),'050679bb87836ab0e6b95b2ed1abd3a0f5784b1c2fc877c2dd8a6aee03b002a7','All previous 156 complete metadata are immutable');
 assert.deepEqual(all.filter(row=>dashboardNames.has(row.name)),dashboard);
 assert.ok(Array.isArray(all));
 assert.equal(new Set(all.map(x=>x.name)).size,all.length,"Duplicate export names");
 const excluded=new Set([baseName,blockedName,...newRows.map(x=>x.name),...deferredNames,...educationReadRows.map(x=>x.name),...dashboardNames]);
 const original=all.filter(x=>!excluded.has(x.name));
 // The immutable 149-row receipt predates the daily-clinical task addition:
 // that row followed processScheduledBroadcastTask rather than alphabetic
 // order. Restore only that historical presentation for legacy digest checks;
 // the actual M13 deployment inventory remains sorted and unchanged.
 const clinicalTaskIndex=original.findIndex(row=>row.name==='processDailyClinicalProgressTimeoutTask');
 assert.ok(clinicalTaskIndex>=0,'Historical daily-clinical task missing');
 const clinicalTask=original.splice(clinicalTaskIndex,1)[0];
 const broadcastTaskIndex=original.findIndex(row=>row.name==='processScheduledBroadcastTask');
 assert.ok(broadcastTaskIndex>=0,'Historical broadcast task missing');
 original.splice(broadcastTaskIndex+1,0,clinicalTask);
 assert.equal(original.length,149,"Immutable original Functions count");
 assert.equal(digest(original),"d0fc63135cbd3e52f75a156abe3dec4f416be0d0ab05d1e0e5e59f0d64731073","Original 149 names and full metadata changed");
 const history=all.filter(x=>x.name===baseName);
 assert.deepEqual(history,[{name:baseName,version:"v2",trigger:"callable",location:"us-central1",memory:"256",runtime:"nodejs22"}]);
 const added=all.filter(x=>newRows.some(y=>y.name===x.name));
 assert.deepEqual(added,newRows.slice().sort((a,b)=>a.name.localeCompare(b.name)));
 assert.ok(!all.some(x=>x.name===blockedName),"Unsafe AuthContext bridge remains");
 const management=all.filter(x=>managementNames.includes(x.name));
 assert.deepEqual(management.slice().sort((a,b)=>a.name.localeCompare(b.name)),managementNames.map(name=>({name,version:'v2',trigger:'callable',location:'us-central1',memory:'256',runtime:'nodejs22'})));
 const coverageSaves=all.filter(x=>coverageSaveNames.includes(x.name));
 assert.deepEqual(coverageSaves,coverageSaveNames.map(name=>({name,version:'v2',trigger:'callable',location:'us-central1',memory:'256',runtime:'nodejs22'})));
 assert.ok(!all.some(x=>deferredNames.includes(x.name)&&!managementNames.includes(x.name)&&!coverageSaveNames.includes(x.name)),"Deferred operational Manpower entered production contract");
 const educationReads=all.filter(x=>educationReadRows.some(y=>y.name===x.name));
 assert.deepEqual(educationReads,educationReadRows);
 const preserved155=all.filter(x=>!educationReadRows.some(y=>y.name===x.name)&&!dashboardNames.has(x.name));
 assert.equal(preserved155.length,155,'All existing 155 Functions remain');
 assert.equal(digest(preserved155),'5b6da4258498e6cef1d892f1b4cc260b55cdac3a6d3800e03fdbdc64b746fecd','Full existing 155 metadata are immutable');
 assert.equal(all.length,164,'Original 156 plus independently tested Dashboard read + seven invalidation triggers only');
 assert.deepEqual(contract.managementRelease,{patch:'Patch01-ChairpersonActing',promotedCallables:managementNames.slice(),existingCount:151,candidateCount:154,operationalDispatchApproved:false});
 assert.equal(contract.stagedRelease.activeExpectedCount,all.length);
 // Keep historical R3 assertions on their exact five-row receipt while M13's
 // real deployment contract independently requires only two still deferred.
 const deferred=m13.historicalDeferred(contract);
 assert.ok(Array.isArray(deferred));
 assert.deepEqual(deferred.map(x=>x.name).sort(),deferredNames.filter(name=>!managementNames.includes(name)&&!coverageSaveNames.includes(name)).sort());
 assert.deepEqual(contract.stagedRelease.deferredManpowerFunctions.slice().sort(),deferred.map(x=>x.name).sort());
 for(const row of deferred){
  assert.match(row.sourceSha256,/^[A-F0-9]{64}$/);
  assert.deepEqual(row.metadata,{name:row.name,version:row.metadata.version,trigger:row.metadata.trigger,location:"us-central1",memory:"256",runtime:"nodejs22"});
  assert.equal(row.metadata.name,row.name);
 }
 assert.equal(digest([...deferred.map(x=>x.metadata),...management,...history,...coverageSaves]),"7d427888680a37a054a77529098ec7363ddd409a94c0f13e4e603eea00622bd4","Original Stage A 10 metadata drift");
 assert.deepEqual(contract.coverageClosureRelease,{revision:'FinalCoverage-20261021',existingCount:154,candidateCount:155,promotedCallables:coverageSaveNames.slice(),boundedReadAction:{function:'loadOperationsPulseReadModel',action:'operational_slot',roles:['owner','operation'],maxPointReads:11},operationalDispatchApproved:false,productionDeploymentApproved:false,publicOTAApproved:false});
 return {original,history,deferred,added,management,coverageSaves,educationReads,preserved155,dashboard,total:all.length};
};
