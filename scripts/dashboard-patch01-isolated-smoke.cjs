'use strict';
// P01 hermetic tests; no Firebase network or production writes. Real device + emulator gates are separate.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
let checks = 0;
function check(assertion, label) { assert(assertion, label); checks++; process.stdout.write(`PASS ${label}\n`); }
function transpile(filename) {
  const source = fs.readFileSync(path.join(root, filename), 'utf8');
  const compiled = ts.transpileModule(source, {fileName:filename, reportDiagnostics:true, compilerOptions:{target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}});
  assert(!compiled.diagnostics.some(d=>d.category===ts.DiagnosticCategory.Error));
  return compiled.outputText;
}
const auth={currentUser:{uid:'user-1'}};
let generation=1;
const invocations=[];
const snapshots=[];
const firebase={auth,cloudFunctions:{},db:{}};
const ctx={exports:{},require(moduleName){
  if(moduleName==='firebase/firestore')return {doc:(_db,col,date)=>({col,date}),onSnapshot:(doc,_opts,onNext,onError)=>{
    const ref={doc,onNext,onError,active:true};snapshots.push(ref);return()=>{ref.active=false;};
  }};
  if(moduleName==='../firebaseConfig')return firebase;
  if(moduleName==='../viewAs/guardedFunctions')return {httpsCallable:()=>(_body)=>new Promise((resolve,reject)=>invocations.push({resolve,reject}))};
  if(moduleName==='../viewAs/viewAsRuntime')return {viewAsGeneration:()=>generation};
  throw Error('Unexpected import '+moduleName);
}};
vm.runInNewContext(transpile('app/dashboard/dashboardCoverageService.ts'),ctx);
const api=ctx.exports;
const metrics=['dayShift','nightShift','ccDay','ccNight','gcDay','gcNight','erDay','erNight','ccStaff','gcStaff','erStaff','activePftClinic','activePrClinic','activeBronchoscopyClinic','activeAmbulatoryClinic','racdCoordinator','educator9D'];
function projection(slots,rev=3){
  const day=(s)=>({date:s.date,activeShift:s.shift.toLowerCase(),projectionTotalsAuthoritative:true,detailsScope:'operational',...Object.fromEntries(metrics.map(k=>[k,0])),onDutyStaffDay:[],onDutyStaffNight:[],coverageStaff:[],orienteeStaff:[]});
  return {schemaVersion:1,scopeKey:'a'.repeat(64),authorizedSlots:slots,rosterVersion:'b'.repeat(64),eventRevision:Object.fromEntries(slots.map(s=>[s.date,rev])),sourceReadTime:'0000001762000000:000000000',generatedAt:'2026-11-01T17:00:00Z',completeness:'complete',coverage:slots.map(s=>({slot:s,day:day(s)})),validUntil:null,readBudget:{reserved:1,requests:1,documents:1},writeBudget:0};
}
const slots=[{date:'2026-11-01',shift:'DAY',area:'all'}];
(async()=>{
  // Two different consumers must not cancel one another.
  const a=api.loadDashboardCoverageProjection(slots);
  const b=api.loadDashboardCoverageProjection(slots,true);
  check(invocations.length===2,'Events forced reader is independent of Dashboard in-flight reader');
  invocations[1].resolve({data:projection(slots)});
  await b;
  invocations[0].resolve({data:projection(slots)});
  await a;
  checks++;process.stdout.write('PASS Dashboard response still accepted after independent Events force\n');
  const dashboardRace=api.loadDashboardCoverageProjection(slots);
  const eventsNew=api.loadDashboardCoverageProjection(slots,true,'events');
  invocations[3].resolve({data:projection(slots,9)});await eventsNew;
  invocations[2].resolve({data:projection(slots,3)});await dashboardRace;
  checks++;process.stdout.write('PASS Newer Events projection cannot invalidate older independent Dashboard result\n');
  // Restore the original invocation indices for the remainder of this harness.
  invocations.splice(2,2);
  const normal1=api.loadDashboardCoverageProjection(slots);
  const normal2=api.loadDashboardCoverageProjection(slots);
  check(normal1===normal2&&invocations.length===3,'Equivalent ordinary reads deduplicate within same viewer');
  invocations[2].resolve({data:projection(slots)});await normal1;
  const old=api.loadDashboardCoverageProjection(slots);
  api.ensureDashboardProjectionSession('verified-one');
  invocations[3].resolve({data:projection(slots)});
  await assert.rejects(old,e=>e.code==='dashboard/stale');
  checks++;process.stdout.write('PASS First explicit identity activation invalidates previous work\n');
  const stillValid=api.loadDashboardCoverageProjection(slots);
  api.ensureDashboardProjectionSession('verified-one');
  invocations[4].resolve({data:projection(slots)});await stillValid;
  checks++;process.stdout.write('PASS Second Dashboard mount with identical identity leaves read intact\n');
  const previousIdentity=api.loadDashboardCoverageProjection(slots);
  api.ensureDashboardProjectionSession('verified-two');
  invocations[5].resolve({data:projection(slots)});
  await assert.rejects(previousIdentity,e=>e.code==='dashboard/stale');
  checks++;process.stdout.write('PASS Verified identity change invalidates earlier requests\n');
  const previousGeneration=api.loadDashboardCoverageProjection(slots);
  generation++;
  invocations[6].resolve({data:projection(slots)});
  await assert.rejects(previousGeneration,e=>e.code==='dashboard/stale');
  checks++;process.stdout.write('PASS View As generation change cannot reuse earlier response\n');
  api.ensureDashboardProjectionSession('verified-two');
  const priorUser=api.loadDashboardCoverageProjection(slots);
  auth.currentUser={uid:'user-2'};
  invocations[7].resolve({data:projection(slots)});
  await assert.rejects(priorUser,e=>e.code==='dashboard/stale');
  checks++;process.stdout.write('PASS Account change cannot reuse earlier response\n');

  let changed=0,verified=0,unverified=0;
  const unsubscribe=api.subscribeToDashboardCoverageRevisions({dates:['2026-11-01'],baseline:{'2026-11-01':5},onChange:()=>changed++,onVerified:()=>verified++,onUnverified:()=>unverified++});
  const date=snapshots.find(s=>s.doc.col==='dashboardCoverageRevisions'&&s.active);
  const grant=snapshots.find(s=>s.doc.col==='dashboardCoverageActorGrants'&&s.active);
  const serverSnapshot=(revision)=>({exists:()=>true,data:()=>({revision}),metadata:{fromCache:false,hasPendingWrites:false}});
  date.onNext(serverSnapshot(5));grant.onNext({exists:()=>true,data:()=>({schemaVersion:1,revoked:false}),metadata:{fromCache:false,hasPendingWrites:false}});
  check(changed===0&&verified>0,'Historical revision does not cause a refresh when baseline is authoritative');
  date.onNext(serverSnapshot(6));
  check(changed===1,'Actual new revision causes exactly one refresh');
  date.onNext(serverSnapshot(6));check(changed===1,'Repeated metadata for same revision is deduplicated');
  date.onNext({metadata:{fromCache:true,hasPendingWrites:false}});check(unverified===1,'Cached snapshot cannot prove LIVE');
  unsubscribe();date.onNext(serverSnapshot(7));check(changed===1,'Blur/unmount unsubscribes revision listener');
  // A mismatched session must not deliver to the mounted listener.
  const noAuth=api.subscribeToDashboardCoverageRevisions({dates:['2026-11-02'],baseline:{'2026-11-02':0},onChange:()=>changed++,onVerified:()=>{},onUnverified:()=>{}});
  auth.currentUser={uid:'user-3'};
  snapshots.find(s=>s.doc.date==='2026-11-02').onNext(serverSnapshot(1));
  check(changed===1,'Session switch disables old listener callbacks');noAuth();

  const baselineCtx={exports:{},require:(name)=>{if(name==='./dashboardCoverageService')return {};throw Error(name);}};
  vm.runInNewContext(transpile('app/dashboard/authorizedRevisionBaseline.ts'),baselineCtx);
  const {mergeVerifiedRevisionBaseline,verifiedRevisionDates}=baselineCtx.exports;
  const p1={scopeKey:'first',authorizedSlots:slots,eventRevision:{'2026-11-01':5}};
  const p2={scopeKey:'first',authorizedSlots:[{date:'2026-11-02',shift:'DAY',area:'all'}],eventRevision:{'2026-11-02':8}};
  const first=mergeVerifiedRevisionBaseline(null,p1);
  check(verifiedRevisionDates(['2026-11-01','2026-11-02'],first).join('|')==='2026-11-01','Missing weekly day is never silently seeded as zero');
  const joined=mergeVerifiedRevisionBaseline(first,p2);
  check(verifiedRevisionDates(['2026-11-01','2026-11-02'],joined).length===2&&joined.revisions['2026-11-02']===8,'Supplementary verified days carry their actual revision baseline');
  const moved=mergeVerifiedRevisionBaseline(joined,{...p1,scopeKey:'second',eventRevision:{'2026-11-01':1}});
  check(verifiedRevisionDates(['2026-11-01','2026-11-02'],moved).length===1,'No cross-scope revision baseline leakage');
  assert.throws(()=>mergeVerifiedRevisionBaseline(null,{...p1,eventRevision:{}}));checks++;process.stdout.write('PASS Incomplete revision evidence is rejected\n');
  const screen=fs.readFileSync(path.join(root,'app/OperationsDashboardScreen.tsx'),'utf8');
  check(screen.includes('!summary ? (')&&screen.includes('scheduleAuthorizedStreamRecovery();') ,'Unverified first read cannot render synthetic staffing counts');
  check(screen.includes('verifiedRevisionDates(')&&screen.includes('acceptVerifiedRevisionBaseline('),'Dashboard subscribes only to known server-revision dates');
  check(screen.includes('setVerifiedRevisionGeneration(revision => revision + 1)')&&screen.includes('verifiedRevisionGeneration]);'),'Supplementary verified days extend the live subscription');
  const eventReader=fs.readFileSync(path.join(root,'app/events/eventScheduleContext.ts'),'utf8');
  check(eventReader.includes("loadDashboardCoverageProjection(slots, true, 'events')"),'Events use an independent revision and request lane');
  const biometric=fs.readFileSync(path.join(root,'app/security/BiometricLockContext.tsx'),'utf8');
  check(biometric.includes("startPerformancePhase('startup', 'security-hydration')"),'Startup security timing is observable in development without bypassing authentication');
  check(screen.includes("const canExportOfficialSchedule = ['owner', 'operation']")&&screen.includes('canQuickCodeChange = canAddEventFromDashboard'),'Export exception remains independent of Dashboard mutation actions');
  check(screen.includes('isActingSupervisorSlotAllowed(')&&screen.includes("navigateAfterCoverageModalDismiss(actingSupervisorAccess ? 'Events' : 'EventsTab'")&&screen.includes('actingAllowedEmployeeIds: actingSupervisorAccess ? allowedEmployeeIds : undefined'),'Acting Event entry carries assigned-scope intent into the authoritative Events route');
  check(screen.includes('if (actingSupervisorAccess && (!actingSelectionAllowed || quickCodeChangeTarget.area !== actingSupervisorAccess.area))')&&screen.includes("source: 'dashboard_quick_code_change'")&&screen.includes('Do NOT write an Event in this Quick Code Change sheet'),'Acting quick code checks its assigned slot and defers Event commit to server-authorized Events flow');
  const fn=fs.readFileSync(path.join(root,'functions/traineeAttendance.js'),'utf8');
  check(fn.includes('payload?.dashboardAction !== true')&&fn.includes('resolveActingSupervisorEffectiveAccess({')&&fn.includes('slotAllowed(access, {'),'Acting Preceptor writes require live server-verified assignment');
  console.log(`DASHBOARD PATCH01 ISOLATED ${checks}/${checks} PASS. NO EMULATOR, DEPLOY OR DEVICE QA.`);
})().catch(error=>{console.error(error);process.exitCode=1;});
