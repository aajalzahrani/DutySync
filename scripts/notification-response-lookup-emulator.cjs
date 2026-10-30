'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
if(!/^demo-/.test(process.env.GCLOUD_PROJECT||'')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Synthetic local Emulator required');
const admin=require('../functions/node_modules/firebase-admin'),{readHistory}=require('../functions/notificationHistory'),app=admin.initializeApp({projectId:process.env.GCLOUD_PROJECT},'response-point-lookup'),db=app.firestore(),results=[],key=Buffer.alloc(32,19),uid='synthetic-lookup-A',context={auth:{uid}};let reads=0,returned=0;
function wrap(ref){return new Proxy(ref,{get(target,k){if(k==='get')return async()=>{reads++;const snap=await target.get();returned+=typeof snap.size==='number'?snap.size:snap.exists?1:0;return snap;};if(['doc','where','limit','collection'].includes(k))return(...args)=>wrap(target[k](...args));return typeof target[k]==='function'?target[k].bind(target):target[k];}});}
const measured={collection:name=>wrap(db.collection(name))},lookup=(id,extra={},ctx=context)=>readHistory({db:measured,context:ctx,payload:{version:2,notificationId:id,...extra},cursorKey:key});
async function test(name,fn){reads=0;returned=0;try{await fn();results.push({name,pass:true,readOperations:reads,returnedDocuments:returned,writes:0});console.log('PASS '+name);}catch(e){results.push({name,pass:false,error:e.message});console.error('FAIL '+name,e);}}
async function main(){
 await db.doc('employeeAccessPrincipals/'+uid).set({uid,employeeId:'701',employeeIdExact:'000701',employeeDocumentId:'synthetic-doc',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
 await db.doc('employeeNotificationIdentities/synthetic-doc').set({employeeIdNormalized:'701',employeeIdExact:'000701',isActive:true,accessApproved:true,staffActive:true});
 const rows={legacy:{recipientEmployeeId:'701',userId:'000701',type:'booking',bookingId:'synthetic-booking'},own:{recipientAuthUid:uid,userId:'701'},ownConflict:{recipientAuthUid:uid,userId:'foreign'},foreign:{recipientAuthUid:'synthetic-B',userId:'701'},mixed:{recipientEmployeeId:'701',userId:'999'},malformed:{userId:'701',employeeId:701},orphan:{}};
 for(const[id,row]of Object.entries(rows))await db.doc('notifications/'+id).set({...row,isRead:false,createdAt:admin.firestore.Timestamp.now()});
 const before=await db.collection('notifications').get(),beforeBytes=JSON.stringify(before.docs.map(d=>[d.id,d.data()]));
 await test('Exact UID-less legacy lookup is quarantined without disclosing stored routing',async()=>{const r=await lookup('legacy');assert.equal(r.version,2);assert.equal(r.item,null);assert(reads<=3);assert(returned<=3);});
 await test('Explicit UID with consistent bindings remains readable',async()=>assert.equal((await lookup('own')).item.id,'own'));
 await test('Explicit UID cannot expose a contradictory historical binding',async()=>assert.equal((await lookup('ownConflict')).item,null));
 for(const id of ['foreign','mixed','malformed','orphan','missing'])await test('No content disclosed for '+id,async()=>assert.equal((await lookup(id)).item,null));
 for(const extra of [{authUid:'synthetic-B'},{employeeId:'701'},{cursor:'fake'},{viewAsPreview:true},{showcase:true}])await test('Reject caller-selected scope '+Object.keys(extra)[0]+' before reads',async()=>{await assert.rejects(()=>lookup('own',extra),e=>e.code==='invalid-argument');assert.equal(reads,0);});
 await test('Anonymous lookup denied before any document read',async()=>{await assert.rejects(()=>lookup('own',{},{}),e=>e.code==='unauthenticated');assert.equal(reads,0);});
 await test('Cross-tenant UID denied before any document read',async()=>{await assert.rejects(()=>lookup('own',{}, {auth:{uid,token:{firebase:{tenant:'synthetic-tenant'}}}}),e=>e.code==='permission-denied');assert.equal(reads,0);});
 for(const id of ['', '..','bad/path'])await test('Invalid ID rejected before reads: '+JSON.stringify(id),async()=>{await assert.rejects(()=>lookup(id),e=>e.code==='invalid-argument');assert.equal(reads,0);});
 await db.doc('employeeNotificationIdentities/synthetic-duplicate').set({employeeIdNormalized:'701',employeeIdExact:'DIFFERENT',isActive:true,accessApproved:true,staffActive:true});
 await test('Ambiguous legacy alias is unresolved, not guessed',async()=>assert.equal((await lookup('legacy')).item,null));
 await test('Ambiguous alias does not hide own explicit UID record',async()=>assert.equal((await lookup('own')).item.id,'own'));
 await db.doc('employeeAccessPrincipals/'+uid).update({manuallyDisabled:true});
 await test('Revoked principal denied after one protected point read',async()=>{await assert.rejects(()=>lookup('own'),e=>e.code==='permission-denied');assert.equal(reads,1);});
 await test('No notification writes occurred in any lookup or denial',async()=>{const after=await db.collection('notifications').get();assert.equal(JSON.stringify(after.docs.map(d=>[d.id,d.data()])),beforeBytes);});
 const result={results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,syntheticOnly:true,productionReads:0,productionWrites:0,readBudget:'1 principal +<=3 identity results +1 notification; maximum5 document returns, <=3 SDK get operations, zero writes; retries/billing not claimed'};if(process.env.DUTYSYNC_LOOKUP_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_LOOKUP_EVIDENCE,JSON.stringify(result,null,2));if(result.failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>app.delete());
