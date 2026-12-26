'use strict';

// A compatibility lane for the *new* Build 136/137 client-created Bookings /
// Requests notifications only. Historical UID-less rows never become trusted
// inbox rows. No email/name/first-match fallback is permitted.
const crypto = require('node:crypto');
const {principalHasCurrentAccess} = require('./employeeDirectoryRead');
const {readScope, verifyAttestedDevice, attestationMatches, scopeMatches, ROOT, ATTESTATIONS} = require('./r3DeviceAttestation');

const text = value => typeof value === 'string' ? value.trim() : '';
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const safeDocId = value => !!text(value) && text(value).length <= 400 && !text(value).includes('/')
  && !text(value).includes('\\') && text(value) !== '.' && text(value) !== '..';
const trustedUid = value => !!text(value) && text(value).length <= 200 && !text(value).includes('/');

function linkedSource(notification) {
  const row = notification || {};
  if (row.r3TrustedOutbox === true || row.recipientAuthUid != null
    || row.recipientEmployeeDocumentId != null || row.employeeDocId != null
    || text(row.recipientEmployeeIdExact) || text(row.recipientEmail)
    || text(row.receiverEmail) || text(row.email)
    || (row.recipientIdentitySchemaVersion != null && row.recipientIdentitySchemaVersion !== 1)) return null;
  const type = text(row.type).toLowerCase();
  if (type !== 'booking' && type !== 'request') return null;
  const id = text(row[type === 'booking' ? 'bookingId' : 'requestId']) || text(row.relatedId);
  if (!safeDocId(id)) return null;
  const idFields = ['entityId','relatedId','targetId',type === 'booking' ? 'bookingId' : 'requestId'];
  if (idFields.some(field => row[field] != null && text(row[field]) !== id)) return null;
  if (text(row[type === 'booking' ? 'requestId' : 'bookingId']) || text(row.swapId)
    || text(row.eventId) || text(row.activityId) || text(row.sessionId)) return null;
  if (row.shouldPush === false || row.delivery?.push === false || row.isRead === true || row.read === true) return null;
  return {type, id, collection:type === 'booking' ? 'bookings' : 'requests'};
}

function sourceBindingMatches(notification, source, normalizedId, canonicalEmployeeId) {
  if (!source || typeof source.employeeId !== 'string') return false;
  let sourceId;
  try {sourceId = canonicalEmployeeId(source.employeeId);} catch {return false;}
  if (!sourceId || sourceId !== normalizedId) return false;
  const aliases=['userId','employeeId','recipientEmployeeId','receiverEmployeeId'];
  if (!aliases.some(key => text(notification[key]))) return false;
  for (const key of aliases) {
    if (notification[key] == null) continue;
    if (typeof notification[key] !== 'string') return false;
    let actual;
    try {actual = canonicalEmployeeId(notification[key]);} catch {return false;}
    if (actual !== normalizedId) return false;
  }
  return true;
}

async function resolveLegacyLinkedRecipient({db,notification,canonicalEmployeeId,isValidExpoPushToken,now=Date.now()}) {
  const link=linkedSource(notification);
  if (!link) return null;
  const sourceRef=db.collection(link.collection).doc(link.id);
  const sourceSnap=await sourceRef.get();
  if (!sourceSnap.exists) return null;
  const source=sourceSnap.data() || {};
  let employeeId;
  try {employeeId=canonicalEmployeeId(source.employeeId);} catch {return null;}
  if (!employeeId || !sourceBindingMatches(notification,source,employeeId,canonicalEmployeeId)) return null;
  // Two independent exact-ID indexes. A duplicated employee profile is a hard
  // rejection; never select the first matching email, alias or employee.
  const [normalized,raw]=await Promise.all([
    db.collection('employees').where('employeeIdNormalized','==',employeeId).limit(3).get(),
    db.collection('employees').where('employeeId','==',source.employeeId).limit(3).get(),
  ]);
  if (normalized.size >= 3 || raw.size >= 3) return null;
  const matches=new Map();
  for (const snap of [...normalized.docs,...raw.docs]) matches.set(snap.id,snap);
  if (matches.size !== 1) return null;
  const employeeSnap=[...matches.values()][0];
  const employee=employeeSnap.data() || {};
  const uid=text(employee.authUid);
  if (!trustedUid(uid) || !sourceBindingMatches(notification,source,employeeId,canonicalEmployeeId)) return null;
  let profileId;
  try {profileId=canonicalEmployeeId(employee.employeeIdNormalized || employee.employeeId);} catch {return null;}
  if (profileId !== employeeId) return null;
  const [sameUid,principalSnap]=await Promise.all([
    db.collection('employees').where('authUid','==',uid).limit(2).get(),
    db.collection('employeeAccessPrincipals').doc(uid).get(),
  ]);
  if (sameUid.size !== 1 || sameUid.docs[0].id !== employeeSnap.id) return null;
  const principal=principalSnap.exists ? principalSnap.data() || {} : null;
  if (!principalHasCurrentAccess(principal,uid,now)
    || text(principal.employeeDocumentId) !== employeeSnap.id) return null;
  let principalId;
  try {principalId=canonicalEmployeeId(principal.employeeId);} catch {return null;}
  if (principalId !== employeeId) return null;
  // Fail closed before the verified cutover marker exists. The old Rules
  // allowed client-forged device rows: UID fields alone are not proof.
  const scope = await readScope(db);
  if (!scope) return null;
  const deviceSnapshot=await db.collection('notificationDevices').where('employeeId','==',employeeId).limit(51).get();
  if (deviceSnapshot.size > 50) return null;
  const byToken=new Map();
  for (const deviceSnap of deviceSnapshot.docs) {
    const device=deviceSnap.data() || {};
    if (device.enabled !== true || device.registrationStatus !== 'active'
      || device.permissionStatus !== 'granted' || text(device.authUid) !== uid
      || text(device.employeeDocId) !== employeeSnap.id || text(device.employeeId) !== employeeId
      || !isValidExpoPushToken(device.expoPushToken)) continue;
    if (!await verifyAttestedDevice({db,scope,deviceId:deviceSnap.id,
      authUid:uid,employeeDocId:employeeSnap.id,employeeId,token:device.expoPushToken})) continue;
    byToken.set(device.expoPushToken,{deviceId:deviceSnap.id,token:device.expoPushToken,legacy:false});
  }
  return {uid,employeeId,employeeDocumentId:employeeSnap.id,
    employee:{id:employeeSnap.id,ref:employeeSnap.ref,data:employee},
    sourceRef,sourceId:link.id,sourceCollection:link.collection,targets:[...byToken.values()]};
}

function targetSnapshot(targets) {
  if (!Array.isArray(targets) || !targets.length || targets.length > 50) throw Error('invalid_legacy_targets');
  return targets.map(target => {
    if (!safeDocId(target.deviceId) || typeof target.token !== 'string' || target.token.length > 250) throw Error('invalid_legacy_targets');
    return {deviceId:target.deviceId,tokenHash:sha256(target.token),legacy:false};
  });
}
function normalizedResult(response, size) {
  if (!response || !Array.isArray(response.tickets) || response.tickets.length > size) throw Error('ambiguous_provider_response');
  return {
    ok:response.ok === true,
    status:Number.isInteger(response.status) ? response.status : 0,
    error:text(response.error).slice(0,160),
    tickets:response.tickets.map(ticket => ({
      status:ticket?.status === 'ok' ? 'ok' : 'error',
      id:text(ticket?.id).slice(0,200),
      message:text(ticket?.message).slice(0,160),
      details:{error:text(ticket?.details?.error).slice(0,100)},
    })),
  };
}

// No implicit retry of a network call. A durable ticket result may be replayed
// to resume receipt creation; a lost response remains unknown forever unless
// an operator proves it was NOT delivered via a separate controlled procedure.
async function sendLegacyPushOnce({db,admin,notificationId,notification,authority,targets,send,now=Date.now()}) {
  if (!safeDocId(notificationId) || !authority || !trustedUid(authority.uid)
    || !safeDocId(authority.employeeDocumentId) || !safeDocId(authority.sourceId)) throw Error('untrusted_legacy_push');
  const link=linkedSource(notification);
  if (!link || link.id !== authority.sourceId || link.collection !== authority.sourceCollection) throw Error('untrusted_legacy_push');
  const snapshot=targetSnapshot(targets);
  const fingerprint=sha256(JSON.stringify(snapshot));
  // This namespace is denied recursively by BOTH the deployed and candidate
  // Rules. A new root collection would inherit the deployed signed-in wildcard.
  const attemptRef=db.collection('employeeAccessPrincipals').doc(authority.uid)
    .collection('r3LegacyPushAttempts').doc(sha256(notificationId));
  const claim=await db.runTransaction(async tx=>{
    const [source,employee,principal,currentNotification,prior,scopeSnap,...rest]=await Promise.all([
      tx.get(db.collection(link.collection).doc(link.id)),
      tx.get(db.collection('employees').doc(authority.employeeDocumentId)),
      tx.get(db.collection('employeeAccessPrincipals').doc(authority.uid)),
      tx.get(db.collection('notifications').doc(notificationId)),
      tx.get(attemptRef),
      tx.get(db.collection(ROOT).doc('current')),
      ...targets.map(target=>tx.get(db.collection('notificationDevices').doc(target.deviceId))),
      ...targets.map(target=>tx.get(db.collection(ATTESTATIONS).doc(target.deviceId))),
    ]);
    const devices=rest.slice(0,targets.length),proofs=rest.slice(targets.length);
    if (!scopeSnap.exists || !scopeMatches(scopeSnap.data())
      || proofs.length!==targets.length || devices.length!==targets.length) throw Error('untrusted_legacy_push');
    if (!source.exists || !employee.exists || !principal.exists || !currentNotification.exists
      || text(employee.data()?.authUid) !== authority.uid
      || text(principal.data()?.employeeDocumentId) !== authority.employeeDocumentId
      || !principalHasCurrentAccess(principal.data(),authority.uid,now)
      || !sourceBindingMatches(currentNotification.data() || {},source.data() || {},authority.employeeId,authority.canonicalEmployeeId)
      || !linkedSource(currentNotification.data())
      || linkedSource(currentNotification.data()).id !== link.id
      || linkedSource(currentNotification.data()).collection !== link.collection) throw Error('untrusted_legacy_push');
    let profileId,principalId;
    try {
      profileId=authority.canonicalEmployeeId(employee.data().employeeIdNormalized || employee.data().employeeId);
      principalId=authority.canonicalEmployeeId(principal.data().employeeId);
    } catch {throw Error('untrusted_legacy_push');}
    if(profileId!==authority.employeeId || principalId!==authority.employeeId) throw Error('untrusted_legacy_push');
    if (prior.exists) {
      const existing=prior.data() || {};
      if (existing.recipientAuthUid !== authority.uid || existing.sourceId !== link.id) throw Error('legacy_claim_identity_collision');
      if (existing.state === 'response_received' && existing.result && Array.isArray(existing.targets)) {
        return {state:'resume',result:existing.result,targets:existing.targets,targetDrift:fingerprint!==existing.fingerprint};
      }
      return {state:'unknown'};
    }
    // Before the irreversible transport claim, atomically revalidate the exact
    // devices selected by the resolver. Account/token rotation must not inherit
    // a stale target. An already completed attempt may still resume receipts.
    if(devices.some((snap,index)=>{
      if(!snap.exists || !proofs[index]?.exists)return true;
      const device=snap.data() || {},target=targets[index];
      return device.enabled!==true || device.registrationStatus!=='active'
        || device.permissionStatus!=='granted' || text(device.authUid)!==authority.uid
        || text(device.employeeDocId)!==authority.employeeDocumentId
        || text(device.employeeId)!==authority.employeeId
        || device.expoPushToken!==target.token
        || !attestationMatches(proofs[index].data(),{
          deviceId:target.deviceId,authUid:authority.uid,
          employeeDocId:authority.employeeDocumentId,
          employeeId:authority.employeeId,token:target.token,
        });
    })) throw Error('untrusted_legacy_push');
    tx.create(attemptRef,{state:'unknown',recipientAuthUid:authority.uid,
      employeeDocumentId:authority.employeeDocumentId,sourceId:link.id,sourceCollection:link.collection,
      fingerprint,targets:snapshot,transport:'expo_at_most_once',createdAt:admin.firestore.FieldValue.serverTimestamp()});
    return {state:'new'};
  });
  if (claim.state === 'resume') return {attempted:false,resumed:true,result:claim.result,targets:claim.targets,targetDrift:claim.targetDrift};
  if (claim.state !== 'new') return {attempted:false,unknown:true,reason:'already_claimed'};
  let result;
  try {result=normalizedResult(await send(),snapshot.length);}
  catch {
    await attemptRef.set({state:'unknown',unknownAt:admin.firestore.FieldValue.serverTimestamp(),resolution:'manual_review_no_auto_retry'},{merge:true}).catch(()=>{});
    return {attempted:true,unknown:true,reason:'transport_ambiguous'};
  }
  try {await attemptRef.update({state:'response_received',result,receivedAt:admin.firestore.FieldValue.serverTimestamp()});}
  catch {return {attempted:true,unknown:true,reason:'response_persistence_ambiguous'};}
  return {attempted:true,result,targets:snapshot};
}

module.exports={linkedSource,sourceBindingMatches,resolveLegacyLinkedRecipient,sendLegacyPushOnce};
