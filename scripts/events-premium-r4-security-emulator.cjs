'use strict';
// REAL Firestore + Auth emulator test. Never use this test against production.
const assert = require('node:assert/strict');
const path = require('node:path');
const {initializeApp,deleteApp} = require('firebase/app');
const {getAuth,connectAuthEmulator,createUserWithEmailAndPassword} = require('firebase/auth');
const {getFirestore,connectFirestoreEmulator,doc,collection,query,where,orderBy,startAt,endAt,limit,getDoc,getDocs,setDoc,updateDoc,deleteDoc} = require('firebase/firestore');
const admin = require(path.resolve(__dirname,'..','functions','node_modules','firebase-admin'));
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
const host = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if(!projectId || !/^demo-[a-z0-9-]+$/.test(projectId)||!host||!authHost){
 throw Error('R4 SECURITY HOLD: requires an isolated demo- project and BOTH Firestore/Auth emulators.');
}
function parseHost(value){const p=value.lastIndexOf(':');if(p<1)throw Error('Invalid emulator host');const port=Number(value.slice(p+1));if(!Number.isInteger(port)||port<1)throw Error('Invalid emulator port');return [value.slice(0,p),port];}
const [fsHost,fsPort]=parseHost(host),[authHostname,authPort]=parseHost(authHost);
if(!['127.0.0.1','localhost','::1'].includes(fsHost)||!['127.0.0.1','localhost','::1'].includes(authHostname))throw Error('R4 SECURITY HOLD: Emulator hosts must be loopback.');
let count=0;async function allow(task,label){await task;console.log('PASS '+(++count)+' '+label);}
async function deny(task,label){let error=null;try{await task;}catch(e){error=e;}
 assert.ok(error,'UNSAFE ALLOW: '+label);
 assert.match(String(error.code||error.message||error),/permission-denied|PERMISSION_DENIED/i,'wrong refusal: '+label);
 console.log('PASS '+(++count)+' '+label);
}
async function main(){
 const stamp=`r4-${Date.now()}-${Math.random().toString(16).slice(2)}`;
 const appAdmin=admin.initializeApp({projectId},'r4-admin-'+stamp),dbAdmin=admin.firestore(appAdmin);
 const apps=[];
 async function actor(label,role){
  const app=initializeApp({apiKey:'demo-key',authDomain:`${projectId}.firebaseapp.com`,projectId},stamp+'-'+label);apps.push(app);
  const auth=getAuth(app);connectAuthEmulator(auth,`http://${authHostname}:${authPort}`,{disableWarnings:true});
  const user=(await createUserWithEmailAndPassword(auth,`${label}-${stamp}@example.test`,'StrongTestPassword123!')).user;
  const emp=`R4-${label.toUpperCase().replace(/[^A-Z0-9]/g,'-')}`;
  await dbAdmin.collection('employeeAccessPrincipals').doc(user.uid).set({
   schemaVersion:1,uid:user.uid,employeeId:emp,employeeDocumentId:emp+'-DOC',role,
   isActive:true,accessApproved:true,manuallyDisabled:false,legacyAccessAllowed:true,
   sourceAccessRequired:false,sourceRecordEligible:false,accessStartsAt:null,accessEndsAt:null,
   actingSupervisor:label==='acting_supervisor',
  });
  const db=getFirestore(app);connectFirestoreEmulator(db,fsHost,fsPort);
  return {db,label,emp};
 }
 try{
  await dbAdmin.collection('employeeDirectory').doc('r4-sample-directory').set({fullNameKey:'abdul aziz',fullName:'Abdul Aziz',employeeIdNormalized:'000123'});
  await dbAdmin.collection('shiftEvents').doc('r4-event').set({employeeId:'OTHER',employeeIdNormalized:'OTHER',status:'pending_operation_review',eventType:'overtime',startDate:'2026-10-28',endDate:'2026-10-28'});
  await dbAdmin.collection('shiftEvents').doc('r4-event').collection('revisions').doc('1').set({revision:1});
  const clients=[];
  for(const role of ['owner','operation','line_manager','supervisor'])clients.push(await actor(role,role));
  clients.push(await actor('employee','employee'));
  clients.push(await actor('acting_supervisor','employee'));
  const ghost=initializeApp({apiKey:'demo-key',authDomain:`${projectId}.firebaseapp.com`,projectId},stamp+'-unauth');apps.push(ghost);
  const unauth=getFirestore(ghost);connectFirestoreEmulator(unauth,fsHost,fsPort);
  await deny(getDoc(doc(unauth,'shiftEvents','r4-event')),'Unauthenticated read denied');
  await deny(getDocs(query(collection(unauth,'shiftEvents'),where('status','==','pending_operation_review'),limit(3))),'Unauthenticated list denied');
  for(const c of clients){
   const global=['owner','operation','line_manager','supervisor'].includes(c.label);
   if(global){
    await allow(getDoc(doc(c.db,'shiftEvents','r4-event')),c.label+' global document read');
    await allow(getDocs(query(collection(c.db,'shiftEvents'),where('status','==','pending_operation_review'),limit(3))),c.label+' global list read');
   } else {
    await deny(getDoc(doc(c.db,'shiftEvents','r4-event')),c.label+' no unrelated read');
    await deny(getDocs(query(collection(c.db,'shiftEvents'),where('status','==','pending_operation_review'),limit(3))),c.label+' no global list');
   }
   await dbAdmin.collection('shiftEvents').doc('r4-self-'+c.label).set({employeeId:c.emp,employeeIdNormalized:c.emp,status:'pending_operation_review'});
   await allow(getDoc(doc(c.db,'shiftEvents','r4-self-'+c.label)),c.label+' can read own event');
   const directoryRows=await getDocs(query(collection(c.db,'employeeDirectory'),orderBy('fullNameKey','asc'),startAt('abdul'),endAt('abdul\uf8ff'),limit(12)));
   assert.equal(directoryRows.size,1,c.label+' name search must return the seeded employee');
   console.log('PASS '+(++count)+' '+c.label+' indexed directory prefix returns the correct employee');
   await deny(setDoc(doc(c.db,'employeeDirectory','r4-new-'+c.label),{employeeIdNormalized:c.emp}),c.label+' cannot write employee directory');
   await deny(getDoc(doc(c.db,'shiftEvents','r4-event','revisions','1')),c.label+' cannot inspect backend revisions');
   await deny(setDoc(doc(c.db,'shiftEvents','r4-write-'+c.label),{employeeId:c.emp}),c.label+' cannot create event directly');
   await deny(updateDoc(doc(c.db,'shiftEvents','r4-event'),{status:'operation_closed'}),c.label+' cannot update event directly');
   await deny(deleteDoc(doc(c.db,'shiftEvents','r4-event')),c.label+' cannot delete event directly');
   await deny(setDoc(doc(c.db,'shiftEvents','r4-event','revisions','2'),{revision:2}),c.label+' cannot create revision directly');
  }
  console.log(`EVENTS R4 SECURITY FIRESTORE/AUTH EMULATOR: ${count} PASS (role read/write only; callable authorization tested separately)`);
 } finally {
  for(const app of apps){try{await deleteApp(app);}catch{}}
  try{await appAdmin.delete();}catch{}
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
