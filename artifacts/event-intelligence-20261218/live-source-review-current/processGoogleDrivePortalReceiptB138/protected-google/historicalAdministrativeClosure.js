'use strict';
/**
 * DutySync Phase 4A local integration candidate.
 * Does NOT create a closure or mutate a shiftEvent.
 * No Production write runner is supplied. Admin-only sidecars are read
 * to block canonical Event mutations; evidence is validated for display.
 */
const {createHash} = require('node:crypto');
const {classify, TERMINAL} = require('./historicalCutoffClassifier');
const COLLECTION = 'shiftEventAdministrativeClosures';
const SCHEMA_VERSION = 2;
const MAX_READ_IDS = 30;
const GLOBAL_EVENT_READ_ROLES = new Set(['owner','operation','line_manager','supervisor']);
const EVENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,180}$/;
function clean(value) {return typeof value === 'string' ? value.trim().toLowerCase() : '';}
function normalizeRevision(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : null;
}
function sourceTimestamp(snapshot) {
  const stamp = snapshot?.updateTime;
  if (!stamp || !Number.isSafeInteger(stamp.seconds)
    || !Number.isSafeInteger(stamp.nanoseconds)
    || stamp.nanoseconds < 0 || stamp.nanoseconds >= 1000000000) return null;
  return {seconds: stamp.seconds, nanoseconds: stamp.nanoseconds};
}
function digestFields(proof) {
  return [
    proof.schemaVersion, proof.kind, proof.eventId, proof.originalEventType,
    proof.originalStatus, proof.originalOperationalRevision,
    proof.sourceUpdateTimeSeconds, proof.sourceUpdateTimeNanoseconds,
    proof.effectEndDate, proof.effectEndSource, proof.cutoff,
    proof.approvalNotImplied, proof.operationalImpactPreserved,
  ];
}
function proofDigest(proof) {
  return createHash('sha256').update(JSON.stringify(digestFields(proof))).digest('hex').toUpperCase();
}
function inspectProof(eventSnapshot, proof) {
  if (!eventSnapshot?.exists || !proof || typeof proof !== 'object') return {state:'review_required', reason:'MISSING_SOURCE_OR_PROOF'};
  const original = eventSnapshot.data() || {};
  const c = classify(original);
  if (c.bucket !== 'open_before_cutoff_A') return {state:'review_required',reason:'SOURCE_NOT_IN_GROUP_A'};
  const update = sourceTimestamp(eventSnapshot);
  if (!update) return {state:'review_required',reason:'SOURCE_TIMESTAMP_UNVERIFIED'};
  if (proof.schemaVersion !== SCHEMA_VERSION
    || proof.kind !== 'historical_administrative_close'
    || proof.eventId !== eventSnapshot.id
    || proof.originalEventType !== c.type
    || proof.originalStatus !== c.status
    || proof.originalOperationalRevision !== normalizeRevision(original.operationalRevision)
    || proof.sourceUpdateTimeSeconds !== update.seconds
    || proof.sourceUpdateTimeNanoseconds !== update.nanoseconds
    || proof.effectEndDate !== c.effectEndDate
    || proof.effectEndSource !== c.effectEndSource
    || proof.cutoff !== '2026-10-15T00:00:00+03:00'
    || proof.approvalNotImplied !== true
    || proof.operationalImpactPreserved !== true
    || !/^[A-F0-9]{64}$/.test(String(proof.proofDigest || ''))
    || proof.proofDigest !== proofDigest(proof)) {
    return {state:'review_required',reason:'PROOF_MISMATCH_OR_STALE'};
  }
  return {state:'closed', reason:'VERIFIED_ADMINISTRATIVE_CLOSURE'};
}
/** Draft for audit/test ONLY: NOT a whitelist of safe Production writes. */
function prepareProof(eventSnapshot) {
  if (!eventSnapshot?.exists || !EVENT_ID_PATTERN.test(String(eventSnapshot?.id||''))) return {eligible:false,reason:'EVENT_NOT_PROVEN'};
  const c = classify(eventSnapshot.data()||{});
  if (c.bucket !== 'open_before_cutoff_A') return {eligible:false,reason:c.bucket};
  const stamp = sourceTimestamp(eventSnapshot);
  if (!stamp) return {eligible:false,reason:'SOURCE_TIMESTAMP_UNVERIFIED'};
  const record = {
    schemaVersion:SCHEMA_VERSION, kind:'historical_administrative_close',
    eventId:eventSnapshot.id, originalEventType:c.type, originalStatus:c.status,
    originalOperationalRevision:normalizeRevision(eventSnapshot.data().operationalRevision),
    sourceUpdateTimeSeconds:stamp.seconds,sourceUpdateTimeNanoseconds:stamp.nanoseconds,
    effectEndDate:c.effectEndDate,effectEndSource:c.effectEndSource,
    cutoff:'2026-10-15T00:00:00+03:00',
    approvalNotImplied:true, operationalImpactPreserved:true,
  };
  return {eligible:true,reviewOnly:true,record:{...record,proofDigest:proofDigest(record)}};
}
/** Any marker, including invalid/stale, permanently blocks ordinary mutations
 * until explicit administrative investigation. Caller MUST use same transaction
 * as its Event mutation. Never quietly ignore a stale proof. */
async function assertNoAdministrativeClosure(transaction, db, eventId, ErrorType) {
  if (!EVENT_ID_PATTERN.test(String(eventId||''))) throw new Error('HISTORICAL_EVENT_ID_INVALID');
  const snap = await transaction.get(db.collection(COLLECTION).doc(eventId));
  if (snap.exists) {
    if (typeof ErrorType === 'function') {
      throw new ErrorType('historical_admin_closed', 'This Event is closed.');
    }
    const error = new Error('HISTORICAL_ADMIN_CLOSED');
    error.code='historical_admin_closed';
    throw error;
  }
  return true;
}
/** Authenticated, bounded, read-only caller. Discloses no Event/employee data.
 * Both the operational role and current access principal must agree.
 * This is a candidate API; DO NOT deploy until app pagination is validated. */
function createAdministrativeClosureReadHandler({db,resolveAuthenticatedEmployee,normalizeRole,canonicalEmployeeId,HttpsError,principalHasCurrentAccess}) {
  const hasAccess = principalHasCurrentAccess || require('./employeeDirectoryRead').principalHasCurrentAccess;
  return async (payload={},context={}) => {
    const ids=payload?.eventIds;
    if (!Array.isArray(ids) || ids.length<1 || ids.length>MAX_READ_IDS
      || ids.some(id => typeof id !== 'string' || !EVENT_ID_PATTERN.test(id))
      || new Set(ids).size !== ids.length) {
      throw new HttpsError('invalid-argument','Review your Event selection.');
    }
    const employee=await resolveAuthenticatedEmployee(context,payload);
    const uid=String(employee?.callerUid||context?.auth?.uid||'').trim();
    const role=normalizeRole(employee?.data?.role);
    if (!uid || !GLOBAL_EVENT_READ_ROLES.has(role)
      || String(employee?.data?.authUid||'').trim() !== uid) {
      throw new HttpsError('permission-denied','Event access is unavailable.');
    }
    const principalSnap=await db.collection('employeeAccessPrincipals').doc(uid).get();
    const principal=principalSnap.exists?principalSnap.data()||{}:null;
    const claimedId=String(employee?.data?.employeeIdNormalized||employee?.data?.employeeId||employee?.id||'').trim();
    const resolvedId=String(canonicalEmployeeId(claimedId)||'').trim();
    if (!hasAccess(principal,uid)
      || String(principal.employeeDocumentId||'')!==String(employee.id)
      || normalizeRole(principal.role)!==role
      || String(principal.employeeId||'')!==resolvedId) {
      throw new HttpsError('permission-denied','Event access is unavailable.');
    }
    const refs=ids.map(id=>db.collection(COLLECTION).doc(id));
    const closureSnapshots=await db.getAll(...refs);
    const marked=closureSnapshots.filter(snapshot=>snapshot.exists);
    if (!marked.length) return {ok:true,closures:{},checked:ids.length};
    const events=await db.getAll(...marked.map(snapshot=>db.collection('shiftEvents').doc(snapshot.id)));
    const closures={};
    for (let index=0;index<marked.length;index++) {
      const verification=inspectProof(events[index],marked[index].data());
      closures[marked[index].id]=verification.state;
    }
    return {ok:true,closures,checked:ids.length};
  };
}
module.exports={
 COLLECTION,SCHEMA_VERSION,MAX_READ_IDS,GLOBAL_EVENT_READ_ROLES,
 normalizeRevision,sourceTimestamp,proofDigest,prepareProof,inspectProof,
 assertNoAdministrativeClosure,createAdministrativeClosureReadHandler,
};
