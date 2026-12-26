'use strict';
// Patch02 integration candidate. Server-only, no Firestore writes.
// Does not register a callable or grant access to a mobile client.
const GLOBAL_ROLES = new Set(['owner', 'operation', 'line_manager', 'supervisor']);
const {WORKBOOK_ROSTER_TYPES,verifyWorkbookReceiptContinuity,verifyActiveWorkbookReceipts}=require('./newEventImportSeal');
function clean(value) { return String(value ?? '').trim(); }
function millis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return Number(value.toMillis()) || 0;
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  return Number(new Date(value)) || 0;
}
function validManifest(data, expectedScope, nowMs, maxAgeMs) {
  if (!data || data.status !== 'ready' || data.complete !== true || data.scopeKey !== expectedScope
      || !/^[a-zA-Z0-9_-]{12,100}$/.test(clean(data.epoch))
      || !/^[a-zA-Z0-9_.-]{3,100}$/.test(clean(data.policyVersion))
      || !/^[0-9a-f]{64}$/i.test(clean(data.workforceDigest))
      || !/^[0-9a-f]{64}$/i.test(clean(data.importDigest))
      || !Number.isSafeInteger(data.publishedRows) || data.publishedRows <= 0
      || !Number.isSafeInteger(data.sourceRows) || data.publishedRows !== data.sourceRows
      || !Number.isSafeInteger(data.invalidIdentities) || data.invalidIdentities !== 0
      || !Number.isSafeInteger(data.duplicateIdentities) || data.duplicateIdentities !== 0
      || data.rosterCertified !== true) return false;
  const t = millis(data.publishedAt);
  return t > 0 && t <= nowMs && nowMs - t <= maxAgeMs;
}
function createNewEventSearchAuthority({
  db, HttpsError, normalizeRole, principalHasCurrentAccess,
  evaluateEmployeeAccess, todayIsoRiyadh, canonicalEmployeeId,
  resolveActing, now = Date.now, maxManifestAgeMs = 24 * 60 * 60 * 1000,
}) {
  if (!db || typeof HttpsError !== 'function' || typeof normalizeRole !== 'function'
      || typeof principalHasCurrentAccess !== 'function'
      || typeof evaluateEmployeeAccess !== 'function'
      || typeof todayIsoRiyadh !== 'function'
      || typeof canonicalEmployeeId !== 'function') throw Error('server_authority_dependencies_required');
  const deny = (code = 'permission-denied') => { throw new HttpsError(code, 'Event search is not available for this session.'); };
  return async function resolveAuthority(context = {}, form = {}) {
    const uid = clean(context?.auth?.uid);
    if (!uid || context?.auth?.token?.firebase?.tenant) deny();
    // Reads must use trusted server-side principal, never a role or scope submitted by a client.
    const principalSnapshot = await db.collection('employeeAccessPrincipals').doc(uid).get();
    const principal = principalSnapshot.exists ? principalSnapshot.data() || {} : null;
    if (!principalHasCurrentAccess(principal, uid, now())) deny();
    const employeeDocId = clean(principal.employeeDocumentId);
    if (!employeeDocId || employeeDocId.includes('/')) deny();
    const personSnap = await db.collection('employees').doc(employeeDocId).get();
    const person = personSnap.exists ? personSnap.data() || {} : null;
    if (!person || clean(person.authUid) !== uid || !evaluateEmployeeAccess(person, todayIsoRiyadh()).allowed) deny();
    const role = normalizeRole(principal.role);
    if (normalizeRole(person.role) !== role) deny();
    let id1, id2;
    try {
      id1 = canonicalEmployeeId(principal.employeeId);
      id2 = canonicalEmployeeId(person.employeeIdNormalized || person.employeeId);
    } catch { deny(); }
    if (!id1 || id1 !== id2) deny();
    let scopeKey = 'event_global';
    let actingVerified = false;
    if (!GLOBAL_ROLES.has(role)) {
      if (role !== 'employee' || typeof resolveActing !== 'function') deny();
      // The injected verifier must independently establish the exact date/shift/area grant.
      // There is no generic employee search fallback.
      const acting = await resolveActing({ uid, employeeDocId, employeeId: id1, form, principal, person });
      if (acting?.verified !== true || acting?.date !== form.date || acting?.shift !== form.shift
          || acting?.area !== form.area || !/^[a-zA-Z0-9_-]{12,100}$/.test(clean(acting.grantEpoch))) deny();
      scopeKey = `event_acting:${form.date}:${form.shift}:${form.area}`;
      actingVerified = true;
    }
    // A staged index is not sufficient. Require atomic READY evidence for exactly this scope.
    const manifestSnap = await db.collection('newEventEmployeeSearchManifests').doc(scopeKey).get();
    const manifest = manifestSnap.exists ? manifestSnap.data() || {} : null;
    if (!validManifest(manifest, scopeKey, now(), maxManifestAgeMs)) deny('failed-precondition');
    // A self-asserted READY manifest is never sufficient. The protected source
    // revision and importer state must match, and include the requested slot.
    if (!/^[A-Za-z0-9_-]{12,100}$/.test(clean(manifest.sourceRevisionId))
      || !/^[a-f0-9]{64}$/i.test(clean(manifest.sealDigest))
      || !clean(manifest.sourceVersion)) deny('failed-precondition');
    const [stateSnap,revisionSnap] = await Promise.all([
      db.collection('newEventSearchSourceState').doc('event_global').get(),
      db.collection('newEventSearchSourceRevisions').doc(manifest.sourceRevisionId).get(),
    ]);
    const state = stateSnap.exists ? stateSnap.data() : null;
    const revision = revisionSnap.exists ? revisionSnap.data() : null;
    if (!state || state.status !== 'ready' || state.revisionId !== manifest.sourceRevisionId
      || state.sealDigest !== manifest.sealDigest
      || !revision || revision.certified !== true || revision.sealDigest !== manifest.sealDigest
      || revision.sourceVersion !== manifest.sourceVersion
      || !Number.isSafeInteger(revision.validUntilMs) || revision.validUntilMs <= now()
      || !Array.isArray(revision.coveredSlots)) deny('failed-precondition');
    // Check the current protected raw-workbook receipts, not just a cached
    // READY manifest. A changed workbook SHA invalidates old search results.
    const receiptSnaps=await Promise.all(WORKBOOK_ROSTER_TYPES.map(type=>
      db.collection('newEventSourceImportReceipts').doc(type).get()));
    const rosterReceipts=Object.fromEntries(WORKBOOK_ROSTER_TYPES.map((type,i)=>
      [type,receiptSnaps[i].exists?receiptSnaps[i].data():null]));
    if(!verifyWorkbookReceiptContinuity(revision,rosterReceipts)
      || !await verifyActiveWorkbookReceipts(db,rosterReceipts))deny('failed-precondition');
    const start = clean(form.date), duration=Number(form.durationDays);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)
      || !Number.isSafeInteger(duration) || duration < 1 || duration > 31
      || !/^[a-z0-9_-]{2,48}$/.test(clean(form.area))) deny('failed-precondition');
    const firstMs=Date.parse(start+'T12:00:00Z');
    if (!Number.isFinite(firstMs)) deny('failed-precondition');
    for (let i=0;i<duration;i++) {
      const d=new Date(firstMs+i*86400000).toISOString().slice(0,10);
      if (!revision.coveredSlots.includes(`${d}_${form.area}`)) deny('failed-precondition');
    }
    return {
      uid, role, scopeKey, epoch: manifest.epoch, policyVersion: manifest.policyVersion,
      ready: true, principalFresh: true, actingVerified,
      // Intentionally excludes employee data and personnel details.
    };
  };
}
module.exports = { GLOBAL_ROLES, validManifest, createNewEventSearchAuthority };
