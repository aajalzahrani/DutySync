"use strict";
/**
 * Chair/Acting Chair direct Manpower Needed from Load Stats, independent of Push.
 * Zero direct Firestore client rights: only an existing authenticated callable
 * writes a narrowly bounded target within the official Riyadh decision window.
 */
const {FieldValue} = require("firebase-admin/firestore");
const policy = require("./shared/domain/manpowerNeededPolicy");
const cycle = require("./shared/domain/manpowerOperationalCycle");
const rollout = require("./shared/domain/manpowerFeatureRollout");
const dispatcher = require("./manpowerOperationalDispatcher");
const safety = require("./shared/domain/manpowerRoutingSnapshot");
const {principalHasCurrentAccess} = require("./employeeDirectoryRead");
const COLLECTION = "manpowerNeededDirectEntries";
const AUDIT = "manpowerNeededAuditLogs";
const SCHEMA = 1;
const SERVICES = Object.freeze(["critical_care","general_care","ambulatory_er","ambulatory_clinics"]);
const DEPARTMENT = Object.freeze({critical_care:"critical_care",general_care:"general_care",
  ambulatory_er:"ambulatory",ambulatory_clinics:"ambulatory"});
function stop(code) {const error=new Error(code);error.code=code;throw error;}
function checkedUid(context) {
  const uid=safety.safeDocId(context?.auth?.uid);
  if (!uid) stop("unauthenticated");
  if (context?.auth?.token?.firebase?.tenant) stop("foreign_tenant");
  return uid;
}
function validatePayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)
    || !["direct_status","direct_submit"].includes(payload.action)) stop("invalid_action");
  const fields = payload.action === "direct_status" ? ["action"] : ["action","targetId","value"];
  if (Object.keys(payload).some(key=>!fields.includes(key))) stop("untrusted_actor_input");
  if (payload.action === "direct_submit"
    && (typeof payload.targetId !== "string"
      || !/^\d{4}-\d{2}-\d{2}_(NIGHT|CLINIC)_(critical_care|general_care|ambulatory_er|ambulatory_clinics)$/.test(payload.targetId))) {
    stop("invalid_target");
  }
  return payload.action;
}
function recipientFor(proof,department,uid) {
  const recipient=proof.recipients?.[department];
  return recipient && ["chairperson","acting"].includes(recipient.kind)
    && recipient.authUid === uid
    && safety.safeDocId(recipient.employeeDocumentId)
    && safety.safeDocId(recipient.employeeIdExact)
    && Number.isSafeInteger(recipient.configRevision) && recipient.configRevision >= 1
    && safety.sameEmployee(recipient.employeeId,recipient.employeeIdExact)
    ? recipient : null;
}
function allowedTargets({proof,uid,requestDate}) {
  if (!proof || !["ready","partial_clinics_calendar_unknown"].includes(proof.plan?.state)
    || proof.plan.requestDate !== requestDate || !rollout.isCertifiedManpowerRelease(proof.calendar)) return [];
  const permitted=[];
  for (const service of SERVICES.filter(item=>item!=="ambulatory_clinics")) {
    const department=DEPARTMENT[service];
    if (!proof.plan.slots.some(slot=>slot.target.service===service && slot.department===department)) continue;
    const recipient=recipientFor(proof,department,uid);
    if (!recipient) continue;
    // DAY is computed from attested Load Stats only. Chair entry applies
    // to NIGHT and separately to the next certified CLINIC target.
    permitted.push({target:policy.createTarget({service,dateKey:requestDate,shift:"NIGHT"}),
      recipient,department,requestDate});
  }
  const clinic=proof.plan.slots.find(slot=>slot.target?.service==="ambulatory_clinics"
    && slot.department==="ambulatory" && slot.requestDate===requestDate);
  const clinicRecipient=recipientFor(proof,"ambulatory",uid);
  if (clinic && clinicRecipient) permitted.push({target:clinic.target,
    recipient:clinicRecipient,department:"ambulatory",requestDate});
  return permitted;
}
function sameValue(target,a,b) {
  const old=cycle.strictResponse(target,a);
  const next=cycle.strictResponse(target,b);
  return !!old && !!next && JSON.stringify(old)===JSON.stringify(next);
}
function normalizedValue(target,raw) {
  const parsed=cycle.strictResponse(target,raw);
  if (!parsed) return null;
  return target.service === "ambulatory_clinics"
    ? {PFT:parsed.PFT,PR:parsed.PR,BRONCH:parsed.BRONCH} : parsed.total;
}
function visibleEntry(entry,target,requestDate,now) {
  if (!entry || entry.schemaVersion!==SCHEMA || entry.serverAuthorized!==true
    || entry.state!=="accepted" || entry.targetId!==target.id
    || entry.requestDate!==requestDate || entry.service!==target.service
    || entry.dateKey!==target.dateKey || entry.shift!==target.shift
    || entry.department!==DEPARTMENT[target.service]
    || entry.revision!==1 || !safety.safeDocId(entry.recipientAuthUid)
    || !safety.safeDocId(entry.recipientEmployeeDocumentId)
    || !["acting","chairperson"].includes(entry.recipientKind)
    || !Number.isSafeInteger(entry.configRevision) || entry.configRevision<1) return null;
  const begin=Date.parse(`${requestDate}T13:00:00+03:00`);
  const end=Date.parse(`${requestDate}T16:00:00+03:00`);
  const nowMillis=new Date(now).getTime();
  if (!Number.isFinite(entry.acceptedAtMillis) || entry.acceptedAtMillis<begin
    || entry.acceptedAtMillis>=end || entry.acceptedAtMillis>nowMillis) return null;
  const value=normalizedValue(target,entry.value);
  return value===null ? null : {value,revision:1,acceptedAtMillis:entry.acceptedAtMillis};
}
function directProjectedNeed({entry,target,calendar,now}) {
  // Protect even historical/legacy DAY direct records from overriding Load Stats.
  if (target?.shift === "DAY") return null;
  const requestDate=entry?.requestDate;
  if (typeof requestDate!=="string" || cycle.workdayForDate(calendar,requestDate)!==true) return null;
  if (target.service==="ambulatory_clinics") {
    if (requestDate>=target.dateKey || cycle.nextCertifiedClinicDate(calendar,requestDate)!==target.dateKey) return null;
  } else if (requestDate!==target.dateKey) return null;
  const verified=visibleEntry(entry,target,requestDate,now);
  if (!verified) return null;
  const value=cycle.strictResponse(target,verified.value);
  return {state:"ready",source:"department_chairperson",value:value.total,
    ...(target.service==="ambulatory_clinics"
      ? {breakdown:{PFT:value.PFT,PR:value.PR,BRONCH:value.BRONCH}} : {})};
}
function trustedIssuedTarget(pending,row) {
  // Validate the historical issued notification on its own immutable server
  // fields. A current Chair must not lose the direct entry merely because an
  // older verified notification belongs to a superseded Acting/Chair actor.
  if (!pending || pending.schemaVersion!==cycle.REQUEST_SCHEMA || pending.serverAuthorized!==true
    || pending.verifiedRecipient!==true || pending.state!=="issued"
    || pending.targetId!==row.target.id || pending.service!==row.target.service
    || pending.dateKey!==row.target.dateKey || pending.shift!==row.target.shift
    || pending.requestDate!==row.requestDate || pending.department!==row.department
    || pending.deliverySlot?.dateKey!==row.requestDate || pending.deliverySlot?.shift!=="DAY"
    || !safety.safeDocId(pending.recipientAuthUid)
    || !safety.safeDocId(pending.recipientEmployeeDocumentId)
    || !safety.safeDocId(pending.recipientEmployeeId)
    || !["chairperson","acting"].includes(pending.recipientKind)
    || !Number.isSafeInteger(pending.configRevision) || pending.configRevision<1) return false;
  const start=Date.parse(`${row.requestDate}T13:00:00+03:00`);
  const end=Date.parse(`${row.requestDate}T16:00:00+03:00`);
  return Number.isFinite(pending.issuedAtMillis) && pending.issuedAtMillis>=start
    && pending.issuedAtMillis<start+3600000 && pending.deadlineAtMillis===end;
}
function validIssuedRequest(pending,row,uid) {
  return trustedIssuedTarget(pending,row)
    && pending.recipientAuthUid===uid && pending.recipientKind===row.recipient.kind
    && pending.recipientEmployeeDocumentId===row.recipient.employeeDocumentId
    && safety.sameEmployee(pending.recipientEmployeeId,row.recipient.employeeId)
    && pending.configRevision===row.recipient.configRevision;
}
function savedReply(pending,row,uid,now) {
  if (!validIssuedRequest(pending,row,uid)) return null;
  const verified=cycle.extractAcceptedResponse({target:row.target,requestDate:row.requestDate,
    request:pending,now});
  return verified ? normalizedValue(row.target,pending.response.value) : null;
}
function rejectionCategory(code) {
  if (code==="unauthenticated") return "unauthenticated";
  if (["foreign_tenant","untrusted_actor_input","not_authorized","inactive_recipient"].includes(code)) return "permission-denied";
  if (["invalid_action","invalid_target","invalid_response"].includes(code)) return "invalid-argument";
  return "failed-precondition";
}
async function runDirect({db,context,payload,now=new Date(),enabled=false}) {
  if (!enabled) stop("feature_not_enabled");
  const action=validatePayload(payload);
  const uid=checkedUid(context);
  const clock=policy.getRiyadhClock(now);
  if (clock.hour<13 || clock.hour>=16) {
    if (action==="direct_status") return {ok:true,eligible:false,targets:[]};
    stop("response_window_closed");
  }
  const nowMillis=new Date(now).getTime();
  const requestDate=clock.dateKey;
  const planClock=new Date(`${requestDate}T13:30:00+03:00`);
  return db.runTransaction(async tx=>{
    // Cheap server-side principal gate before expensive roster / booking queries.
    const principalSnapshot=await tx.get(db.collection("employeeAccessPrincipals").doc(uid));
    if (!principalSnapshot.exists || !principalHasCurrentAccess(principalSnapshot.data(),uid,nowMillis)) {
      stop("inactive_recipient");
    }
    const proof=await dispatcher.loadDispatchAuthority(tx,db,requestDate,planClock,now);
    const targets=allowedTargets({proof,uid,requestDate});
    if (action==="direct_status") {
      const available=[];
      for (const row of targets) {
        const targetSnap=await tx.get(db.collection(COLLECTION).doc(row.target.id));
        const current=targetSnap.exists ? targetSnap.data() || {} : null;
        if (current && !visibleEntry(current,row.target,requestDate,now)) continue;
        const requestSnap=await tx.get(db.collection(cycle.requestsCollection).doc(row.target.id));
        const pending=requestSnap.exists ? requestSnap.data() || {} : null;
        if (pending && !trustedIssuedTarget(pending,row)) continue;
        const recorded = pending ? cycle.extractAcceptedResponse({target:row.target,
          requestDate,request:pending,now}) : null;
        const response=recorded ? normalizedValue(row.target,pending.response.value) : null;
        const accepted=current ? visibleEntry(current,row.target,requestDate,now)?.value : response;
        if (pending?.response && response===null) continue;
        available.push({targetId:row.target.id,service:row.target.service,
          dateKey:row.target.dateKey,shift:row.target.shift,
          state:accepted!==null && accepted!==undefined ? "accepted":"open",
          ...(accepted!==null && accepted!==undefined ? {value:accepted} : {})});
      }
      return {ok:true,eligible:available.length>0,targets:available};
    }
    const row=targets.find(item=>item.target.id===payload.targetId);
    if (!row) stop("not_authorized");
    const value=normalizedValue(row.target,payload.value);
    if (value===null) stop("invalid_response");
    const directRef=db.collection(COLLECTION).doc(row.target.id);
    const currentSnap=await tx.get(directRef);
    const current=currentSnap.exists ? currentSnap.data() || {} : null;
    const existing=visibleEntry(current,row.target,requestDate,now);
    if (current && !existing) stop("invalid_existing_entry");
    const requestRef=db.collection(cycle.requestsCollection).doc(row.target.id);
    const requestSnap=await tx.get(requestRef);
    const pending=requestSnap.exists ? requestSnap.data() || {} : null;
    if (pending && !trustedIssuedTarget(pending,row)) stop("invalid_existing_request");
    const reply=pending ? savedReply(pending,row,uid,now) : null;
    if (existing || pending?.response) {
      const accepted=existing?.value ?? reply;
      if (accepted!==null && accepted!==undefined
          && (existing ? current.recipientAuthUid===uid : pending.recipientAuthUid===uid)
          && sameValue(row.target,accepted,value)) {
        return {ok:true,changed:false,state:"already_accepted",targetId:row.target.id};
      }
      stop("response_already_recorded");
    }
    const auditRef=db.collection(AUDIT).doc(`direct_${row.target.id}_1`);
    const auditSnap=await tx.get(auditRef);
    if (auditSnap.exists) stop("audit_conflict");
    // A valid prior notification for the previous Chair is deliberately left
    // untouched. Its future reply is rejected by submitResponse's direct check.
    // Only update/audit the notification when it belongs to the current actor.
    const updateOwnRequest=!!pending && validIssuedRequest(pending,row,uid);
    const existingRequestAuditRef=updateOwnRequest ? db.collection(AUDIT).doc(`response_${row.target.id}`) : null;
    if (existingRequestAuditRef && (await tx.get(existingRequestAuditRef)).exists) stop("audit_conflict");
    tx.create(directRef,{schemaVersion:SCHEMA,serverAuthorized:true,state:"accepted",
      targetId:row.target.id,service:row.target.service,dateKey:row.target.dateKey,
      shift:row.target.shift,department:row.department,requestDate,
      recipientAuthUid:uid,recipientKind:row.recipient.kind,
      recipientEmployeeDocumentId:row.recipient.employeeDocumentId,
      configRevision:row.recipient.configRevision,value,revision:1,
      acceptedAtMillis:nowMillis,updatedAt:FieldValue.serverTimestamp()});
    tx.create(auditRef,{eventType:"manpower_direct_accepted",targetId:row.target.id,
      department:row.department,revision:1,recipientAuthUid:uid,
      acceptedAtMillis:nowMillis,createdAt:FieldValue.serverTimestamp()});
    if (updateOwnRequest) {
      tx.update(requestRef,{response:{state:"accepted",targetId:row.target.id,
        recipientAuthUid:uid,recipientEmployeeId:row.recipient.employeeId,
        value,acceptedAtMillis:nowMillis},updatedAt:FieldValue.serverTimestamp()});
      tx.create(existingRequestAuditRef,{eventType:"manpower_response_accepted",
        requestId:row.target.id,targetId:row.target.id,recipientAuthUid:uid,
        recipientEmployeeId:row.recipient.employeeId,acceptedAtMillis:nowMillis,
        createdAt:FieldValue.serverTimestamp()});
    }
    tx.set(db.collection("dashboardCoverageRevisions").doc(row.target.dateKey),{
      schemaVersion:1,date:row.target.dateKey,revision:FieldValue.increment(1),
      updatedAt:FieldValue.serverTimestamp()},{merge:true});
    return {ok:true,changed:true,state:"accepted",targetId:row.target.id};
  });
}
module.exports={COLLECTION,SCHEMA,SERVICES,DEPARTMENT,validatePayload,allowedTargets,
  visibleEntry,directProjectedNeed,trustedIssuedTarget,validIssuedRequest,runDirect,rejectionCategory};
