'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { currentSlot, resolveChangeRoute } = require('../functions/educationPreceptorChange');
const { canonicalEmployeeId } = require('../functions/employeeIdentity');
const { dailyClinicalProgressRecordId } = require('../functions/shared/domain/dailyClinicalProgress');
const source = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const ed = source('functions/educatorHub.js'), att = source('functions/traineeAttendance.js');
const quality = ed.slice(ed.indexOf('// BEGIN EDUCATION QUALITY REPORT HELPERS'),ed.indexOf('// END EDUCATION QUALITY REPORT HELPERS'));
const {validateEducationQualityReview,aggregateMonthlyPreceptorMonitoring} = new Function(quality+'\nreturn {validateEducationQualityReview,aggregateMonthlyPreceptorMonitoring};')();
const ratings = {assignmentQuality:2,statisticsAccuracy:1,preceptorComments:2,feedback:'Improve statistics'};
let n=0;
async function check(name, fn) { await fn();console.log(`PASS ${++n} ${name}`); }
const duty=(id,area,code)=>({employeeId:id,employeeName:'Employee '+id,rosterType:area,shiftCode:code});
const friday=Date.parse('2026-12-18T09:00:00+03:00');
const rel={sessionId:'a'.repeat(64),traineeEmployeeId:'100',trainerEmployeeId:'200',context:{date:'2026-12-18',targetShift:'day',targetArea:'gc'},authorityRevision:1,eventCoverageFingerprint:'b'.repeat(64),attendanceExpected:true};
const pool=[duty('200','cc','D1'),duty('300','cc','DS'),duty('400','gc','GDS'),duty('500','cc','D2')];
const route=(r=rel,rows=pool,extra={})=>resolveChangeRoute({relationship:r,authority:{trainerPool:rows},nowMs:friday,canonicalEmployeeId,rosterPool:pool,...extra});
class HttpsError extends Error { constructor(code,message){super(message);this.code=code;} }
async function main(){
 await check('cross-roster request reaches original Preceptor CC supervisor, not Orientee GC',()=>{const r=route();assert.equal(r.supervisorEmployeeId,'300');assert.equal(r.area,'cc');});
 await check('same verified duty produces one deterministic request',()=>{assert.equal(route().requestId,route().requestId);assert.match(route().requestId,/^pcr_[a-f0-9]{40}$/);});
 await check('weekday, nonworking trainee and independent duties are not routed',()=>{assert.equal(route(rel,pool,{nowMs:Date.parse('2026-12-17T09:00:00+03:00')}),null);assert.equal(route({...rel,selfAttendanceAllowed:true}),null);assert.equal(route({...rel,attendanceExpected:false}),null);});
 await check('Saturday night continues until Sunday 07:00 Riyadh',()=>{const nowMs=Date.parse('2026-12-20T02:00:00+03:00');assert.deepEqual(currentSlot(nowMs),{date:'2026-12-19',shift:'night'});const night={...rel,context:{...rel.context,date:'2026-12-19',targetShift:'night'}};const rows=[duty('200','gc','N1'),duty('400','gc','GNS')];assert.equal(route(night,rows,{nowMs,rosterPool:rows}).supervisorEmployeeId,'400');assert.equal(route(night,rows,{nowMs:Date.parse('2026-12-20T07:00:00+03:00'),rosterPool:rows}),null);});
 await check('missing and ambiguous supervisors fail closed',()=>{assert.equal(route(rel,pool.filter(r=>r.employeeId!=='300')),null);assert.equal(route(rel,[...pool,duty('301','cc','DS')]),null);});
 await check('effective Event replacement changes routing and request identity',()=>{const next={...rel,trainerEmployeeId:'600',eventCoverageActive:true,eventCoverageFingerprint:'c'.repeat(64)};const rows=[...pool,duty('600','gc','D1')];const r=route(next,rows);assert.equal(r.supervisorEmployeeId,'400');assert.notEqual(r.requestId,route().requestId);});
 await check('unavailable verified base Preceptor uses original roster, not trainee area',()=>{const r=route({...rel,trainerEmployeeId:'',baseTrainerEmployeeId:'200'},pool.filter(r=>r.employeeId!=='200'));assert.equal(r.supervisorEmployeeId,'300');});
 await check('incomplete Event lineage cannot guess original or replacement',()=>{assert.equal(route({...rel,trainerEmployeeId:'',baseTrainerEmployeeId:'200',eventCoverageActive:true,eventCoverageLineageComplete:false}),null);});
 await check('no assumed OPD supervisor, malformed identity, or conflicting roster',()=>{assert.equal(route({...rel,trainerEmployeeId:'600'},[...pool,duty('600','ambulatory','P1')]),null);assert.equal(route({...rel,trainerEmployeeId:'../bad'}),null);assert.equal(route(rel,pool,{rosterPool:[...pool,duty('200','gc','D1')]}),null);});
 await check('changed revision or coverage cannot reuse old request',()=>{assert.notEqual(route({...rel,authorityRevision:2}).requestId,route().requestId);assert.notEqual(route({...rel,eventCoverageFingerprint:'d'.repeat(64)}).requestId,route().requestId);});
 // Exercise actual production manual transaction handler with isolated data.
 const directoryId='synthetic',dateKey='2026-12-18',recordId=dailyClinicalProgressRecordId(directoryId,dateKey);
 const raw={directoryId,dateKey,orienteeId:'100',trainerEmployeeId:'200',trainerName:'P',traineeName:'O',requiresTrainer:true,revision:2,status:'finalized',finalizedAtMs:1};
 const actor={employeeId:'300',uid:'educator',name:'E',todayDateKey:'2026-12-19'};
 const payload={directoryId,recordId,month:'2026-12',manualNote:'Observed',preceptorQuality:ratings};
 const saved=new Map([['record',raw]]);let writes=0;
 const tx={get:async ref=>({exists:saved.has(ref),data:()=>saved.get(ref)}),create:(ref,data)=>{assert.ok(!saved.has(ref));saved.set(ref,data);writes++;}};
 const deps={db:{runTransaction:fn=>fn(tx)},admin:{firestore:{FieldValue:{serverTimestamp:()=>1}}},HttpsError,clean:v=>String(v||'').trim(),isValidIsoDate:v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v)),validateEducationQualityReview,dailyClinicalProgressRecordId,dailyProgressRecordRef:()=> 'record',educationQualityReviewRef:()=> 'review',dailyProgressDeletedItems:()=>({doc:()=> 'deleted'}),dailyProgressRecordDto:(id,r)=>r,DAILY_PROGRESS_STATUS:{FINALIZED:'finalized'},EDUCATION_QUALITY_FIELDS:['assignmentQuality','statisticsAccuracy','preceptorComments']};
 const body=ed.slice(ed.indexOf('  async function handleManualPreceptorMonitoring('),ed.indexOf('  async function handleMonthlyPreceptorMonitoring('));
 const manual=new Function(...Object.keys(deps),body+'\nreturn handleManualPreceptorMonitoring;')(...Object.values(deps));
 await check('manual scoring commits one canonical completed evaluation and no negative points',async()=>{assert.equal((await manual(payload,actor)).idempotent,false);assert.equal(writes,1);const [r]=aggregateMonthlyPreceptorMonitoring([saved.get('review')]);assert.equal(r.score,2);assert.equal(r.maximum,2);assert.equal(r.invalidStatistics,1);});
 await check('manual retry is idempotent; conflicting review cannot add points',async()=>{assert.equal((await manual(payload,actor)).idempotent,true);await assert.rejects(manual({...payload,manualNote:'Changed'},actor),{code:'already-exists'});assert.equal(writes,1);});
 await check('manual input rejects preview, wrong month, removed and non-final records',async()=>{await assert.rejects(manual(payload,{...actor,viewAsPreview:true}),{code:'permission-denied'});await assert.rejects(manual({...payload,month:'2026-11'},actor),{code:'failed-precondition'});saved.set('deleted',{});await assert.rejects(manual(payload,actor),{code:'failed-precondition'});saved.delete('deleted');saved.set('record',{...raw,status:'pending_educator'});await assert.rejects(manual(payload,actor),{code:'failed-precondition'});assert.equal(writes,1);});
 await check('request-only API cannot save assignment from trainee action (source boundary)',()=>{const a=att.slice(att.indexOf('  async function handlePreceptorChangeCreate('),att.indexOf('  async function readChangeRequest('));assert.match(a,/assertChangeActor/);assert.match(a,/assertChangeSupervisor/);assert.match(a,/tx.create\(ref, row\)/);assert.match(a,/tx.create\(notificationRef/);assert.doesNotMatch(a,/handleAssignmentSave\(|orienteeManualAssignments/);assert.match(att,/verified.eventCoverageActive \|\| requestedTrainerId/);});
 await check('approval requires current request and deduplicates notification (source boundary)',()=>{assert.match(att,/verifyPendingChange\(\{ requestId: authorizedChangeId \}, currentActor, transaction\)/);assert.match(att,/transaction.update\(approvedChange.ref/);const idx=source('functions/index.js');assert.match(idx,/n.eventKey === key && n.recipientEmployeeId === r.traineeEmployeeId/);assert.match(idx,/r.assignmentRevision === after.revision/);});
 console.log(`EDUCATION HUB CONSOLIDATED: ${n}/${n} PASS`);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
