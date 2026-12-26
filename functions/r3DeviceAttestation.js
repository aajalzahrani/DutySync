'use strict';

// R3 secure cutover. Only verified Firebase Auth callables may mint device
// attestations. Neither a legacy notification nor a legacy device record
// authorizes its own destination. The verifier is DISABLED until the reviewed
// Firestore Rules are LIVE and an unpredictable scope is created AFTER that.
// A blank/pending scope ALWAYS fails closed; never replace the placeholder
// with a predictable/static scope or a client-writable value.
const crypto = require('node:crypto');
const SCOPE_ID = '98e14a94d250f46d2060d263fa3f2e5ae9651da2a574bc7dd1776474569b2d3b';
const RULES_SHA = 'E3F0354C33409C2FD4AAFDC69421AF8425D51A8B1B9750FF802F725506C48F25';
const ROOT = 'r3SecurityCutover';
const REGISTRY = 'notificationDevices';
const ATTESTATIONS = 'r3DeviceAttestations';
const hashToken = token => crypto.createHash('sha256').update(String(token || '')).digest('hex');
const clean = value => typeof value === 'string' ? value.trim() : '';
const validScopeId = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
function scopeMatches(data) {
  return validScopeId(SCOPE_ID) && data?.status === 'enforced'
    && data?.scopeId === SCOPE_ID && data?.rulesSha256 === RULES_SHA
    && data?.schema === 'R3_VERIFIED_DEVICE_V1';
}
async function readScope(db) {
  if (!validScopeId(SCOPE_ID)) return null;
  const snap = await db.collection(ROOT).doc('current').get();
  return snap.exists && scopeMatches(snap.data()) ? snap.data() : null;
}
function attestationMatches(data, expected) {
  return !!data && validScopeId(SCOPE_ID) && data.scopeId === SCOPE_ID
    && clean(data.deviceId) === clean(expected.deviceId)
    && clean(data.authUid) === clean(expected.authUid)
    && clean(data.employeeDocId) === clean(expected.employeeDocId)
    && clean(data.employeeId) === clean(expected.employeeId)
    && clean(data.tokenHash) === hashToken(expected.token)
    && data.status === 'active';
}
async function verifyAttestedDevice({db,scope,deviceId,authUid,employeeDocId,employeeId,token}) {
  if (!scope || !scopeMatches(scope) || !clean(deviceId) || !clean(authUid)
    || !clean(employeeDocId) || !clean(employeeId) || !clean(token)) return false;
  const snap = await db.collection(ATTESTATIONS).doc(deviceId).get();
  return snap.exists && attestationMatches(snap.data(),
    {deviceId,authUid,employeeDocId,employeeId,token});
}
async function attestRegisteredDevice({db,admin,deviceId,authUid,employeeDocId,employeeId,token}) {
  const scope = await readScope(db);
  if (!scope) return false; // No scope before safe Rules. Never trust old records.
  const ref = db.collection(REGISTRY).doc(deviceId);
  const proofRef = db.collection(ATTESTATIONS).doc(deviceId);
  return db.runTransaction(async tx => {
    const current = await tx.get(ref);
    const row = current.exists ? current.data() || {} : {};
    if (row.enabled !== true || row.registrationStatus !== 'active'
      || row.permissionStatus !== 'granted'
      || row.authUid !== authUid || row.employeeDocId !== employeeDocId
      || row.employeeId !== employeeId || row.expoPushToken !== token) return false;
    // The Authenticated Callable—not any client document—selects UID and
    // employee ID. This update overwrites any pre-cutover forged attestation.
    tx.set(proofRef, {
      scopeId: SCOPE_ID, deviceId, authUid, employeeDocId, employeeId,
      tokenHash: hashToken(token), status:'active',
      attestedAt:require('firebase-admin/firestore').FieldValue.serverTimestamp(),
    });
    return true;
  });
}
module.exports = {
  ROOT, ATTESTATIONS, RULES_SHA, SCOPE_ID,
  hashToken, validScopeId, scopeMatches, attestationMatches,
  readScope, verifyAttestedDevice, attestRegisteredDevice,
};
