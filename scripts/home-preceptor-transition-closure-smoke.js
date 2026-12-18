#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { createTraineeAttendanceHandler } = require('../functions/traineeAttendance');
const { coverageDocumentId } = require('../functions/eventTraineeCoverage');
const { resolveTargetContext, orienteeKey } = require('../functions/orienteeMatching');
const root = path.resolve(__dirname, '..');
const date='2026-11-15';
let count=0;
async function check(label,run){await run();console.log('PASS',label);count++;}
const trainee={employeeId:'T100',employeeName:'Fixture Trainee',orienteeCode:'OC1',shiftCode:'OC1',sourceRosterType:'cc',rosterType:'cc',sourceShift:'day'};
const trainers=['A','B','C'].map((ch,i)=>({employeeId:ch+'100',employeeName:'Trainer '+ch,shiftCode:'D'+(i+1),shift:'day',rosterType:'cc'}));
const key=orienteeKey(trainee,resolveTargetContext(trainee,date,'day','cc'));
const collections={
  rosterDailyCoverage:[{id:`${date}_cc`,data:{date,rosterType:'cc',orienteeStaff:[trainee],onDutyStaffDay:trainers}}],
  orienteeManualAssignments:[],shiftEventOperationalLocks:[],traineeEventTrainerCoverage:[],events:[],
  systemSignals:[],orienteeManualAssignmentAudits:[],
};
const snap=row=>({id:row?.id||'',exists:!!row,data:()=>row?.data||{}});
const qs=rows=>({docs:rows.map(snap),size:rows.length,empty:rows.length===0});
function record(col,id){return (collections[col]||[]).find(row=>row.id===id);}
function ref(col,id){return {col,id,get:async()=>snap(record(col,id)),collection:child=>listing(child)};}
function listing(col){return {doc:id=>ref(col,id),where:(field,op,value)=>({limit:n=>({get:async()=>qs((collections[col]||[]).filter(row=>op==='=='?row.data?.[field]===value:(row.data?.[field]||[]).includes(value)).slice(0,n))})})};}
let transactionQueryReads = 0;
const db={collection:listing,runTransaction:async callback=>{
  const changes=[];
  const tx={get:async r=>{
    if (typeof r?.id === 'string' && r.id) return snap(record(r.col,r.id));
    if (typeof r?.get === 'function') {
      transactionQueryReads++;
      return r.get();
    }
    throw Error('Transaction fixture received an unsupported read target');
  },set:(r,data,options)=>changes.push(['set',r,data,options]),create:(r,data)=>changes.push(['create',r,data])};
  const result=await callback(tx);
  changes.forEach(([action,r,data,options])=>{
    const rows=collections[r.col]||(collections[r.col]=[]);
    const existing=record(r.col,r.id);
    if(action==='create'&&existing)throw Error('Duplicate fixture transaction create');
    if(existing)existing.data=options?.merge?{...existing.data,...data}:data;
    else rows.push({id:r.id,data});
  });
  return result;
}};
class HttpsError extends Error {constructor(code,message){super(message);this.code=code;}}
const actors=Object.fromEntries(['t100','a100','b100','c100'].map(id=>[id,{employeeId:id,role:'employee',fullName:id}]));
actors.manager={employeeId:'7838',role:'operation',fullName:'Manager'};
const api=createTraineeAttendanceHandler({
 admin:{firestore:{FieldValue:{serverTimestamp:()=>({testTimestamp:true})}}},db,HttpsError,
 resolveAuthenticatedEmployee:async({auth})=>({data:actors[auth.uid],callerUid:auth.uid,id:auth.uid}),
 normalizeRole:v=>String(v||'').toLowerCase(),canonicalEmployeeId:v=>String(v||'').trim().toLowerCase(),
 evaluateEmployeeAccess:()=>({allowed:true}),todayIsoRiyadh:()=>date,
});
const call=(uid,action,rest={})=>api({action,dateKey:date,...rest},{auth:{uid}});
async function home(expected){
  const t=await call('t100','home_coverage');
  assert.equal(t.trainee?.trainer?.employeeId||null,expected);
  for (const trainer of ['a100','b100','c100']) {
    const view=await call(trainer,'home_coverage');
    assert.deepEqual(view.trainees.map(t=>t.employeeId), trainer===expected?['t100']:[]);
  }
}
async function save(trainerId,reqId){return call('manager','save_manual_assignment',{
  clientRequestId:reqId,assignment:{date,orienteeKey:key,targetArea:'cc',targetShift:'day',trainerEmployeeId:trainerId},
});}
const layer={sourceEventId:'event-1',sourceEventRevision:1,displacedTrainerEmployeeId:'a100',replacementTrainerEmployeeId:'b100',replacementTrainerName:'Trainer B',replacementTrainerShiftCode:'D2',replacementTrainerArea:'cc',eventEmployeeId:'a100',eventType:'sick_leave',targetShift:'day',targetArea:'cc'};
const covId=coverageDocumentId(date,key);
function signalIds(){return record('systemSignals','scheduleChanges')?.data.affectedEmployeeIds||[];}

function typescript(){try{return require('typescript');}catch{return require(path.join(execFileSync('npm',['root','-g'],{encoding:'utf8'}).trim(),'typescript'));}}
const ts=typescript();
const moduleObj={exports:{}};
const compiled=ts.transpileModule(fs.readFileSync(path.join(root,'app/scheduleChangeSignal.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
vm.runInThisContext('(function(require,module,exports){'+compiled+'\n})')((dep)=>{
  if(dep==='firebase/firestore')return {doc:()=>({}),onSnapshot:()=>()=>{}};
  if(dep==='./firebaseConfig')return {db:{}};
  if(dep==='./rosterIdentity')return {normalizeRosterEmployeeId:v=>String(v||'').trim().toLowerCase()};
  if(dep==='./versionedScheduleReader')return {subscribeScheduleSignals:(_collection, callback)=>{
    // The local fixture exercises normalization only; subscription delivery is
    // covered by the separate versioned schedule reader tests.
    return () => {};
  }};
  throw Error('Unexpected dependency: '+dep);
},moduleObj,moduleObj.exports);
const {normalizeScheduleChangeSignal,scheduleChangeAffectsEmployee}=moduleObj.exports;

async function testImportActivation(){
  const src=fs.readFileSync(path.join(root,'functions/rosterSync.js'),'utf8');
  const start=src.indexOf('  const uploadRef = db.collection("rosterUploads").doc(uploadKey);');
  const end=src.indexOf('  await emitProgress({\n    currentPhase: "completed",',start);
  assert.ok(start>0&&end>start,'find actual imported roster activation transaction');
  const body=src.slice(start,end);
  const run=new (Object.getPrototypeOf(async function(){}).constructor)(
   'db','uploadKey','rosterType','uploadData','admin','employeeResult','coverageResult','sourceRosterDates','effectiveImportId',body);
  const importedDb={collection:listing,runTransaction:db.runTransaction};
  const dates=[date,'2026-11-16'];
  await run(importedDb,'cc_2026_p5','cc',{fileName:'fixture'},
   {firestore:{FieldValue:{serverTimestamp:()=>({testTimestamp:true})}}},
   {written:1,deleted:0},{written:1},dates,'import-fixture');
  const live=record('systemSignals','scheduleChanges')?.data;
  assert.equal(live.type,'roster_import');
  assert.deepEqual(live.affectedDates,dates);
  assert.deepEqual(live.affectedEmployeeIds,[]);
  assert.ok(record('rosterUploads','cc'),'active roster and signal committed in same transaction');
  const signal=normalizeScheduleChangeSignal(live);
  for(const id of ['t100','a100','b100','c100']){
    assert.equal(scheduleChangeAffectsEmployee(signal,id,{date,includeOrienteeReviewFallback:false}),true);
    assert.equal(scheduleChangeAffectsEmployee(signal,id,{date:'2026-11-18',includeOrienteeReviewFallback:true}),false);
  }
  // Identical uploads must not force Home to refetch.
  const prior=record('systemSignals','scheduleChanges').data.swapId;
  await run(importedDb,'cc_2026_p5','cc',{fileName:'fixture'},
   {firestore:{FieldValue:{serverTimestamp:()=>({testTimestamp:true})}}},
   {written:0,deleted:0},{written:0},dates,'import-fixture');
  assert.equal(record('systemSignals','scheduleChanges').data.swapId,prior);
}
(async()=>{
 await check('original A is authoritative for all four Homes',async()=>home('a100'));
 await check('manual A to B updates all four Home reads',async()=>{await save('b100','manual-1');assert.ok(transactionQueryReads > 0,'lock query must be read inside the assignment transaction');await home('b100');});
 await check('manual assignment signal includes trainee, old A and new B',async()=>{
   assert.deepEqual([...signalIds()].sort(),['a100','b100','t100']);
 });
 await check('manual B to C updates all Homes and notifies old B',async()=>{
   await save('c100','manual-2'); await home('c100');
   assert.deepEqual([...signalIds()].sort(),['b100','c100','t100']);
 });
 await check('repeated request is idempotent and does not emit a second signal',async()=>{
   const before=record('systemSignals','scheduleChanges').data.swapId;
   const result=await save('c100','manual-2');assert.equal(result.idempotent,true);
   assert.equal(record('systemSignals','scheduleChanges').data.swapId,before);
 });
 await check('Event coverage cannot be overridden by a manual assignment',async()=>{
   collections.orienteeManualAssignments=[];
   collections.traineeEventTrainerCoverage=[{id:covId,data:{date,orienteeKey:key,revision:1,layers:[layer]}}];
   await home('b100');
   await assert.rejects(()=>save('c100','manual-3'),e=>e.code==='failed-precondition'&&/Event coverage/.test(e.message));
   assert.equal(collections.orienteeManualAssignments.length,0);
   await home('b100');
 });
 await check('legacy conflicting manual/Event data fails closed on all Homes',async()=>{
   collections.orienteeManualAssignments=[{id:'legacy',data:{date,orienteeKey:key,orienteeEmployeeId:'t100',targetArea:'cc',targetShift:'day',status:'active',trainerEmployeeId:'c100'}}];
   await home(null);
   collections.orienteeManualAssignments=[];
 });
 await check('canceling active Event restores A and permits manual reassignment',async()=>{
   collections.traineeEventTrainerCoverage=[]; collections.orienteeManualAssignmentAudits=[]; await home('a100');
   await save('c100','manual-4');await home('c100');
 });
 await check('import activation refreshes all three parties without new listener',testImportActivation);
 await check('Home already uses one subscribed signal listener and forced server refresh',async()=>{
   const homeSrc=fs.readFileSync(path.join(root,'app/HomeScreen.tsx'),'utf8');
   assert.ok(homeSrc.includes('subscribeToScheduleChanges('));
   assert.ok(homeSrc.includes('void loadHomeRosterLink(true)'));
   assert.ok(homeSrc.includes("action: 'home_coverage'"));
 });
 console.log('HOME_PRECEPTOR_TRANSITION_CLOSURE='+count+'_PASS');
})().catch(e=>{console.error(e);process.exitCode=1;});
