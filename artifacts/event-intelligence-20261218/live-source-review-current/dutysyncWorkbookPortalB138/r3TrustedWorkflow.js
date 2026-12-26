'use strict';
// Isolated review candidate. Only an SDK-validated Callable session can create
// this server-only outbox. Firestore event auth metadata is NEVER user identity.
const crypto = require('node:crypto');
const {HttpsError} = require('firebase-functions/v2/https');
const {FieldValue} = require('firebase-admin/firestore');
const {principalHasCurrentAccess} = require('./employeeDirectoryRead');
const {resolveNotificationRecipientAuthority} = require('./notificationRecipientAuthority');
const {normalizeSegments, safeId} = require('./manpowerVacationBookingMutation');
const {buildNotificationDocument} = require('./notificationReliability');
const {notificationIntegrity} = require('./r3NotificationIntegrity');
const text = v => typeof v === 'string' ? v.trim() : '';
const hash = v => crypto.createHash('sha256').update(v).digest('hex');
function fail(code) { throw new HttpsError(code, 'This action is unavailable. Refresh and try again.'); }
function strictKeys(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(k => !keys.includes(k))) fail('invalid-argument');
}
function epoch(value) {
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (value == null) return 0;
  const ms = Date.parse(value); return Number.isFinite(ms) ? ms : -1;
}
function revision(row) {
  if (row.r3Revision == null) return 0;
  if (!Number.isSafeInteger(row.r3Revision) || row.r3Revision < 0) fail('failed-precondition');
  return row.r3Revision;
}
// A canonical notification and its durable delivery proof are committed with
// the Booking/Request change. This avoids introducing an Eventarc trigger in
// me-central2 and prevents an unsafe independent recipient lookup.
function buildTrustedNotification({admin,id,actorUid,intent,binding}) {
  const isRequest = intent.entityType === 'request';
  return buildNotificationDocument({admin:{firestore:{FieldValue}},notificationId:`r3_${id}`,
    eventKey:`r3_workflow:${id}`,recipientEmployeeId:intent.recipientEmployeeId,
    type:intent.entityType,title:isRequest ? 'Request Update' : 'Vacation Booking Update',
    body:isRequest ? `Your request is ${intent.status.toLowerCase()}.` : 'Your vacation booking has an update.',
    entityType:intent.entityType,entityId:intent.entityId,targetRoute:isRequest ? 'MainTabs' : 'Bookings',
    data:{...binding,[isRequest ? 'requestId' : 'bookingId']:intent.entityId,relatedId:intent.entityId,
      status:intent.status,r3TrustedOutbox:true,r3OutboxActorUid:actorUid,r3OutboxId:id,
      shouldPush:true,delivery:{inApp:true,push:true}}});
}
function createTrustedWorkflow({db, admin, verifySession = async request => {
  const bearer = request.rawRequest?.headers?.authorization;
  if (typeof bearer !== 'string' || !bearer.startsWith('Bearer ')) fail('unauthenticated');
  try { return await admin.auth().verifyIdToken(bearer.slice(7), true); }
  catch { fail('unauthenticated'); }
}}) {
  return async request => {
    if (!request.auth?.uid || request.auth.token?.firebase?.tenant) fail('unauthenticated');
    // SDK validates the ID token; Admin additionally checks disabled/revoked
    // sessions. No UID, role, authId or AuthContext supplied in data is trusted.
    const token = await verifySession(request);
    const uid = request.auth.uid;
    if (token.uid !== uid || token.firebase?.tenant) fail('unauthenticated');
    const p = request.data;
    strictKeys(p, ['operationId','expectedActorUid','action','entityId','expectedRevision',
      'expectedUpdatedAt','employeeDocumentId','segments','officialSystemEntryDeadline','periodLabels']);
    if (p.expectedActorUid !== uid) fail('permission-denied');
    if (!/^[A-Za-z0-9]{20,64}$/.test(p.operationId || '')) fail('invalid-argument');
    const actions = ['booking.create','booking.confirm','booking.cancel','booking.resend','request.approve','request.reject'];
    if (!actions.includes(p.action)) fail('invalid-argument');
    const creating = p.action === 'booking.create', isRequest = p.action.startsWith('request.');
    if (!creating && (!safeId(p.entityId) || !Number.isSafeInteger(p.expectedRevision)
      || p.expectedRevision < 0 || !Number.isFinite(p.expectedUpdatedAt) || p.expectedUpdatedAt < 0)) fail('invalid-argument');
    const fingerprint = hash(JSON.stringify(Object.keys(p).sort().map(k => [k, p[k]])));
    const operationKey = hash(`${uid}:${p.operationId}`);
    // Both current published and candidate Rules deny this entire recursive
    // branch. A new top-level collection would be forgeable under live wildcard
    // Rules, even if the future candidate Rules denied it.
    const authorityRoot = db.collection('employeeAccessPrincipals').doc(uid);
    const receiptRef = authorityRoot.collection('r3WorkflowReceipts').doc(operationKey);
    const outboxRef = authorityRoot.collection('r3NotificationOutbox').doc(operationKey);
    const entityRef = db.collection(isRequest ? 'requests' : 'bookings')
      .doc(creating ? `r3_${operationKey.slice(0,40)}` : p.entityId);
    return db.runTransaction(async tx => {
      const now = Date.now();
      const actorSnap = await tx.get(db.collection('employeeAccessPrincipals').doc(uid));
      const actor = actorSnap.data();
      if (!principalHasCurrentAccess(actor, uid, now)) fail('permission-denied');
      const role = text(actor.role).toLowerCase();
      if (isRequest ? !['owner','operation'].includes(role) : !['owner','operation','line_manager'].includes(role)) fail('permission-denied');
      let actorBinding;
      try { actorBinding = await resolveNotificationRecipientAuthority({db, tx, now, recipientEmployeeId: actor.employeeId}); }
      catch (e) { if (e.code === 'notification-recipient-unverified') fail('permission-denied'); throw e; }
      if (actorBinding.recipientAuthUid !== uid) fail('permission-denied');
      const receipt = await tx.get(receiptRef);
      if (receipt.exists) {
        if (receipt.data().fingerprint !== fingerprint) fail('already-exists');
        return receipt.data().result;
      }
      const snap = await tx.get(entityRef);
      const current = snap.data();
      if (creating ? snap.exists : !snap.exists) fail('failed-precondition');
      if (!creating && (revision(current) !== p.expectedRevision || epoch(current.updatedAt) !== p.expectedUpdatedAt)) fail('aborted');
      const managed = current && (Object.hasOwn(current,'manpowerBookingManaged') || Object.hasOwn(current,'manpowerDelegationRevision'));
      // Existing protected Bookings keep their independent grant mutation path.
      // Owner/Operation may resend a notification without touching any Booking
      // field or activating a deferred Manpower Function.
      if (managed && (p.action !== 'booking.resend' || !['owner','operation'].includes(role))) fail('permission-denied');
      let employee, employeeId, recipient;
      if (creating) {
        if (!safeId(p.employeeDocumentId)) fail('invalid-argument');
        const target = await tx.get(db.collection('employees').doc(p.employeeDocumentId));
        employee = target.data();
        if (!employee || employee.isActive !== true || employee.staffActive === false) fail('failed-precondition');
        employeeId = text(employee.employeeIdNormalized || employee.employeeId);
      } else employeeId = text(current.employeeId);
      if (!employeeId) fail('failed-precondition');
      if (role === 'line_manager') {
        const scope = await tx.get(db.collection('employeeAccessScopes').doc(text(actor.employeeId)));
        if (scope.exists && scope.data().managedScopeReady === true && Array.isArray(scope.data().managedEmployeeIds)) {
          if (!scope.data().managedEmployeeIds.includes(employeeId)) fail('permission-denied');
        } else {
          const targetScope = await tx.get(db.collection('employeeAccessScopes').doc(employeeId));
          if (!Array.isArray(targetScope.data()?.managerIds) || !targetScope.data().managerIds.includes(text(actor.employeeId))) fail('permission-denied');
        }
      }
      // Capture immutable recipient proof AT the authorized business commit.
      // Missing/ambiguous identity blocks delivery, not the core business write.
      let blocked = false;
      try {
        recipient = await resolveNotificationRecipientAuthority({db, tx, now, recipientEmployeeId: employeeId});
        if (creating && recipient.recipientEmployeeDocumentId !== p.employeeDocumentId) fail('failed-precondition');
      } catch (e) {
        if (e.code !== 'notification-recipient-unverified') throw e;
        blocked = true;
      }
      // Preflight canonical namespace collision before ANY transaction write.
      // A forged/legacy row must never be adopted or allowed to abort the
      // business decision; it is quarantined with a separate immutable receipt.
      const notificationRef = db.collection('notifications').doc(`r3_${operationKey}`);
      const notificationSnap = blocked ? null : await tx.get(notificationRef);
      const collision = notificationSnap?.exists === true;
      const timestamp = FieldValue.serverTimestamp();
      const nextRevision = creating ? 1 : revision(current) + (managed ? 0 : 1);
      let patch;
      if (creating) {
        let segments, totalDays;
        try { ({segments,totalDays} = normalizeSegments(p.segments)); }
        catch { fail('invalid-argument'); }
        const deadline = text(p.officialSystemEntryDeadline);
        if (deadline && (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || !Number.isFinite(Date.parse(`${deadline}T00:00:00Z`))
          || new Date(`${deadline}T00:00:00Z`).toISOString().slice(0,10) !== deadline)) fail('invalid-argument');
        if (!Array.isArray(p.periodLabels) || p.periodLabels.length > 48
          || p.periodLabels.some(x => typeof x !== 'string' || x.length > 100 || /[\u0000-\u001f]/.test(x))) fail('invalid-argument');
        patch = {employeeId,employeeName:text(employee.fullName || employee.employeeName),
          employeeEmail:text(employee.email),lineManagerId:text(employee.lineManagerId),
          segments,totalDays,totalBookingPeriod:segments.map(s => `${s.from} to ${s.to}`).join('; '),
          periodLabels:p.periodLabels, officialSystemEntryDeadline:deadline,status:'Confirmation Sent',
          createdBy:actor.employeeId,createdByAuthUid:uid,sentAt:timestamp,createdAt:timestamp,updatedAt:timestamp,r3Revision:nextRevision};
      } else if (isRequest) {
        if (current.status !== 'Pending') fail('failed-precondition');
        if (current.timeline != null && (!Array.isArray(current.timeline) || current.timeline.length > 300)) fail('failed-precondition');
        const status = p.action === 'request.approve' ? 'Approved' : 'Rejected';
        const at = new Date(now).toISOString();
        const by = text(actor.employeeId);
        const timeline = current.timeline?.length ? current.timeline : [{step:'submitted',label:'Submitted',at:current.createdAt || null,by:current.employeeName || employeeId}];
        patch = {status,decisionBy:by,decisionDate:at,updatedAt:at,r3Revision:nextRevision,
          timeline:[...timeline,{step:status === 'Approved' ? 'approved' : 'rejected',label:status,at,by}]};
      } else {
        if (!['Confirmation Sent','Confirmed'].includes(current.status)) fail('failed-precondition');
        if (p.action === 'booking.confirm' && current.status !== 'Confirmation Sent') fail('failed-precondition');
        patch = {updatedAt:timestamp,r3Revision:nextRevision};
        if (p.action === 'booking.confirm') Object.assign(patch,{status:'Confirmed',confirmedBy:actor.employeeId,confirmedAt:timestamp});
        if (p.action === 'booking.cancel') Object.assign(patch,{status:'Cancelled',cancelledBy:actor.employeeId,cancelledAt:timestamp});
      }
      const intent = {schema:1,source:'trusted_callable_v1',actorUid:uid,recipientEmployeeId:employeeId,
        binding:recipient || null,entityType:isRequest ? 'request' : 'booking',entityId:entityRef.id,
        action:p.action,status:patch.status || current?.status || 'Confirmation Sent',
        state:blocked ? 'blocked_identity' : collision ? 'blocked_collision' : 'delivered',createdAt:timestamp};
      const document = !blocked && !collision
        ? buildTrustedNotification({admin,id:operationKey,actorUid:uid,intent,binding:recipient}) : null;
      if (!blocked && !collision && !document) intent.state = 'blocked_notification';
      if (document) {
        intent.notificationIntegrity = notificationIntegrity(document);
        intent.deliveredAt = timestamp;
      }
      const notificationState = blocked ? 'blocked_identity' : collision ? 'blocked_collision'
        : document ? 'queued' : 'blocked_notification';
      const result = {ok:true,entityId:entityRef.id,revision:nextRevision,notificationState};
      // All reads precede writes. A retry/transport failure cannot split the
      // decision from its authenticated UID-bound notification or receipt.
      // Existing Gen1 notifications/{id} trigger handles Push; no new Eventarc
      // trigger and no Firestore author alias is used as user identity.
      if (creating) tx.create(entityRef,patch); else if (!managed) tx.update(entityRef,patch);
      tx.create(outboxRef,intent);
      tx.create(receiptRef,{fingerprint,result,createdAt:timestamp});
      if (document) tx.create(notificationRef,document);
      return result;
    });
  };
}
async function deliverTrustedOutbox({db,admin,id,actorUid}) {
  if (!safeId(id) || !safeId(actorUid)) throw new Error('invalid_outbox_id');
  const outbox = db.collection('employeeAccessPrincipals').doc(actorUid).collection('r3NotificationOutbox').doc(id);
  const notification = db.collection('notifications').doc(`r3_${id}`);
  return db.runTransaction(async tx => {
    const snapshot = await tx.get(outbox);
    const intent = snapshot.data();
    if (!intent || intent.schema !== 1 || intent.source !== 'trusted_callable_v1' || intent.actorUid !== actorUid) throw new Error('invalid_outbox');
    if (intent.state !== 'pending') return {created:false,state:intent.state};
    const existing = await tx.get(notification);
    if (existing.exists) {
      // Do not adopt or overwrite a row pre-created under old broad Rules.
      tx.update(outbox,{state:'blocked_collision'});
      return {created:false,state:'blocked_collision'};
    }
    let binding;
    try { binding = await resolveNotificationRecipientAuthority({db,tx,recipientEmployeeId:intent.recipientEmployeeId,data:intent.binding}); }
    catch(e) {
      if (e.code !== 'notification-recipient-unverified') throw e;
      tx.update(outbox,{state:'blocked_identity'}); return {created:false,state:'blocked_identity'};
    }
    // No late alias rebinding, even if the new account has the same employee ID.
    if (!intent.binding || Object.keys(binding).some(k => binding[k] !== intent.binding[k])) {
      tx.update(outbox,{state:'blocked_identity'}); return {created:false,state:'blocked_identity'};
    }
    const document = buildTrustedNotification({admin,id,actorUid,intent,binding});
    if (!document) throw new Error('notification_not_built');
    tx.create(notification,document);
    tx.update(outbox,{state:'delivered',notificationIntegrity:notificationIntegrity(document),deliveredAt:FieldValue.serverTimestamp()});
    return {created:true,state:'delivered'};
  });
}
module.exports = {createTrustedWorkflow,deliverTrustedOutbox};
