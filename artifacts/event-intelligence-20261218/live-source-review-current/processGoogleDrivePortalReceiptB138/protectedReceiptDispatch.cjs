'use strict';
const {gateOK,RELEASE,FOLDER,scopeKey}=require('./protected-google/legacyProtectedProvider.cjs');
const H=/^[a-f0-9]{64}$/;
async function dispatch({event,db,legacy,provider,recovery}){
 const gate=await db.doc('googleDriveScheduleSync/legacyProtectedRelease').get();
 if(!gate.exists){const a=event?.data?.after?.data();return a?.status==='ACCEPTED_PRIVATE'||a?.canonicalReleaseId===RELEASE?{status:'disabled'}:legacy();}
 if(gate.data()?.releaseId!==RELEASE||gate.data()?.enabled!==true||gate.data()?.folderId!==FOLDER)return {status:'disabled'};
 const id=event?.params?.receiptId,after=event?.data?.after?.data(),before=event?.data?.before?.data();
 if(!H.test(id||'')||after?.id!==id||after.channel!=='web'||after.source!=='google_drive')return {status:'ignored'};
 if(after.status==='DRIVE_VERIFIED'&&before?.status!=='DRIVE_VERIFIED'){
   if(after.canonicalReleaseId!==RELEASE)return {status:'ignored'};
   const p=provider();const result=await p.portalReceipt(event);if(result.status==='disabled')throw Error('GOOGLE_RECEIPT_RETRY');return result;
 }
 const periodicRetry=before?.status==='ACCEPTED_PRIVATE'&&Number.isSafeInteger(after.recoveryAttempt)&&after.recoveryAttempt>0&&after.recoveryAttempt>(before.recoveryAttempt??0);
 if(after.status!=='ACCEPTED_PRIVATE'||(before?.status==='ACCEPTED_PRIVATE'&&!periodicRetry))return {status:'ignored'};
 if(after.pendingFence!==true||!Number.isSafeInteger(after.acceptanceOrder)||after.acceptanceOrder<1)throw Error('GOOGLE_PRIVATE_RECOVERY_INVALID');
 scopeKey({type:after.type,year:after.year,period:after.period});
 const r=recovery(),state=await r.readControl();
 if(!gateOK(state.legacyProtected,state.googleDrive,state.oneDrive,state.cutover))throw Error('GOOGLE_RECEIPT_RETRY');
 const runtime=await r.runtimeFor(state);
 const result=await require('./protected-portal/asyncReceiptRecovery.cjs').runQueuedDrive({
   db,id,advance:lease=>runtime.resumePrivateReceipt(id,lease),
 });
 if(result.status==='deferred')throw Error('GOOGLE_RECEIPT_RETRY');
 return result;

}
function versionedDispatch({event,db,admin,classify,legacy,provider,recovery}){
 const xlsx=require('xlsx');
 const {acquireOneDriveImportLease,releaseOneDriveImportLease}=require('./protected-google/rosterImportLease');
 const loadRuntime=state=>require('./versioned-b138/scheduleCutoverRuntimeBindings.cjs').createRuntimeLoader({
   db,admin,classify,xlsx,
   hashWorkbook:require('./versioned-b138/oneDriveContentHash').hashWorkbookSemanticContent,
   roster:require('./versioned-b138/rosterSync'),staff:require('./versioned-b138/staffDirectorySync'),
   personnel:require('./versioned-b138/personnelFileSync'),
   lease:{acquireOneDriveImportLease,releaseOneDriveImportLease},
   principalHasCurrentAccess:require('./versioned-b138/employeeDirectoryRead').principalHasCurrentAccess,
   normalizeRole:require('./versioned-b138/roles').normalizeRole,
   periodDates:require('./versioned-b138/newEventOfficialPeriod').assertOfficialPeriodDates,
   bucketFor: bucketName=>admin.storage().bucket(bucketName),
 })(state);
 return require('./versioned-b138/scheduleVersionedPortalReceipt.cjs').bindVersionedPortalReceipt({
  db, legacy: input=>dispatch({event:input,db,legacy,provider,recovery}),
  syncVerified:require('./portalReceiptSync.cjs').createPortalReceiptSync({db,loadRuntime}),
  recovery:()=>require('./versioned-b138/legacyPortalRecovery.cjs').bind({db,admin}),
  qualifyRelease:require('./versioned-b138/googleOnlyPortalChannel.cjs').readQualifiedRelease,
  scopeKey:require('./versioned-b138/versionedFreshnessFence.cjs').scopeKey,
 })(event);
}
module.exports={dispatch:versionedDispatch};

