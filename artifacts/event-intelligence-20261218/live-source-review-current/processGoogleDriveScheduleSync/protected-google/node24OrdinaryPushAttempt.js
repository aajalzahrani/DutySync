'use strict';
// Candidate-only migration hardening. Both generations must use the SAME guard
// before overlap. Expo has no atomic commit with Firestore; unknown outcomes
// are deliberately not resent. This is not an exactly-once delivery promise.
const crypto=require('node:crypto');
const hash=value=>crypto.createHash('sha256').update(String(value)).digest('hex');
const need=(x,c)=>{if(!x)throw Error(c);};
const clean=v=>typeof v==='string'?v.trim():'';
const docId=v=>typeof v==='string'&&v.length>0&&v.length<=400&&!/[\\/]/.test(v)&&v!=='.'&&v!=='..';
function creationKey(snapshot){const t=snapshot?.createTime;need(Number.isSafeInteger(t?.seconds)&&Number.isInteger(t?.nanoseconds)&&t.nanoseconds>=0&&t.nanoseconds<1e9,'ORDINARY_PUSH_CREATION_TIME');return `${t.seconds}:${t.nanoseconds}`;}
function allowed(row,isSystemSyncNotification){if(!row||isSystemSyncNotification(row)||row.r3TrustedOutbox===true)return false;const t=clean(row.type).toLowerCase(),d=row.delivery||{};return t==='event'?row.shouldPush===true&&d.push===true:row.shouldPush!==false&&d.push!==false;}
function priorTransport(row){return row.pushSentAt!=null||['ticketed','failed','unknown_no_auto_retry'].includes(row.pushStatus);}
function redact(value,tokens){if(typeof value==='string'){let v=value;for(const token of tokens)v=v.split(token).join('[redacted]');return v;}if(Array.isArray(value))return value.map(v=>redact(v,tokens));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,redact(v,tokens)]));return value;}
function createOrdinaryPushAttempt({targetSnapshot,resultSnapshot,notificationIntegrity,scopeMatches,attestationMatches,principalHasCurrentAccess,ROOT,ATTESTATIONS,FieldValue}){
 return async function sendOrdinaryPushOnce({db,snap,notification,employee,targets,send,bindingMatches,eligible,isSystemSyncNotification,canonicalEmployeeId,now=Date.now}){
  const uid=clean(notification?.recipientAuthUid),id=snap?.id,employeeDocId=employee?.id;
  need(docId(uid)&&docId(id)&&docId(employeeDocId)&&snap.exists===true&&snap.ref.path===`notifications/${id}`&&employee?.ref?.path===`employees/${employeeDocId}`,'ORDINARY_PUSH_IDENTITY');
  need(allowed(notification,isSystemSyncNotification)&&bindingMatches(notification,employee),'ORDINARY_PUSH_SOURCE');
  const created=creationKey(snap),fingerprint=notificationIntegrity(notification);
  need(Array.isArray(targets)&&targets.length>0&&targets.length<=50&&targets.every(t=>docId(t.deviceId)&&t.legacy!==true&&typeof t.token==='string'&&t.token.length>0),'ORDINARY_PUSH_TARGETS');
  const tokenList=targets.map(t=>t.token);need(new Set(targets.map(t=>t.deviceId)).size===targets.length&&new Set(tokenList).size===targets.length,'ORDINARY_PUSH_DUPLICATE_TARGET');
  const safeTargets=targetSnapshot(targets);need(Array.isArray(safeTargets)&&safeTargets.length===targets.length,'ORDINARY_PUSH_TARGET_SNAPSHOT');
  need(!tokenList.some(t=>JSON.stringify(safeTargets).includes(t)),'ORDINARY_PUSH_PLAINTEXT_TARGET');
  const principalRef=db.collection('employeeAccessPrincipals').doc(uid);
  // Existing recursively-denied namespace, rather than a new root collection.
  const attemptRef=principalRef.collection('node24OrdinaryPushAttempts').doc(hash(`${id}\0${created}`));
  const claim=await db.runTransaction(async tx=>{
   const [latest,profile,principal,previous]=await Promise.all([tx.get(snap.ref),tx.get(employee.ref),tx.get(principalRef),tx.get(attemptRef)]);
   const row=latest.data(),emp=profile.data(),p=principal.data();
   need(latest.exists&&creationKey(latest)===created&&profile.exists&&principal.exists&&clean(row?.recipientAuthUid)===uid&&allowed(row,isSystemSyncNotification)&&bindingMatches(row,{id:employeeDocId,ref:employee.ref,data:emp})&&bindingMatches(notification,{id:employeeDocId,ref:employee.ref,data:emp})&&clean(p?.employeeDocumentId)===employeeDocId&&principalHasCurrentAccess(p,uid,now())&&eligible(emp),'ORDINARY_PUSH_AUTHORITY_CHANGED');
   if(previous.exists){const old=previous.data()||{};need(old.schema===1&&old.notificationFingerprint===fingerprint&&old.created===created&&old.recipientAuthUid===uid&&old.employeeDocId===employeeDocId,'ORDINARY_PUSH_CLAIM_COLLISION');if(old.state==='response_received'){need(Array.isArray(old.targets)&&old.result&&Array.isArray(old.result.tickets),'ORDINARY_PUSH_BAD_PRIOR_RESULT');return {state:'resume',result:old.result,targets:old.targets};}need(old.state==='unknown','ORDINARY_PUSH_BAD_PRIOR_STATE');return {state:'unknown'};}
   // Older, unguarded sends may already have recorded a transport outcome.
   // This prevents obvious replay; in-flight old handlers still MUST drain.
   if(priorTransport(row))return {state:'previous_transport'};
   const scope=await tx.get(db.collection(ROOT).doc('current'));need(scope.exists&&scopeMatches(scope.data()),'ORDINARY_PUSH_SCOPE');
   const employeeId=canonicalEmployeeId(emp.employeeIdNormalized||emp.employeeId);
   need(employeeId,'ORDINARY_PUSH_EMPLOYEE_ID');
   const [devices,proofs]=await Promise.all([Promise.all(targets.map(t=>tx.get(db.collection('notificationDevices').doc(t.deviceId)))),Promise.all(targets.map(t=>tx.get(db.collection(ATTESTATIONS).doc(t.deviceId))))]);
   for(let i=0;i<targets.length;i++){const t=targets[i],d=devices[i].data();need(devices[i].exists&&proofs[i].exists&&d.enabled===true&&d.registrationStatus==='active'&&d.permissionStatus==='granted'&&d.authUid===uid&&d.employeeDocId===employeeDocId&&d.employeeId===employeeId&&d.expoPushToken===t.token&&attestationMatches(proofs[i].data(),{deviceId:t.deviceId,authUid:uid,employeeDocId,employeeId,token:t.token}),'ORDINARY_PUSH_DEVICE_CHANGED');}
   tx.create(attemptRef,{schema:1,state:'unknown',created,notificationFingerprint:fingerprint,recipientAuthUid:uid,employeeDocId,targets:safeTargets,transport:'expo_at_most_once',startedAt:FieldValue.serverTimestamp()});return {state:'new'};
  });
  if(claim.state==='resume')return {attempted:false,resumed:true,result:claim.result,targets:claim.targets};
  if(claim.state!=='new')return {attempted:false,unknown:true,reason:claim.state};
  let result;try{result=redact(resultSnapshot(await send(),safeTargets.length),tokenList);}catch{await attemptRef.set({state:'unknown',resolution:'manual_review_no_automatic_retry',unknownAt:FieldValue.serverTimestamp()},{merge:true}).catch(()=>{});return {attempted:true,unknown:true,reason:'transport_ambiguous'};}
  try{await attemptRef.update({state:'response_received',result,completedAt:FieldValue.serverTimestamp()});}catch{return {attempted:true,unknown:true,reason:'result_persistence_ambiguous'};}
  return {attempted:true,result,targets:safeTargets};
 };
}
module.exports={createOrdinaryPushAttempt,creationKey,allowed,priorTransport};
