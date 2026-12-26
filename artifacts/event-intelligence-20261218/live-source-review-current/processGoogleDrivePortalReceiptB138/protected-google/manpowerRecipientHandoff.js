"use strict";
const {FieldValue} = require('firebase-admin/firestore');
const dispatcher = require("./manpowerOperationalDispatcher");
const policy = require("./shared/domain/manpowerNeededPolicy");
const cycle = require("./shared/domain/manpowerOperationalCycle");
const rollout = require("./shared/domain/manpowerFeatureRollout");

function sameRecipient(saved, current) {
  return saved.recipientAuthUid === current.authUid
    && saved.recipientEmployeeDocumentId === current.employeeDocumentId
    && saved.recipientEmployeeId === current.employeeId
    && saved.recipientKind === current.kind;
}

/** Reconcile only already-issued requests, never issue outside the 13:00 job.
 * Source authority and request revision are read in the same transaction.
 * An accepted answer is final: handoff never reattributes or overwrites it.
 */
async function reconcileRecipients({db, admin, now = new Date(), enabled = false, requestId = null, expectedSuccessorUid = null}) {
  if (!enabled) return {state:"disabled", transferred:0};
  const clock = policy.getRiyadhClock(now);
  if (clock.hour < 13 || clock.hour >= 16) return {state:"outside_window", transferred:0};
  const planNow = new Date(`${clock.dateKey}T13:30:00+03:00`);
  return db.runTransaction(async (tx) => {
    const proof = await dispatcher.loadDispatchAuthority(tx,db,clock.dateKey,planNow,now);
    if (!rollout.isCertifiedManpowerRelease(proof.calendar)) return {state:"release_not_approved",transferred:0};
    if (!["ready","partial_clinics_calendar_unknown"].includes(proof.plan.state)) return {state:proof.plan.state,transferred:0};
    const writes = [];
    const results = [];
    for (const slot of proof.plan.slots) {
      if (requestId && slot.target.id !== requestId) continue;
      const ref = db.collection(cycle.requestsCollection).doc(slot.target.id);
      const snapshot = await tx.get(ref);
      if (!snapshot.exists) continue;
      const saved = snapshot.data() || {};
      // Reuse the response validator without introducing a module-load cycle.
      require("./manpowerOperationalResponse").canonicalRequest(saved,slot.target.id);
      if (saved.response) { results.push({state:"answer_preserved"}); continue; }
      if (saved.department !== slot.department || saved.requestDate !== clock.dateKey) continue;
      const current = proof.recipients[slot.department];
      if (!current || !["chairperson","acting"].includes(current.kind)) {
        // No guessed successor. submitResponse independently checks fresh authority.
        results.push({state:"successor_unavailable"}); continue;
      }
      if (expectedSuccessorUid && current.authUid !== expectedSuccessorUid) continue;
      const unchangedIdentity = sameRecipient(saved,current);
      if (unchangedIdentity && saved.configRevision === current.configRevision) continue;
      const revision = saved.recipientRevision === undefined ? 1 : saved.recipientRevision + 1;
      if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("invalid_recipient_revision");
      const message = unchangedIdentity ? null : dispatcher.notificationForRequest({slot,recipient:current,admin,recipientRevision:revision});
      const messageRef = message ? db.collection("notifications").doc(message.id) : null;
      const auditRef = db.collection("manpowerNeededAuditLogs").doc(`handoff_${slot.target.id}_${revision}`);
      const priorAudit = await tx.get(auditRef);
      const priorMessage = messageRef ? await tx.get(messageRef) : null;
      if (priorMessage?.exists || priorAudit.exists || (message && !message.document)) throw new Error("handoff_conflict");
      writes.push({ref,messageRef,auditRef,message:message?.document,patch:{
        recipientAuthUid:current.authUid,recipientEmployeeId:current.employeeId,
        recipientEmployeeDocumentId:current.employeeDocumentId,recipientKind:current.kind,
        configRevision:current.configRevision,recipientRevision:revision,
        updatedAt:FieldValue.serverTimestamp(),
      },audit:{eventType:unchangedIdentity ? "manpower_recipient_revalidated" : "manpower_recipient_transferred",requestId:slot.target.id,
        recipientRevision:revision,previousRecipientAuthUid:saved.recipientAuthUid,
        recipientAuthUid:current.authUid,previousConfigRevision:saved.configRevision,
        configRevision:current.configRevision,transferredAtMillis:new Date(now).getTime(),
        createdAt:FieldValue.serverTimestamp()}});
    }
    // No reads after this point; transaction retries re-evaluate every source.
    for (const row of writes) {
      tx.update(row.ref,row.patch);
      if (row.messageRef) tx.create(row.messageRef,row.message);
      tx.create(row.auditRef,row.audit);
    }
    return {state:"reconciled",transferred:writes.filter(row=>row.messageRef).length,
      revalidated:writes.filter(row=>!row.messageRef).length,results};
  });
}
module.exports = {sameRecipient,reconcileRecipients};
