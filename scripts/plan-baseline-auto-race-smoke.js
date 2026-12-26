'use strict';
const assert = require('assert');
const { createPlanBaselineService } = require('../functions/planBaselineService');

class Snap {
  constructor(ref, value) { this.ref = ref; this.id = ref.id; this.exists = value !== undefined; this._value = value; }
  data() { return this._value; }
}
class Ref { constructor(db, collection, id) { this.db=db; this.collectionName=collection; this.id=id; this.path=`${collection}/${id}`; } }
class MemoryDb {
  constructor(){ this.store=new Map(); }
  collection(name){ const db=this; return { doc(id){ return new Ref(db,name,id); } }; }
  _get(ref){ return new Snap(ref,this.store.has(ref.path)?structuredClone(this.store.get(ref.path)):undefined); }
  _set(ref,data,opts={}){ const current=this.store.get(ref.path)||{}; this.store.set(ref.path,structuredClone(opts.merge?{...current,...data}:data)); }
  async getAll(...refs){ return refs.map(ref=>this._get(ref)); }
  batch(){ const writes=[]; return { set:(ref,data,opts)=>writes.push([ref,data,opts]), async commit(){ writes.forEach(([ref,data,opts])=>ref.db._set(ref,data,opts)); } }; }
  async runTransaction(fn){ const writes=[]; const tx={ get:async ref=>this._get(ref), set:(ref,data,opts)=>writes.push([ref,data,opts]) }; const result=await fn(tx); writes.forEach(([r,d,o])=>this._set(r,d,o)); return result; }
  put(collection,id,data){ this._set(new Ref(this,collection,id),data); }
  read(collection,id){ return this.store.get(`${collection}/${id}`); }
}
const fakeFunctions={ https:{ HttpsError: class HttpsError extends Error { constructor(code,message){ super(message); this.code=code; } } } };
const fakeV1={ runWith(){ return { https:{onCall:f=>f}, firestore:{document(){ return {onCreate:f=>f,onWrite:f=>f}; }} }; } };
const admin={ firestore:{ FieldValue:{serverTimestamp(){return '__ts__';}}, FieldPath:{documentId(){return '__name__';}} } };
function makeService(db){ return createPlanBaselineService({ functions:fakeFunctions, functionsV1:fakeV1, admin, db, normalizeRole:x=>x, evaluateEmployeeAccess:()=>({allowed:true}), todayIsoRiyadh:()=> '2026-08-09', normalizeCallableInvocation:(a,b)=>({payload:a,context:b}) }); }
function dates(){ const a=[]; const start=new Date('2026-08-09T00:00:00Z'); for(let i=0;i<42;i++)a.push(new Date(start.getTime()+i*86400000).toISOString().slice(0,10)); return a; }
function coverageSnap(db,type,date,importId){ const uploadKey=`${type}_2026_p6`; const ref=new Ref(db,'rosterDailyCoverage',`${date}_${type}`); const data={date,rosterType:type,importId,uploadKey,sourceFile:`P6-${type}.xlsx`,ccDay:0,ccNight:0,gcDay:0,gcNight:0,erDay:0,erNight:0,onDutyStaffDay:[],onDutyStaffNight:[],coverageStaff:[]}; db.put('rosterDailyCoverage',ref.id,data); return new Snap(ref,data); }
function uploadChange(type,importId){ const uploadKey=`${type}_2026_p6`; const ref=new Ref(null,'rosterUploads',uploadKey); return {after:new Snap(ref,{uploadKey,rosterType:type,importId,year:2026,period:6,currentPhase:'completed',sourceFile:`P6-${type}.xlsx`,completedAtMs:1000})}; }
(async()=>{
 const db=new MemoryDb(); const svc=makeService(db); const onCoverage=svc.exports.capturePlanBaselineOnCoverageCreate; const onUpload=svc.exports.confirmPlanBaselineOnRosterUploadWrite;
 const ds=dates();
 // Completion can arrive before coverage triggers; marker must wait safely.
 await assert.rejects(()=>onUpload(uploadChange('cc','cc-first'),{params:{uploadId:'cc_2026_p6'}}),/not fully readable yet/);
 let v=db.read('rosterPlanBaselineVersions','2026_p6_auto_v1');
 assert.equal(v.sources.cc.status,'awaiting_capture');
 assert.equal(v.sources.cc.completedImportId,'cc-first');
 for(const d of ds) await onCoverage(coverageSnap(db,'cc',d,'cc-first'),{params:{coverageId:`${d}_cc`}});
 v=db.read('rosterPlanBaselineVersions','2026_p6_auto_v1');
 assert.equal(v.sources.cc.status,'ready'); assert.equal(v.sources.cc.capturedDates,42);
 // Duplicate delivery is idempotent.
 await onCoverage(coverageSnap(db,'cc',ds[0],'cc-first'),{params:{coverageId:`${ds[0]}_cc`}});
 assert.equal(db.read('rosterPlanBaselineVersions','2026_p6_auto_v1').sources.cc.capturedDates,42);
 // Coverage can arrive before completion too.
 for(const type of ['gc','ambulatory','admin']){
   const id=`${type}-first`;
   for(const d of ds) await onCoverage(coverageSnap(db,type,d,id),{params:{coverageId:`${d}_${type}`}});
   assert.equal(db.read('rosterPlanBaselineVersions','2026_p6_auto_v1').sources[type].status,'capturing');
   await onUpload(uploadChange(type,id),{params:{uploadId:`${type}_2026_p6`}});
   assert.equal(db.read('rosterPlanBaselineVersions','2026_p6_auto_v1').sources[type].status,'ready');
 }
 const period=db.read('rosterPlanBaselinePeriods','2026_p6');
 assert.equal(period.status,'ready'); assert.equal(period.activeVersionId,'2026_p6_auto_v1');
 // Later daily uploads cannot move an active Plan.
 await onUpload(uploadChange('cc','cc-later'),{params:{uploadId:'cc_2026_p6'}});
 const after=db.read('rosterPlanBaselineVersions','2026_p6_auto_v1');
 assert.equal(after.sources.cc.completedImportId,'cc-first'); assert.equal(after.sources.cc.importId,'cc-first');

 // A failed partial import must not own the first successful baseline.
 const retryDb=new MemoryDb(); const retrySvc=makeService(retryDb); const retryCoverage=retrySvc.exports.capturePlanBaselineOnCoverageCreate; const retryUpload=retrySvc.exports.confirmPlanBaselineOnRosterUploadWrite;
 for(const d of ds.slice(0,10)) await retryCoverage(coverageSnap(retryDb,'cc',d,'cc-partial'),{params:{coverageId:`${d}_cc`}});
 assert.equal(retryDb.read('rosterPlanBaselineVersions','2026_p6_auto_v1').sources.cc.importId,'cc-partial');
 ds.forEach(d=>coverageSnap(retryDb,'cc',d,'cc-success'));
 await retryUpload(uploadChange('cc','cc-success'),{params:{uploadId:'cc_2026_p6'}});
 const recovered=retryDb.read('rosterPlanBaselineVersions','2026_p6_auto_v1');
 assert.equal(recovered.sources.cc.status,'ready');
 assert.equal(recovered.sources.cc.completedImportId,'cc-success');
 assert.equal(recovered.sources.cc.importId,'cc-success');
 for(const d of ds) assert.equal(retryDb.read('rosterPlanBaselineDays',`2026_p6_auto_v1__${d}__cc`).sourceImportId,'cc-success');
 console.log('PASS: completion-before-coverage handshake');
 console.log('PASS: coverage-before-completion handshake');
 console.log('PASS: duplicate Firestore delivery is idempotent');
 console.log('PASS: baseline activates only after all four sources are ready');
 console.log('PASS: later daily uploads cannot move active Plan');
 console.log('PASS: failed partial import cannot block the first completed clean baseline');
 console.log('PLAN BASELINE AUTO RACE SMOKE: PASS');
})().catch(e=>{console.error(e);process.exit(1)});
