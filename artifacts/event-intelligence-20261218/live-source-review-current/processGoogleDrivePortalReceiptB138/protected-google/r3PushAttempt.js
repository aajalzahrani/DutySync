'use strict';
// Firestore and Expo HTTP cannot be committed atomically. R3 is deliberately
// at-most-once at the transport boundary. Unknown delivery is terminal for
// automatic sends; a known ticket result can be resumed without sending again.
const crypto = require('node:crypto');
const {FieldValue} = require('firebase-admin/firestore');
const {notificationIntegrity} = require('./r3NotificationIntegrity');
const {resolveNotificationRecipientAuthority} = require('./notificationRecipientAuthority');
const {scopeMatches,attestationMatches,ROOT,ATTESTATIONS} = require('./r3DeviceAttestation');
const sha256 = value => crypto.createHash('sha256').update(String(value)).digest('hex');
function targetSnapshot(targets) {
  if (!Array.isArray(targets) || !targets.length || targets.length > 100) throw new Error('invalid_r3_push_targets');
  return targets.map(target => {
    if (!target || typeof target.token !== 'string' || !/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(target.token)
      || typeof target.deviceId !== 'string' || target.deviceId.length > 200) {
      throw new Error('invalid_r3_push_target');
    }
    return {deviceId:target.deviceId,tokenHash:sha256(target.token),legacy:target.legacy === true};
  });
}
function resultSnapshot(result, targetCount) {
  if (!result || !Array.isArray(result.tickets) || result.tickets.length > targetCount) throw new Error('ambiguous_expo_push_result');
  return {
    ok:result.ok === true,
    status:Number.isInteger(result.status) && result.status >= 100 && result.status <= 599 ? result.status : 0,
    tickets:result.tickets.map(ticket => ({
      status:ticket?.status === 'ok' ? 'ok' : 'error',
      id: typeof ticket?.id === 'string' ? ticket.id.slice(0,200) : '',
      details:{error:typeof ticket?.details?.error === 'string' ? ticket.details.error.slice(0,100) : ''},
      message:typeof ticket?.message === 'string' ? ticket.message.slice(0,160) : '',
    })),
    error:typeof result.error === 'string' ? result.error.slice(0,160) : '',
  };
}
async function sendR3PushOnce({db,admin,notificationId,notification,targets,send}) {
  const uid = notification.r3OutboxActorUid;
  const id = notification.r3OutboxId;
  if (typeof uid !== 'string' || !uid || uid.includes('/') || !/^[a-f0-9]{64}$/.test(id || '')
    || notificationId !== `r3_${id}`) throw new Error('untrusted_r3_push_source');
  const targetList = targetSnapshot(targets);
  const batchFingerprint = sha256(JSON.stringify(targetList));
  const root = db.collection('employeeAccessPrincipals').doc(uid);
  const outbox = root.collection('r3NotificationOutbox').doc(id);
  const claim = root.collection('r3PushAttempts').doc(id);
  const acquired = await db.runTransaction(async tx => {
    const source = await tx.get(outbox), previous = await tx.get(claim);
    const intent = source.data();
    if (!intent || intent.state !== 'delivered' || intent.actorUid !== uid
      || intent.binding?.recipientAuthUid !== notification.recipientAuthUid
      || intent.entityId !== notification.entityId
      || !intent.notificationIntegrity || intent.notificationIntegrity !== notificationIntegrity(notification)) {
      throw new Error('untrusted_r3_push_source');
    }
    const binding = await resolveNotificationRecipientAuthority({db,tx,recipientEmployeeId:intent.recipientEmployeeId,data:intent.binding});
    if (binding.recipientAuthUid !== notification.recipientAuthUid) throw new Error('untrusted_r3_push_source');
    if (previous.exists) {
      const prior = previous.data() || {};
      if (prior.state === 'response_received' && prior.result && Array.isArray(prior.targets)) {
        // Ticket/target snapshot is durable; finish receipts even if device
        // registrations have since rotated. Do not re-use current tokens.
        return {state:'resume',result:prior.result,targets:prior.targets,targetDrift:prior.batchFingerprint !== batchFingerprint};
      }
      if (prior.batchFingerprint !== batchFingerprint) return {state:'target_drift'};
      return {state:'unknown'};
    }
    // Revalidate device ownership and the POST-RULES server attestation in
    // the SAME transaction that claims the external send. A forged registry
    // record from the pre-cutover permissive Rules cannot obtain a claim.
    // Old response_received claims may resume receipt processing above
    // without contacting Expo again or trusting a newly rotated device.
    const scopeSnap = await tx.get(db.collection(ROOT).doc('current'));
    if (!scopeSnap.exists || !scopeMatches(scopeSnap.data())) throw new Error('unverified_r3_push_device_scope');
    const registrySnaps = await Promise.all(targetList.map(item =>
      tx.get(db.collection('notificationDevices').doc(item.deviceId))));
    const attestationSnaps = await Promise.all(targetList.map(item =>
      tx.get(db.collection(ATTESTATIONS).doc(item.deviceId))));
    const employeeDocId = binding.recipientEmployeeDocumentId;
    const employeeId = intent.recipientEmployeeId;
    if (!employeeDocId || !employeeId || targetList.some((item,index) => {
      const registry = registrySnaps[index],proof = attestationSnaps[index];
      if (!registry.exists || !proof.exists) return true;
      const device=registry.data() || {};
      const selected=targets[index];
      return item.legacy || device.enabled !== true
        || device.registrationStatus !== 'active'
        || device.permissionStatus !== 'granted'
        || device.authUid !== notification.recipientAuthUid
        || device.employeeDocId !== employeeDocId || device.employeeId !== employeeId
        || sha256(device.expoPushToken || '') !== item.tokenHash
        || !attestationMatches(proof.data(),{
          deviceId:item.deviceId,authUid:notification.recipientAuthUid,
          employeeDocId,employeeId,token:selected.token,
        });
    })) throw new Error('unverified_r3_push_device');
    // Pre-claim uncertainty BEFORE any network call. Concurrent trigger
    // deliveries can never both obtain permission to send.
    tx.create(claim,{state:'unknown',batchFingerprint,targets:targetList,
      startedAt:FieldValue.serverTimestamp(),transport:'expo_at_most_once'});
    return {state:'new'};
  });
  if (acquired.state === 'resume') return {attempted:false,resumed:true,result:acquired.result,targets:acquired.targets,targetDrift:acquired.targetDrift===true};
  if (acquired.state !== 'new') return {attempted:false,unknown:true,reason:acquired.state};
  let result;
  try {
    // An exception, crash, timeout or lost HTTP response is AMBIGUOUS.
    // Never automatically resend or claim that it definitely failed.
    result = resultSnapshot(await send(),targetList.length);
  } catch {
    await claim.set({state:'unknown',unknownAt:FieldValue.serverTimestamp(),
      resolution:'manual_review_no_automatic_retry'}, {merge:true}).catch(()=>{});
    return {attempted:true,unknown:true,reason:'transport_ambiguous'};
  }
  // Persist all non-secret Expo ticket data BEFORE queuing any receipt. If a
  // trigger is retried after this commit, receipt processing can resume.
  try {
    await claim.update({state:'response_received',result,completedAt:FieldValue.serverTimestamp()});
  } catch {
    // The HTTP operation may have succeeded. Fail closed on retry.
    return {attempted:true,unknown:true,reason:'result_persistence_ambiguous'};
  }
  return {attempted:true,result,targets:targetList};
}
// Reuse the original R3 target/ticket snapshot shapes and device authority.
const sendOrdinaryPushOnce = require('./node24OrdinaryPushAttempt').createOrdinaryPushAttempt({
  targetSnapshot,resultSnapshot,notificationIntegrity,scopeMatches,attestationMatches,ROOT,ATTESTATIONS,FieldValue,
  principalHasCurrentAccess:require('./employeeDirectoryRead').principalHasCurrentAccess,
});
module.exports = {sendR3PushOnce,sendOrdinaryPushOnce};
