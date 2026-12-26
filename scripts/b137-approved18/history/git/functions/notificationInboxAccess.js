"use strict";
const {principalHasCurrentAccess} = require("./employeeDirectoryRead");
const {evaluateEmployeeAccess,todayIsoRiyadh} = require("./employeeIdentity");
const {historicalBindingConflict} = require('./notificationIdentityConsistency');
const text = value => typeof value === "string" ? value.trim() : "";
const exact = value => text(value).normalize("NFKC").replace(/\s+/g, "").toUpperCase();
function fail(code) { const e=new Error(code); e.code=code; throw e; }

async function loadInboxReader(db, uid, now = Date.now(), includeLegacy = true, transaction = null) {
  if (!text(uid) || uid.includes("/")) fail("unauthenticated");
  const read=reference=>transaction ? transaction.get(reference) : reference.get();
  const snap=await read(db.collection("employeeAccessPrincipals").doc(uid));
  const p=snap.exists ? snap.data() : null;
  if (!principalHasCurrentAccess(p,uid,new Date(now).getTime())) fail("permission-denied");
  const reader={uid,documentId:text(p.employeeDocumentId),exactId:exact(p.employeeIdExact || p.employeeId),
    legacyId:text(p.employeeId),legacyUnique:false};
  if (includeLegacy) {
    const identities=await read(db.collection("employeeNotificationIdentities")
      .where("employeeIdNormalized","==",reader.legacyId).limit(3));
    const active=identities.docs.filter(d=>evaluateEmployeeAccess(d.data(),todayIsoRiyadh(new Date(now))).allowed);
    // A capped or ambiguous alias is never sufficient ownership evidence.
    reader.legacyUnique=identities.size < 3 && active.length === 1
      && active[0].id === reader.documentId
      && exact(active[0].data().employeeIdExact) === reader.exactId;
  }
  return reader;
}

function ownsInboxNotification(row, reader) {
  // R3 UID-only quarantine: current alias uniqueness is NOT per-row authorship proof.
  // Explicit immutable-bound recipient UID plus conflict checks are required.
  if (historicalBindingConflict(row, reader)) return false;
  return !!text(row.recipientAuthUid) && text(row.recipientAuthUid) === reader.uid;
}
module.exports = {loadInboxReader,ownsInboxNotification};
