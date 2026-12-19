#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.resolve(__dirname, '..');
// Use the actual production shift deadline policy in the isolated VM.
const { canonicalShiftEnd } = require(path.join(ROOT, 'functions/educationTimingPolicy.js'));
const domain = require(path.join(ROOT, 'functions/shared/domain/dailyClinicalProgress'));
const {resolveTargetContext, findUniqueTrainerMatch, trainerMatchesShift} = require(path.join(ROOT, 'functions/orienteeMatching'));
const {resolveOrienteeTrainerTarget} = require(path.join(ROOT, 'functions/shared/domain/scheduleCodes'));
const backend = fs.readFileSync(path.join(ROOT, 'functions/educatorHub.js'),'utf8');
function extract(name){
  const pattern = new RegExp(`(?:async )?function ${name}\\(`, 'g');
  const matches = [...backend.matchAll(pattern)];
  assert.equal(matches.length,1,`production function ${name} must appear once`);
  const start = matches[0].index;
  const prefix = backend.slice(0,start).split('\n').pop();
  const indent = prefix;  // whitespace preceding function on its source line
  assert(/^\s*$/.test(indent),`unexpected indentation for ${name}`);
  const end = backend.indexOf(`\n${indent}}`, start);
  assert(end>start,`cannot extract ${name}`);
  return backend.slice(start,end+indent.length+2);
}
const names = [
  'clean','cleanEmail','dutyPrimaryIdentity','uniqueStrings','normalizeIdentityList',
  'rowMatchesIdentities','publicDutyStaff','preceptorScore','buildDutyContextForTrainee',
  'dailyProgressDisplayLabel','dailyProgressContextFromDuty','dailyProgressLegacyRtaDraft','dailyProgressEditableRtaView',
  'applyDailyProgressTimeout','handleDailyProgressSubmit',
];
const functionsText=names.map(extract).join('\n\n')+'\nmodule.exports={ buildDutyContextForTrainee,dailyProgressContextFromDuty,dailyProgressLegacyRtaDraft,dailyProgressEditableRtaView,handleDailyProgressSubmit };';
const status={DRAFT:'draft',RETURNED_TRAINEE:'returned_to_trainee',PENDING_TRAINER:'pending_trainer',PENDING_EDUCATOR:'pending_educator',FINALIZED:'finalized'};
function FakeHttpsError(code,message){const error=new Error(message);error.code=code;return error;}
let state=null;
const recordRef = {get:async()=>({exists:true,id:'RECORD',data:()=>({...state.record})})};
function resetState(record,context){state={record:{...record},context,mutations:[],notificationCount:0};}
const sandbox = {
  module:{exports:{}}, console,
  resolveTargetContext,findUniqueTrainerMatch,trainerMatchesShift,canonicalShiftEnd,
  normalizeDailyClinicalArea:domain.normalizeDailyClinicalArea,
  normalizeDailyClinicalCode:domain.normalizeDailyClinicalCode,
  resolveDailyProgressAmbulatoryTrack:domain.resolveAmbulatoryTrack,
  getDailyProgressAmbulatoryTrack:domain.getAmbulatoryTrack,
  getDailyClinicalTemplate:domain.getDailyClinicalTemplate,
  DAILY_PROGRESS_TEMPLATES:domain.TEMPLATES,
  DAILY_PROGRESS_STATUS:status,
  HttpsError:FakeHttpsError,
  resolveOwnTrainee:async()=>({trainee:{directoryId:'DIRECTORY',finishDate:'2026-12-30',displayName:'Synthetic Orientee'}}),
  dailyProgressRecordRef:()=>recordRef,
  dailyProgressRecordDto:(_id,raw)=>({...raw}),
  resolveOwnDailyProgressContext:async()=>({context:state.context,
    effectiveRelationship:state.context?.trainerMatchStatus==='matched'
      ? {trainerEmployeeId:state.context.trainerEmployeeId} : null}),
  assertEffectivePreceptorAuthority:async(_transaction,relationship)=>{
    assert.equal(relationship.trainerEmployeeId,state.context.trainerEmployeeId);
  },
  db:{runTransaction:async(fn)=>fn({
    get:async()=>({exists:true,id:'RECORD',data:()=>({...state.record})}),
    set:(ref, data)=>{state.mutations.push({method:'set',ref,data});if(ref===recordRef)state.record={...state.record,...data};},
    delete:(ref)=>{state.mutations.push({method:'delete',ref});},
  })},
  admin:{firestore:{FieldValue:{serverTimestamp:()=>({synthetic:true})}}},
  dailyProgressDeadlineForStatus:()=>Date.now()+60000,
  dailyProgressTimeoutRef:()=> 'timeout',
  dailyProgressRequiredNote:(value)=>{assert(value.length>=50);return value;},
  appendDailyProgressTimeline:()=>({lastWorkflowSnapshot:{synthetic:true}}),
  dailyProgressTrainerQueue:(id)=>({doc:()=>`trainer:${id}`} ),
  dailyProgressEducatorQueue:()=>({doc:()=>`educator:pending`}),
  dailyProgressQueueProjection:()=>({synthetic:true}),
  dailyProgressTraineeRoot:()=> 'trainee-root',
  applyDailyProgressSummaryTransition:()=>{},
  scheduleDailyProgressTimeoutAfterCommit:async()=>{},
  notifyDailyProgress:async()=>{state.notificationCount++},
  loadDailyProgressTimeline:async()=>[],
};
vm.runInNewContext(functionsText,sandbox,{timeout:3000, filename:'reviewed-production-educatorHub.js'});
const {buildDutyContextForTrainee,dailyProgressContextFromDuty,dailyProgressLegacyRtaDraft,dailyProgressEditableRtaView,handleDailyProgressSubmit}=sandbox.module.exports;
const DATE='2026-10-11';
const orientee=(code='9OR')=>({employeeId:'ORIENTEE',identities:['ORIENTEE'],displayName:'Synthetic Orientee',shift:'Day',shiftCode:code,section:'Ambulatory',category:'ambulatory',unit:'RTA',coverageArea:'ambulatory',sourceMember:{employeeId:'ORIENTEE',orienteeCode:code,shiftCode:code,rosterType:'ambulatory',sourceRosterType:'ambulatory',sourceShift:'day',shift:'day'}});
const staff=(id,code,{area='ambulatory',shift='day',high=false}={})=>({employeeId:id,identities:[id],displayName:`Synthetic ${id}`,shift:shift==='day'?'Day':shift==='admin'?'Admin':'Night',shiftCode:code,section:area==='ambulatory'?'Ambulatory':'Critical Care',category:area,unit:high?'RTA':'',coverageArea:area,email:high?`${id.toLowerCase()}@example.invalid`:'',sourceMember:{employeeId:id,employeeIdNormalized:id,employeeName:`Synthetic ${id}`,shiftCode:code,rosterType:area,category:area,shift:shift==='admin'?'admin':shift,sourceShift:shift==='admin'?'admin':shift}});
const fillers=Array.from({length:41},(_,i)=>staff(`FILLER-${String(i+1).padStart(3,'0')}`,'P1',{high:true}));
const other=Array.from({length:61},(_,i)=>staff(`OTHER-${String(i+1).padStart(3,'0')}`,'G1',{area:'cc',shift:'night'}));
function duty(code='9OR',members=[...fillers,staff('RTA-PRECEPTOR','9DA'),...other]){
  return buildDutyContextForTrainee({trainees:[orientee(code)],staff:members},['ORIENTEE'],DATE);
}
function context(code='9OR',members){
  return dailyProgressContextFromDuty({displayName:'Synthetic Orientee'},duty(code,members));
}
function draft(overrides={}){return {id:'RECORD',directoryId:'DIRECTORY',status:status.DRAFT,revision:4,dateKey:DATE,area:'ambulatory',trackId:'rta',shiftCode:'9OR',requiresTrainer:true,trainerScheduleCode:'9DA',shiftSatisfaction:5,traineeReflection:'x'.repeat(65),...overrides};}
const actor={name:'Synthetic Orientee',employeeId:'ORIENTEE'};
async function submit(record, ctx){resetState(record,ctx);let result=null;let error=null;try{result=await handleDailyProgressSubmit({recordId:'RECORD',expectedRevision:record.revision},actor);}catch(e){error=e;}return {result,error,mutations:state.mutations,notificationCount:state.notificationCount,record:state.record};}
let count=0;
async function check(label,fn){await fn();count++;console.log(`PASS ${String(count).padStart(2,'0')} ${label}`);}
(async()=>{
await check('Canonical schedule explicitly routes 9OR to 9DA / Ambulatory / day',()=>{
  const c=resolveOrienteeTrainerTarget({orienteeCode:'9OR',sourceRosterType:'ambulatory'});
  assert.deepEqual([c.derivedTargetTrainerCode,c.targetArea,c.targetShift],['9DA','ambulatory','day']);
});
await check('RTA Daily Statistics now requires a Preceptor with exact 9DA code',()=>{
  const track=domain.resolveAmbulatoryTrack('9OR');assert.equal(track.id,'rta');assert.equal(track.requiresTrainer,true);assert.equal(track.trainerScheduleCode,'9DA');
});
await check('RTA route covers 9OR suffixed codes',()=>assert.equal(domain.resolveAmbulatoryTrack('9OR7')?.trainerScheduleCode,'9DA'));
await check('9OR unique 9DA ranked 42 of 103 is found beyond display truncation',()=>{
  const d=duty();assert.equal(d.preceptorEmployeeId,'RTA-PRECEPTOR');assert.equal(d.trainerMatchStatus,'matched');assert.equal(d.expectedTrainerCode,'9DA');
});
await check('9DA beyond top40 is exposed once within 40 displayed candidates',()=>{
  const d=duty();assert.equal(d.preceptorCandidates.length,40);assert.equal(d.preceptorCandidates.filter(x=>x.employeeId==='RTA-PRECEPTOR').length,1);
});
await check('RTA context keeps trainer-required and selected 9DA identity',()=>{
  const c=context();assert.equal(c.requiresTrainer,true);assert.equal(c.trainerMatchStatus,'matched');assert.equal(c.trainerEmployeeId,'RTA-PRECEPTOR');assert.equal(c.trainerScheduleCode,'9DA');
});
await check('RTA 9DA existing in first 40 resolves without reordering invalid entries',()=>{
  const d=duty('9OR',[staff('RTA-PRECEPTOR','9DA',{high:true}),...fillers.slice(0,39)]);assert.equal(d.preceptorEmployeeId,'RTA-PRECEPTOR');assert.equal(d.preceptorCandidates.length,40);
});
await check('Missing 9DA remains unmatched and does not borrow 9P',()=>{
  const c=context('9OR',[staff('PFT-PRECEPTOR','9P')]);assert.equal(c.trainerMatchStatus,'unmatched');assert.equal(c.trainerEmployeeId,'');
});
await check('Two distinct 9DA staff fail closed as ambiguous',()=>{
  const c=context('9OR',[staff('DA1','9DA'),staff('DA2','9DA')]);assert.equal(c.trainerMatchStatus,'unmatched');assert.equal(c.trainerEmployeeId,'');
});
await check('9DA belonging to CC roster is not accepted',()=>{
  const c=context('9OR',[staff('WRONG','9DA',{area:'cc'})]);assert.equal(c.trainerMatchStatus,'unmatched');
});
await check('9DA assigned to night shift is not accepted',()=>{
  const c=context('9OR',[staff('WRONG','9DA',{shift:'night'})]);assert.equal(c.trainerMatchStatus,'unmatched');
});
await check('9DA administrative nine-hour row retains valid day canonical match',()=>{
  const c=context('9OR',[staff('DA-ADMIN','9DA',{shift:'admin'})]);assert.equal(c.trainerMatchStatus,'matched');
});
await check('Manual wrong-code candidate cannot masquerade as matched RTA Preceptor',()=>{
  const d=duty();d.preceptorEmployeeId='WRONG';d.trainerMatchStatus='matched';d.preceptorCandidates.unshift({employeeId:'WRONG',shiftCode:'9P',category:'ambulatory',shift:'Day'});
  const c=dailyProgressContextFromDuty({displayName:'Synthetic Orientee'},d);assert.equal(c.trainerMatchStatus,'unmatched');
});
await check('Manual wrong-area 9DA candidate cannot masquerade as matched RTA Preceptor',()=>{
  const d=duty();d.preceptorEmployeeId='WRONG';d.trainerMatchStatus='matched';d.preceptorCandidates.unshift({employeeId:'WRONG',shiftCode:'9DA',category:'cc',shift:'Day'});
  const c=dailyProgressContextFromDuty({displayName:'Synthetic Orientee'},d);assert.equal(c.trainerMatchStatus,'unmatched');
});
await check('9OL remains matched to 9P and retains its Preceptor route',()=>{
  const c=context('9OL',[staff('PFT-PRECEPTOR','9P')]);assert.equal(c.trackId,'pft');assert.equal(c.requiresTrainer,true);assert.equal(c.trainerScheduleCode,'9P');assert.equal(c.trainerMatchStatus,'matched');
});
await check('9OS and 9OH remain direct and do not invent a Preceptor',()=>{
  for(const code of ['9OS','9OH']){const c=context(code,[]);assert.equal(c.requiresTrainer,false);assert.equal(c.trainerEmployeeId,'');assert.equal(c.trainerMatchStatus,'not_required');}
});
await check('Legacy 9OR draft is eligible for display-only Preceptor route projection',()=>{
  const r=draft({requiresTrainer:false,trainerScheduleCode:'',trainerEmployeeId:''});
  assert.equal(dailyProgressLegacyRtaDraft(r),true);
  const view=dailyProgressEditableRtaView(r,context());assert.equal(view.requiresTrainer,true);assert.equal(view.trainerEmployeeId,'RTA-PRECEPTOR');assert.equal(view.trainerScheduleCode,'9DA');
  assert.equal(r.requiresTrainer,false);
});
await check('Legacy RTA returned-to-Orientee draft can be safely projected',()=>{
  const r=draft({status:status.RETURNED_TRAINEE,shiftCode:'9OR-7',requiresTrainer:false});assert.equal(dailyProgressEditableRtaView(r,context()).requiresTrainer,true);
});
await check('Finalized or pending Educator legacy RTA records are never retroactively changed',()=>{
  for(const st of [status.FINALIZED,status.PENDING_EDUCATOR]){const r=draft({status:st,requiresTrainer:false});assert.equal(dailyProgressEditableRtaView(r,context()),r);}
});
await check('Unrelated non-RTA direct records are never migrated',()=>{
  const r=draft({shiftCode:'9OH',trackId:'home_care',requiresTrainer:false});assert.equal(dailyProgressEditableRtaView(r,context()),r);
});
await check('New 9OR submission creates a pending Preceptor queue and captures 9DA',async()=>{
  const r=await submit(draft(),context());assert.equal(r.error,null);assert.equal(r.result.record.status,status.PENDING_TRAINER);assert.equal(r.record.requiresTrainer,true);assert.equal(r.record.trainerScheduleCode,'9DA');assert(r.mutations.some(m=>m.ref==='trainer:RTA-PRECEPTOR'));
});
await check('Existing legacy RTA draft upgrades atomically when submitted',async()=>{
  const r=await submit(draft({requiresTrainer:false,trainerScheduleCode:''}),context());assert.equal(r.error,null);assert.equal(r.record.status,status.PENDING_TRAINER);assert.equal(r.record.requiresTrainer,true);assert(r.mutations.some(m=>m.ref==='trainer:RTA-PRECEPTOR'));assert.equal(r.mutations.find(m=>m.ref==='timeout')?.data?.requiresTrainer,true);assert.equal(r.mutations.find(m=>m.ref==='timeout')?.data?.trainerEmployeeId,'RTA-PRECEPTOR');
});
await check('Existing legacy returned RTA draft resubmits through verified 9DA',async()=>{
  const r=await submit(draft({status:status.RETURNED_TRAINEE,requiresTrainer:false}),context());assert.equal(r.error,null);assert.equal(r.record.status,status.PENDING_TRAINER);
});
await check('Missing 9DA blocks new RTA submit with no writes',async()=>{
  const r=await submit(draft(),context('9OR',[staff('OTHER','9P')]));assert.equal(r.error?.code,'failed-precondition');assert.equal(r.mutations.length,0);
});
await check('Unmatched manual selection blocks RTA submit with no writes',async()=>{
  const c=context();c.trainerMatchStatus='unmatched';const r=await submit(draft(),c);assert.equal(r.error?.code,'failed-precondition');assert.equal(r.mutations.length,0);
});
await check('Legacy draft without a matching 9DA remains unchanged when submit fails',async()=>{
  const r=await submit(draft({requiresTrainer:false}),context('9OR',[]));assert.equal(r.error?.code,'failed-precondition');assert.equal(r.mutations.length,0);assert.equal(r.record.requiresTrainer,false);
});
await check('Server refuses fabricated 9P code for RTA without writes',async()=>{
  const c={...context(),trainerScheduleCode:'9P'};const r=await submit(draft(),c);assert.equal(r.error?.code,'failed-precondition');assert.equal(r.mutations.length,0);
});
await check('9OL remains protected by 9P match and queues actual PFT trainer',async()=>{
  const r=await submit(draft({trackId:'pft',shiftCode:'9OL',trainerScheduleCode:'9P'}),context('9OL',[staff('PFT-PRECEPTOR','9P')]));assert.equal(r.error,null);assert(r.mutations.some(m=>m.ref==='trainer:PFT-PRECEPTOR'));
});
await check('9OH direct-route submit stays routed to Educator only',async()=>{
  const c=context('9OH',[]);const r=await submit(draft({trackId:'home_care',shiftCode:'9OH',requiresTrainer:false,trainerScheduleCode:''}),c);assert.equal(r.error,null);assert.equal(r.record.status,status.PENDING_EDUCATOR);assert(!r.mutations.some(m=>String(m.ref).startsWith('trainer:')));assert(r.mutations.some(m=>m.ref==='educator:pending'));
});
await check('Previously submitted legacy direct RTA cannot be silently re-submitted',async()=>{
  const r=await submit(draft({status:status.PENDING_EDUCATOR,requiresTrainer:false}),context());assert.equal(r.error?.code,'failed-precondition');assert.equal(r.mutations.length,0);
});
console.log(`DAILY STATISTICS 9OR -> 9DA v1.0.2: ${count} PASS, 0 FAIL`);
})().catch(err=>{console.error(err.stack||err);process.exitCode=1});
