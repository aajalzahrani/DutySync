"use strict";
const { createRosterOperationScope } = require('./rosterOperationScope.cjs');
const {FieldValue} = require('firebase-admin/firestore');
/**
 * Guarded, single-transaction Riyadh 13:00 Manpower request issuance.
 * Reuses the existing notifications onCreate push sender. Does NOT create a
 * second push pipeline, change Staff Request, or rely on client-written grants.
 * The live scheduled export is individually held pending Emulator/device gates.
 */
const cycle = require("./shared/domain/manpowerOperationalCycle");
const chairs = require("./shared/domain/manpowerChairpersonAssignments");
const safety = require("./shared/domain/manpowerRoutingSnapshot");
const rosterAuthority = require("./shared/domain/manpowerRosterAuthority");
const rollout = require("./shared/domain/manpowerFeatureRollout");
const importedWorkweek = require("./shared/domain/manpowerImportedWorkweek");
const {periodLabelForDate} = require("./shiftEventMutation");
const {buildNotificationDocument,notificationDocumentId} = require("./notificationReliability");
const QUERY_LIMIT = 120;
const COVERAGE_GROUPS = ["admin","cc","gc","ambulatory"];
const REQUEST_TITLES = Object.freeze({
  critical_care: "Critical Care manpower",
  general_care: "General Care manpower",
  ambulatory_er: "ER manpower",
  ambulatory_clinics: "Clinics manpower",
});
function error(code) { const e=new Error(code);e.code=code;throw e; }
function recordOf(snapshot) { return snapshot?.exists ? snapshot.data() || {} : null; }
function docsOf(snapshot) {
  if (snapshot.size > QUERY_LIMIT) error("scope_limit_exceeded");
  return snapshot.docs.map((doc) => ({id:doc.id,data:doc.data() || {}}));
}
async function boundedQuery(tx,query) { return docsOf(await tx.get(query.limit(QUERY_LIMIT+1))); }
/**
 * Exact identity must come from the verified employee record, not the
 * normalized employee number used by the operational roster and grants.
 * Keep the two IDs distinct: 0007 and 7 represent the same employee for
 * staffing decisions but are NOT interchangeable in UID-bound Push history.
 * There is no extra Firestore read: employees were fetched in this transaction.
 */
function verifiedRecipientExactId(recipient, employee) {
  if (!recipient || !employee || typeof employee.authUid !== "string"
      || employee.authUid.trim() !== recipient.authUid) return "";
  const source = employee.employeeIdExact || employee.employeeIdRaw || employee.employeeId;
  if (typeof source !== "string" && !(typeof source === "number" && Number.isSafeInteger(source))) return "";
  const exact = String(source).trim().normalize("NFKC").replace(/\s+/g, "").toUpperCase();
  // The current employee ID matches the operational ID; the historical exact
  // representation may legitimately include leading zeros or different formatting.
  if (!exact || exact.length > 160
      || !safety.sameEmployee(employee.employeeIdNormalized || employee.employeeId, recipient.employeeId)) return "";
  return exact;
}

/** All joins use exact SERVER collection paths, shared by issue and response. */
async function loadDispatchAuthority(tx,db,requestDate,now,resolutionNow = now) {
  // Working days are generated from Saudi weekdays, never a separately
  // owner-entered calendar. Exact roster code 9 + server import attestation
  // is still mandatory per assigned Chairperson below.
  const calendar = importedWorkweek.fromImportedRosterSchedule(requestDate);
  const plan = cycle.plan1300({now,calendar});
  if (!["ready","partial_clinics_calendar_unknown"].includes(plan.state) || plan.requestDate !== requestDate) {
    return {plan,calendar,config:null,recipients:{}};
  }
  const configSnap = await tx.get(db.collection(chairs.COLLECTION).doc(chairs.DOCUMENT));
  const config = recordOf(configSnap);
  if (!config || !Number.isSafeInteger(config.revision) || config.revision < 1) {
    return {plan,calendar,config,recipients:{}};
  }
  const schedule = await createRosterOperationScope({ db }).transactionCollections(tx);
  const rosters = await Promise.all(COVERAGE_GROUPS.map((group) =>
    tx.get(schedule("rosterDailyCoverage").doc(`${requestDate}_${group}`))));
  // Legacy mobile imports can directly write the coverage documents. Only
  // a matching, protected OneDrive backend attestation may certify roster data.
  const rosterAttestations = await Promise.all(COVERAGE_GROUPS.map((group) =>
    tx.get(schedule(rosterAuthority.COLLECTION).doc(`${requestDate}_${group}`))));
  const coverageDocs = rosters.flatMap((doc,index) => {
    const id = `${requestDate}_${COVERAGE_GROUPS[index]}`;
    const rosterData = recordOf(doc);
    const attestation = recordOf(rosterAttestations[index]);
    return rosterAuthority.verifiedRoster(rosterData,attestation,id) ? [rosterData] : [];
  });
  const eventsById = new Map();
  const [affected,overlapping,starts] = await Promise.all([
    boundedQuery(tx,db.collection("shiftEvents").where("affectedDates","array-contains",requestDate)),
    boundedQuery(tx,db.collection("shiftEvents").where("startDate","<=",requestDate).where("endDate",">=",requestDate)),
    boundedQuery(tx,db.collection("shiftEvents").where("startDate","==",requestDate)),
  ]);
  for (const doc of [...affected,...overlapping,...starts]) eventsById.set(doc.id,doc);
  const events = [...eventsById.values()];
  const bookings = await boundedQuery(tx,db.collection("bookings")
    .where("manpowerBookingManaged","==",true)
    .where("periodLabels","array-contains",periodLabelForDate(requestDate)));
  const assignments = chairs.normalizeConfiguration(config).assignments;
  const grants = {};
  const selectedSources = new Map();
  for (const department of chairs.DEPARTMENTS) {
    const chair = assignments[department];
    if (!chair) continue;
    const sources = safety.absenceSources({events,bookings,employeeId:chair.employeeId,dateKey:requestDate});
    if (sources.length > 24) error("too_many_absence_sources");
    for (const source of sources) {
      const grantId = safety.grantDocumentId(source);
      if (grantId) selectedSources.set(grantId,source);
    }
  }
  for (const [grantId] of selectedSources) {
    const snap = await tx.get(db.collection("manpowerActingDelegations").doc(grantId));
    if (snap.exists) grants[grantId] = snap.data() || {};
  }
  const docIds = new Set();
  for (const department of chairs.DEPARTMENTS) {
    const docId = safety.safeDocId(assignments[department]?.employeeDocumentId);
    if (docId) docIds.add(docId);
  }
  for (const grant of Object.values(grants)) {
    const docId = safety.safeDocId(grant.actingEmployeeDocumentId);
    if (docId) docIds.add(docId);
  }
  if (docIds.size > 40) error("too_many_recipient_employees");
  const employees = {};
  for (const docId of docIds) {
    const snap = await tx.get(db.collection("employees").doc(docId));
    if (snap.exists) employees[docId] = snap.data() || {};
  }
  const principals = {};
  const uids = new Set(Object.values(employees).map((row) => safety.safeDocId(row.authUid)).filter(Boolean));
  if (uids.size > 40) error("too_many_access_principals");
  for (const uid of uids) {
    const snap = await tx.get(db.collection("employeeAccessPrincipals").doc(uid));
    if (snap.exists) principals[uid] = snap.data() || {};
  }
  const recipients = {};
  for (const department of chairs.DEPARTMENTS) {
    const configuredChair = assignments[department];
    if (!configuredChair) { recipients[department] = {kind:"unassigned",employeeId:null}; continue; }
    const chairOnNine = safety.chairShiftNine(coverageDocs,configuredChair.employeeId,requestDate);
    const certifiedAbsence = safety.absenceSources({events,bookings,
      employeeId:configuredChair.employeeId,dateKey:requestDate}).length > 0;
    if (!chairOnNine && !certifiedAbsence) {
      // Without an exact code-9 normal duty or a server-verified absence
      // that names the actual Acting, there is no eligible recipient.
      recipients[department] = {kind:"chair_not_on_shift_9",employeeId:null};
      continue;
    }
    const resolved = safety.resolveDepartment({config,department,dateKey:requestDate,
      coverageDocs,events,bookings,grants,employees,principals,now:resolutionNow});
    if (!["chairperson","acting"].includes(resolved.kind)) {
      recipients[department] = resolved;
      continue;
    }
    // The already verified employee document, UID and principal are the only
    // source of the exact identifier used by notificationIdentityConsistency.
    const employee = employees[resolved.employeeDocumentId];
    const exactId = verifiedRecipientExactId(resolved, employee);
    recipients[department] = exactId ? {...resolved,employeeIdExact:exactId}
      : {kind:"recipient_exact_identity_unverified",employeeId:null};
  }
  return {plan,calendar,config,recipients};
}

function requestDocument({slot,recipient,now}) {
  return {
    schemaVersion:cycle.REQUEST_SCHEMA,serverAuthorized:true,verifiedRecipient:true,
    state:"issued",targetId:slot.target.id,requestDate:slot.requestDate,
    service:slot.target.service,dateKey:slot.target.dateKey,shift:slot.target.shift,
    deliverySlot:slot.deliverySlot,department:slot.department,
    recipientKind:recipient.kind,recipientEmployeeId:recipient.employeeId,
    recipientEmployeeDocumentId:recipient.employeeDocumentId,recipientAuthUid:recipient.authUid,
    configRevision:recipient.configRevision,
    issuedAtMillis:new Date(now).getTime(),
    deadlineAtMillis:new Date(`${slot.requestDate}T16:00:00+03:00`).getTime(),
    response:null,createdAt:FieldValue.serverTimestamp(),
  };
}
function notificationForRequest({slot,recipient,admin,recipientRevision = 0}) {
  const eventKey = `manpower_needed:${slot.target.id}:${recipient.authUid}`
    + (recipientRevision > 0 ? `:handoff:${recipientRevision}` : "");
  const id = notificationDocumentId(eventKey);
  const title = REQUEST_TITLES[slot.target.service];
  const isClinic = slot.target.service === "ambulatory_clinics";
  const body = isClinic
    ? `Enter PFT, PR and Bronchoscopy staffing needs for ${slot.target.dateKey}. Reply by 4:00 PM.`
    : `Enter the staffing need for the next ${slot.target.shift === "NIGHT" ? "night" : "day"} shift. Reply by 4:00 PM.`;
  // Even a direct caller cannot fabricate an Exact ID from a normalized roster ID.
  // The verified employee record is required for every new M13 Push binding.
  if (typeof recipient.employeeIdExact !== "string" || !recipient.employeeIdExact.trim()
      || recipient.employeeIdExact.length > 160) {
    return {id,document:null};
  }
  return {id,document:buildNotificationDocument({admin,notificationId:id,eventKey,
    recipientEmployeeId:recipient.employeeId,type:"manpower_needed",title,body,pushBody:body,
    entityType:"manpower_needed",entityId:slot.target.id,targetRoute:"Alerts",
    data:{manpowerRequestId:slot.target.id,requestId:slot.target.id,
      recipientAuthUid:recipient.authUid,recipientEmployeeDocumentId:recipient.employeeDocumentId,
      recipientEmployeeIdExact:recipient.employeeIdExact,recipientIdentitySchemaVersion:2,
      manpowerService:slot.target.service,manpowerDeadline:"16:00",shouldPush:true},
  })};
}

async function issueRequests({db,admin,now = new Date(),enabled = false}) {
  if (!enabled) return {state:"disabled",issued:0};
  const clock = require("./shared/domain/manpowerNeededPolicy").getRiyadhClock(now);
  if (clock.hour !== 13) return {state:"outside_window",issued:0};
  // One transaction: the same authoritative roster/absence/grant read snapshot
  // is used for every service and all notifications; either all issued or none.
  return db.runTransaction(async (tx) => {
    const snapshot = await loadDispatchAuthority(tx,db,clock.dateKey,now);
    if (!rollout.isCertifiedManpowerRelease(snapshot.calendar)) {
      return {state:"release_not_approved",issued:0,results:[]};
    }
    const results = [];
    if (!["ready","partial_clinics_calendar_unknown"].includes(snapshot.plan.state)) {
      return {state:snapshot.plan.state,issued:0,results};
    }
    // Read every deterministic request before the first transaction write.
    const pending = [];
    for (const slot of snapshot.plan.slots) {
      const recipient = snapshot.recipients[slot.department];
      if (!recipient || !["chairperson","acting"].includes(recipient.kind)) {
        results.push({targetId:slot.target.id,state:recipient?.kind || "unassigned"});
        continue;
      }
      const requestRef = db.collection(cycle.requestsCollection).doc(slot.target.id);
      const priorDirect=await tx.get(db.collection("manpowerNeededDirectEntries").doc(slot.target.id));
      if (priorDirect.exists) {
        // Direct submission can precede the scheduled notification. Never
        // create a redundant request when a protected direct record exists.
        results.push({targetId:slot.target.id,state:"direct_response_exists"});
        continue;
      }
      const current = await tx.get(requestRef);
      if (current.exists) {
        results.push({targetId:slot.target.id,state:"already_issued"});
        continue;
      }
      const message = notificationForRequest({slot,recipient,admin});
      const notificationRef = db.collection("notifications").doc(message.id);
      const priorNotification = await tx.get(notificationRef);
      // An existing notification without a request is a conflict, never send
      // a second notification with a newly fabricated recipient.
      if (priorNotification.exists || !message.document) {
        results.push({targetId:slot.target.id,state:"notification_conflict"});
        continue;
      }
      pending.push({requestRef,notificationRef,request:requestDocument({slot,recipient,admin,now}),
        notification:message.document,targetId:slot.target.id});
    }
    for (const row of pending) {
      tx.create(row.requestRef,row.request);
      tx.create(row.notificationRef,row.notification);
      results.push({targetId:row.targetId,state:"issued"});
    }
    return {state:"processed",issued:pending.length,results};
  });
}
module.exports = {QUERY_LIMIT,COVERAGE_GROUPS,REQUEST_TITLES,docsOf,verifiedRecipientExactId,
  loadDispatchAuthority,requestDocument,notificationForRequest,issueRequests};
