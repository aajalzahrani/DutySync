'use strict';
/** Synthetic, in-memory Firestore transaction contract. No production read/write. */
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const Module=require('node:module');
const project=path.resolve(process.argv[2]||path.join(__dirname,'..'));
// Portable path matching: Linux/macOS use /, Windows uses \\ in Module.parent.filename.
function dispatcherParentFile(parent) {
  return String(parent?.filename || '').replace(/\\/g,'/').split('/').at(-1) === 'manpowerOperationalDispatcher.js';
}
assert.equal(dispatcherParentFile({filename:'C:\\projects\\DutySync\\functions\\manpowerOperationalDispatcher.js'}),true);
assert.equal(dispatcherParentFile({filename:'/tmp/DutySync/functions/manpowerOperationalDispatcher.js'}),true);
assert.equal(dispatcherParentFile({filename:'C:\\projects\\DutySync\\functions\\manpowerOperationalResponse.js'}),false);
// Match the exact production 42-day roster-period definition in source. This is
// a synthetic fixture only; actual read queries remain exercised by the real
// M13 dispatcher. If production period semantics change, HOLD this test.
const periodsSrc=fs.readFileSync(path.join(project,'functions','shiftEventMutation.js'),'utf8');
assert.match(periodsSrc,/const PERIOD_DAYS\s*=\s*42\s*;/);
assert.match(periodsSrc,/const PERIOD_ANCHOR_UTC\s*=\s*Date\.UTC\(2026,\s*0,\s*11\)\s*;/);
assert.match(periodsSrc,/return `Period \$\{period\} \$\{year\}`;/);
function expectedRosterPeriod(dateIso) {
  const anchor=Date.UTC(2026,0,11),days=42;
  const ms=(key)=>{const [y,m,d]=key.split('-').map(Number);return Date.UTC(y,m-1,d)};
  const index=(key)=>Math.floor((ms(key)-anchor)/(days*86400000));
  const start=(n)=>new Date(anchor+n*days*86400000);
  const k=index(dateIso),yr=start(k).getUTCFullYear(),janIndex=index(`${yr}-01-01`);
  const first=start(janIndex).getUTCFullYear()===yr?janIndex:janIndex+1;
  return `Period ${k-first+1} ${yr}`;
}
assert.equal(expectedRosterPeriod('2026-10-26'),'Period 7 2026');
let periodStubHits=0;
const realLoad=Module._load;
Module._load=function(name,parent,isMain){
  if(name==='firebase-admin/firestore')return {FieldValue:{serverTimestamp:()=> 'SERVER_TIMESTAMP'}};
  if(name==='./shiftEventMutation' && dispatcherParentFile(parent)){periodStubHits++;return {periodLabelForDate:expectedRosterPeriod};}
  if(name==='./notificationReliability' || name==='../../notificationReliability')return {
    notificationDocumentId:(k)=>'synthetic_'+Buffer.from(k).toString('hex'),
    buildNotificationDocument:({recipientEmployeeId,eventKey,title,body,targetRoute,data})=>({recipientEmployeeId,eventKey,title,body,targetRoute,...data}),
    notificationEligibility:(employee)=>({eligible:employee?.isActive===true && employee?.accessApproved!==false}),
  };
  if(name==='../../employeeDirectoryRead' || name==='./employeeDirectoryRead')return {principalHasCurrentAccess:(principal,uid)=>
    !!principal && principal.uid===uid && principal.isActive===true && principal.accessApproved!==false && principal.manuallyDisabled!==true};
  return realLoad.apply(this,arguments);
};
process.env.DUTYSYNC_MANPOWER_RELEASE='enabled';
const load=(p)=>require(path.join(project,'functions',p));
const cycle=load('shared/domain/manpowerOperationalCycle.js');
const safety=load('shared/domain/manpowerRoutingSnapshot.js');
const rosterAuthority=load('shared/domain/manpowerRosterAuthority.js');
const dispatcher=load('manpowerOperationalDispatcher.js');
assert.equal(periodStubHits,1,'Dispatcher period stub MUST load on this platform');
const response=load('manpowerOperationalResponse.js');
const handoff=load('manpowerRecipientHandoff.js');
const DATE='2026-10-26';
const t=(h,m=0)=>new Date(`${DATE}T${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:00+03:00`);
const admin={};
function fakeDb(initial={}){
 const records=new Map(Object.entries(initial)),stats={reads:0,writes:0};
 class DocRef{constructor(p){this.path=p;this.id=p.split('/').at(-1)} async get(){return getDoc(this.path)}}
 class Query{constructor(p,c=[],cap=Infinity){this.path=p;this.conditions=c;this.cap=cap}where(k,o,v){return new Query(this.path,[...this.conditions,[k,o,v]],this.cap)} limit(n){return new Query(this.path,this.conditions,n)}}
 const collection=p=>({doc:id=>new DocRef(`${p}/${id}`),where:(k,o,v)=>new Query(p).where(k,o,v)});
 function getDoc(p){stats.reads++;const x=records.get(p);return {id:p.split('/').at(-1),exists:x!==undefined,data:()=>x===undefined?undefined:structuredClone(x)}}
 function getQuery(q){const docs=[];for(const [p,d] of records){if(!p.startsWith(q.path+'/') || p.slice(q.path.length+1).includes('/'))continue;
 const ok=q.conditions.every(([k,op,v])=>{const value=d[k];if(op==='array-contains')return Array.isArray(value)&&value.includes(v);if(op==='==')return value===v;if(op==='<=')return value!==undefined&&value<=v;if(op==='>=')return value!==undefined&&value>=v;throw Error('unsupported')});
 if(ok)docs.push({id:p.split('/').at(-1),data:()=>structuredClone(d)});}
 const slice=docs.slice(0,q.cap);stats.reads+=slice.length;return {size:slice.length,docs:slice};}
 return {records,stats,collection,async runTransaction(cb){const mutations=[];const tx={get:q=>Promise.resolve(q instanceof DocRef?getDoc(q.path):getQuery(q)),create:(r,d)=>mutations.push(['create',r.path,d]),update:(r,d)=>mutations.push(['update',r.path,d])};const result=await cb(tx);
 for(const [kind,p,val]of mutations){if(kind==='create'&&records.has(p))throw Error('already-exists');if(kind==='update'&&!records.has(p))throw Error('not-found');records.set(p,kind==='update'?{...records.get(p),...structuredClone(val)}:structuredClone(val));stats.writes++;}return result;}};
}
function employee(id){return {employeeId:id,employeeIdNormalized:id,fullName:'Synthetic '+id,authUid:'uid'+id,isActive:true,staffActive:true,accessApproved:true,role:'employee'}}
function principal(id){return {uid:'uid'+id,employeeId:id,isActive:true,accessApproved:true}}
function roster(group){return {date:DATE,rosterType:group,onDutyStaffDay:[],coverageStaff:[]}}
function fixture(){const m={
 'manpowerNeededChairpersons/current':{revision:5,assignments:{critical_care:{employeeId:'101',employeeDocumentId:'doc101',fullName:'Synthetic A'},general_care:{employeeId:'201',employeeDocumentId:'doc201',fullName:'Synthetic B'},ambulatory:{employeeId:'301',employeeDocumentId:'doc301',fullName:'Synthetic C'}}},
};
 for(const group of ['admin','cc','gc','ambulatory'])m[`rosterDailyCoverage/${DATE}_${group}`]=roster(group);
 for(const id of ['101','201','301'])m[`rosterDailyCoverage/${DATE}_admin`].coverageStaff.push({employeeIdNormalized:id,shift:'admin',shiftCode:'9'});
 for(const id of ['101','201','301','401','402']){m['employees/doc'+id]=employee(id);m['employeeAccessPrincipals/uid'+id]=principal(id)}
 const db=fakeDb(m);sign(db);return db;
}
function sign(db){for(const group of ['admin','cc','gc','ambulatory']){const key=DATE+'_'+group;db.records.set('manpowerRosterAttestations/'+key,rosterAuthority.attestationForRoster(db.records.get('rosterDailyCoverage/'+key),key,'backend-import-test'));}}
function injectBooking(db,id='b1',actingId='401'){
 db.records.set('bookings/'+id,{status:'Confirmation Sent',employeeId:'101',employeeIdNormalized:'101',manpowerBookingManaged:true,manpowerDelegationRevision:1,createdByAuthUid:'owner_uid',periodLabels:[expectedRosterPeriod(DATE)],segments:[{from:DATE,to:DATE}]});
 db.records.set('manpowerActingDelegations/booking_'+id+'_0',{schemaVersion:1,serverAuthorized:true,createdByAuthUid:'owner_uid',department:'critical_care',chairpersonEmployeeId:'101',actingEmployeeId:actingId,actingEmployeeDocumentId:'doc'+actingId,sourceType:'vacation_booking',sourceId:id,sourceRevision:1,segmentIndex:0,startDate:DATE,endDate:DATE,revoked:false});
 db.records.get('rosterDailyCoverage/'+DATE+'_cc').onDutyStaffDay.push({employeeIdNormalized:actingId,shift:'day',shiftCode:'D1'});sign(db);
}
const cc=DATE+'_NIGHT_critical_care';const gc=DATE+'_NIGHT_general_care';const er=DATE+'_NIGHT_ambulatory_er';const cl='2026-10-27_CLINIC_ambulatory_clinics';
let n=0;async function test(name,fn){await fn();console.log('PASS '+name);n++}async function expect(fn,code){await assert.rejects(fn,e=>e.code===code)}
async function main(){
 await test('Monday 13:00 creates 4 requests and 4 notifications exactly',async()=>{const db=fixture();const r=await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});assert.equal(r.issued,4);assert.equal(db.stats.writes,8);assert.deepEqual([cc,gc,er,cl].map(p=>db.records.get('manpowerNeededRequests/'+p).recipientAuthUid),['uid101','uid201','uid301','uid301'])});
 await test('Same hour retries are idempotent, no duplicated notifications',async()=>{const db=fixture();await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});const writes=db.stats.writes;const r=await dispatcher.issueRequests({db,admin,now:t(13,7),enabled:true});assert.equal(r.issued,0);assert.equal(db.stats.writes,writes)});
 await test('Missing all protected attestations leads to no issue',async()=>{const db=fixture();for(const k of ['admin','cc','gc','ambulatory'])db.records.delete(`manpowerRosterAttestations/${DATE}_${k}`);const r=await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});assert.equal(r.issued,0);assert.equal(db.stats.writes,0)});
 await test('Non 9 Chair skips own department only',async()=>{const db=fixture();db.records.get('rosterDailyCoverage/'+DATE+'_admin').coverageStaff[0].shiftCode='9D';sign(db);const r=await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});assert.equal(r.issued,3);assert.equal(db.records.has('manpowerNeededRequests/'+cc),false)});
 await test('Forged roster 9 without updated protected digest is blocked',async()=>{const db=fixture();db.records.get('rosterDailyCoverage/'+DATE+'_admin').coverageStaff[0].shiftCode='D1';sign(db);db.records.get('rosterDailyCoverage/'+DATE+'_admin').coverageStaff[0].shiftCode='9';const r=await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});assert.equal(r.issued,0)});
 await test('Booking Confirmation Sent grants verified Acting recipient',async()=>{const db=fixture();injectBooking(db);const r=await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});assert.equal(r.issued,4);assert.equal(db.records.get('manpowerNeededRequests/'+cc).recipientKind,'acting');assert.equal(db.records.get('manpowerNeededRequests/'+cc).recipientAuthUid,'uid401')});
 await test('Chair Booking can route Acting even when imported effective shift is leave, not 9',async()=>{const db=fixture();injectBooking(db);db.records.get('rosterDailyCoverage/'+DATE+'_admin').coverageStaff=db.records.get('rosterDailyCoverage/'+DATE+'_admin').coverageStaff.filter(row=>row.employeeIdNormalized!=='101');sign(db);const r=await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});assert.equal(r.issued,4);assert.equal(db.records.get('manpowerNeededRequests/'+cc).recipientAuthUid,'uid401')});
 await test('Server-managed Event sick leave routes to verified Acting',async()=>{const db=fixture();db.records.set('shiftEvents/e1',{employeeIdNormalized:'101',eventType:'sick_leave',status:'operation_closed',startDate:DATE,endDate:DATE,shift:'day',affectedDates:[DATE],manpowerDelegationRevision:1});db.records.set('manpowerActingDelegations/event_e1_0',{schemaVersion:1,serverAuthorized:true,createdByAuthUid:'owner_uid',department:'critical_care',chairpersonEmployeeId:'101',actingEmployeeId:'401',actingEmployeeDocumentId:'doc401',sourceType:'event',sourceId:'e1',sourceRevision:1,segmentIndex:0,startDate:DATE,endDate:DATE,revoked:false});db.records.get('rosterDailyCoverage/'+DATE+'_cc').onDutyStaffDay.push({employeeIdNormalized:'401',shift:'day',shiftCode:'D1'});sign(db);const r=await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});assert.equal(r.issued,4);assert.equal(db.records.get('manpowerNeededRequests/'+cc).recipientAuthUid,'uid401')});
 await test('Friday never sends even at exact 13:00 Riyadh',async()=>{const db=fixture();const r=await dispatcher.issueRequests({db,admin,now:new Date('2026-10-30T13:00:00+03:00'),enabled:true});assert.equal(r.issued,0);assert.equal(db.stats.writes,0)});
 await test('Saturday never sends even at exact 13:00 Riyadh',async()=>{const db=fixture();const r=await dispatcher.issueRequests({db,admin,now:new Date('2026-10-31T13:00:00+03:00'),enabled:true});assert.equal(r.issued,0);assert.equal(db.stats.writes,0)});
 await test('Booking without server delegation does not contact Chair or invent Acting',async()=>{const db=fixture();injectBooking(db);db.records.delete('manpowerActingDelegations/booking_b1_0');const r=await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});assert.equal(r.issued,3);assert.equal(db.records.has('manpowerNeededRequests/'+cc),false)});
 await test('Two conflicting Acting sources fail closed',async()=>{const db=fixture();injectBooking(db,'b1','401');injectBooking(db,'b2','402');const r=await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});assert.equal(r.issued,3)});
 await test('Recipient must be active employee and principal',async()=>{const db=fixture();db.records.get('employeeAccessPrincipals/uid101').manuallyDisabled=true;const r=await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});assert.equal(r.issued,3)});
 await test('Verified Chair can send one answer and cannot change it',async()=>{const db=fixture();await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});const r=await response.submitResponse({db,admin,payload:{requestId:cc,value:0},context:{auth:{uid:'uid101'}},now:t(13,25),enabled:true});assert.equal(r.state,'accepted');await expect(()=>response.submitResponse({db,admin,payload:{requestId:cc,value:1},context:{auth:{uid:'uid101'}},now:t(13,26),enabled:true}),'response_already_recorded');assert.equal(db.records.get('manpowerNeededRequests/'+cc).response.value,0)});
 await test('Wrong principal cannot answer',async()=>{const db=fixture();await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});await expect(()=>response.submitResponse({db,admin,payload:{requestId:cc,value:5},context:{auth:{uid:'uid402'}},now:t(13,20),enabled:true}),'wrong_recipient')});
 await test('Existing request cannot accept replies after 16:00',async()=>{const db=fixture();await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});await expect(()=>response.submitResponse({db,admin,payload:{requestId:cc,value:5},context:{auth:{uid:'uid101'}},now:t(16),enabled:true}),'response_window_closed')});
 await test('Late Booking causes transfer to newly eligible Acting before reply',async()=>{const db=fixture();await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});injectBooking(db);const r=await handoff.reconcileRecipients({db,admin,now:t(13,27),enabled:true});assert.equal(r.transferred,1);assert.equal(db.records.get('manpowerNeededRequests/'+cc).recipientAuthUid,'uid401');const k=[...db.records.keys()].filter(k=>k.startsWith('notifications/'));assert.equal(k.length,5)});
 await test('Booked Acting can reply after transfer',async()=>{const db=fixture();await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});injectBooking(db);await handoff.reconcileRecipients({db,admin,now:t(13,27),enabled:true});const r=await response.submitResponse({db,admin,payload:{requestId:cc,value:4},context:{auth:{uid:'uid401'}},now:t(13,29),enabled:true});assert.equal(r.state,'accepted')});
 await test('Cannot reassociate accepted answer to new Acting',async()=>{const db=fixture();await dispatcher.issueRequests({db,admin,now:t(13),enabled:true});await response.submitResponse({db,admin,payload:{requestId:cc,value:0},context:{auth:{uid:'uid101'}},now:t(13,15),enabled:true});injectBooking(db);const r=await handoff.reconcileRecipients({db,admin,now:t(13,30),enabled:true});assert.equal(r.transferred,0);assert.equal(db.records.get('manpowerNeededRequests/'+cc).recipientAuthUid,'uid101')});
 await test('Release off cannot issue and does not read',async()=>{const db=fixture();const r=await dispatcher.issueRequests({db,admin,now:t(13),enabled:false});assert.equal(r.issued,0);assert.equal(db.stats.reads,0)});
 await test('12:59 cannot issue',async()=>{const db=fixture();const r=await dispatcher.issueRequests({db,admin,now:t(12,59),enabled:true});assert.equal(r.issued,0);assert.equal(db.stats.reads,0)});
 await test('26 October is Monday, next clinic shift Tuesday',async()=>{const p=cycle.plan1300({calendar:load('shared/domain/manpowerImportedWorkweek.js').fromImportedRosterSchedule(DATE),now:t(13)});assert.equal(p.slots.find(s=>s.target.service==='ambulatory_clinics').target.dateKey,'2026-10-27')});
 assert.ok(periodStubHits >= 1,'Period fixture interception must be active');
 console.log('M13_PORTABLE_PERIOD_INTERCEPTION=PASS');
 console.log(`MANPOWER_M13_TRANSACTION_SELFTEST_PASS=${n}/${n}`);
}
main().catch(e=>{console.error(e);process.exitCode=1});
