'use strict';
// Diagnostic harness only. No retry wrapper or changes to installed SDK files.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const projectId=process.env.GCLOUD_PROJECT,host=process.env.FIRESTORE_EMULATOR_HOST;
if(!projectId?.startsWith('demo-')||!/^127\.0\.0\.1:\d+$/.test(host||''))throw Error('Disposable local Emulator only');
const output=process.env.DUTYSYNC_TX_TRACE;if(!output)throw Error('Explicit trace output required');
const events=[],cases=[],operations=[];let serial=0,assertions=0;
const stamp=(kind,data={})=>events.push({n:++serial,ms:performance.now(),kind,...data});
// Observe the transport status BEFORE google-gax streaming retries. This is
// test-process instrumentation, not an SDK patch or an error/retry override.
const grpc=require('../functions/node_modules/@grpc/grpc-js');
const originalCall=grpc.Channel.prototype.createCall;
grpc.Channel.prototype.createCall=function(...args){
 const rpcId='rpc-'+(++serial),call=originalCall.apply(this,args),start=call.start;
 stamp('rpc-start',{rpcId,method:args[0]});
 call.start=function(metadata,listener){return start.call(this,metadata,{...listener,onReceiveStatus(status){stamp('rpc-status',{rpcId,code:status.code,details:status.details});listener.onReceiveStatus(status);}});};
 return call;
};
const admin=require('../functions/node_modules/firebase-admin');
const {clockAfterCommittedFixture}=require('./helpers/emulator-fixture-clock.cjs');
const {setLogFunction}=require('../functions/node_modules/@google-cloud/firestore');
const stats=require('../functions/loadStatsMutation'),{repairIdentity}=require('../functions/notificationIdentityRepair');
const app=admin.initializeApp({projectId},'tx-stress'),db=app.firestore();
// Retain the explicit A/B mode. Default verification executes the exact
// production db.settings statement, not a hand-copied test configuration.
const gaxRetryExperiment=process.env.DUTYSYNC_GAX_RETRY_EXPERIMENT==='1';
let clientSettingsSource='baseline-default';
if(gaxRetryExperiment){db.settings({gaxServerStreamingRetries:true});clientSettingsSource='isolated-gax-experiment';}
else if(process.env.DUTYSYNC_TX_BASELINE!=='1'){
 clientSettingsSource=require('./helpers/firestore-production-settings.cjs')(db);
}
setLogFunction(message=>{if(/error|retry|rollback|commit/i.test(message))stamp('sdk',{message});});
const expect=(value,message)=>{assertions++;assert.ok(value,message);};
const now=new Date('2026-10-16T13:30:00+03:00');
function measured(id,{delay=0,cancel=false}={}){
 const operation={id,attempts:0,reads:0,returned:0,queuedWrites:0,committedWrites:0};operations.push(operation);
 return {collection:name=>db.collection(name),runTransaction:async fn=>{
  stamp('start',{id});let pending=0;
  try{const result=await db.runTransaction(async tx=>{
   const attempt=++operation.attempts;pending=0;let readCount=0;stamp('attempt-start',{id,attempt});
   const wrapped=new Proxy(tx,{get(target,key){
    if(key==='get')return async ref=>{const read=++readCount;operation.reads++;stamp('read-start',{id,attempt,read,path:ref.path||'bounded-query'});
     if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
     try{const snap=await target.get(ref);operation.returned+=snap.docs?snap.size:(snap.exists?1:0);stamp('read-end',{id,attempt,read});return snap;}catch(e){stamp('read-error',{id,attempt,read,code:e.code,message:e.message});throw e;}};
    if(['set','update','create','delete'].includes(key))return(...args)=>{pending++;operation.queuedWrites++;stamp('write-queued',{id,attempt,method:key});target[key](...args);return wrapped;};
    const value=target[key];return typeof value==='function'?value.bind(target):value;
   }});
   try{const result=await fn(wrapped);if(cancel){const e=new Error('synthetic cancellation before commit');e.code='synthetic-cancel';throw e;}stamp('callback-end',{id,attempt});return result;}
   catch(e){stamp('callback-error',{id,attempt,code:e.code,message:e.message});throw e;}
  });operation.committedWrites=pending;operation.status='fulfilled';stamp('commit',{id,writes:pending});return result;}
  catch(e){operation.status='rejected';operation.code=e.code;stamp('settled-error',{id,code:e.code,message:e.message});throw e;}
 }};
}
async function seed(){
 await db.doc('employees/7838').set({employeeId:'7838',employeeIdNormalized:'7838',authUid:'owner',role:'owner',isActive:true,accessApproved:true,staffActive:true,fullName:'Synthetic'});
 await db.doc('employeeAccessPrincipals/owner').set({uid:'owner',employeeId:'7838',employeeDocumentId:'7838',role:'owner',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
 await db.doc('employeeAccessPrincipals/reader').set({uid:'reader',employeeId:'701',employeeIdExact:'000701',employeeDocumentId:'synthetic-reader',role:'employee',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
 await db.doc('employeeNotificationIdentities/synthetic-reader').set({employeeIdNormalized:'701',employeeIdExact:'000701',isActive:true,accessApproved:true,staffActive:true});
 await db.doc('settings/coverage').set({erArea:{idealHours:17,minDay:2,minNight:2}});
}
function body(date,hours){return{documentId:date+'_DAY_ER',expectedRevision:0,data:{date,shift:'DAY',group:'er',areas:{ER:{hours,operationalStatus:'active'}}}};}
async function scenario(kind,mode,i){
 const id=kind+'-'+mode+'-'+i,parallelism=mode==='single'||mode==='cancel'?1:2+i%3,options={delay:mode==='delayed'?1+i%7:0,cancel:mode==='cancel'};
 const start=performance.now();let settled=[];
 try{
  if(kind==='stats'){
   const date=new Date(Date.UTC(2027,0,1+cases.length)).toISOString().slice(0,10),request=body(date,34);
   settled=await Promise.allSettled(Array.from({length:parallelism},(_,j)=>stats.saveLoadStatsShift({db:measured(id+'-'+j,options),admin,payload:mode==='conflicting'?body(date,34+j):request,context:{auth:{uid:'owner'}},clock:()=>now})));
   const snap=await db.doc('loadStatsShifts/'+request.documentId).get(),proof=await db.doc(stats.ATTESTATIONS+'/'+request.documentId).get(),audits=await db.collection('loadStatsShiftAuditLogs').where('documentId','==',request.documentId).get();
   if(mode==='cancel'){expect(!snap.exists&&!proof.exists&&audits.empty,'Cancellation has zero partial writes');expect(settled[0].reason?.code==='synthetic-cancel','Cancellation reason retained');}
   else{expect(snap.exists&&snap.data().revision===1&&audits.size===1,'Exactly one revision/audit');expect(stats.verifiedStats(snap.data(),proof.data(),request.documentId),'Protected proof matches');
    if(mode==='conflicting'){expect(settled.filter(r=>r.status==='fulfilled').length===1,'One conflicting winner');expect(settled.filter(r=>r.status==='rejected').every(r=>r.reason.code==='aborted'),'Only expected CAS conflict');}
    else{expect(settled.every(r=>r.status==='fulfilled'),'Every identical operation resolves');expect(settled.filter(r=>r.value&&!r.value.idempotent).length===1,'Exactly one non-idempotent success');}}
  }else if(kind==='repair'){
   // Only the eligible repair fixture changes; stats/minimal cases, seeds,
   // modes, cancellation and exactly-once assertions remain the same.
   await db.doc('notifications/'+id).set({userId:'701',isRead:false,body:'SYNTHETIC',createdAt:admin.firestore.FieldValue.serverTimestamp()});
   const committedFixture=await db.doc('notifications/'+id).get();
   const originalCreationTime=committedFixture.data().createdAt;
   const fixtureNow=clockAfterCommittedFixture(committedFixture);
   settled=await Promise.allSettled(Array.from({length:parallelism},(_,j)=>repairIdentity({db:measured(id+'-'+j,options),admin,notificationId:id,actorUid:'owner',dryRun:false,now:fixtureNow})));
   const snap=await db.doc('notifications/'+id).get(),auditId=require('node:crypto').createHash('sha256').update('notifications/'+id).digest('hex'),audit=await db.doc('notificationIdentityRepairLogs/'+auditId).get();
   expect(snap.data().body==='SYNTHETIC'&&!snap.data().isRead&&snap.data().createdAt.isEqual(originalCreationTime),'Original notification preserved');
   if(mode==='cancel'){expect(!snap.data().recipientAuthUid&&!audit.exists,'Repair cancellation is atomic');expect(settled[0].reason?.code==='synthetic-cancel','Cancellation retained');}
   else{expect(settled.every(r=>r.status==='fulfilled'),'All concurrent repairs resolve');expect(settled.filter(r=>r.value?.state==='bound').length===1,'Exactly one binding');expect(snap.data().recipientAuthUid==='reader'&&audit.exists,'Binding and immutable audit committed');}
  }else{
   const ref=db.doc('isolated/'+id);await ref.set({n:0});
   settled=await Promise.allSettled(Array.from({length:parallelism},(_,j)=>measured(id+'-'+j,options).runTransaction(async tx=>{
    // Same multi-point-read topology, no DutySync function or helper calls.
    await tx.get(db.doc('employeeAccessPrincipals/owner'));await tx.get(db.doc('employees/7838'));await tx.get(db.doc('settings/coverage'));
    const snap=await tx.get(ref),auditRef=db.doc('isolated-audit/'+id+(kind==='minimal-audit'?'':'-'+j)),audit=await tx.get(auditRef);
    if(kind==='minimal-audit'&&audit.exists)return;
    tx.update(ref,{n:snap.data().n+1});if(kind==='minimal-audit')tx.create(auditRef,{done:true});
   })));
   expect(settled.every(r=>r.status==='fulfilled'),'Minimal SDK control operations fulfill');expect((await ref.get()).data().n===(kind==='minimal-audit'?1:parallelism),'Minimal counter exact');
  }
  cases.push({id,kind,mode,seed:i,parallelism,pass:true,ms:performance.now()-start});
 }catch(e){cases.push({id,kind,mode,seed:i,parallelism,pass:false,error:e.stack,ms:performance.now()-start,settled:settled.map(r=>r.status==='fulfilled'?{status:r.status,value:r.value}:{status:r.status,code:r.reason?.code,message:r.reason?.message})});}
 console.log(JSON.stringify(cases.at(-1)));persist();
}
function persist(){fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify({node:process.version,projectId,host,gaxRetryExperiment,clientSettingsSource,assertions,programs:1,runs:cases.length,passed:cases.filter(c=>c.pass).length,failed:cases.filter(c=>!c.pass).length,operations,cases,events,countsAre:'SDK operations; not billed Production reads'},null,2));}
async function main(){await seed();const repeats=Number(process.env.DUTYSYNC_TX_REPEATS||30);assert(repeats>=1&&repeats<=100);const modes=(process.env.DUTYSYNC_TX_MODES||'single,identical,conflicting,delayed,cancel').split(',');for(const kind of (process.env.DUTYSYNC_TX_KINDS||'stats,repair,minimal').split(','))for(const mode of modes){if(kind==='repair'&&mode==='conflicting'||kind.startsWith('minimal')&&!['identical','delayed'].includes(mode))continue;for(let i=0;i<repeats;i++)await scenario(kind,mode,i);}if(cases.some(c=>!c.pass))process.exitCode=1;}
main().catch(e=>{stamp('fatal',{message:e.stack});process.exitCode=1;}).finally(async()=>{persist();setLogFunction(null);await app.delete();grpc.Channel.prototype.createCall=originalCall;});
