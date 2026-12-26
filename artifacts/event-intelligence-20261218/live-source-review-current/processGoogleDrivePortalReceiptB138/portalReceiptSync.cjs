'use strict';
const {GOOGLE}=require('./providerPolicy.cjs');
const {scopeKey}=require('./versionedFreshnessFence.cjs');
const {MODE,CANONICAL}=require('./canonicalInPlace.cjs');
const HASH=/^[a-f0-9]{64}$/;
const ID=/^[A-Za-z0-9_-]{10,200}$/;
const REV=/^[A-Za-z0-9_-]{1,200}$/;
const TERMINAL=new Set(['imported','unchanged','older_than_active','latest_invalid','freshness_conflict','active_baseline_unverified','activation_safety_hold','no_source_workbook','execution_gate_closed','official_scope_changed']);
const RETRY=new Set(['busy','commit_pending','source_unavailable','preparation_unconfirmed','freshness_changed_before_commit','validation_required']);
const MAX_AGE=15*60*1000;
function receiptScope(id,receipt){
 const c=receipt?.canonical;
 if(receipt?.id!==id||receipt.status!=='DRIVE_VERIFIED'||receipt.channel!=='web'||receipt.source!=='google_drive'||receipt.pendingFence!==true||!HASH.test(receipt.sha256||'')||!Number.isSafeInteger(receipt.acceptanceOrder)||receipt.acceptanceOrder<1||typeof receipt.canonicalReleaseId!=='string'||!receipt.canonicalReleaseId||c?.mode!==MODE||c.folderId!==CANONICAL||c.receiptId!==id||c.order!==receipt.acceptanceOrder||!ID.test(c.fileId||'')||!REV.test(c.revision||'')||!HASH.test(c.sha256||'')||!HASH.test(c.contentHash||'')||typeof c.unchanged!=='boolean'||(!c.unchanged&&c.sha256!==receipt.sha256))return null;
 try{const key=scopeKey(receipt);return c.scopeKey===key?key:null;}catch(_){return null;}
}
function precheckReceiptEvent(event,now=Date.now){
  const id=event?.params?.receiptId,stamp=Date.parse(event?.time||'');
  const before=event?.data?.before?.data(),after=event?.data?.after?.data();
  // A delayed event or subsequent update of the same receipt is not a new upload.
  if(!HASH.test(id||'')||!Number.isFinite(stamp)||now()-stamp>MAX_AGE||stamp-now()>60000||before?.status==='DRIVE_VERIFIED'||after?.status!=='DRIVE_VERIFIED'||!receiptScope(id,after))return null;
  return {id,before,after};
}
function createPortalReceiptSync({db,loadRuntime,now=Date.now}){
 if(!db||typeof loadRuntime!=='function')throw Error('RECEIPT_SYNC_BINDING_REQUIRED');
 return async function handle(event){
  const eligible=precheckReceiptEvent(event,now);
  if(!eligible)return {status:'ignored'};
  const {id,before,after}=eligible;
  const paths=['scheduleWorkbookChannelReceipts/'+id,'scheduleImportCutover/current','scheduleImportFreshnessControl/current','settings/oneDriveScheduleSync','googleDriveScheduleSync/control','scheduleImportFreshnessControl/workbookChannels','scheduleImportManifests/current'];
  const [r,cut,config,legacy,drive,channels,manifest]=(await db.getAll(...paths.map(p=>db.doc(p)))).map(x=>x.data());
  const key=receiptScope(id,r);
  if(!key||key!==receiptScope(id,after)||r.canonicalReleaseId!==after.canonicalReleaseId||r.canonical.revision!==after.canonical.revision||r.canonical.fileId!==after.canonical.fileId)return {status:'receipt_changed'};
  if(cut?.mode!=='versioned'||cut.providerPolicy!==GOOGLE||config?.providerPolicy!==GOOGLE||!cut.releaseId||cut.releaseId!==config.cutoverReadyReleaseId||r.canonicalReleaseId!==cut.releaseId||config.unifiedEnabled!==true||config.automatic!==true||legacy?.enabled!==false||drive?.autoEnabled!==false||channels?.web!==true||channels.driveStagingEnabled!==true)return {status:'execution_gate_closed'};
  // Saving another period must never switch the official period.
  if(config.officialScopes?.[r.type]!==key)return {status:'stored_non_official_period'};
  const scope=(await db.doc('scheduleImportFreshness/'+key).get()).data();
  if(!Number.isSafeInteger(scope?.lastCanonicalOrder)||scope.lastCanonicalOrder<r.acceptanceOrder)return {status:'receipt_not_committed'};
  if(scope.lastCanonicalOrder>r.acceptanceOrder)return {status:'superseded'};
  const current=manifest?.workbooks?.[r.type];
  const latest=current?.latestEvidence||current?.freshness;
  if(latest?.source==='google_drive'&&latest.year===r.year&&latest.period===r.period&&latest.revision===r.canonical.fileId+'/'+r.canonical.revision&&latest.sha256===r.canonical.sha256)return {status:'already_processed'};
  // Never call a user-authorized HTTP callable or forge an Owner identity.
  // Use the exact existing server runtime, which rechecks release, scopes,
  // live source revisions, lease, generation and operational edit fences.
  const runtime=await loadRuntime({mode:'versioned',releaseId:cut.releaseId,providerPolicy:GOOGLE});
  if(typeof runtime?.googleSync!=='function')throw Error('RECEIPT_SYNC_RUNTIME_UNAVAILABLE');
  const result=await runtime.googleSync(r.type,{type:r.type,year:r.year,period:r.period});
  if(TERMINAL.has(result?.status))return {status:result.status};
  if(RETRY.has(result?.status))throw Error('RECEIPT_SYNC_RETRY_'+result.status.toUpperCase());
  throw Error('RECEIPT_SYNC_UNKNOWN_RESULT');
 };
}
module.exports={createPortalReceiptSync,receiptScope,MAX_AGE,precheckReceiptEvent};
