"use strict";
const crypto=require('node:crypto');
const {FieldValue,Timestamp}=require('firebase-admin/firestore');
const day=d=>new Date(d.getTime()+10800000).toISOString().slice(0,10);
const add=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const valid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);
// All permitted dashboard slots are within +/-7 Riyadh dates. A +/-8 signal
// window bounds fanout to 17 docs, including midnight/handover. Future opens
// always fetch fresh server sources even if no historic signal doc exists.
function affectedDates(raw,window){if(!raw||typeof raw!=='object')return[];const explicit=new Set([raw.date,...Object.keys(raw.shifts||{}),...(Array.isArray(raw.affectedDates)?raw.affectedDates:[])].filter(valid));const spans=[raw,...(Array.isArray(raw.segments)?raw.segments:[]),...(Array.isArray(raw.vacationDetails)?raw.vacationDetails:[])];return window.filter(d=>explicit.has(d)||spans.some(s=>{const start=String(s.from||s.startDate||raw.startDate||raw.from||'').slice(0,10),end=String(s.to||s.endDate||raw.endDate||raw.to||start).slice(0,10);return valid(start)&&valid(end)&&d>=start&&d<=end;}));}
function createDashboardCoverageInvalidator({db,admin,now=()=>new Date()}){return async function invalidate(change,context,extra={}){
 const today=day(now()),window=Array.from({length:17},(_,i)=>add(today,i-8)),before=change.before.exists?change.before.data():null,after=change.after.exists?change.after.data():null,dates=[...new Set([...affectedDates(before,window),...affectedDates(after,window)])].sort();if(!dates.length)return null;
 const key=String(context?.eventId||'');if(!key)throw Error('Missing authoritative trigger event ID');const sourcePath=change.after.ref?.path||change.before.ref?.path||'';const digest=crypto.createHash('sha256').update(sourcePath+'\0'+key).digest('hex');
 await db.runTransaction(async tx=>{const receipt=db.collection('dashboardCoverageSignalReceipts').doc(digest),prior=await tx.get(receipt);if(prior.exists)return;
  // Blind atomic increments avoid optimistic read conflicts on a hot date.
  // The dedupe receipt and all increments still commit in one transaction.
  for(const date of dates)tx.set(db.collection('dashboardCoverageRevisions').doc(date),{schemaVersion:1,date,revision:FieldValue.increment(1),updatedAt:FieldValue.serverTimestamp()},{merge:true});
  for(const uid of extra.revokeUids||[])tx.set(db.collection('dashboardCoverageActorGrants').doc(uid),{schemaVersion:1,revoked:true},{merge:false});
  tx.create(receipt,{schemaVersion:1,processedAt:FieldValue.serverTimestamp(),expiresAt:Timestamp.fromMillis(now().getTime()+90*86400000)});
 });return null;
};}
function createDashboardCoverageTriggers({functionsV1,db,admin}){const handler=createDashboardCoverageInvalidator({db,admin}),base=functionsV1.region('us-central1').runWith({timeoutSeconds:60,memory:'256MB',failurePolicy:true});return{
 dashboardCoverageOnEventWrite:base.firestore.document('shiftEvents/{eventId}').onWrite(handler),
 dashboardCoverageOnBookingWrite:base.firestore.document('bookings/{bookingId}').onWrite(handler),
 dashboardCoverageOnRosterWrite:base.firestore.document('rosterDailyCoverage/{coverageId}').onWrite(handler),
 dashboardCoverageOnRosterAssignmentWrite:base.firestore.document('employeeRosters/{rosterId}').onWrite(handler),
 dashboardCoverageOnEmployeeWrite:base.firestore.document('employees/{employeeId}').onWrite(createDashboardAuthorityInvalidator({db,admin,kind:'employee'})),
 dashboardCoverageOnPrincipalWrite:base.firestore.document('employeeAccessPrincipals/{uid}').onWrite(createDashboardAuthorityInvalidator({db,admin,kind:'principal'})),
 dashboardCoverageOnScopeWrite:base.firestore.document('employeeAccessScopes/{employeeId}').onWrite(createDashboardAuthorityInvalidator({db,admin,kind:'scope'})),
};}
function createDashboardAuthorityInvalidator({db,admin,kind,now=()=>new Date()}){
 const fields=kind==='scope'?['managedScopeReady','managedEmployeeIds','managerIds','isActive']:['uid','authUid','employeeId','employeeIdNormalized','employeeDocumentId','fullName','employeeName','role','isActive','accessApproved','manuallyDisabled','sourceAccessRequired','sourceRecordEligible','legacyAccessAllowed','accessStartsAt','accessEndsAt','staffActive','staffSourceActive','orienteeSourceActive','effectivePersonType','effectiveAccessStartDate','effectiveAccessEndDate','staffProfile','orienteeProfileSummary','manualOverrides','lineManagerId','lineManagerEmployeeId','lineManager'];
 const invalidate=createDashboardCoverageInvalidator({db,admin,now});return async(change,context)=>{const before=change.before.exists?change.before.data()||{}:{},after=change.after.exists?change.after.data()||{}:{};if(JSON.stringify(fields.map(k=>before[k]??null))===JSON.stringify(fields.map(k=>after[k]??null)))return null;
  const today=day(now()),dates=Array.from({length:17},(_,i)=>add(today,i-8));
  // Revoke only the affected UID's metadata grant. No staff/event payload is
  // copied into the public revision channel. Scope writes invalidate totals
  // and force the server to resolve live manager details again.
  const uids=kind==='scope'?[]:[...new Set([before.authUid,before.uid,after.authUid,after.uid].filter(v=>typeof v==='string'&&v.length&&v.length<=128))];
  const snapshot=source=>({exists:true,ref:source.ref,data:()=>({affectedDates:dates})});return invalidate({before:snapshot(change.before),after:snapshot(change.after)},context,{revokeUids:uids});
 };
}
module.exports={createDashboardCoverageInvalidator,createDashboardCoverageTriggers,createDashboardAuthorityInvalidator,affectedDates};
