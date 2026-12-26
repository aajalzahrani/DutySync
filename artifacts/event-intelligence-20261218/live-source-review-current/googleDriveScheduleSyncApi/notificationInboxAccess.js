"use strict";
const {principalHasCurrentAccess} = require("./employeeDirectoryRead");
const {evaluateEmployeeAccess,todayIsoRiyadh,canonicalEmployeeId} = require("./employeeIdentity");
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
  reader.assertCurrent=(at=Date.now())=>{if(!principalHasCurrentAccess(p,uid,at))fail("permission-denied");};
  if (!reader.documentId || reader.documentId.includes('/')) fail('permission-denied');
  const personSnap=await read(db.collection('employees').doc(reader.documentId));
  const person=personSnap.exists?personSnap.data():null;
  const {normalizeRole}=require('./roles');
  try {
    if (!person || text(person.authUid)!==uid
      || !evaluateEmployeeAccess(person,todayIsoRiyadh(new Date(now))).allowed
      || normalizeRole(person.role)!==normalizeRole(p.role)
      || !canonicalEmployeeId(p.employeeId)
      || canonicalEmployeeId(person.employeeIdNormalized||person.employeeId)!==canonicalEmployeeId(p.employeeId)
      || exact(person.employeeIdExact||person.employeeIdRaw||person.employeeId)!==reader.exactId) fail('permission-denied');
  } catch { fail('permission-denied'); }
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
  // A UID without a document/exact-ID binding cannot survive employee rebound.
  // Quarantine incomplete legacy rows; never infer their owner from current aliases.
  if (historicalBindingConflict(row, reader)) return false;
  return !!text(row.recipientAuthUid) && text(row.recipientAuthUid) === reader.uid
    && text(row.recipientEmployeeDocumentId)===reader.documentId
    && exact(row.recipientEmployeeIdExact)===reader.exactId;
}
module.exports = {loadInboxReader,ownsInboxNotification};
