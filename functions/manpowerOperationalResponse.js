"use strict";
const {FieldValue} = require('firebase-admin/firestore');
/** Authenticated, transactional reply. No client authority/target/status trusted. */
const policy = require("./shared/domain/manpowerNeededPolicy");
const cycle = require("./shared/domain/manpowerOperationalCycle");
const dispatcher = require("./manpowerOperationalDispatcher");
const safety = require("./shared/domain/manpowerRoutingSnapshot");
const rollout = require("./shared/domain/manpowerFeatureRollout");
const {principalHasCurrentAccess} = require("./employeeDirectoryRead");
const direct = require("./manpowerDirectEntry");
function fail(code) { const e=new Error(code);e.code=code;throw e; }
function safeUid(value) { return safety.safeDocId(value); }
function parseRequest(payload) {
  const requestId = String(payload?.requestId || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}_(NIGHT|CLINIC)_(critical_care|general_care|ambulatory_er|ambulatory_clinics)$/.test(requestId)) fail("invalid_request_id");
  if (payload?.viewAsPreview || payload?.showcase || payload?.simulated || payload?.actorEmployeeId) fail("forbidden_preview");
  return requestId;
}
function canonicalRequest(saved,requestId) {
  if (!saved || saved.serverAuthorized !== true || saved.verifiedRecipient !== true
      || saved.schemaVersion !== cycle.REQUEST_SCHEMA || saved.state !== "issued"
      || saved.targetId !== requestId || !safeUid(saved.recipientAuthUid)
      || !safety.safeDocId(saved.recipientEmployeeDocumentId)
      || !["chairperson","acting"].includes(saved.recipientKind)
      || !Number.isSafeInteger(saved.configRevision) || saved.configRevision < 1) fail("unverified_request");
  let target;
  try { target=policy.createTarget({service:saved.service,dateKey:saved.dateKey,shift:saved.shift}); }
  catch { fail("invalid_target"); }
  if (target.id !== requestId || saved.requestDate !== saved.deliverySlot?.dateKey
      || saved.deliverySlot?.shift !== "DAY") fail("target_mismatch");
  const minimum = new Date(`${saved.requestDate}T13:00:00+03:00`).getTime();
  const deadline = new Date(`${saved.requestDate}T16:00:00+03:00`).getTime();
  if (saved.deadlineAtMillis !== deadline || !Number.isFinite(saved.issuedAtMillis)
      || saved.issuedAtMillis < minimum || saved.issuedAtMillis >= minimum + 3600000) fail("invalid_issuance");
  return {target,minimum,deadline};
}

async function submitResponse({db,admin,context,payload,now = new Date(),enabled = false}) {
  if (!enabled) fail("feature_not_enabled");
  const uid = safeUid(context?.auth?.uid);
  if (!uid) fail("unauthenticated");
  if (context?.auth?.token?.firebase?.tenant) fail("foreign_tenant");
  const requestId = parseRequest(payload);
  const nowMillis = new Date(now).getTime();
  if (!Number.isFinite(nowMillis)) fail("invalid_clock");
  // Authenticate before the bounded reconciliation; never let an arbitrary
  // signed-in but disabled/unverified account trigger authority work.
  const pendingSnap = await db.collection(cycle.requestsCollection).doc(requestId).get();
  if (pendingSnap.exists && pendingSnap.data()?.recipientAuthUid !== uid) {
    const callerSnap = await db.collection("employeeAccessPrincipals").doc(uid).get();
    if (!callerSnap.exists || !principalHasCurrentAccess(callerSnap.data(),uid,nowMillis)) fail("inactive_recipient");
    await require("./manpowerRecipientHandoff").reconcileRecipients({db,admin,now,enabled,
      requestId,expectedSuccessorUid:uid});
  }
  return db.runTransaction(async (tx) => {
    const requestRef = db.collection(cycle.requestsCollection).doc(requestId);
    const snap = await tx.get(requestRef);
    if (!snap.exists) fail("request_not_found");
    const saved = snap.data() || {};
    const {target,minimum,deadline} = canonicalRequest(saved,requestId);
    if (uid !== saved.recipientAuthUid) fail("wrong_recipient");
    // The principal may be disabled after the notification was sent.
    const principalSnap = await tx.get(db.collection("employeeAccessPrincipals").doc(uid));
    const principal = principalSnap.exists ? principalSnap.data() || {} : null;
    if (!principalHasCurrentAccess(principal,uid,nowMillis)
        || !safety.sameEmployee(principal.employeeId,saved.recipientEmployeeId)) fail("inactive_recipient");
    const value = cycle.strictResponse(target,payload?.value);
    if (!value) fail("invalid_response");
    // A direct Chair submission and a notification reply share the same
    // authoritative target. Never permit a later Push action to overwrite it.
    const directSnap = await tx.get(db.collection(direct.COLLECTION).doc(requestId));
    if (directSnap.exists) {
      const accepted = direct.visibleEntry(directSnap.data(),target,saved.requestDate,now);
      if (!accepted) fail("direct_entry_conflict");
      if (directSnap.data().recipientAuthUid===uid
          && directSnap.data().recipientEmployeeDocumentId===saved.recipientEmployeeDocumentId
          && JSON.stringify(cycle.strictResponse(target,accepted.value))===JSON.stringify(value)) {
        return {ok:true,changed:false,state:"already_accepted",requestId};
      }
      fail("response_already_recorded");
    }
    if (saved.response) {
      const previous = saved.response;
      const old = cycle.strictResponse(target,previous.value);
      if (previous.state === "accepted" && previous.recipientAuthUid === uid && old
          && JSON.stringify(old) === JSON.stringify(value)) {
        return {ok:true,changed:false,state:"already_accepted",requestId};
      }
      fail("response_already_recorded");
    }
    if (nowMillis < minimum || nowMillis >= deadline) fail("response_window_closed");
    // Re-evaluate the entire source-of-truth recipient decision, including
    // current Chairperson revision, today's roster, Event/Booking and grants.
    // A revoked Acting or newly cancelled/moved absence invalidates the reply.
    const planNow = new Date(`${saved.requestDate}T13:30:00+03:00`);
    const proof = await dispatcher.loadDispatchAuthority(tx,db,saved.requestDate,planNow,now);
    if (!rollout.isCertifiedManpowerRelease(proof.calendar)) fail('release_not_approved');
    const wasIssuedInPlan = proof.plan.slots?.some((slot) => slot.target.id === target.id
      && slot.department === saved.department);
    const current = proof.recipients?.[saved.department];
    if (!wasIssuedInPlan || !current || current.kind !== saved.recipientKind
      || current.authUid !== uid || current.configRevision !== saved.configRevision
      || !safety.sameEmployee(current.employeeId,saved.recipientEmployeeId)
      || current.employeeDocumentId !== saved.recipientEmployeeDocumentId) fail("recipient_authority_changed");
    const response = {
      state:"accepted",targetId:target.id,recipientAuthUid:uid,
      recipientEmployeeId:saved.recipientEmployeeId,
      value: target.service === "ambulatory_clinics"
        ? {PFT:value.PFT,PR:value.PR,BRONCH:value.BRONCH} : value.total,
      acceptedAtMillis:nowMillis,
    };
    const auditRef = db.collection("manpowerNeededAuditLogs").doc(`response_${requestId}`);
    const existingAudit = await tx.get(auditRef);
    if (existingAudit.exists) fail("audit_conflict");
    tx.update(requestRef,{response,updatedAt:FieldValue.serverTimestamp()});
    tx.create(auditRef,{eventType:"manpower_response_accepted",requestId,
      targetId:target.id,recipientAuthUid:uid,recipientEmployeeId:saved.recipientEmployeeId,
      acceptedAtMillis:nowMillis,createdAt:FieldValue.serverTimestamp()});
    return {ok:true,changed:true,state:"accepted",requestId};
  });
}
function createManpowerResponseHandler({db,admin,functions,enabled = false}) {
  const HttpsError = functions.https.HttpsError;
  return async (payload,context) => {
    try {
      if (payload?.action === "direct_status" || payload?.action === "direct_submit") {
        return await direct.runDirect({db,context,payload,enabled});
      }
      return await submitResponse({db,admin,context,payload,enabled});
    }
    catch (error) {
      if (error instanceof HttpsError) throw error;
      const code = String(error?.code || "response_unavailable");
      const category = (payload?.action === "direct_status" || payload?.action === "direct_submit")
        ? direct.rejectionCategory(code)
        : code === "unauthenticated" ? "unauthenticated"
        : ["foreign_tenant","wrong_recipient","inactive_recipient","recipient_authority_changed","forbidden_preview"].includes(code) ? "permission-denied"
        : ["invalid_request_id","invalid_response","invalid_target","target_mismatch"].includes(code) ? "invalid-argument"
        : "failed-precondition";
      throw new HttpsError(category,"This Manpower response is no longer available. Please refresh.",{reason:code});
    }
  };
}
module.exports = {parseRequest,canonicalRequest,submitResponse,createManpowerResponseHandler};
