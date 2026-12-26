'use strict';
// A passing safety test can still establish an incompatible legacy client.
// This explicitly must NOT be reported as release-compatibility approval.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),vm=require('node:vm'),ts=require('typescript'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),projectId=process.env.GCLOUD_PROJECT;
if(process.versions.node.split('.')[0]!=='22'||!/^demo-/.test(projectId||'')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||'')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST||''))throw Error('Node22, loopback demo Auth/Firestore only');
const sdk=require('firebase/firestore'),authSdk=require('firebase/auth'),appSdk=require('firebase/app');
const admin=require(path.join(root,'functions/node_modules/firebase-admin'));
const {productionModule}=require('./helpers/production-source-harness.cjs');
const historicalCommit='833906cc087adfc057f1d193eaba6399041842b0';
const original=cp.execFileSync('git',['show',historicalCommit+':app/notifications/notificationQuery.ts'],{cwd:root,encoding:'utf8'});
const exported={};vm.runInNewContext(ts.transpileModule(original,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exported,require:name=>{assert.equal(name,'firebase/firestore');return sdk;}});
const current=productionModule('app/notifications/notificationQuery.ts',{'firebase/firestore':sdk});
const serverApp=admin.initializeApp({projectId},'historical-client-boundary'),db=serverApp.firestore();let client;
async function main(){
 client=appSdk.initializeApp({projectId,apiKey:'fake'},'historical-client-'+Date.now());const auth=authSdk.getAuth(client);authSdk.connectAuthEmulator(auth,'http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST,{disableWarnings:true});
 const {user}=await authSdk.createUserWithEmailAndPassword(auth,'synthetic-'+Date.now()+'@example.test','SyntheticOnly123!');
 await db.doc('employeeAccessPrincipals/'+user.uid).set({uid:user.uid,employeeId:'701',employeeDocumentId:'synthetic-reader',employeeIdExact:'000701',role:'employee',isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true,manuallyDisabled:false,accessStartsAt:null,accessEndsAt:null});
 const timestamp=admin.firestore.Timestamp.now();
 await db.doc('notifications/own').set({recipientAuthUid:user.uid,recipientEmployeeId:'701',createdAt:timestamp});
 await db.doc('notifications/conflicting').set({recipientAuthUid:'foreign-uid',recipientEmployeeId:'701',createdAt:timestamp});
 const clientDb=sdk.getFirestore(client),[host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');sdk.connectFirestoreEmulator(clientDb,host,Number(port));
 const identity={authUid:user.uid,employeeDocumentId:'synthetic-reader',employeeIdExact:'000701',employeeIdLegacyNormalized:'701',legacyUnique:true};
 for(const argument of ['701',identity])await assert.rejects(()=>sdk.getDocsFromServer(exported.buildCanonicalNotificationQuery(clientDb,argument,50)),e=>e.code==='permission-denied');
 console.log('PASS Exact historical Git client string and OR query are denied when alias conflicts with authoritative UID');
 const result=await sdk.getDocsFromServer(current.buildCanonicalNotificationQuery(clientDb,identity,50));assert.deepEqual(result.docs.map(d=>d.id),['own']);
 console.log('PASS Current actual UID query sees only its own message');
 const evidence={testedRulesSha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'firestore.rules'))).digest('hex').toUpperCase(),historicalCommit,historicalSourceSha256:crypto.createHash('sha256').update(original).digest('hex').toUpperCase(),historicalBinaryEquivalence:'NOT_ESTABLISHED',safetyCasesPassed:3,legacyQueryCompatible:false,productionApproved:false,decision:'HOLD',reason:'Unchanged historical alias/OR queries cannot coexist with conflicting authoritative UID under secure LIST Rules. Verified compatible-client rollout and minimum-version transition must precede Rules tightening; do not widen Rules to pass the old query.'};
 if(process.env.DUTYSYNC_EVIDENCE_DIR)fs.writeFileSync(path.join(process.env.DUTYSYNC_EVIDENCE_DIR,'historical-client-compatibility-boundary.json'),JSON.stringify(evidence,null,2));console.log('RELEASE HOLD: historical client query is incompatible; safety-test PASS is not compatibility PASS.');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(client)await appSdk.deleteApp(client);await serverApp.delete();});
