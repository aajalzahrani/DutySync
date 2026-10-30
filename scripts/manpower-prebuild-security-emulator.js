"use strict";
/**
 * Independent, adversarial Firestore+Auth Emulator matrix. NEVER run on live Firebase.
 * Invocation (only after installing local firebase-tools):
 * firebase emulators:exec --only firestore,auth --project demo-dutysync-manpowerqa "node scripts/manpower-prebuild-security-emulator.js"
 * FAIL is expected on legacy broad rules and remains a production release HOLD.
 */

const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID;
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST ||
    !/^demo-[a-z0-9-]{5,}$/.test(projectId || "")) {
  console.error("EMULATOR_REQUIRED: Firestore+Auth emulator and a demo-* project ID required. No production operation allowed.");
  process.exit(2);
}
const {initializeApp,deleteApp} = require("firebase/app");
const {getAuth,connectAuthEmulator,createUserWithEmailAndPassword} = require("firebase/auth");
const {getFirestore,connectFirestoreEmulator,doc,collection,addDoc,getDoc,getDocs,query,
  setDoc,updateDoc,deleteDoc,limit} = require("firebase/firestore");
const admin = require(require.resolve("firebase-admin",{paths:[require("node:path").resolve(__dirname,"../functions")]}));
const [fireHost,firePort] = process.env.FIRESTORE_EMULATOR_HOST.split(":");
const [authHost,authPort] = process.env.FIREBASE_AUTH_EMULATOR_HOST.split(":");
const fixtureSuffix = `${Date.now()}-${Math.random().toString(16).slice(2,9)}`;
let passed=0,failed=0;
const failures=[];
async function expectedDenied(label,promise) {
  try {await promise; failed++;failures.push(label);console.error("VULNERABILITY",label);}
  catch(e) {if(/permission-denied|PERMISSION_DENIED/.test(String(e.code || e))) {passed++;console.log("PASS DENIED",label);}
    else {failed++;failures.push(`${label}: unexpected ${e.code || e}`);console.error("FAIL",label,e.code || e);}}
}
async function expectedAllowed(label,promise) {
  try {await promise;passed++;console.log("PASS ALLOWED",label);}
  catch(e) {failed++;failures.push(`${label}: ${e.code||e}`);console.error("FAIL ALLOWED",label,e.code||e);}
}
async function main() {
  const adminApp = admin.initializeApp({projectId},`qa-admin-${fixtureSuffix}`);
  const adb = admin.firestore(adminApp);
  const apps = [];
  async function user(role,employeeId){
    const app=initializeApp({projectId,apiKey:"fake",authDomain:`${projectId}.firebaseapp.com`},`qa-${role}-${employeeId}-${fixtureSuffix}`);
    apps.push(app);
    const auth=getAuth(app);connectAuthEmulator(auth,`http://${authHost}:${authPort}`,{disableWarnings:true});
    const credentials=await createUserWithEmailAndPassword(auth,`qa-${role}-${employeeId}-${fixtureSuffix}@example.test`,"QARulesOnly123!");
    const db=getFirestore(app);connectFirestoreEmulator(db,fireHost,Number(firePort));
    await adb.collection("employeeAccessPrincipals").doc(credentials.user.uid).set({schemaVersion:1,
      uid:credentials.user.uid,role,employeeId,employeeDocumentId:`qa-${employeeId}`,isActive:true,
      accessApproved:true,manuallyDisabled:false,sourceAccessRequired:false,legacyAccessAllowed:true,
      sourceRecordEligible:false,accessStartsAt:null,accessEndsAt:null});
    return {db,uid:credentials.user.uid,employeeId};
  }
  try {
    const employee=await user("employee","1001");
    const orientee=await user("orientee","1002");
    const manager=await user("line_manager","1003");
    const operation=await user("operation","1004");
    const owner=await user("owner","1005");
    const unauthApp=initializeApp({projectId,apiKey:"fake"},`qa-anon-${fixtureSuffix}`);apps.push(unauthApp);
    const anon=getFirestore(unauthApp);connectFirestoreEmulator(anon,fireHost,Number(firePort));
    const ownId=`qa-own-${fixtureSuffix}`, otherId=`qa-other-${fixtureSuffix}`;
    const rosterId=`2026-10-14_qa-${fixtureSuffix}`;
    const fakeBookingId=`qa-untrusted-${fixtureSuffix}`;
    await Promise.all([
      adb.collection("notifications").doc(ownId).set({recipientAuthUid:employee.uid,recipientEmployeeId:employee.employeeId,isRead:false,title:"Owner only",createdAt:admin.firestore.Timestamp.now()}),
      adb.collection("notifications").doc(otherId).set({recipientAuthUid:owner.uid,recipientEmployeeId:owner.employeeId,isRead:false,title:"Sensitive other",createdAt:admin.firestore.Timestamp.now()}),
      adb.collection("rosterDailyCoverage").doc(rosterId).set({date:"2026-10-14",rosterType:"cc",onDutyStaffDay:[],coverageStaff:[],summaryHash:"server"}),
      adb.collection("bookings").doc(fakeBookingId).set({employeeId:owner.employeeId,status:"Confirmation Sent",segments:[{from:"2026-10-14",to:"2026-10-14"}],periodLabels:["Period 1 2026"]}),
      adb.collection("manpowerNeededRequests").doc(`qa-${fixtureSuffix}`).set({serverAuthorized:true,recipientAuthUid:owner.uid}),
    ]);
    await expectedDenied("anonymous GET notification",getDoc(doc(anon,"notifications",otherId)));
    await expectedDenied("anonymous GET roster",getDoc(doc(anon,"rosterDailyCoverage",rosterId)));
    await expectedAllowed("employee GET own notification",getDoc(doc(employee.db,"notifications",ownId)));
    await expectedAllowed("owner GET roster",getDoc(doc(owner.db,"rosterDailyCoverage",rosterId)));
    await expectedDenied("employee GET another notification",getDoc(doc(employee.db,"notifications",otherId)));
    await expectedDenied("orientee GET another notification",getDoc(doc(orientee.db,"notifications",otherId)));
    await expectedDenied("manager LIST all notifications",getDocs(query(collection(manager.db,"notifications"),limit(10))));
    await expectedDenied("employee UPDATE another notification",updateDoc(doc(employee.db,"notifications",otherId),{title:"Tampered"}));
    await expectedDenied("employee DELETE another notification",deleteDoc(doc(employee.db,"notifications",otherId)));
    await expectedDenied("employee CREATE fake notification for Owner",addDoc(collection(employee.db,"notifications"),{userId:owner.employeeId,title:"Forged",isRead:false}));
    await expectedDenied("employee CREATE roster coverage",setDoc(doc(employee.db,"rosterDailyCoverage",`2026-10-15_cc_${fixtureSuffix}`),{date:"2026-10-15",rosterType:"cc"}));
    await expectedDenied("orientee UPDATE roster coverage",updateDoc(doc(orientee.db,"rosterDailyCoverage",rosterId),{summaryHash:"poison"}));
    await expectedDenied("employee DELETE roster coverage",deleteDoc(doc(employee.db,"rosterDailyCoverage",rosterId)));
    await expectedDenied("employee CREATE spoofed chairperson legacy Booking",addDoc(collection(employee.db,"bookings"),{employeeId:owner.employeeId,status:"Confirmation Sent",segments:[{from:"2026-10-14",to:"2026-10-14"}],periodLabels:["Period 1 2026"]}));
    await expectedDenied("employee UPDATE existing legacy Booking for another person",updateDoc(doc(employee.db,"bookings",fakeBookingId),{status:"Cancelled"}));
    await expectedDenied("employee CREATE protected Booking direct",addDoc(collection(employee.db,"bookings"),{employeeId:owner.employeeId,status:"Confirmation Sent",manpowerBookingManaged:true,manpowerDelegationRevision:1}));
    await expectedDenied("owner direct CREATE protected Booking",addDoc(collection(owner.db,"bookings"),{employeeId:owner.employeeId,manpowerBookingManaged:true,manpowerDelegationRevision:1}));
    await expectedDenied("employee GET server-only request",getDoc(doc(employee.db,"manpowerNeededRequests",`qa-${fixtureSuffix}`)));
    await expectedDenied("operation direct WRITE backend attestation",setDoc(doc(operation.db,"manpowerRosterAttestations",`qa-${fixtureSuffix}`),{serverAuthorized:true}));
    await expectedAllowed("operation CREATE permitted legacy Booking",addDoc(collection(operation.db,"bookings"),{employeeId:owner.employeeId,status:"Confirmation Sent"}));
    await expectedAllowed("owner READ legacy Booking",getDoc(doc(owner.db,"bookings",fakeBookingId)));
    console.log(`EMULATOR SECURITY MATRIX: ${passed}/${passed+failed} ${failed ? "HOLD" : "PASS"}`);
    if(failed){console.error("BLOCKERS:",failures.join(" | "));process.exitCode=3;}
  } finally {await Promise.all(apps.map(app=>deleteApp(app).catch(()=>undefined)));await adminApp.delete();}
}
void main().catch(e=>{console.error("EMULATOR_MATRIX_FATAL",e);process.exitCode=4;});
