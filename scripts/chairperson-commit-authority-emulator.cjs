'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
if(!/^demo-/.test(process.env.GCLOUD_PROJECT||'')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Local demo Firestore required');
const admin=require('../functions/node_modules/firebase-admin'),identity=require('../functions/employeeIdentity');
const source=process.env.DUTYSYNC_CHAIR_AUTHORITY_SOURCE||path.resolve(__dirname,'../functions/employeeAuthorityMutation.js');
const {createEmployeeAuthorityMutationHandler}=require(source),app=admin.initializeApp({projectId:process.env.GCLOUD_PROJECT},'chair-commit-authority'),db=app.firestore(),results=[];
require('./helpers/firestore-production-settings.cjs')(db);
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
const owner=db.doc('employees/7838'),config=db.doc('manpowerNeededChairpersons/current');
const payload={action:'set_manpower_chairperson',department:'critical_care',expectedRevision:0,targetDocumentId:'1001'},context={auth:{uid:'r2-owner'}};
async function seed(){await owner.set({employeeId:'7838',employeeIdNormalized:'7838',fullName:'Synthetic Owner',role:'owner',authUid:'r2-owner',isActive:true});await db.doc('employees/1001').set({employeeId:'1001',employeeIdNormalized:'1001',fullName:'Synthetic Employee',role:'employee',authUid:'r2-target',isActive:true});await config.delete();}
function handler(database){return createEmployeeAuthorityMutationHandler({admin,db:database,canonicalEmployeeId:identity.canonicalEmployeeId,normalizeRole:x=>String(x).toLowerCase(),evaluateEmployeeAccess:identity.evaluateEmployeeAccess,todayIsoRiyadh:()=> '2026-10-18',HttpsError});}
async function test(name,fn){try{await seed();await fn();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',error:e.message});}}
async function main(){
 for(const [name,patch]of [['disabled',{manuallyDisabled:true}],['demoted',{role:'employee'}],['UID rebound',{authUid:'different-protected-uid'}],['identity rebound',{employeeId:'9000',employeeIdNormalized:'9000'}]])await test('Owner '+name+' after preflight cannot appoint or write partial config',async()=>{
  let armed=true;const measured={collection:(...a)=>db.collection(...a),runTransaction:async fn=>{if(armed){armed=false;await owner.update(patch);}return db.runTransaction(fn);}};
  await assert.rejects(()=>handler(measured)(payload,context),e=>e.code==='permission-denied');assert.equal((await config.get()).exists,false);
 });
 await test('Injected ABORTED after actor read retries against real revoked authority',async()=>{let armed=true,patch;const measured={collection:(...a)=>db.collection(...a),runTransaction:fn=>db.runTransaction(async tx=>{if(patch)await patch;return fn(new Proxy(tx,{get(target,key){if(key==='get')return async ref=>{const snap=await tx.get(ref);if(armed&&ref.path===owner.path){armed=false;patch=owner.update({manuallyDisabled:true});const conflict=new Error('R2_SYNTHETIC_ABORTED_AFTER_ACTOR_READ');conflict.code=10;throw conflict;}return snap;};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}}));})};await assert.rejects(()=>handler(measured)(payload,context),e=>e.code==='permission-denied');assert.equal(armed,false);assert.equal((await config.get()).exists,false);});
 await test('Active Owner still appoints with correct revision',async()=>{const r=await handler(db)(payload,context);assert.equal(r.ok,true);assert.equal(r.revision,1);assert.equal((await config.get()).data().assignments.critical_care.employeeId,'1001');});
 await test('Concurrent appointments retain revision conflict and no double increment',async()=>{const rows=await Promise.allSettled([0,1].map(()=>handler(db)(payload,context)));assert.equal(rows.filter(x=>x.status==='fulfilled').length,1);assert.equal(rows.find(x=>x.status==='rejected').reason.code,'aborted');assert.equal((await config.get()).data().revision,1);});
 const proof={checkedAt:new Date().toISOString(),sourceSHA256:require('crypto').createHash('sha256').update(fs.readFileSync(source)).digest('hex').toUpperCase(),passed:results.filter(x=>x.status==='PASS').length,failed:results.filter(x=>x.status==='FAIL').length,results,actualFirestoreTransactions:true,scope:'Server handler plus real transaction races; not native JWT expiry or Production data',productionReads:0,productionWrites:0};if(process.env.DUTYSYNC_CHAIR_AUTHORITY_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_CHAIR_AUTHORITY_EVIDENCE,JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));if(proof.failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>app.delete());
