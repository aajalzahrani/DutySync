"use strict";
const { hasAsciiControl } = require('./shared/asciiControls');
/**
 * Server-authoritative organizational workday calendar for Manpower Needed.
 * Owner must explicitly approve each date; Fridays, Saturdays and holidays
 * are never inferred from device time or individual employee leave.
 * No action in this module schedules a notification or modifies Staff Request.
 */
const { principalHasCurrentAccess } = require("./employeeDirectoryRead");
const {FieldValue} = require('firebase-admin/firestore');
const cycle = require("./shared/domain/manpowerOperationalCycle");
const policy = require("./shared/domain/manpowerNeededPolicy");
const PRIMARY_OWNER_EMPLOYEE_ID = "7838";
const MAX_DAYS = 372;

function failure(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}
function safeUid(x) {
  const s = typeof x === "string" ? x.trim() : "";
  return s && s.length <= 240 && !s.includes("/") && !hasAsciiControl(s) ? s : "";
}
function validateDays(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) failure("invalid_calendar_days");
  const entries = Object.entries(input);
  if (!entries.length || entries.length > MAX_DAYS) failure("invalid_calendar_length");
  const days = {};
  for (const [dateKey, status] of entries) {
    try { policy.createTarget({service:"critical_care",dateKey,shift:"DAY"}); }
    catch { failure("invalid_calendar_date"); }
    if (status !== "workday" && status !== "non_workday") failure("invalid_calendar_status");
    days[dateKey] = status;
  }
  return Object.fromEntries(Object.entries(days).sort(([a],[b]) => a.localeCompare(b)));
}
function normalizedEmployeeId(value) { return String(value || "").trim().replace(/^0+/, ""); }

function createManpowerOfficialCalendarHandler({db,functions}) {
  const HttpsError = functions.https.HttpsError;
  return async function manpowerOfficialCalendarApi(payload = {}, context = {}) {
    try {
      const uid = safeUid(context?.auth?.uid);
      if (!uid || context?.auth?.token?.firebase?.tenant || payload?.viewAsPreview || payload?.showcase || payload?.simulated || payload?.actorEmployeeId) failure("access_denied");
      const principalSnap = await db.collection("employeeAccessPrincipals").doc(uid).get();
      const principal = principalSnap.exists ? principalSnap.data() || {} : null;
      if (!principalHasCurrentAccess(principal, uid)) failure("access_denied");
      const role = String(principal.role || "").toLowerCase().replace(/[\s-]+/g,"_");
      if (role !== "owner" || normalizedEmployeeId(principal.employeeId) !== PRIMARY_OWNER_EMPLOYEE_ID) failure("access_denied");
      const action = String(payload.action || "").toLowerCase();
      if (action !== "read" && action !== "approve" && action !== "set_delivery") failure("invalid_action");
      const ref = db.collection(cycle.calendarCollection).doc(cycle.calendarDocument);
      if (action === "read") {
        const snap = await ref.get();
        const data = snap.exists ? snap.data() || {} : null;
        const verified = cycle.approvedCalendar(data);
        return {ok:true,calendar:verified ? {schemaVersion:1,status:"approved",revision:verified.revision,
          days:verified.days,manpowerDeliveryEnabled:data.manpowerDeliveryEnabled===true} : null};
      }
      const expectedRevision = payload.expectedRevision;
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) failure("invalid_revision");
      const days = action === 'approve' ? validateDays(payload.days) : null;
      if (action === 'set_delivery' && typeof payload.enabled !== 'boolean') failure('invalid_delivery_switch');
      const auditRef = db.collection("manpowerOfficialCalendarAudits").doc();
      const result = await db.runTransaction(async (txn) => {
        // Authorization must participate in the commit's read set, including
        // SDK retries: a pre-transaction owner check can become stale.
        const currentPrincipalSnap = await txn.get(db.collection("employeeAccessPrincipals").doc(uid));
        const currentPrincipal = currentPrincipalSnap.exists ? currentPrincipalSnap.data() : null;
        if (!principalHasCurrentAccess(currentPrincipal, uid)
          || currentPrincipal.role !== principal.role
          || currentPrincipal.employeeDocumentId !== principal.employeeDocumentId
          || normalizedEmployeeId(currentPrincipal.employeeId) !== PRIMARY_OWNER_EMPLOYEE_ID) failure("access_denied");
        const snap = await txn.get(ref);
        const current = snap.exists ? snap.data() || {} : null;
        if (snap.exists && !cycle.approvedCalendar(current)) failure("invalid_existing_calendar");
        const revision = current?.revision || 0;
        if (revision !== expectedRevision) failure("stale_revision");
        if (action === 'set_delivery' && !cycle.approvedCalendar(current)) failure('calendar_not_approved');
        if (action === 'set_delivery' && payload.enabled === true && !payload.confirmDelivery) failure('delivery_not_confirmed');
        const deliveryEnabled = action === 'set_delivery' ? payload.enabled === true : current?.manpowerDeliveryEnabled === true;
        if (action === 'set_delivery' && current?.manpowerDeliveryEnabled === deliveryEnabled) {
          return {changed:false,revision,manpowerDeliveryEnabled:deliveryEnabled};
        }
        if (action === 'approve' && JSON.stringify(current?.days || {}) === JSON.stringify(days) && current?.status === "approved") {
          return {changed:false,revision,manpowerDeliveryEnabled:deliveryEnabled};
        }
        const next = {
          schemaVersion:1,status:"approved",revision:revision+1,
          days:action==='approve' ? days : current.days,
          manpowerDeliveryEnabled:deliveryEnabled,
          approvedByAuthUid:uid,approvedByEmployeeId:PRIMARY_OWNER_EMPLOYEE_ID,
          approvedAt:FieldValue.serverTimestamp(),
        };
        txn.set(ref,next);
        txn.create(auditRef,{
          eventType:action==='approve' ? 'manpower_calendar_approved' : 'manpower_delivery_changed',actorAuthUid:uid,
          actorEmployeeId:PRIMARY_OWNER_EMPLOYEE_ID,previousRevision:revision,
          nextRevision:revision+1,datesCount:Object.keys(next.days).length,
          manpowerDeliveryEnabled:deliveryEnabled,
          createdAt:FieldValue.serverTimestamp(),
        });
        return {changed:true,revision:revision+1,manpowerDeliveryEnabled:deliveryEnabled};
      });
      return {ok:true,...result};
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      const code = String(error?.code || "calendar_unavailable");
      const forbidden = code === "access_denied";
      const argumentError = code.startsWith("invalid_");
      throw new HttpsError(forbidden ? "permission-denied" : argumentError ? "invalid-argument" : "failed-precondition",
        "The organizational calendar could not be saved. Please review your dates and try again.",
        {reason:code});
    }
  };
}
module.exports = {createManpowerOfficialCalendarHandler,validateDays,MAX_DAYS};
