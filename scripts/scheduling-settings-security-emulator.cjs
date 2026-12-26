'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const project=process.env.GCLOUD_PROJECT,fire=process.env.FIRESTORE_EMULATOR_HOST,authHost=process.env.FIREBASE_AUTH_EMULATOR_HOST;
if(!/^demo-/.test(project||'')||!/^127\.0\.0\.1:\d+$/.test(fire||'')||!/^127\.0\.0\.1:\d+$/.test(authHost||''))throw Error('Loopback demo Auth/Firestore only');
const apps=require('firebase/app'),auth=require('firebase/auth'),sdk=require('firebase/firestore'),admin=require('../functions/node_modules/firebase-admin'),serverApp=admin.initializeApp({projectId:project},'scheduling-settings-review'),server=serverApp.firestore(),clients=[],results=[];
const root=path.resolve(__dirname,'..'),variants=[['before',path.join(root,'firestore.rules')],['candidate',path.join(root,'security/firestore.scheduling-settings-candidate.rules')]];
async function check(variant,role,label,expected,operation){let allowed=true;try{await operation();}catch(e){if(e.code!=='permission-denied')throw e;allowed=false;}results.push({variant,role,label,expected,actual:allowed?'ALLOW':'DENY',pass:allowed===(expected==='ALLOW')});}
async function main(){
for(const [variant,file]of variants){const loaded=await fetch(`http://${fire}/emulator/v1/projects/${project}:securityRules`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules:{files:[{name:'candidate.rules',content:fs.readFileSync(file,'utf8')}]}})});assert(loaded.ok,await loaded.text());
for(const label of ['anonymous','employee','line_manager','operation','owner','chairperson','acting','educator','preceptor','orientee','disabled','expired','unapproved']){
 const client=apps.initializeApp({projectId:project,apiKey:'synthetic'},variant+'-'+label);clients.push(client);const session=auth.getAuth(client);auth.connectAuthEmulator(session,'http://'+authHost,{disableWarnings:true});let uid=null;
 const role=['owner','operation','line_manager','orientee'].includes(label)?label:'employee';
 if(label!=='anonymous'){uid=(await auth.createUserWithEmailAndPassword(session,variant+'-'+label+'-'+process.pid+'@example.test','SyntheticOnly123!')).user.uid;await server.doc('employeeAccessPrincipals/'+uid).set({uid,employeeId:'SYNTHETIC-'+label,employeeDocumentId:'synthetic-'+label,role,isActive:true,accessApproved:label!=='unapproved',sourceAccessRequired:false,legacyAccessAllowed:true,manuallyDisabled:label==='disabled',accessEndsAt:label==='expired'?admin.firestore.Timestamp.fromMillis(1):null});}
 const db=sdk.getFirestore(client),[host,port]=fire.split(':');sdk.connectFirestoreEmulator(db,host,Number(port));
 const active=!['anonymous','disabled','expired','unapproved'].includes(label),manage=active&&['owner','operation'].includes(role),profile='synthetic-'+variant+'-'+label,ref=sdk.doc(db,'employeeSchedulingProfiles',profile),setting=sdk.doc(db,'systemSettings','requestPolicy'),serverProfile=server.doc('employeeSchedulingProfiles/'+profile);
 await serverProfile.set({employeeId:'SYNTHETIC-TARGET',synthetic:true});await server.doc('systemSettings/requestPolicy').set({dayOffOpen:true});await server.doc('systemSettings/swapAutoApproval').set({autoApprovalEnabled:false});
 await check(variant,label,'private profile GET',manage?'ALLOW':'DENY',()=>sdk.getDocFromServer(ref));
 await check(variant,label,'private profile LIST',manage?'ALLOW':'DENY',()=>sdk.getDocsFromServer(sdk.query(sdk.collection(db,'employeeSchedulingProfiles'),sdk.limit(1))));
 await check(variant,label,'profile CREATE',manage?'ALLOW':'DENY',()=>sdk.setDoc(sdk.doc(db,'employeeSchedulingProfiles','new-'+profile),{employeeId:'SYNTHETIC-TARGET'}));
 await check(variant,label,'profile UPDATE with forged owner payload',manage?'ALLOW':'DENY',()=>sdk.updateDoc(ref,{role:'owner',synthetic:true}));
 await check(variant,label,'profile DELETE','DENY',()=>sdk.deleteDoc(ref));
 await check(variant,label,'public request policy GET',active?'ALLOW':'DENY',()=>sdk.getDocFromServer(setting));
 await check(variant,label,'request policy UPDATE',manage?'ALLOW':'DENY',()=>sdk.updateDoc(setting,{dayOffOpen:false}));
 await check(variant,label,'request policy DELETE','DENY',()=>sdk.deleteDoc(setting));
 await server.doc('systemSettings/requestPolicy').delete();
 await check(variant,label,'request policy CREATE',manage?'ALLOW':'DENY',()=>sdk.setDoc(setting,{dayOffOpen:true,vacationOpen:false,updatedAt:sdk.serverTimestamp(),updatedByRole:'owner'}));
 await check(variant,label,'server-only Swap settings GET','DENY',()=>sdk.getDocFromServer(sdk.doc(db,'systemSettings','swapAutoApproval')));
 await check(variant,label,'server-only Swap settings UPDATE','DENY',()=>sdk.updateDoc(sdk.doc(db,'systemSettings','swapAutoApproval'),{autoApprovalEnabled:true}));
 await check(variant,label,'unknown settings CREATE','DENY',()=>sdk.setDoc(sdk.doc(db,'systemSettings','unknown-'+profile),{role:'owner'}));
 if(uid)await check(variant,label,'cannot forge protected principal regardless of profile role','DENY',()=>sdk.updateDoc(sdk.doc(db,'employeeAccessPrincipals',uid),{role:'owner'}));
 await sdk.terminate(db);
}}
}
main().catch(error=>{results.push({variant:'candidate',role:'fixture',label:'setup',pass:false,message:error.message});}).finally(async()=>{
 const summary=Object.fromEntries(variants.map(([variant,file])=>{const rows=results.filter(r=>r.variant===variant);return[variant,{sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase(),total:rows.length,passed:rows.filter(r=>r.pass).length,failed:rows.filter(r=>!r.pass).length}];}));
 const receipt={summary,results,productionReads:0,productionWrites:0,status:summary.candidate.failed?'FAIL':'TARGETED_CANDIDATE_PASS',notAllCollectionOrBinaryCompatibilityCertification:true};if(process.env.DUTYSYNC_SCHEDULING_SECURITY_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_SCHEDULING_SECURITY_EVIDENCE,JSON.stringify(receipt,null,2));console.log(JSON.stringify(summary));if(summary.candidate.failed)process.exitCode=1;await Promise.all(clients.map(apps.deleteApp));await serverApp.delete();
});
