"use strict";
/**
 * Bounded, single-request Manpower Needed projection for the Operations
 * Dashboard. NEVER uses Ideal Coverage or the client-normalized zeros.
 * Feature remains HOLD: not fetched by the Dashboard until coordinated release.
 */
const {principalHasCurrentAccess} = require("./employeeDirectoryRead");
const {canonicalEmployeeId,evaluateEmployeeAccess,todayIsoRiyadh} = require("./employeeIdentity");
const {resolveActingSupervisorEffectiveAccess} = require("./actingSupervisorAccess");
const roleAliases = require("./shared/roleAliases.json");
const policy = require("./shared/domain/manpowerNeededPolicy");
const cycle = require("./shared/domain/manpowerOperationalCycle");
const importedWorkweek = require("./shared/domain/manpowerImportedWorkweek");
const statsAuthority = require('./loadStatsMutation');
const direct = require('./manpowerDirectEntry');
const AREA_SERVICE = Object.freeze({cc:"critical_care",gc:"general_care",er:"ambulatory_er"});
const MAX_READ_DOCUMENTS = 15; // bounded: DAY 10 exact reads, NIGHT 14 (incl. verified identity).

function cleanDateShift(payload) {
  const dateKey = payload?.dateKey;
  const shift = payload?.shift;
  try {
    policy.createTarget({service:"critical_care",dateKey,shift});
    if (!Object.prototype.hasOwnProperty.call({DAY:true,NIGHT:true},shift)) return null;
  } catch { return null; }
  return {dateKey,shift};
}

/** Pure read plan. A DAY target has no 13:00-issued request of its own. */
function readPlan({dateKey,shift,calendar}) {
  const workday = cycle.workdayForDate(calendar,dateKey);
  const requestDate = shift === "NIGHT" && workday === true ? dateKey : null;
  return Object.freeze({
    dateKey,shift,workday,requestDate,
    needsRequests:requestDate !== null,
    loadStatsIds:Object.freeze(Object.entries(AREA_SERVICE).map(([area]) => `${dateKey}_${shift}_${area.toUpperCase()}`)),
    requestIds:Object.freeze(requestDate ? Object.values(AREA_SERVICE).map((service) =>
      policy.createTarget({service,dateKey,shift}).id) : []),
  });
}

/**
 * Accepted Clinics staffing need, keyed to the target CLINIC date. The 13:00
 * request was issued on its PREVIOUS certified workday, not target day.
 * Read exactly one protected request document; never derive staffing demand
 * from a notification or a client-owned Load Stats row.
 */
function projectedClinicResponse({target,request,calendar,now}) {
  const unavailable = Object.freeze({dateKey:target.dateKey,state:"unresolved",source:"none"});
  if (!request || request.service !== "ambulatory_clinics"
    || request.dateKey !== target.dateKey || request.shift !== "CLINIC"
    || request.targetId !== target.id || request.schemaVersion !== cycle.REQUEST_SCHEMA
    || request.serverAuthorized !== true || request.verifiedRecipient !== true
    || request.state !== "issued" || !["chairperson","acting"].includes(request.recipientKind)
    || typeof request.requestDate !== "string" || request.requestDate >= target.dateKey
    || cycle.workdayForDate(calendar,request.requestDate) !== true
    || cycle.nextCertifiedClinicDate(calendar,request.requestDate) !== target.dateKey
    || request.deliverySlot?.dateKey !== request.requestDate
    || request.deliverySlot?.shift !== "DAY") return unavailable;
  const begin = Date.parse(`${request.requestDate}T13:00:00+03:00`);
  const end = Date.parse(`${request.requestDate}T16:00:00+03:00`);
  if (!Number.isFinite(begin) || !Number.isFinite(end)
    || !Number.isFinite(request.issuedAtMillis)
    || request.issuedAtMillis < begin || request.issuedAtMillis >= begin + 3600000
    || request.deadlineAtMillis !== end) return unavailable;
  const accepted = cycle.extractAcceptedResponse({target,requestDate:request.requestDate,request,now});
  const parts = accepted?.breakdown;
  if (!parts || ![parts.PFT,parts.PR,parts.BRONCH].every(
    value => Number.isSafeInteger(value) && value >= 0)) return unavailable;
  if (parts.PFT + parts.PR + parts.BRONCH !== accepted.total) return unavailable;
  return Object.freeze({
    dateKey:target.dateKey,state:"ready",source:"department_chairperson",
    value:accepted.total,
    breakdown:Object.freeze({PFT:parts.PFT,PR:parts.PR,BRONCH:parts.BRONCH}),
  });
}

function projectedDayWithoutReply(target, raw, calendar, dateKey) {
  if (cycle.workdayForDate(calendar,dateKey) === null) return Object.freeze({state:"unresolved",source:"none",reason:"calendar_unknown"});
  const result = policy.validateLoadStats(target,raw);
  return result.valid ? Object.freeze({state:"ready",source:"load_stats",value:result.staff})
    : Object.freeze({state:"incomplete",source:"load_stats",reason:result.reason});
}

/** Read authority is identical to the live Dashboard role boundary.
 * Never grant mutation, request response, roster export or Acting role rights.
 * The verified principal's exact employeeDocumentId avoids a new collection
 * query and preserves the reviewed 75-query Firestore surface.
 */
function dashboardViewerRole(rawRole) {
  const key=String(rawRole||"").trim().toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_|_$/g,"");
  return Object.keys(roleAliases).find(role=>roleAliases[role].includes(key))||"";
}
async function verifiedDashboardViewer({db,principal,uid,now}) {
  const viewerRole=dashboardViewerRole(principal?.role);
  if(!["owner","operation","supervisor","line_manager","employee"].includes(viewerRole)) return false;
  const employeeDocumentId=typeof principal?.employeeDocumentId==="string" ? principal.employeeDocumentId.trim() : "";
  if(!employeeDocumentId || employeeDocumentId.includes("/") || employeeDocumentId.length>200) return false;
  const employeeSnap=await db.collection("employees").doc(employeeDocumentId).get();
  if(!employeeSnap.exists) return false;
  const employee=employeeSnap.data()||{};
  if(employee.authUid!==uid || dashboardViewerRole(employee.role)!==viewerRole) return false;
  try {
    const id=canonicalEmployeeId(employee.employeeIdNormalized||employee.employeeId);
    if(!id || canonicalEmployeeId(employee.employeeId)!==id || canonicalEmployeeId(principal.employeeId)!==id) return false;
    if(!evaluateEmployeeAccess(employee,todayIsoRiyadh(now)).allowed) return false;
    if(viewerRole!=="employee") return true;
    // Only a current, server-resolved Acting assignment enables this
    // additional read. Mutation and export scopes are unchanged.
    return !!(await resolveActingSupervisorEffectiveAccess({db,employeeId:id,
      employeeName:employee.fullName||employee.employeeName||"",now}));
  } catch { return false; }
}

async function runRead({db,payload,context,now = new Date()}) {
  const slot = cleanDateShift(payload);
  if (!slot || payload?.viewAsPreview || payload?.showcase || payload?.simulated || payload?.actorEmployeeId) {
    const err = new Error("invalid_request");err.code="invalid_request";throw err;
  }
  const uid = String(context?.auth?.uid || "").trim();
  if (!uid || uid.includes("/")) { const err=new Error("unauthenticated");err.code="unauthenticated";throw err; }
  // Principals below belong to the default Auth namespace, never a tenant UID.
  if (context?.auth?.token?.firebase?.tenant) {
    const err = new Error("permission_denied");err.code="permission_denied";throw err;
  }
  const principalSnap = await db.collection("employeeAccessPrincipals").doc(uid).get();
  const principal = principalSnap.exists ? principalSnap.data() || {} : null;
  if (!principalHasCurrentAccess(principal,uid,now.getTime())
    || !(await verifiedDashboardViewer({db,principal,uid,now}))) {
    const err = new Error("permission_denied");err.code="permission_denied";throw err;
  }
  const calendar = importedWorkweek.fromImportedRosterSchedule(slot.dateKey);
  const plan = readPlan({...slot,now,calendar});
  // No direct query over entire collections; immutable exact doc identities.
  const loadStatsDocs = await Promise.all(plan.loadStatsIds.map((id) => db.collection("loadStatsShifts").doc(id).get()));
  const attestations = await Promise.all(plan.loadStatsIds.map(id => db.collection(statsAuthority.ATTESTATIONS).doc(id).get()));
  const requestDocs = plan.needsRequests
    ? await Promise.all(plan.requestIds.map((id) => db.collection(cycle.requestsCollection).doc(id).get()))
    : [];
  // DAY staffing need is always derived from verified Load Stats. No DAY
  // Chair documents are fetched or consulted; NIGHT Chair entries remain official.
  const directDocs = slot.shift === "NIGHT"
    ? await Promise.all(Object.values(AREA_SERVICE).map(service =>
      db.collection(direct.COLLECTION).doc(policy.createTarget({service,
        dateKey:slot.dateKey,shift:slot.shift}).id).get())) : [];
  const areas = {};
  for (const [i, [area,service]] of Object.entries(AREA_SERVICE).entries()) {
    const target = policy.createTarget({service,dateKey:slot.dateKey,shift:slot.shift});
    const rawStats = loadStatsDocs[i].exists ? loadStatsDocs[i].data() || {} : null;
    const loadStats = statsAuthority.verifiedStats(rawStats,attestations[i]?.exists?attestations[i].data():null,plan.loadStatsIds[i]) ? rawStats : null;
    const request = requestDocs[i]?.exists ? requestDocs[i].data() || {} : null;
    const projected = plan.requestDate
      ? cycle.projectNeed({target,requestDate:plan.requestDate,calendar,request,loadStats,now})
      : projectedDayWithoutReply(target,loadStats,calendar,slot.dateKey);
    const officialChairNeed=slot.shift === "NIGHT"
      ? direct.directProjectedNeed({entry:directDocs[i]?.exists
        ? directDocs[i].data() || {} : null,target,calendar,now}) : null;
    const hours = policy.validateLoadStats(target,loadStats);
    // An attested workload can be shown provisionally without inventing an
    // official calendar or accepting an uncertified Chairperson response.
    areas[area] = {...(officialChairNeed || projected),...(hours.valid?{hoursValue:hours.staff}:{})};
  }
  // DAY reads may serve a single Clinics target on that calendar date.
  // NIGHT reads keep their original read budget and unchanged response shape.
  let clinicNeed;
  if (slot.shift === "DAY") {
    const target = policy.createTarget({service:"ambulatory_clinics",dateKey:slot.dateKey,shift:"CLINIC"});
    const clinicSnapshot = await db.collection(cycle.requestsCollection).doc(target.id).get();
    const clinicRequest = clinicSnapshot.exists ? clinicSnapshot.data() || {} : null;
    const directSnap=await db.collection(direct.COLLECTION).doc(target.id).get();
    const officialClinic=direct.directProjectedNeed({entry:directSnap.exists
      ? directSnap.data() || {} : null,target,calendar,now});
    clinicNeed=officialClinic ? {dateKey:target.dateKey,...officialClinic}
      : projectedClinicResponse({target,request:clinicRequest,calendar,now});
  }
  return Object.freeze({dateKey:slot.dateKey,shift:slot.shift,
    calendarStatus:plan.workday === null ? "unknown" : plan.workday ? "workday" : "non_workday",
    areas,...(clinicNeed ? {clinicNeed} : {})});
}

function createManpowerOperationalReadModelHandler({db,functions}) {
  const HttpsError = functions.https.HttpsError;
  return async function manpowerOperationalReadModel(payload,context) {
    try { return await runRead({db,payload,context}); }
    catch(error) {
      if (error instanceof HttpsError) throw error;
      const code = String(error?.code || "read_unavailable");
      throw new HttpsError(code === "unauthenticated" ? "unauthenticated"
        : code === "permission_denied" ? "permission-denied"
        : code === "invalid_request" ? "invalid-argument" : "failed-precondition",
      "The requested Manpower Needed data is unavailable.",{reason:code});
    }
  };
}
module.exports = {AREA_SERVICE,MAX_READ_DOCUMENTS,cleanDateShift,readPlan,projectedDayWithoutReply,projectedClinicResponse,runRead,createManpowerOperationalReadModelHandler};
