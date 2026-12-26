'use strict';

const {createUnifiedReleaseRuntime}=require('./unifiedReleaseRuntime.cjs');
const {GOOGLE,policy,samePolicy,writerBinding}=require('./providerPolicy.cjs');
const {createOwnerDriveWriter}=require('./ownerDriveWriter.cjs');
const {createPowerAutomateWorkbookReader}=require('./powerAutomateWorkbookReader.cjs');
const {createOneDriveWorkbookReader}=require('./oneDriveWorkbookReader.cjs');
const {createCanonicalWorkbookValidation}=require('./canonicalWorkbookValidation.cjs');
const {createLegacyNamedWorkbookRouting}=require('./legacyNamedWorkbookRouting.cjs');
const {MODE,createPlanFactory}=require('./canonicalInPlace.cjs');
const {createPortalUploaderResolver}=require('./resolvePortalUploader.cjs');

const {TYPES}=require('./workbookFreshness.cjs');
const {PRIVATE_BUCKET,createPrivateWorkbookBlobs}=require('./privateWorkbookBlobs.cjs');
const {createPrivateDriveWriter}=require('./privateDriveWriter.cjs');
const {createDriveCandidateAdmission}=require('./driveCandidateAdmission.cjs');
const {createDriveReceiptRecovery}=require('./driveReceiptRecovery.cjs');

const verifiedHash=/^[a-f0-9]{64}$/;
const {createPeriodScopeProofs}=require('./periodScopeProofs.cjs');
const {projectCoordinatedStatus}=require('./coordinatedStatus.cjs');

function createRuntimeLoader({db,admin,classify,hashWorkbook,roster,staff,personnel,lease,
  principalHasCurrentAccess,normalizeRole,xlsx,periodDates,extractOneDrivePayloadFiles,driveRead,bucketFor,readGraphToken,readPowerAutomateSnapshot,readPrivateDriveWriterToken,canonicalDriveFolderId,ownerWriterFactory=createOwnerDriveWriter}) {
  const control=db.doc('scheduleImportFreshnessControl/current');
  const stamp=()=>admin.firestore.FieldValue.serverTimestamp();
  return async state=>{
    const config=(await control.get()).data();
    const input=config?.providerBindings;
    const sourcePolicy=policy(config?.providerPolicy);
    if (!state?.releaseId || state.releaseId!==config?.cutoverReadyReleaseId ||
        !['draining','versioned'].includes(state.mode) || !samePolicy(state.providerPolicy,sourcePolicy) ||
        !input || (sourcePolicy!==GOOGLE&&!input.oneDrive) ||
        !Number.isSafeInteger(input.maxWorkbookBytes) || input.maxWorkbookBytes<1 ||
        input.privateBucket!==PRIVATE_BUCKET) throw Error('RELEASE_PROVIDER_BINDINGS_UNVERIFIED');
    const bucket=await bucketFor(PRIVATE_BUCKET);
    const scopeProofs=sourcePolicy===GOOGLE?createPeriodScopeProofs({db,maxWorkbookBytes:input.maxWorkbookBytes}):null;
    const validateWorkbook=createCanonicalWorkbookValidation({xlsx,classify,roster:roster.__debug,staff,personnel,
      periodDates,hashWorkbook,maxWorkbookBytes:input.maxWorkbookBytes});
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
    const graphDigest=binding=>{
      const key=require('node:crypto').createHash('sha256').update(JSON.stringify([
        input.oneDrive.driveId,input.oneDrive.folderId,binding.itemId,binding.versionId,binding.cTag
      ])).digest('hex');
      return db.collection('scheduleGraphContentProofs').doc(key);
    };
    const transport=input.oneDrive?.transport||'graph';
    if(sourcePolicy!==GOOGLE&&!['graph','power_automate'].includes(transport))throw Error('GRAPH_TRANSPORT_UNVERIFIED');
    const oneDrive=sourcePolicy===GOOGLE?null:transport==='power_automate'
      ?createPowerAutomateWorkbookReader({...input.oneDrive,classify,maxWorkbookBytes:input.maxWorkbookBytes,
        discover:typeof readPowerAutomateSnapshot==='function'
          ? request=>readPowerAutomateSnapshot({...input.oneDrive,maxWorkbookBytes:input.maxWorkbookBytes},request) : null})
      :createOneDriveWorkbookReader({...input.oneDrive,classify,maxWorkbookBytes:input.maxWorkbookBytes,
      readToken:()=>readGraphToken(input.oneDrive),
      knownDigest:async binding=>{
        const row=(await graphDigest(binding).get()).data();
        return verifiedHash.test(row?.sha256||'')?row.sha256:null;
      },
      recordDigest:async (binding,sha256)=>{
        if(!verifiedHash.test(sha256||''))throw Error('GRAPH_DIGEST_UNVERIFIED');
        const ref=graphDigest(binding);
        await db.runTransaction(async tx=>{
          const prior=(await tx.get(ref)).data();
          if(prior?.sha256===sha256)return;
          if(prior)throw Error('GRAPH_CONTENT_PROOF_CONFLICT');
          tx.create(ref,{sha256,verifiedAt:stamp()});
        });
      },
    });
    let routing;
    const resolveWorkbookScope=async args=>{
      routing ||= createLegacyNamedWorkbookRouting({classifyOneDriveFile:classify,xlsx,roster:roster.__debug,assertOfficialPeriodDates:periodDates,validateWorkbook,maxWorkbookBytes:input.maxWorkbookBytes});
      return routing.resolve(args);
    };
    const googleDrive=async (scope,{wantBytes=false,expected}={})=>{
      try {
        const row=await driveRead({type:scope.type,classify,metadataOnly:!wantBytes,freshnessScope:scope,...(sourcePolicy===GOOGLE?{scopeResolver:resolveWorkbookScope,scopeProofs}:{})});
        if(!row.freshness||!verifiedHash.test(row.freshness.sha256||'')||
            expected&&(row.freshness.revision!==expected.revision||row.freshness.sha256!==expected.sha256||
            row.freshness.freshnessAt!==expected.freshnessAt))throw Error('GOOGLE_WINNER_CHANGED');
        return {status:'verified',candidates:[row.freshness],bytes:row.bytes,fileName:row.fileName};
      }catch(error){
        if(error?.message==='GOOGLE_FILE_NOT_FOUND'&&!wantBytes&&!expected)return {status:'verified_empty',candidates:[]};
        throw error;
      }
    };
    async function observeOneDrive(body){
      if(sourcePolicy===GOOGLE){if(state.mode!=='versioned')throw Error('ONEDRIVE_CUTOVER_DRAIN_RETRY');return {status:'onedrive_retired'};}
      const workbooks=extractOneDrivePayloadFiles(body);
      if(workbooks.length>6)throw Error('GRAPH_NOTIFICATION_SCOPE_INVALID');
      if(!workbooks.length)return {status:'notification_without_workbooks'};
      const resolved=[];
      for(const entry of workbooks){
        const match=classify({fileName:entry.fileName});
        const type=match.rosterType;
        if(!TYPES.includes(type))throw Error('GRAPH_NOTIFICATION_SCOPE_INVALID');
        const scope=config.officialScopes?.[type];
        const periodical=/^(?:cc|gc|ambulatory|admin)_(\d{4})_p([1-9]\d*)$/.exec(scope||'');
        if(!periodical&&(!['staff_data','personnel_file'].includes(type)||scope!==type)){
          throw Error('GRAPH_NOTIFICATION_SCOPE_INVALID');
        }
        const requirement={type,year:periodical?Number(periodical[1]):null,period:periodical?Number(periodical[2]):null};
        const base64=entry.fileContentBase64;
        if(typeof base64!=='string'||!base64||base64.length>Math.ceil(input.maxWorkbookBytes/3)*4){
          throw Error('GRAPH_NOTIFICATION_CONTENT_UNVERIFIED');
        }
        const bytes=Buffer.from(base64,'base64');
        const digest=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
        if(!bytes.length||bytes.length>input.maxWorkbookBytes||bytes.toString('base64')!==base64){
          throw Error('GRAPH_NOTIFICATION_CONTENT_UNVERIFIED');
        }
        const result=await oneDrive(requirement);
        const winner=result.candidates.find(row=>row.sha256===digest);
        if(!winner)throw Error('GRAPH_NOTIFICATION_REVISION_UNVERIFIED');
        resolved.push({type,revision:winner.revision,sha256:digest});
      }
      await db.doc('scheduleImportProviderObservations/onedrive').set({lastNotificationAt:stamp(),resolved},{merge:true});
      return {status:'notification_observed',workbookCount:resolved.length};
    }
    async function readStatus(){
      const [cutover,config,legacy,google,manifest]=(await db.getAll(...['scheduleImportCutover/current','scheduleImportFreshnessControl/current','settings/oneDriveScheduleSync','googleDriveScheduleSync/control','scheduleImportManifests/current'].map(p=>db.doc(p)))).map(x=>x.data());
      return projectCoordinatedStatus({state,cutover,config,legacy,google,manifest});
    }
    const runtime=createUnifiedReleaseRuntime({db,admin,bucket,maxWorkbookBytes:input.maxWorkbookBytes,
      importers:{roster:roster.importScheduleFromBase64,staff:staff.importStaffDataFromBase64,
        personnel:personnel.importPersonnelFileFromBase64},
      lease:{acquire:lease.acquireOneDriveImportLease,release:lease.releaseOneDriveImportLease},
      classifyOneDriveFile:classify,googleDrive,oneDrive,authorizedManual,validateWorkbook,observeOneDrive,readStatus,sourcePolicy});
    const staging=input.channelDriveRecovery;
    if(state.mode!=='versioned')return runtime;
    if(staging?.qualifiedWriter!==true||(sourcePolicy===GOOGLE&&staging.publicationMode!==MODE)){
      if(sourcePolicy===GOOGLE)throw Error('GOOGLE_OWNER_WRITER_BINDING_UNVERIFIED');
      return runtime;
    }
    if(!canonicalDriveFolderId||(sourcePolicy!==GOOGLE&&typeof readPrivateDriveWriterToken!=='function')){
      throw Error('GOOGLE_CHANNEL_RECOVERY_BINDING_UNAVAILABLE');
    }
    const channelControl=db.doc('scheduleImportFreshnessControl/workbookChannels');
    const drive=sourcePolicy===GOOGLE?ownerWriterFactory({binding:writerBinding(staging),maxWorkbookBytes:input.maxWorkbookBytes}):
      createPrivateDriveWriter({folderId:staging.folderId,maxWorkbookBytes:input.maxWorkbookBytes,
      readToken:()=>readPrivateDriveWriterToken(staging.writerServiceAccount)});
    const makeCanonicalPlan=sourcePolicy===GOOGLE?async args=>{
      routing ||= createLegacyNamedWorkbookRouting({classifyOneDriveFile:classify,xlsx,roster:roster.__debug,assertOfficialPeriodDates:periodDates,validateWorkbook,maxWorkbookBytes:input.maxWorkbookBytes});
      return createPlanFactory({routing,inventoryFor:type=>driveRead({type,classify,inventoryOnly:true,scopeResolver:resolveWorkbookScope,scopeProofs})})(args);
    }:null;
    const recovery=createDriveReceiptRecovery({db,config:channelControl,
      advance:createDriveCandidateAdmission({db,drive,channelControl,canonicalFolderId:canonicalDriveFolderId,
        blobs:createPrivateWorkbookBlobs({bucket,maxWorkbookBytes:input.maxWorkbookBytes}),
        makeCanonicalPlan,googleOnlyRelease:sourcePolicy===GOOGLE?{releaseId:state.releaseId,binding:staging}:null}).advance});
    if(sourcePolicy===GOOGLE){
      const recover=async automatic=>{
        const control=await runtime.getControl();
        if(control.unifiedEnabled&&!control.oneDriveIndependent&&!control.googleDriveIndependent&&(!automatic||control.automatic))
          return recovery.reconcilePendingDrive();
      };
      return {...runtime,recoverChannelReceipts:()=>recover(false),
        googleScheduled:async()=>{await recover(true);return runtime.googleScheduled();},
        googleSync:async (type,expectedScope)=>{await recover(false);return runtime.googleSync(type,expectedScope);}};
    }
    return {...runtime,recoverChannelReceipts:recovery.reconcilePendingDrive};
  };
}
module.exports = {createRuntimeLoader};









