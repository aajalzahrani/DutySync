'use strict';
// Privileged internal job primitive, NOT a callable or trigger. Default dry-run.
// It binds an existing message recipient; it does not certify message authorship.
const crypto=require('node:crypto');
const {historicalBindingConflict}=require('./notificationIdentityConsistency');
const {loadInboxReader,ownsInboxNotification}=require('./notificationInboxAccess');
const {principalHasCurrentAccess}=require('./employeeDirectoryRead');
const {evaluateEmployeeAccess,todayIsoRiyadh}=require('./employeeIdentity');
const {legacyCreationInWindow,legacyRecoveryEligible}=require('./notificationHistory');
const text=v=>typeof v==='string'?v.trim():'';
const exact=v=>text(v).normalize('NFKC').replace(/\s+/g,'').toUpperCase();
function fail(code){const error=new Error(code);error.code=code;throw error;}
async function repairIdentity({db,admin,notificationId,actorUid,dryRun=true,now=Date.now()}){
  if(typeof notificationId!=='string'||!notificationId||notificationId.includes('/')||['.','..'].includes(notificationId)||Buffer.byteLength(notificationId)>1500)fail('invalid-argument');
  if(!text(actorUid)||actorUid.includes('/'))fail('permission-denied');
  return db.runTransaction(async tx=>{
    const actorSnap=await tx.get(db.collection('employeeAccessPrincipals').doc(actorUid));
    const actor=actorSnap.exists?actorSnap.data():null;
    if(!principalHasCurrentAccess(actor,actorUid,now)||actor.role!=='owner')fail('permission-denied');
    const ref=db.collection('notifications').doc(notificationId),snap=await tx.get(ref);
    if(!snap.exists)return{state:'missing',writes:0};
    const row=snap.data();let uid=text(row.recipientAuthUid);
    // The one-week rule also gates this internal (not exported) repair primitive.
    // Never turn an old/unprovable row into a newly bound identity.
    if(!uid&&!legacyCreationInWindow(row.createdAt,snap.createTime,now))return{state:'quarantined_legacy_window_unproven',writes:0};
    if(!uid){
      const documentId=text(row.recipientEmployeeDocumentId),exactId=text(row.recipientEmployeeIdExact);
      const alias=text(row.recipientEmployeeId||row.userId||row.employeeId);
      if(!documentId&&!exactId&&(Number(row.recipientIdentitySchemaVersion||1)>=2||!alias))return{state:'quarantined_unproven',writes:0};
      let identities;
      if(documentId){if(documentId.includes('/'))return{state:'quarantined_unproven',writes:0};const d=await tx.get(db.collection('employeeNotificationIdentities').doc(documentId));identities={size:d.exists?1:0,docs:d.exists?[d]:[]};}
      else identities=await tx.get(db.collection('employeeNotificationIdentities').where(exactId?'employeeIdExact':'employeeIdNormalized','==',exactId||alias).limit(3));
      const active=identities.docs.filter(d=>evaluateEmployeeAccess(d.data(),todayIsoRiyadh(new Date(now))).allowed);
      if(identities.size>=3||active.length!==1)return{state:'quarantined_ambiguous',writes:0};
      const principals=await tx.get(db.collection('employeeAccessPrincipals').where('employeeDocumentId','==',active[0].id).limit(2));
      if(principals.size!==1)return{state:'quarantined_ambiguous',writes:0};
      uid=principals.docs[0].id;
      if(exact(principals.docs[0].data().employeeIdExact||principals.docs[0].data().employeeId)!==exact(active[0].data().employeeIdExact))return{state:'quarantined_unproven',writes:0};
    }
    let reader;
    try{reader=await loadInboxReader(db,uid,now,true,tx);}catch(error){if(['permission-denied','unauthenticated'].includes(error.code))return{state:'quarantined_revoked',writes:0};throw error;}
    // UID precedence governs access, not immutable historical proof. Never
    // normalize a conflicting old message into a seemingly verified v2 row.
    if(historicalBindingConflict(row,reader))return{state:'quarantined_conflict',writes:0};
    if(!ownsInboxNotification(row,reader))return{state:'quarantined_unproven',writes:0};
    if(!text(row.recipientAuthUid)&&!legacyRecoveryEligible(row,reader,snap.createTime,now))return{state:'quarantined_unproven',writes:0};
    // Do not overwrite a conflicting authoritative binding, even if a lower
    // priority alias would otherwise match this principal.
    if(text(row.recipientEmployeeDocumentId)&&text(row.recipientEmployeeDocumentId)!==reader.documentId||
       text(row.recipientEmployeeIdExact)&&exact(row.recipientEmployeeIdExact)!==reader.exactId)return{state:'quarantined_conflict',writes:0};
    if(row.recipientIdentitySchemaVersion===2&&row.recipientAuthUid===reader.uid&&row.recipientEmployeeDocumentId===reader.documentId&&exact(row.recipientEmployeeIdExact)===reader.exactId)return{state:'already_bound',writes:0};
    const auditRef=db.collection('notificationIdentityRepairLogs').doc(crypto.createHash('sha256').update(ref.path).digest('hex'));
    const audit=await tx.get(auditRef);
    if(audit.exists)return{state:'quarantined_incarnation_or_audit_conflict',writes:0};
    if(dryRun!==false)return{state:'eligible_dry_run',writes:0};
    tx.update(ref,{recipientAuthUid:reader.uid,recipientEmployeeDocumentId:reader.documentId,recipientEmployeeIdExact:reader.exactId,
      recipientIdentitySchemaVersion:2,recipientBindingSource:'protected_principal_and_identity_v1'});
    tx.create(auditRef,{schemaVersion:1,source:'protected_principal_and_identity_v1',notificationCreateTime:snap.createTime,
      reviewedByAuthUid:actorUid,repairedAt:admin.firestore.FieldValue.serverTimestamp()});
    return{state:'bound',writes:2};
  });
}
module.exports={repairIdentity};
