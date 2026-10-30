'use strict';
const fs=require('fs'),path=require('path'),assert=require('assert/strict'),crypto=require('crypto');const project=process.env.GCLOUD_PROJECT,host=process.env.FIRESTORE_EMULATOR_HOST,authHost=process.env.FIREBASE_AUTH_EMULATOR_HOST;
if(!/^demo-/.test(project||'')||![host,authHost].every(x=>/^127\.0\.0\.1:\d+$/.test(x||'')))throw Error('Loopback demo only');
const admin=require('../functions/node_modules/firebase-admin'),apps=require('firebase/app'),auth=require('firebase/auth'),sdk=require('firebase/firestore'),serverApp=admin.initializeApp({projectId:project},'activation-boundary'),db=serverApp.firestore(),results=[];
const rulesFile=process.env.DUTYSYNC_ACTIVATION_RULES_FILE||path.resolve(__dirname,'../security/firestore.final-closure-candidate.rules'),rules=fs.readFileSync(rulesFile,'utf8');let app;
async function test(name,fn){try{await fn();results.push({name,pass:true});}catch(e){results.push({name,pass:false,code:e.code||'ASSERTION'});}}
(async()=>{
 const loaded=await fetch('http://'+host+'/emulator/v1/projects/'+project+':securityRules',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({rules:{files:[{name:'candidate.rules',content:rules}]}})});assert(loaded.ok);
 app=apps.initializeApp({projectId:project,apiKey:'synthetic'},'activation-'+process.pid);const session=auth.getAuth(app);auth.connectAuthEmulator(session,'http://'+authHost,{disableWarnings:true});const uid=(await auth.createUserWithEmailAndPassword(session,'activation-'+process.pid+'@example.test','SyntheticOnly123!')).user.uid;
 await db.doc('employees/own').set({authUid:uid,employeeId:'701'});await db.doc('employees/foreign').set({authUid:'synthetic-foreign',employeeId:'999'});await db.doc('settings/coverage').set({synthetic:true});
 const local=sdk.getFirestore(app),[h,port]=host.split(':');sdk.connectFirestoreEmulator(local,h,Number(port));const own=sdk.doc(local,'employees','own');
 const denied=fn=>assert.rejects(fn,e=>e.code==='permission-denied');
 await test('Activation GET own UID identity before principal synchronization',()=>sdk.getDocFromServer(own));
 await test('Actual login/activation UID query limit2 before principal synchronization',async()=>assert.equal((await sdk.getDocsFromServer(sdk.query(sdk.collection(local,'employees'),sdk.where('authUid','==',uid),sdk.limit(2)))).size,1));
 await test('No-principal session cannot GET another identity',()=>denied(()=>sdk.getDocFromServer(sdk.doc(local,'employees','foreign'))));
 await test('No-principal session cannot LIST global employees',()=>denied(()=>sdk.getDocsFromServer(sdk.query(sdk.collection(local,'employees'),sdk.limit(2)))));
 await test('Alias alone cannot select another employee',()=>denied(()=>sdk.getDocsFromServer(sdk.query(sdk.collection(local,'employees'),sdk.where('employeeId','==','701'),sdk.limit(2)))));
 await test('No-principal session cannot read application settings',()=>denied(()=>sdk.getDocFromServer(sdk.doc(local,'settings','coverage'))));
 await test('No-principal session cannot write even own role',()=>denied(()=>sdk.updateDoc(own,{role:'owner'})));
 await db.doc('employeeAccessPrincipals/'+uid).set({uid,employeeId:'701',role:'employee',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true});
 await test('Current approved principal keeps self read',()=>sdk.getDocFromServer(own));
 await db.doc('employeeAccessPrincipals/'+uid).update({manuallyDisabled:true});
 await test('Existing revoked principal does not fall back to activation read',()=>denied(()=>sdk.getDocFromServer(own)));
 await db.doc('employeeAccessPrincipals/'+uid).update({manuallyDisabled:false,accessApproved:false});
 await test('Existing unapproved principal does not fall back to activation read',()=>denied(()=>sdk.getDocFromServer(own)));
 await session.signOut();await test('Anonymous cannot read identity',()=>denied(()=>sdk.getDocFromServer(own)));
})().catch(e=>results.push({name:'Harness',pass:false,error:e.message})).finally(async()=>{const receipt={rulesSHA256:crypto.createHash('sha256').update(rules).digest('hex').toUpperCase(),results,passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length,syntheticOnly:true,productionReads:0,productionWrites:0};if(process.env.DUTYSYNC_ACTIVATION_EVIDENCE)fs.writeFileSync(process.env.DUTYSYNC_ACTIVATION_EVIDENCE,JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt,null,2));if(receipt.failed)process.exitCode=1;if(app)await apps.deleteApp(app);await serverApp.delete();});
