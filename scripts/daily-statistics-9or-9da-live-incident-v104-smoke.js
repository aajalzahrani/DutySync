#!/usr/bin/env node
'use strict';
// Executes the actual reviewed production resolver, draft-save and submit functions
// against synthetic roster/transaction fixtures. No Firebase or user data accessed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.resolve(__dirname, '..');
// Use the actual production shift deadline policy in the isolated VM.
const { canonicalShiftEnd } = require(path.join(ROOT, 'functions/educationTimingPolicy.js'));
const domain = require(path.join(ROOT, 'functions/shared/domain/dailyClinicalProgress'));
const matching = require(path.join(ROOT, 'functions/orienteeMatching'));
const backend = fs.readFileSync(path.join(ROOT, 'functions/educatorHub.js'), 'utf8');
const names = [
  'clean','cleanEmail','dutyPrimaryIdentity','uniqueStrings','normalizeIdentityList',
  'rowMatchesIdentities','publicDutyStaff','preceptorScore','buildDutyContextForTrainee',
  'dailyProgressDisplayLabel','dailyProgressContextFromDuty','dailyProgressLegacyRtaDraft',
  'dailyProgressEditableRtaView','applyDailyProgressTimeout','handleDailyProgressSaveDraft','handleDailyProgressSubmit',
];
function extract(name) {
  const matched = [...backend.matchAll(new RegExp(`(?:async )?function ${name}\\(`, 'g'))];
  assert.equal(matched.length, 1, `Expected exactly one production implementation: ${name}`);
  const start = matched[0].index;
  const before = backend.slice(0, start).split('\n').pop();
  assert(/^\s*$/.test(before));
  const end = backend.indexOf(`\n${before}}`, start);
  assert(end > start, `Unable to extract ${name}`);
  return backend.slice(start, end + before.length + 2);
}
const source = names.map(extract).join('\n\n') + '\nmodule.exports={buildDutyContextForTrainee,dailyProgressContextFromDuty,dailyProgressLegacyRtaDraft,dailyProgressEditableRtaView,handleDailyProgressSaveDraft,handleDailyProgressSubmit};';
const STATUS={DRAFT:'draft',RETURNED_TRAINEE:'returned_to_trainee',PENDING_TRAINER:'pending_trainer',PENDING_EDUCATOR:'pending_educator',FINALIZED:'finalized'};
class FakeHttpsError extends Error {constructor(code,message){super(message);this.code=code;}}
const DATE='2026-10-11';
let state=null;
const recordRef={get:async()=>({exists:true,id:'REC',data:()=>({...state.record})})};
function reset(record, context, {contextFailure=false}={}) {
  state={record:{...record},context,contextFailure,contextCalls:0,mutations:[],notifies:0};
}
const sandbox={
  module:{exports:{}},console:{...console,warn:()=>{}},
  resolveTargetContext:matching.resolveTargetContext,
  findUniqueTrainerMatch:matching.findUniqueTrainerMatch,
  trainerMatchesShift:matching.trainerMatchesShift,
  canonicalShiftEnd,
  normalizeDailyClinicalArea:domain.normalizeDailyClinicalArea,
  normalizeDailyClinicalCode:domain.normalizeDailyClinicalCode,
  resolveDailyProgressAmbulatoryTrack:domain.resolveAmbulatoryTrack,
  getDailyProgressAmbulatoryTrack:domain.getAmbulatoryTrack,
  getDailyClinicalTemplate:domain.getDailyClinicalTemplate,
  DAILY_PROGRESS_TEMPLATES:domain.TEMPLATES, DAILY_PROGRESS_STATUS:STATUS,
  HttpsError:FakeHttpsError,
  resolveOwnTrainee:async()=>({trainee:{directoryId:'DIRECTORY',finishDate:'2026-12-30',displayName:'Synthetic Orientee'}}),
  dailyProgressRecordRef:()=>recordRef,
  dailyProgressRecordDto:(_id,raw)=>({...raw}),
  resolveOwnDailyProgressContext:async()=>{state.contextCalls++;if(state.contextFailure)throw new FakeHttpsError('unavailable','Synthetic unavailable');return {context:state.context,
    effectiveRelationship:state.context?.trainerMatchStatus==='matched'
      ? {trainerEmployeeId:state.context.trainerEmployeeId} : null};},
  assertEffectivePreceptorAuthority:async(_transaction,relationship)=>{
    assert.equal(relationship.trainerEmployeeId,state.context.trainerEmployeeId);
  },
  db:{runTransaction:async(fn)=>fn({
    get:async()=>({exists:true,id:'REC',data:()=>({...state.record})}),
    set:(ref,data)=>{state.mutations.push({kind:'set',ref,data});if(ref===recordRef)state.record={...state.record,...data};},
    delete:(ref)=>state.mutations.push({kind:'delete',ref}),
  })},
  admin:{firestore:{FieldValue:{serverTimestamp:()=>({synthetic:true})}}},
  sanitizeDailyNumericMap:v=>v&&typeof v==='object'?v:{},
  dailyProgressTemplateItemIds:()=>['patient_education'],DAILY_PROGRESS_EDUCATION_ITEMS:[],
  dailyProgressOptionalNote:v=>String(v||''),
  dailyProgressDeadlineForStatus:()=>Date.now()+60000,
  dailyProgressTimeoutRef:()=> 'timeout',
  dailyProgressRequiredNote:v=>{assert(v.length>=50);return v;},
  appendDailyProgressTimeline:()=>({lastWorkflowSnapshot:{synthetic:true}}),
  dailyProgressTrainerQueue:id=>({doc:()=>`trainer:${id}`}),
  dailyProgressEducatorQueue:()=>({doc:()=> 'educator:pending'}),
  dailyProgressQueueProjection:()=>({synthetic:true}),
  dailyProgressTraineeRoot:()=> 'trainee-root',
  applyDailyProgressSummaryTransition:()=>{},
  scheduleDailyProgressTimeoutAfterCommit:async()=>{},
  notifyDailyProgress:async()=>{state.notifies++},
  loadDailyProgressTimeline:async()=>[],
};
vm.runInNewContext(source,sandbox,{timeout:3000,filename:'reviewed-educatorHub.js'});
const {buildDutyContextForTrainee,dailyProgressContextFromDuty,dailyProgressLegacyRtaDraft,dailyProgressEditableRtaView,handleDailyProgressSaveDraft,handleDailyProgressSubmit}=sandbox.module.exports;
const orientee=(code='9OR')=>({employeeId:'ORIENTEE',identities:['ORIENTEE'],displayName:'Synthetic Orientee',shift:'Day',shiftCode:code,section:'RTA',category:'ambulatory',unit:'RTA',coverageArea:'ambulatory',sourceMember:{employeeId:'ORIENTEE',orienteeCode:code,shiftCode:code,rosterType:'ambulatory',sourceRosterType:'ambulatory',sourceShift:'day',shift:'day'}});
const staff=(id,code,{coverageArea='ambulatory',category='RTA',section='Respiratory Therapy',shift='day',sourceArea='ambulatory'}={})=>({
  employeeId:id,identities:[id],displayName:`Synthetic ${id}`,shift:shift==='night'?'Night':'Day',
  shiftCode:code,section,category,coverageArea,unit:'RTA',email:'',
  sourceMember:{employeeId:id,employeeIdNormalized:id,employeeName:`Synthetic ${id}`,shiftCode:code,rosterType:sourceArea,category,shift,sourceShift:shift},
});
const filler = Array.from({length:45},(_,i)=>staff('OTHER'+i,'D1',{category:'',section:'Ambulatory',sourceArea:'ambulatory'}));
function duty(code='9OR',staffRows=[...filler,staff('DA','9DA',{category:'',section:'Respiratory Therapy'})]) {
  return buildDutyContextForTrainee({trainees:[orientee(code)],staff:staffRows},['ORIENTEE'],DATE);
}
function context(code='9OR',staffRows) {return dailyProgressContextFromDuty({displayName:'Synthetic Orientee'},duty(code,staffRows));}
function draft(override={}){return {id:'REC',directoryId:'DIRECTORY',status:STATUS.DRAFT,revision:79,dateKey:DATE,area:'ambulatory',trackId:'rta',shiftCode:'9OR',requiresTrainer:false,trainerScheduleCode:'',trainerEmployeeId:'',trainerName:'',shiftSatisfaction:5,traineeReflection:'Synthetic clinical observations and patient education details for testing only.',statistics:{patient_education:1},...override};}
const actor={name:'Synthetic Orientee',employeeId:'ORIENTEE'};
async function save(input=draft(), ctx=context(), opts={}) {reset(input,ctx,opts);let result=null,error=null;try{result=await handleDailyProgressSaveDraft({recordId:'REC',expectedRevision:input.revision,statistics:{patient_education:2},education:{},shiftSatisfaction:5,traineeReflection:input.traineeReflection},actor);}catch(e){error=e;}return {result,error,state};}
async function submit(input=draft(),ctx=context()){reset(input,ctx);let result=null,error=null;try{result=await handleDailyProgressSubmit({recordId:'REC',expectedRevision:input.revision},actor);}catch(e){error=e;}return {result,error,state};}
let count=0;
async function check(label,fn){await fn();console.log(`PASS ${String(++count).padStart(2,'0')} ${label}`);}
(async()=>{
  await check('Production resolver carries authoritative effective roster coverageArea',()=>{
    const d=duty();assert.equal(d.preceptorEmployeeId,'DA');const selected=d.preceptorCandidates.find(r=>r.employeeId==='DA');assert.equal(selected.coverageArea,'ambulatory');
  });
  await check('9DA with specialty category RTA is matched to Ambulatory area',()=>{
    const c=context('9OR',[staff('DA','9DA')]);assert.equal(c.trainerMatchStatus,'matched');assert.equal(c.trainerEmployeeId,'DA');
  });
  await check('9DA with empty category and nonclinical section is still matched',()=>{
    const c=context('9OR',[staff('DA','9DA',{category:'',section:'Respiratory Therapy'})]);assert.equal(c.trainerMatchStatus,'matched');
  });
  await check('9DA outside the first 40 candidates still matches by full roster',()=>{
    const d=duty();assert.equal(d.trainerMatchStatus,'matched');assert.equal(d.preceptorCandidates.length,40);assert.equal(d.preceptorCandidates.filter(s=>s.employeeId==='DA').length,1);
  });
  await check('Known conflicting category GC is rejected even if coverageArea claims Ambulatory',()=>{
    const d=duty('9OR',[staff('DA','9DA',{category:'gc',sourceArea:'ambulatory'})]);assert.equal(d.trainerMatchStatus,'matched');
    const c=dailyProgressContextFromDuty({},d);assert.equal(c.trainerMatchStatus,'unmatched');
  });
  await check('Known conflicting coverageArea GC rejects a legitimate 9DA code',()=>{
    const d=duty('9OR',[staff('DA','9DA',{coverageArea:'gc',category:'RTA',sourceArea:'ambulatory'})]);
    assert.equal(dailyProgressContextFromDuty({},d).trainerMatchStatus,'unmatched');
  });
  await check('Wrong schedule code 9P never masquerades as 9DA',()=>{
    const c=context('9OR',[staff('P','9P')]);assert.equal(c.trainerMatchStatus,'unmatched');
  });
  await check('9DA night shift is not accepted for the 9OR day assignment',()=>{
    const c=context('9OR',[staff('DA','9DA',{shift:'night'})]);assert.equal(c.trainerMatchStatus,'unmatched');
  });
  await check('Multiple valid 9DA identities are rejected as ambiguous',()=>{
    const c=context('9OR',[staff('DA1','9DA'),staff('DA2','9DA')]);assert.equal(c.trainerMatchStatus,'unmatched');
  });
  await check('Manual 9DA with missing category and verified effective roster area may match',()=>{
    const d=duty();d.trainerMatchStatus='matched';d.preceptorEmployeeId='DA';assert.equal(dailyProgressContextFromDuty({},d).trainerMatchStatus,'matched');
  });
  await check('Manual 9P cannot fake a match to 9OR',()=>{
    const d=duty();d.trainerMatchStatus='matched';d.preceptorEmployeeId='P';d.preceptorCandidates.unshift({employeeId:'P',shiftCode:'9P',coverageArea:'ambulatory',shift:'Day'});
    assert.equal(dailyProgressContextFromDuty({},d).trainerMatchStatus,'unmatched');
  });
  await check('Legacy RTA draft still projects Preceptor route without mutating source',()=>{
    const r=draft();assert(dailyProgressLegacyRtaDraft(r));const v=dailyProgressEditableRtaView(r,context());assert.equal(v.requiresTrainer,true);assert.equal(v.trainerEmployeeId,'DA');assert.equal(r.requiresTrainer,false);
  });
  await check('Legacy RTA Save returns retained 9DA name with current duty context',async()=>{
    const s=await save();assert.equal(s.error,null);assert.equal(s.result.ok,true);assert.equal(s.result.record.trainerEmployeeId,'DA');assert.equal(s.result.record.trainerName,'Synthetic DA');assert.equal(s.result.record.requiresTrainer,true);assert.equal(s.state.contextCalls,1);
  });
  await check('Legacy RTA Save persists statistics but does not migrate stored routing until Submit',async()=>{
    const s=await save();assert.equal(s.error,null);assert.equal(s.state.record.statistics.patient_education,2);assert.equal(s.state.record.requiresTrainer,false);assert.equal(s.state.record.trainerEmployeeId,'');assert.equal(s.state.record.status,'draft');
  });
  await check('Saved RTA record preserves revision and is ready for Submit',async()=>{
    const s=await save();assert.equal(s.error,null);assert.equal(s.result.record.revision,80);const sub=await submit(s.state.record,context());assert.equal(sub.error,null);assert.equal(sub.result.record.status,STATUS.PENDING_TRAINER);assert.equal(sub.state.record.trainerEmployeeId,'DA');
  });
  await check('Submit creates only the correct 9DA review queue',async()=>{
    const t=await submit(draft(),context());assert.equal(t.error,null);assert(t.state.mutations.some(m=>m.ref==='trainer:DA'));assert(!t.state.mutations.some(m=>m.ref==='educator:pending'));assert.equal(t.state.notifies,1);
  });
  await check('Submitted record stores 9DA and migrates legacy requiresTrainer atomically',async()=>{
    const t=await submit(draft(),context());assert.equal(t.error,null);assert.equal(t.state.record.requiresTrainer,true);assert.equal(t.state.record.trainerScheduleCode,'9DA');assert.equal(t.state.record.trainerEmployeeId,'DA');
  });
  await check('Save resolution failure never converts a committed Save to a failure',async()=>{
    const t=await save(draft({trainerName:'Synthetic Existing',trainerEmployeeId:'STORED'}),context(),{contextFailure:true});
    assert.equal(t.error,null);assert.equal(t.state.contextCalls,1);assert.equal(t.result.record.trainerEmployeeId,'STORED');assert.equal(t.state.record.revision,80);
  });
  await check('RTA returned draft Save also refreshes current Preceptor display',async()=>{
    const s=await save(draft({status:STATUS.RETURNED_TRAINEE}),context());assert.equal(s.error,null);assert.equal(s.result.record.trainerEmployeeId,'DA');
  });
  await check('A missing 9DA blocks Submit without writes',async()=>{
    const s=await submit(draft(),context('9OR',[staff('P','9P')]));assert.equal(s.error?.code,'failed-precondition');assert.equal(s.state.mutations.length,0);
  });
  await check('A wrong-area 9DA blocks Submit without writes',async()=>{
    const s=await submit(draft(),context('9OR',[staff('DA','9DA',{coverageArea:'gc'})]));assert.equal(s.error?.code,'failed-precondition');assert.equal(s.state.mutations.length,0);
  });
  await check('9OL remains on 9P with accepted canonical coverage area',()=>{
    const c=context('9OL',[staff('P','9P',{category:'PFT',section:'Pulmonary Function Test'})]);assert.equal(c.trainerMatchStatus,'matched');assert.equal(c.trainerEmployeeId,'P');assert.equal(c.trainerScheduleCode,'9P');
  });
  await check('Independent 9OS/9OH tracks remain direct',()=>{
    for(const code of ['9OS','9OH']){const c=context(code,[]);assert.equal(c.requiresTrainer,false);assert.equal(c.trainerMatchStatus,'not_required');}
  });
  await check('Previously finalized RTA record remains unchanged',()=>{
    const record=draft({status:STATUS.FINALIZED});assert.equal(dailyProgressEditableRtaView(record,context()),record);
  });
  console.log(`DAILY STATISTICS 9OR/9DA VIDEO INCIDENT v1.0.4: ${count}/${count} PASS`);
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
