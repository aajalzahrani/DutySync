'use strict';
/** Narrow but executable authority regression. Fake transaction; no Firebase/network access. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const source=fs.readFileSync(path.join(root,'functions/loadStatsMutation.js'),'utf8');
const realRoles=require(path.join(root,'functions/roles.js'));
const field={serverTimestamp:()=>({system:'timestamp'})};
const identity={canonicalEmployeeId:x=>String(x||'').trim().replace(/^0+(?=\d)/,'') ,todayIsoRiyadh:()=> '2026-10-22',evaluateEmployeeAccess:()=>({allowed:true})};
const settings={normalizeCoverageSettings:()=>({}),getAreaIdealHours:()=>17,computeNeedByHours:(h,ideal)=>h/ideal};
const policy={AREA_ORDER:{er:['ER']},createTarget:({service,dateKey,shift})=>{assert.equal(service,'ambulatory_er');assert.match(dateKey,/^\d{4}-\d{2}-\d{2}$/);assert.equal(shift,'DAY');return {};} };
const mockReq=r=>{
  if(r==='firebase-admin/firestore')return {FieldValue:field};
  if(r==='./rosterOperationScope.cjs')return {createRosterOperationScope:({db})=>({transactionCollections:async()=>name=>db.collection(name)})};
  if(r==='node:crypto')return crypto;
  if(r==='./employeeDirectoryRead')return {principalHasCurrentAccess:(p,uid)=>p?.uid===uid&&p.isActive===true&&p.accessApproved===true&&!p.manuallyDisabled&&p.sourceAccessRequired===true&&p.sourceRecordEligible===true};
  if(r==='./employeeIdentity')return identity;
  if(r==='./roles')return realRoles;
  if(r==='./shared/domain/coverageSettings')return settings;
  if(r==='./shared/domain/manpowerNeededPolicy')return policy;
  if(r==='./shared/domain/manpowerRosterAuthority')return {COLLECTION:'proofs',verifiedRoster:()=>false};
  if(r==='./actingSupervisorAccess')return {activeWindowSlots:()=>[],resolveActingSupervisorEffectiveAccess:()=>({}),slotAllowed:()=>false};
  throw Error('Unexpected dependency '+r);
};
const module_={exports:{}};vm.runInNewContext(source,{require:mockReq,module:module_,exports:module_.exports,Buffer,Date,Number,String,Boolean,JSON,Map,Set,Object,Array,Error,console},{filename:'loadStatsMutation.js'});
const {saveLoadStatsShift}=module_.exports;
let passed=0;
async function test(name,caseFn){await caseFn();passed++;console.log('PASS '+name)}
function fixture(principalRole,employeeRole='line_manager',extra={}){
 const uid='synthetic-uid',employeeId='SYN42';
 const documents=new Map([
  ['employeeAccessPrincipals/'+uid,{uid,employeeId,employeeDocumentId:employeeId,role:principalRole,isActive:true,accessApproved:true,sourceAccessRequired:true,sourceRecordEligible:true,...extra}],
  ['employees/'+employeeId,{authUid:uid,employeeId,role:employeeRole,fullName:'Synthetic',...extra.employee}],
  ['settings/coverage',{}],
 ]);
 let writes=0;
 const db={collection:name=>({doc:id=>({name,id})}),runTransaction:async fn=>{
   const pending=[];
   const tx={get:async ref=>({exists:documents.has(ref.name+'/'+ref.id),data:()=>documents.get(ref.name+'/'+ref.id)}),
     set:(ref,data)=>pending.push(()=>documents.set(ref.name+'/'+ref.id,data)),
     create:(ref,data)=>pending.push(()=>{assert.equal(documents.has(ref.name+'/'+ref.id),false);documents.set(ref.name+'/'+ref.id,data)})};
   const result=await fn(tx);pending.forEach(f=>{f();writes++});return result;
 }};
 const payload={expectedRevision:0,documentId:'2026-10-22_DAY_ER',data:{date:'2026-10-22',shift:'DAY',group:'er',areas:{ER:{hours:17,operationalStatus:'active'}}}};
 const run=()=>saveLoadStatsShift({db,context:{auth:{uid}},payload,clock:()=>new Date('2026-10-22T07:00:00.000Z')});
 return {run,documents,getWrites:()=>writes};
}
async function denied(f,code='permission-denied'){const before=f.getWrites();await assert.rejects(f.run(),e=>e.code===code);assert.equal(f.getWrites(),before);}
(async()=>{
 await test('Canonical approved Line Manager saves',async()=>{const f=fixture('line_manager');const x=await f.run();assert.equal(x.revision,1);assert.equal(f.getWrites(),3);});
 await test('Equivalent verified Line Manager alias saves',async()=>{const f=fixture('Line Manager');const x=await f.run();assert.equal(x.revision,1);});
 await test('Equivalent verified Operations alias saves',async()=>{const f=fixture('Operations','operation');const x=await f.run();assert.equal(x.revision,1);});
 await test('Verified Supervisor alias saves',async()=>{const f=fixture('Supervisor','supervisor');const x=await f.run();assert.equal(x.revision,1);});
 await test('Mismatched employee vs principal roles denied',async()=>denied(fixture('Line Manager','owner')));
 await test('Unknown principal role not promoted through fallback',async()=>denied(fixture('UNRECOGNIZED_ROLE','employee')));
 await test('Inactive principal rejected',async()=>denied(fixture('line_manager','line_manager',{isActive:false})));
 await test('Source-ineligible principal rejected',async()=>denied(fixture('line_manager','line_manager',{sourceRecordEligible:false})));
 await test('Unassigned employee rejected',async()=>denied(fixture('employee','employee')));
 await test('Stale optimistic revision rejected without writes',async()=>{const f=fixture('line_manager');f.documents.set('loadStatsShifts/2026-10-22_DAY_ER',{revision:1});await denied(f,'aborted')});
 console.log('LOAD STATS CANONICAL/AUTHORIZATION SMOKE '+passed+'/'+passed+' PASS');
})().catch(e=>{console.error(e.stack||e);process.exitCode=1});
