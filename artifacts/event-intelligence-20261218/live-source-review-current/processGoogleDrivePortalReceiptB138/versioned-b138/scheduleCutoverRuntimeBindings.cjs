'use strict';

const {createUnifiedReleaseRuntime}=require('./unifiedReleaseRuntime.cjs');
const {createCanonicalWorkbookValidation}=require('./canonicalWorkbookValidation.cjs');
const {createPortalUploaderResolver}=require('./resolvePortalUploader.cjs');

const {PRIVATE_BUCKET}=require('./privateWorkbookBlobs.cjs');
const {GOOGLE}=require('./providerPolicy.cjs');
const {runtimeRead}=require('./coordinatedGoogleDriveIntake.cjs');
const TYPES=['cc','gc','ambulatory','admin','staff_data','personnel_file'];

const verifiedHash=/^[a-f0-9]{64}$/;

function createRuntimeLoader({db,admin,classify,hashWorkbook,roster,staff,personnel,lease,
  principalHasCurrentAccess,normalizeRole,xlsx,periodDates,driveRead=runtimeRead,bucketFor,bindPortalRecovery,scopeResolver,scopeProofs}) {
  const control=db.doc('scheduleImportFreshnessControl/current');
  return async state=>{
    const config=(await control.get()).data();
    const input=config?.providerBindings;
    if (!state?.releaseId || state.releaseId!==config?.cutoverReadyReleaseId ||
        !['draining','versioned'].includes(state.mode) || state.providerPolicy!==GOOGLE || config.providerPolicy!==GOOGLE ||
        !Number.isSafeInteger(input?.maxWorkbookBytes) || input.maxWorkbookBytes<1 ||
        input.privateBucket!==PRIVATE_BUCKET) throw Error('RELEASE_PROVIDER_BINDINGS_UNVERIFIED');
    const bucket=await bucketFor(PRIVATE_BUCKET);
    const validateWorkbook=createCanonicalWorkbookValidation({xlsx,classify,roster:roster.__debug,staff,personnel,
      periodDates,hashWorkbook,maxWorkbookBytes:input.maxWorkbookBytes});
    const scopedRouting=scopeResolver||require('./legacyNamedWorkbookRouting.cjs').createLegacyNamedWorkbookRouting({
      classifyOneDriveFile:classify,xlsx,roster:roster.__debug,assertOfficialPeriodDates:periodDates,
      validateWorkbook,maxWorkbookBytes:input.maxWorkbookBytes,
    }).resolve;
    const proofs=scopeProofs||require('./periodScopeProofs.cjs').createPeriodScopeProofs({db,maxWorkbookBytes:input.maxWorkbookBytes});
    const actorResolver=createPortalUploaderResolver({db,principalHasCurrentAccess,normalizeRole});
    const authorizedManual=async actor=>{
      if(!actor?.id||!actor.callerUid)throw Error('CURRENT_UPLOAD_PERMISSION_REQUIRED');
      const firebaseAccount=await admin.auth().getUser(actor.callerUid);
      if(firebaseAccount.disabled||firebaseAccount.tenantId||firebaseAccount.uid!==actor.callerUid){
        throw Error('CURRENT_UPLOAD_PERMISSION_REQUIRED');
      }
      const live=await actorResolver(actor.callerUid,firebaseAccount.email,actor.id);
      if(!live||!['owner','operation'].includes(live.role))throw Error('CURRENT_UPLOAD_PERMISSION_REQUIRED');
    };
    const googleDrive=async (scope,{wantBytes=false,expected}={})=>{
      try {
        const row=await driveRead({type:scope.type,classify,metadataOnly:!wantBytes,freshnessScope:scope,scopeResolver:scopedRouting,scopeProofs:proofs});
        if(!row.freshness||!verifiedHash.test(row.freshness.sha256||'')||
            expected&&(row.freshness.revision!==expected.revision||row.freshness.sha256!==expected.sha256||
            row.freshness.freshnessAt!==expected.freshnessAt))throw Error('GOOGLE_WINNER_CHANGED');
        return {status:'verified',candidates:[row.freshness],bytes:row.bytes,fileName:row.fileName};
      }catch(error){
        if(error?.message==='GOOGLE_FILE_NOT_FOUND'&&!wantBytes&&!expected)return {status:'verified_empty',candidates:[]};
        throw error;
      }
    };
    async function readStatus(){
      const data=(await db.doc('scheduleImportManifests/current').get()).data();
      const rows=Object.fromEntries(TYPES.map(type=>{
        const workbook=data?.workbooks?.[type];
        const freshness=workbook?.latestEvidence||workbook?.freshness;
        return [type,workbook?{source:freshness?.source??null,freshnessAt:freshness?.freshnessAt??null,
          year:freshness?.year??null,period:freshness?.period??null}:null];
      }));
      return {mode:state.mode,sequence:data?.sequence??null,rows,configured:true,
        types:Object.fromEntries(TYPES.map(type=>[type,{status:rows[type]?'available':'not_synced',source:rows[type]?.source??null}])), autoEnabled:state.mode==='versioned'&&config.automatic===true,oneDriveEnabled:false};
    }
    const runtime=createUnifiedReleaseRuntime({db,admin,bucket,maxWorkbookBytes:input.maxWorkbookBytes,
      importers:{roster:roster.importScheduleFromBase64,staff:staff.importStaffDataFromBase64,
        personnel:personnel.importPersonnelFileFromBase64},
      lease:{acquire:lease.acquireOneDriveImportLease,release:lease.releaseOneDriveImportLease},
      classifyOneDriveFile:classify,googleDrive,authorizedManual,validateWorkbook,readStatus,providerPolicy:GOOGLE});
    if(state.mode!=='versioned')return runtime;
    const recoverChannelReceipts=bindPortalRecovery|| (async options=>{
      const portal=require('./legacyPortalRecovery.cjs').bind({db,admin});
      const live=await portal.readControl();
      if(live.cutover?.mode!=='versioned'||live.cutover.releaseId!==state.releaseId)throw Error('GOOGLE_CHANNEL_RELEASE_CHANGED');
      const channel=await portal.runtimeFor(live);
      return channel.reconcilePendingDrive(options);
    });
    return {...runtime,recoverChannelReceipts};
  };
}
module.exports = {createRuntimeLoader};
