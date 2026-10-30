'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{createRequire}=require('node:module');
const project=process.env.GCLOUD_PROJECT,host=process.env.FIRESTORE_EMULATOR_HOST,authHost=process.env.FIREBASE_AUTH_EMULATOR_HOST;
if(!/^demo-/.test(project||'')||![host,authHost].every(x=>/^127\.0\.0\.1:\d+$/.test(x||'')))throw Error('Loopback demo emulators required');
const admin=require('../functions/node_modules/firebase-admin'),apps=require('firebase/app'),auth=require('firebase/auth'),sdk=require('firebase/firestore');
const {readHistory}=require('../functions/notificationHistory'),{repairIdentity}=require('../functions/notificationIdentityRepair'),{productionTrigger}=require('./helpers/production-source-harness.cjs'),{normalizeCallableInvocation}=require('../functions/callableInvocation');
const app=admin.initializeApp({projectId:project},'cross-conflict'),db=app.firestore(),results=[],clients=[];
require('./helpers/firestore-production-settings.cjs')(db);
const rulesFile=process.env.DUTYSYNC_CONFLICT_RULES_FILE||path.resolve(__dirname,'../security/firestore.final-closure-candidate.rules'),rules=fs.readFileSync(rulesFile,'utf8');
class HttpsError extends Error{constructor(code,message){super(message);this.code=code;}}
// Preserve real SDK transactions while crossing the source harness VM realm.
const plain=x=>Array.isArray(x)?Array.from(x,plain):x&&x.constructor?.name==='Object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,plain(v)])):x;
const transactionDb={collection:n=>db.collection(n),runTransaction:callback=>db.runTransaction(async tx=>callback({get:r=>tx.get(r),update:(ref,data)=>tx.update(ref,plain(data))}))};
const mark=productionTrigger('functions/index.js','markNotificationRead',{db:transactionDb,admin,functions:{https:{HttpsError}},normalizeCallableInvocation,normalizeEmail:v=>String(v||'').toLowerCase(),require:createRequire(path.resolve(__dirname,'../functions/index.js'))});
async function test(name,fn){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,code:e.code||'ASSERTION',error:e.message});}}
async function main(){
 const response=await fetch('http://'+host+'/emulator/v1/projects/'+project+':securityRules',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules:{files:[{name:'candidate.rules',content:rules}]}})});assert(response.ok,await response.text());
 const roles=['owner','operation','line_manager','supervisor','employee','educator','preceptor','orientee','chairperson','acting'];
 await db.doc('notifications/foreign-only').set({recipientAuthUid:'synthetic-foreign',createdAt:admin.firestore.FieldValue.serverTimestamp()});
 for(const role of roles){
  const client=apps.initializeApp({projectId:project,apiKey:'synthetic'},role+'-'+process.pid);clients.push(client);const session=auth.getAuth(client);auth.connectAuthEmulator(session,'http://'+authHost,{disableWarnings:true});
  const uid=(await auth.createUserWithEmailAndPassword(session,role+'-'+process.pid+'@example.test','SyntheticOnly123!')).user.uid;
  const context={auth:{uid}},documentId='synthetic-'+role;
  await db.doc('employeeAccessPrincipals/'+uid).set({uid,employeeDocumentId:documentId,employeeId:'701',employeeIdExact:'000701',role,isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
  const good='good-'+role,bad='bad-'+role;
  for(const[id,userId]of [[good,'701'],[bad,'999']])await db.doc('notifications/'+id).set({recipientAuthUid:uid,recipientEmployeeDocumentId:documentId,recipientEmployeeIdExact:'000701',userId,isRead:false,createdAt:admin.firestore.FieldValue.serverTimestamp()});
  const local=sdk.getFirestore(client),[h,port]=host.split(':');sdk.connectFirestoreEmulator(local,h,Number(port));
  await test(role+' consistent GET remains allowed',()=>sdk.getDocFromServer(sdk.doc(local,'notifications',good)));
  await test(role+' contradictory GET denied',()=>assert.rejects(()=>sdk.getDocFromServer(sdk.doc(local,'notifications',bad)),e=>e.code==='permission-denied'));
  await test(role+' contradictory direct ACK denied',()=>assert.rejects(()=>sdk.updateDoc(sdk.doc(local,'notifications',bad),{isRead:true}),e=>e.code==='permission-denied'));
  await test(role+' cross-user GET denied',()=>assert.rejects(()=>sdk.getDocFromServer(sdk.doc(local,'notifications','foreign-only')),e=>e.code==='permission-denied'));
  await test(role+' history hides conflict without mutation',async()=>{const result=await readHistory({db,context,payload:{version:2,notificationId:bad},cursorKey:Buffer.alloc(32,31)});assert.equal(result.item,null);assert.equal((await db.doc('notifications/'+bad).get()).data().isRead,false);});
  await test(role+' callable ACK denied without mutation',async()=>{await assert.rejects(()=>mark({notificationId:bad},context),e=>e.code==='permission-denied');assert.equal((await db.doc('notifications/'+bad).get()).data().isRead,false);});
  await test(role+' consistent history and concurrent ACK remain valid',async()=>{assert.equal((await readHistory({db,context,payload:{version:2,notificationId:good},cursorKey:Buffer.alloc(32,31)})).item.id,good);const responses=await Promise.all([mark({notificationId:good},context),mark({notificationId:good},context)]);assert.equal(responses.filter(r=>r.skipped).length,1);});
  for(const field of ['employeeDocId','receiverEmployeeId']){
   const id='legacy-fallback-'+role+'-'+field;await db.doc('notifications/'+id).set({recipientAuthUid:uid,[field]:'synthetic-foreign',isRead:false});
   await test(role+' supplementary '+field+' GET denied',()=>assert.rejects(()=>sdk.getDocFromServer(sdk.doc(local,'notifications',id)),e=>e.code==='permission-denied'));
   await test(role+' supplementary '+field+' history hidden',async()=>assert.equal((await readHistory({db,context,payload:{version:2,notificationId:id},cursorKey:Buffer.alloc(32,31)})).item,null));
   await test(role+' supplementary '+field+' ACK denied without writes',async()=>{await assert.rejects(()=>mark({notificationId:id},context),e=>e.code==='permission-denied');assert.equal((await db.doc('notifications/'+id).get()).data().isRead,false);});
  }
  if(role==='owner')await test('Internal repair does not rewrite conflict',async()=>assert.deepEqual(await repairIdentity({db,admin,notificationId:bad,actorUid:uid,dryRun:false}),{state:'quarantined_conflict',writes:0}));
  await db.doc('employeeAccessPrincipals/'+uid).update({manuallyDisabled:true});
  await test(role+' revoked session loses GET and callable access',async()=>{await assert.rejects(()=>sdk.getDocFromServer(sdk.doc(local,'notifications',good)),e=>e.code==='permission-denied');await assert.rejects(()=>mark({notificationId:good},context),e=>e.code==='permission-denied');});
 }
}
main().catch(e=>{results.push({name:'Harness completion',pass:false,error:e.message});}).finally(async()=>{const result={rulesSHA256:crypto.createHash('sha256').update(rules).digest('hex').toUpperCase(),results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,syntheticOnly:true,productionReads:0,productionWrites:0,limitation:'UID LIST transport remains separate: old clients still require a proven transition; this test does not approve that deployment.'};if(process.env.DUTYSYNC_CONFLICT_EMU_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_CONFLICT_EMU_EVIDENCE,JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));if(result.failed)process.exitCode=1;await Promise.all(clients.map(apps.deleteApp));await app.delete();});
