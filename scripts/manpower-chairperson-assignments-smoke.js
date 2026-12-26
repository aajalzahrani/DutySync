'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const policy = require('../functions/shared/domain/manpowerChairpersonAssignments');
const {createEmployeeAuthorityMutationHandler} = require('../functions/employeeAuthorityMutation');
const {createEmployeeDirectoryReadHandler} = require('../functions/employeeDirectoryRead');
let passed = 0;
function test(name, check) { return Promise.resolve().then(check).then(() => {passed++; console.log(`PASS ${name}`);}); }
const base = () => ({revision:0, assignments:{critical_care:null,general_care:null,ambulatory:null}});
const chair = (id,doc='doc-'+id) => ({employeeId:id,employeeDocumentId:doc,fullName:'Employee '+id});
function snapshot(id,data) {return {id,exists:data!==undefined,data:()=>data};}
class FakeDb {
  constructor(docs){this.docs=new Map(Object.entries(docs||{}));this.writes=[];}
  collection(name) {
    const db = this;
    return {
      doc(id) {
        const key = `${name}/${id}`;
        return {key, id, get:async () => snapshot(id, db.docs.get(key))};
      },
      where(field, operator, value) {
        return {
          limit(count) {
            return {
              get: async () => {
                const docs = [];
                for (const [key, row] of db.docs) {
                  if (!key.startsWith(`${name}/`)) continue;
                  if (operator === '==' && row?.[field] === value) docs.push(snapshot(key.slice(name.length+1), row));
                }
                return {size:docs.slice(0,count).length, docs:docs.slice(0,count)};
              },
            };
          },
        };
      },
    };
  }
  async runTransaction(run){const staged=[];const tx={get:ref=>ref.get(),set:(ref,row)=>staged.push({ref,row})};const result=await run(tx);for(const x of staged){this.docs.set(x.ref.key,x.row);this.writes.push(x);}return result;}
}
class HttpsError extends Error {constructor(code,message){super(message);this.code=code;}}
function setup({withConfig=false,actorRole='owner',active=true,auth=true,staffActive=true}={}){
 const db=new FakeDb({
   'employees/manager':{employeeId:'100',authUid:'u-manager',isActive:true,role:actorRole,fullName:'Manager'},
   'employees/worker':{employeeId:'200',isActive:active,staffActive,role:'employee',fullName:'Worker',authUid:auth?'u-worker':'',effectivePersonType:'staff'},
   'employees/other':{employeeId:'300',isActive:true,role:'employee',fullName:'Other',authUid:'u-other'},
   ...(withConfig?{'manpowerNeededChairpersons/current':{schemaVersion:1,...base()}}:{})
 });
 const handler=createEmployeeAuthorityMutationHandler({
   db,admin:{firestore:{FieldValue:{serverTimestamp:()=>'$SERVER_TIMESTAMP'}}},
   canonicalEmployeeId:id=>String(id||'').trim(),normalizeRole:x=>String(x||'').trim().toLowerCase(),
   evaluateEmployeeAccess:e=>({allowed:e.isActive!==false}),todayIsoRiyadh:()=> '2026-10-14',HttpsError,
 });
 return {db,call:(args={},ctx={auth:{uid:'u-manager'}})=>handler(args,ctx)};
}
(async()=>{
 await test('three precise department keys, no Staff Request reuse',()=>assert.deepEqual(policy.DEPARTMENTS,['critical_care','general_care','ambulatory']));
 await test('no assignment is guessed for missing settings',()=>assert.deepEqual(policy.normalizeConfiguration(null),base()));
 await test('invalid department denied',()=>assert.throws(()=>policy.nextConfiguration(null,{department:'staff_request',expectedRevision:0,nextChairperson:chair('200')}),/invalid_department/));
 await test('stale config revision denied',()=>assert.throws(()=>policy.nextConfiguration({revision:4},{department:'ambulatory',expectedRevision:3,nextChairperson:chair('200')}),/stale_revision/));
 await test('missing identity fields cannot appoint',()=>assert.throws(()=>policy.nextConfiguration(null,{department:'general_care',expectedRevision:0,nextChairperson:{employeeId:'200'}}),/invalid_chairperson/));
 await test('one assignment modifies only chosen department',()=>{
   const result=policy.nextConfiguration(null,{department:'ambulatory',expectedRevision:0,nextChairperson:chair('200')});
   assert.equal(result.revision,1);assert.deepEqual(result.assignments.ambulatory,chair('200'));assert.equal(result.assignments.general_care,null);
 });
 await test('repeating an identical assignment consumes no write',()=>{
   const config=policy.nextConfiguration(null,{department:'critical_care',expectedRevision:0,nextChairperson:chair('200')});
   assert.equal(policy.nextConfiguration(config,{department:'critical_care',expectedRevision:1,nextChairperson:chair('200')}).changed,false);
 });
 await test('unassigning chairperson preserves remaining departments',()=>{
   const config={revision:2,assignments:{critical_care:chair('200'),general_care:chair('300'),ambulatory:null}};
   const next=policy.nextConfiguration(config,{department:'critical_care',expectedRevision:2,nextChairperson:null});
   assert.equal(next.assignments.critical_care,null);assert.deepEqual(next.assignments.general_care,chair('300'));
 });
 await test('server actor authentication required',async()=>{
   const {call}=setup();await assert.rejects(()=>call({action:'set_manpower_chairperson',department:'ambulatory',targetDocumentId:'worker',expectedRevision:0},{auth:null}),e=>e.code==='unauthenticated');
 });
 await test('Operation cannot assign Chairperson without explicit authorization',async()=>{
   const {call}=setup({actorRole:'operation'});
   await assert.rejects(()=>call({action:'set_manpower_chairperson',department:'ambulatory',targetDocumentId:'worker',expectedRevision:0}),e=>e.code==='permission-denied');
 });
 await test('non-manager cannot change config',async()=>{
   const {call}=setup({actorRole:'employee'});
   await assert.rejects(()=>call({action:'set_manpower_chairperson',department:'ambulatory',targetDocumentId:'worker',expectedRevision:0}),e=>e.code==='permission-denied');
 });
 await test('only active directory staff can be appointed',async()=>{
   const {call}=setup({active:false});await assert.rejects(()=>call({action:'set_manpower_chairperson',department:'ambulatory',targetDocumentId:'worker',expectedRevision:0}),e=>e.code==='failed-precondition');
 });
 await test('inactive staff source cannot be appointed',async()=>{
   const {call}=setup({staffActive:false});await assert.rejects(()=>call({action:'set_manpower_chairperson',department:'ambulatory',targetDocumentId:'worker',expectedRevision:0}),e=>e.code==='failed-precondition');
 });
 await test('unregistered employee cannot receive Manpower Needed responsibility',async()=>{
   const {call}=setup({auth:false});await assert.rejects(()=>call({action:'set_manpower_chairperson',department:'ambulatory',targetDocumentId:'worker',expectedRevision:0}),e=>e.code==='failed-precondition');
 });
 await test('unrecognized employee document cannot be appointed',async()=>{
   const {call}=setup();await assert.rejects(()=>call({action:'set_manpower_chairperson',department:'ambulatory',targetDocumentId:'doesnotexist',expectedRevision:0}),e=>e.code==='not-found');
 });
 await test('client-provided names do not override server directory',async()=>{
   const {call}=setup();const got=await call({action:'set_manpower_chairperson',department:'general_care',targetDocumentId:'worker',fullName:'Forged',employeeId:'999',expectedRevision:0});
   assert.equal(got.assignments.general_care.fullName,'Worker');assert.equal(got.assignments.general_care.employeeId,'200');
 });
 await test('one atomic settings write, no extra employee write',async()=>{
   const {call,db}=setup();const result=await call({action:'set_manpower_chairperson',department:'critical_care',targetDocumentId:'worker',expectedRevision:0});
   assert.equal(result.changed,true);assert.equal(db.writes.length,1);assert.equal(db.writes[0].ref.key,'manpowerNeededChairpersons/current');
 });
 await test('same selection does not write again',async()=>{
   const {call,db}=setup();const payload={action:'set_manpower_chairperson',department:'general_care',targetDocumentId:'worker',expectedRevision:0};
   const first=await call(payload);const second=await call({...payload,expectedRevision:first.revision});
   assert.equal(second.changed,false);assert.equal(db.writes.length,1);
 });
 await test('revision blocks stale competing editor',async()=>{
   const {call,db}=setup();await call({action:'set_manpower_chairperson',department:'critical_care',targetDocumentId:'worker',expectedRevision:0});
   await assert.rejects(()=>call({action:'set_manpower_chairperson',department:'critical_care',targetDocumentId:'other',expectedRevision:0}),e=>e.code==='aborted');assert.equal(db.writes.length,1);
 });
 await test('second department does not replace first',async()=>{
   const {call}=setup();const first=await call({action:'set_manpower_chairperson',department:'critical_care',targetDocumentId:'worker',expectedRevision:0});
   const second=await call({action:'set_manpower_chairperson',department:'general_care',targetDocumentId:'other',expectedRevision:first.revision});
   assert.equal(second.assignments.critical_care.employeeId,'200');assert.equal(second.assignments.general_care.employeeId,'300');
 });
 await test('clear assignment does not require extra employee read',async()=>{
   const {call,db}=setup();await call({action:'set_manpower_chairperson',department:'critical_care',targetDocumentId:'worker',expectedRevision:0});
   const cleared=await call({action:'set_manpower_chairperson',department:'critical_care',targetDocumentId:'',expectedRevision:1});
   assert.equal(cleared.assignments.critical_care,null);assert.equal(db.writes.length,2);
 });
 await test('invalid section rejected before any writes',async()=>{
   const {call,db}=setup();await assert.rejects(()=>call({action:'set_manpower_chairperson',department:'another',targetDocumentId:'worker',expectedRevision:0}),e=>e.code==='invalid-argument');assert.equal(db.writes.length,0);
 });
 await test('current configuration loads through the existing protected read endpoint',async()=>{
   const {db}=setup();
   db.docs.set('employeeAccessPrincipals/u-manager',{uid:'u-manager',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true,role:'operation',employeeId:'100'});
   db.docs.set('manpowerNeededChairpersons/current',{schemaVersion:1,revision:5,assignments:{critical_care:chair('200'),general_care:null,ambulatory:null}});
   const handler=createEmployeeDirectoryReadHandler({functions:{https:{HttpsError}},db,canonicalEmployeeId:x=>x,normalizeRole:x=>String(x||'').toLowerCase()});
   const result=await handler({action:'manpower_chairpersons'},{auth:{uid:'u-manager'}});
   assert.equal(result.revision,5);assert.equal(result.assignments.critical_care.employeeId,'200');
 });
 await test('protected read rejects unauthenticated users',async()=>{
   const {db}=setup();
   const handler=createEmployeeDirectoryReadHandler({functions:{https:{HttpsError}},db,canonicalEmployeeId:x=>x,normalizeRole:x=>String(x||'').toLowerCase()});
   await assert.rejects(()=>handler({action:'manpower_chairpersons'},{}),e=>e.code==='unauthenticated');
 });
 await test('protected read rejects ordinary employees',async()=>{
   const {db}=setup();
   db.docs.set('employeeAccessPrincipals/u-manager',{uid:'u-manager',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true,role:'employee',employeeId:'100'});
   const handler=createEmployeeDirectoryReadHandler({functions:{https:{HttpsError}},db,canonicalEmployeeId:x=>x,normalizeRole:x=>String(x||'').toLowerCase()});
   await assert.rejects(()=>handler({action:'manpower_chairpersons'},{auth:{uid:'u-manager'}}),e=>e.code==='permission-denied');
 });
 await test('corrupted existing config refuses silent overwrite',async()=>{
   const {call,db}=setup();db.docs.set('manpowerNeededChairpersons/current',{schemaVersion:500,revision:0});
   await assert.rejects(()=>call({action:'set_manpower_chairperson',department:'critical_care',targetDocumentId:'worker',expectedRevision:0}),e=>e.code==='failed-precondition');
   assert.equal(db.writes.length,0);
 });
 await test('rules explicitly deny direct Firebase access',()=>{
   const text=fs.readFileSync(path.resolve(__dirname,'../firestore.rules'),'utf8');
   assert.match(text,/match \/manpowerNeededChairpersons\/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
   assert.equal(require('./helpers/r3-rules-consistency-review.cjs').excludesCollection(text,'manpowerNeededChairpersons'),true);
 });
 await test('UI keeps Chairperson separate from platform role',()=>{
   const text=fs.readFileSync(path.resolve(__dirname,'../app/EmployeeManagementScreen.tsx'),'utf8');
   assert.match(text,/Department Chairperson/);assert.match(text,/ManpowerChairpersonDepartment/);
   assert.match(text,/MANPOWER_CHAIRPERSON_SETTINGS_ENABLED: boolean = true/);
   assert.match(text,/manpowerRuntime.configurationAvailable/);
   assert.doesNotMatch(text,/VALID_ROLES\s*=\s*\[[^\]]*chairperson/);
 });
 console.log(`MANPOWER CHAIRPERSON: ${passed}/${passed} PASS`);
})().catch(e=>{console.error(e);process.exitCode=1});
