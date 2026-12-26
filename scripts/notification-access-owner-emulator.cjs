'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const project=process.env.GCLOUD_PROJECT,fire=process.env.FIRESTORE_EMULATOR_HOST,authHost=process.env.FIREBASE_AUTH_EMULATOR_HOST;
if(!/^demo-/.test(project||'')||![fire,authHost].every(x=>/^127\.0\.0\.1:\d+$/.test(x||'')))throw Error('Loopback synthetic Emulator required');
const apps=require('firebase/app'),auth=require('firebase/auth'),sdk=require('firebase/firestore'),admin=require('../functions/node_modules/firebase-admin');
const serverApp=admin.initializeApp({projectId:project},'notification-owner'),server=serverApp.firestore(),clients=[],results=[];
async function check(name,fn){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,code:e.code||'ASSERTION',message:e.message});}}
async function main(){
 const content=fs.readFileSync(path.resolve(__dirname,'../firestore.rules'),'utf8');
 const response=await fetch('http://'+fire+'/emulator/v1/projects/'+project+':securityRules',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules:{files:[{name:'firestore.rules',content}]}})});assert(response.ok);
 await server.doc('accessRequests/synthetic-request').set({status:'pending',createdAt:admin.firestore.Timestamp.now()});
 for(const role of ['owner','operation','line_manager','supervisor','employee','educator','preceptor','orientee','chairperson','acting']){
  const app=apps.initializeApp({projectId:project,apiKey:'synthetic'},'owner-route-'+role);clients.push(app);const session=auth.getAuth(app);auth.connectAuthEmulator(session,'http://'+authHost,{disableWarnings:true});
  const uid=(await auth.createUserWithEmailAndPassword(session,role+'-'+process.pid+'@example.test','SyntheticOnly123!')).user.uid;
  await server.doc('employeeAccessPrincipals/'+uid).set({uid,employeeId:'SYNTHETIC-'+role,role,isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
  const db=sdk.getFirestore(app),[host,port]=fire.split(':');sdk.connectFirestoreEmulator(db,host,Number(port));
  for(const operation of ['GET','LIST'])await check(role+' '+operation+' Access Requests',async()=>{
   const run=()=>operation==='GET'?sdk.getDocFromServer(sdk.doc(db,'accessRequests','synthetic-request')):sdk.getDocs(sdk.query(sdk.collection(db,'accessRequests'),sdk.orderBy('createdAt','desc'),sdk.limit(100)));
   if(role==='owner')assert(operation==='GET'?(await run()).exists():(await run()).size===1);else await assert.rejects(run,e=>e.code==='permission-denied');
  });
  await check(role+' direct write remains forbidden',()=>assert.rejects(()=>sdk.updateDoc(sdk.doc(db,'accessRequests','synthetic-request'),{status:'approved'}),e=>e.code==='permission-denied'));
  if(role==='owner'){await server.doc('employeeAccessPrincipals/'+uid).update({manuallyDisabled:true});await check('Revoked Owner GET denied',()=>assert.rejects(()=>sdk.getDocFromServer(sdk.doc(db,'accessRequests','synthetic-request')),e=>e.code==='permission-denied'));}
 }
}
main().catch(e=>results.push({name:'Harness',pass:false,message:e.message})).finally(async()=>{
 const receipt={results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,syntheticOnly:true,productionReads:0,productionWrites:0};if(process.env.DUTYSYNC_OWNER_ACCESS_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_OWNER_ACCESS_EVIDENCE,JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt));if(receipt.failed)process.exitCode=1;await Promise.all(clients.map(apps.deleteApp));await serverApp.delete();
});
