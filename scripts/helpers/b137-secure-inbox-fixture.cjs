"use strict";
// Only for the synthetic localhost Firestore/Auth emulators. No runtime code changes.
const {productionTrigger}=require('./production-source-harness.cjs');
const {normalizeCallableInvocation}=require('../../functions/callableInvocation');
const {createNotificationAckHandler}=require('../../functions/notificationServerAck');
if(!/^demo-/.test(process.env.GCLOUD_PROJECT||'')
   || !/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||'')
   || !/^127\.0\.0\.1:\d+$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST||'')){
 throw Error('B137_SYNTHETIC_LOOPBACK_EMULATOR_REQUIRED');
}
class HttpsError extends Error {constructor(code,message,details){super(message);this.code=code;this.details=details;}}
const functions={https:{HttpsError}};
function createRealMark({db,admin,app}){
 // The production export's original callback, with its actual production
 // notificationServerAck closure injected, not a stub or an inline reimplementation.
 const notificationAckHandler=createNotificationAckHandler({db,auth:admin.auth(app),functions});
 return productionTrigger('functions/index.js','markNotificationRead',{
   notificationAckHandler,normalizeCallableInvocation,
 });
}
async function provision({db,uid,employeeId,documentId,role='employee',employeeIdExact=employeeId,legacyId=employeeId,extra={}}){
 if(!uid||!documentId||!employeeId)throw Error('B137_INCOMPLETE_TEST_IDENTITY');
 await db.doc('employeeAccessPrincipals/'+uid).set({
   uid,employeeId,employeeIdExact,employeeDocumentId:documentId,role,
   isActive:true,accessApproved:true,sourceAccessRequired:false,legacyAccessAllowed:true,
 });
 await db.doc('employees/'+documentId).set({
   authUid:uid,employeeId,employeeIdNormalized:employeeId,employeeIdExact,role,
   fullName:'Synthetic '+employeeId,isActive:true,accessApproved:true,staffActive:true,...extra,
 });
 await db.doc('employeeNotificationIdentities/'+documentId).set({
   employeeIdNormalized:legacyId,employeeIdExact,isActive:true,accessApproved:true,staffActive:true,
 });
 return {recipientAuthUid:uid,recipientEmployeeDocumentId:documentId,
   recipientEmployeeIdExact:employeeIdExact,recipientEmployeeId:legacyId};
}
async function makeSyntheticAuth({admin,app,uid}){
 const auth=admin.auth(app),email='b137-'+uid.replace(/[^a-zA-Z0-9._-]/g,'-')+'@example.test';
 const password='SyntheticOnly123!2026';
 await auth.createUser({uid,email,password});
 const address=process.env.FIREBASE_AUTH_EMULATOR_HOST;
 const response=await fetch('http://'+address+'/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=b137-test-only',{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({email,password,returnSecureToken:true}),
 });
 if(!response.ok)throw Error('B137_AUTH_EMULATOR_SIGNIN_FAILED:'+response.status);
 const body=await response.json();
 if(!body.idToken)throw Error('B137_AUTH_EMULATOR_TOKEN_MISSING');
 const verified=await auth.verifyIdToken(body.idToken);
 const user=await auth.getUser(uid);
 if(user.disabled||user.uid!==uid||verified.uid!==uid||!verified.auth_time){
  throw Error('B137_AUTH_EMULATOR_IDENTITY_MISMATCH');
 }
 return {auth:{uid,token:verified}};
}
module.exports={provision,createRealMark,makeSyntheticAuth};
