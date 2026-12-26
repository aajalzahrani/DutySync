'use strict';

const {createUnifiedReleaseRuntime}=require('./unifiedReleaseRuntime.cjs');
const {createPowerAutomateWorkbookReader}=require('./powerAutomateWorkbookReader.cjs');
const {createOneDriveWorkbookReader}=require('./oneDriveWorkbookReader.cjs');
const {createCanonicalWorkbookValidation}=require('./canonicalWorkbookValidation.cjs');
const {createPortalUploaderResolver}=require('./resolvePortalUploader.cjs');

const {TYPES}=require('./workbookFreshness.cjs');
const {PRIVATE_BUCKET,createPrivateWorkbookBlobs}=require('./privateWorkbookBlobs.cjs');
const {createPrivateDriveWriter}=require('./privateDriveWriter.cjs');
const {createDriveCandidateAdmission}=require('./driveCandidateAdmission.cjs');
const {createDriveReceiptRecovery}=require('./driveReceiptRecovery.cjs');

const verifiedHash=/^[a-f0-9]{64}$/;

function createRuntimeLoader({db,admin,classify,hashWorkbook,roster,staff,personnel,lease,
  principalHasCurrentAccess,normalizeRole,xlsx,periodDates,extractOneDrivePayloadFiles,driveRead,bucketFor,readGraphToken,readPowerAutomateSnapshot,readPrivateDriveWriterToken,canonicalDriveFolderId}) {
  const control=db.doc('scheduleImportFreshnessControl/current');
  const stamp=()=>admin.firestore.FieldValue.serverTimestamp();
  return async state=>{
    const config=(await control.get()).data();
    const input=config?.providerBindings;
    if (!state?.releaseId || state.releaseId!==config?.cutoverReadyReleaseId ||
        !['draining','versioned'].includes(state.mode) || !input?.oneDrive ||
        !Number.isSafeInteger(input.maxWorkbookBytes) || input.maxWorkbookBytes<1 ||
        input.privateBucket!==PRIVATE_BUCKET) throw Error('RELEASE_PROVIDER_BINDINGS_UNVERIFIED');
    const bucket=await bucketFor(PRIVATE_BUCKET);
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
    const transport=input.oneDrive.transport||'graph';
    if(!['graph','power_automate'].includes(transport))throw Error('GRAPH_TRANSPORT_UNVERIFIED');
    const oneDrive=transport==='power_automate'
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
    const googleDrive=async (scope,{wantBytes=false,expected}={})=>{
      try {
        const row=await driveRead({type:scope.type,classify,metadataOnly:!wantBytes,freshnessScope:scope});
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
      const data=(await db.doc('scheduleImportManifests/current').get()).data();
      const rows=Object.fromEntries(TYPES.map(type=>{
        const workbook=data?.workbooks?.[type];
        const freshness=workbook?.latestEvidence||workbook?.freshness;
        return [type,workbook?{source:freshness?.source??null,freshnessAt:freshness?.freshnessAt??null,
          year:freshness?.year??null,period:freshness?.period??null}:null];
      }));
      return {mode:state.mode,sequence:data?.sequence??null,rows};
    }
    const runtime=createUnifiedReleaseRuntime({db,admin,bucket,maxWorkbookBytes:input.maxWorkbookBytes,
      importers:{roster:roster.importScheduleFromBase64,staff:staff.importStaffDataFromBase64,
        personnel:personnel.importPersonnelFileFromBase64},
      lease:{acquire:lease.acquireOneDriveImportLease,release:lease.releaseOneDriveImportLease},
      classifyOneDriveFile:classify,googleDrive,oneDrive,authorizedManual,validateWorkbook,observeOneDrive,readStatus});
    const staging=input.channelDriveRecovery;
    if(staging?.qualifiedWriter!==true || state.mode!=='versioned')return runtime;
    if(!canonicalDriveFolderId||typeof readPrivateDriveWriterToken!=='function'){
      throw Error('GOOGLE_CHANNEL_RECOVERY_BINDING_UNAVAILABLE');
    }
    const channelControl=db.doc('scheduleImportFreshnessControl/workbookChannels');
    const drive=createPrivateDriveWriter({folderId:staging.folderId,maxWorkbookBytes:input.maxWorkbookBytes,
      readToken:()=>readPrivateDriveWriterToken(staging.writerServiceAccount)});
    const recovery=createDriveReceiptRecovery({db,config:channelControl,
      advance:createDriveCandidateAdmission({db,drive,channelControl,canonicalFolderId:canonicalDriveFolderId,
        blobs:createPrivateWorkbookBlobs({bucket,maxWorkbookBytes:input.maxWorkbookBytes})}).advance});
    return {...runtime,recoverChannelReceipts:recovery.reconcilePendingDrive};
  };
}
module.exports = {createRuntimeLoader};









