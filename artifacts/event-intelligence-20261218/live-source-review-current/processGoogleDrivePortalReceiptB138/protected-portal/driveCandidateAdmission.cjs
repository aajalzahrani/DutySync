'use strict';
const {supersedeQueued}=require('./asyncWorkbookQueue.cjs');

const {matchDriveReceipt}=require('./channelReceipts.cjs');
const {GOOGLE,policy,writerBinding}=require('./providerPolicy.cjs');
const {scopeKey}=require('./versionedFreshnessFence.cjs');
const {parseInstant}=require('./workbookFreshness.cjs');
const {MODE,CANONICAL,createCanonicalPublisher}=require('./canonicalInPlace.cjs');

function createDriveCandidateAdmission({db,blobs,drive,channelControl,canonicalFolderId,googleOnlyRelease=null,makeCanonicalPlan=null,assertLiveRelease,stamp=()=>new Date()}){
  if(!canonicalFolderId||!drive?.folderId||drive.folderId===canonicalFolderId)throw Error('GOOGLE_PRIVATE_FOLDER_REQUIRED');
  async function advance(receiptRef,lease){
    const initial=(await receiptRef.get()).data();
    if(!initial||['DRIVE_VERIFIED','SUPERSEDED'].includes(initial.status))return initial;
    if(initial.status!=='ACCEPTED_PRIVATE'||!/\.xlsx$/i.test(initial.fileName))return initial;
    const readControls=async tx=>{
      if(assertLiveRelease)await assertLiveRelease(tx);
      const mode=(await tx.get(channelControl)).data();
      if(mode?.driveStagingEnabled!==true||mode[initial.channel]!==true)return false;
      if(!googleOnlyRelease)return true;
      if(googleOnlyRelease.legacyProtected===true){if(typeof assertLiveRelease!=='function')throw Error('INTAKE_UNAVAILABLE');return true;}
      const [state,control,legacy,google]=await tx.getAll(db.doc('scheduleImportCutover/current'),
        db.doc('scheduleImportFreshnessControl/current'),db.doc('settings/oneDriveScheduleSync'),db.doc('googleDriveScheduleSync/control'));
      const c=control.data(),r=state.data(),bound=writerBinding(c?.providerBindings?.channelDriveRecovery),expected=googleOnlyRelease.binding;
      return r?.mode==='versioned'&&r.releaseId===googleOnlyRelease.releaseId&&c?.cutoverReadyReleaseId===r.releaseId&&
        policy(r.providerPolicy)===GOOGLE&&policy(c.providerPolicy)===GOOGLE&&c.unifiedEnabled===true&&
        legacy.data()?.enabled===false&&google.data()?.autoEnabled===false&&
        bound.publicationMode===MODE&&['folderId','endpoint','secretVersion','owner','transport','publicationMode'].every(k=>bound[k]===expected[k]);
    };
    // Store the generated identity before any remote create. Every retry reads
    // the same identity and reconciles the exact object before retrying upload.
    const generated=initial.driveFileId||await drive.allocate();
    const fileId=await db.runTransaction(async tx=>{
      if(!await readControls(tx))throw Error('GOOGLE_PRIVATE_STAGING_DISABLED');
      const current=(await tx.get(receiptRef)).data();
      if(current?.sha256!==initial.sha256||current.id!==initial.id)throw Error('INGESTION_RECEIPT_CHANGED');
      if(['DRIVE_VERIFIED','SUPERSEDED'].includes(current.status))return {completed:current};
      const superseded=await supersedeQueued({db,tx,ref:receiptRef,current,stamp});
      if(superseded)return {completed:superseded};
      if(current.driveFileId)return current.driveFileId;
      tx.update(receiptRef,{driveFileId:generated});
      return generated;
    });
    if(fileId?.completed)return fileId.completed;
    const bytes=await blobs.readPrivateBlob(initial.blob,initial.sha256);
    if(lease)await lease.renew();
    const proof=await drive.upload({id:fileId,receiptId:initial.id,bytes,digest:initial.sha256});
    if(!proof||proof.fileId!==fileId||!proof.revision||!proof.folderId||
        proof.folderId!==drive.folderId||proof.sha256!==initial.sha256)throw Error('GOOGLE_PRIVATE_PROOF_INVALID');
    const scope={type:initial.type,year:initial.year,period:initial.period};
    const source=db.doc('scheduleImportFreshness/'+scopeKey(scope));
    if(googleOnlyRelease){
      if(canonicalFolderId!==CANONICAL||googleOnlyRelease.binding?.publicationMode!==MODE)throw Error('CANONICAL_PUBLICATION_UNQUALIFIED');
      if(lease)await lease.renew();
      return createCanonicalPublisher({db,drive,makePlan:makeCanonicalPlan,readControls,releaseId:googleOnlyRelease.releaseId,renewLease:lease?.renew})({receiptRef,initial,bytes,stage:proof,source});
    }
    const candidate=source.collection('channelDriveCandidates').doc(initial.id);
    return db.runTransaction(async tx=>{
      if(!await readControls(tx))throw Error('GOOGLE_PRIVATE_STAGING_DISABLED');
      const current=(await tx.get(receiptRef)).data();
      if(current?.sha256!==initial.sha256||current.driveFileId!==fileId||
          current.blob?.generation!==initial.blob.generation)throw Error('INGESTION_RECEIPT_CHANGED');
      if(current.status==='DRIVE_VERIFIED'){
        if(current.drive?.revision!==proof.revision)throw Error('GOOGLE_PRIVATE_REVISION_CHANGED');
        return current;
      }
      const state=(await tx.get(source)).data();
      const sequence=state?.channelAcceptanceSequence??0;
      if(!Number.isSafeInteger(sequence)||sequence<0||sequence>=Number.MAX_SAFE_INTEGER)throw Error('CHANNEL_SEQUENCE_INVALID');
      const receipt={...current,status:'DRIVE_VERIFIED',drive:proof};
      const freshnessAt=parseInstant(matchDriveReceipt(receipt,{...scope,...proof})).utc;
      tx.create(candidate,{...scope,id:receipt.id,fileName:receipt.fileName,blob:receipt.blob,
        source:'google_drive',evidenceKind:'drive_verified_channel_receipt',revision:'channel/'+receipt.id+'/'+proof.revision,
        sha256:receipt.sha256,freshnessAt,validation:'unvalidated'});
      tx.update(receiptRef,{status:'DRIVE_VERIFIED',drive:proof,freshnessAt});
      const pending=state?.channelPendingCount??0;
      if(!Number.isSafeInteger(pending)||pending<0||current.pendingFence&&pending<1)throw Error('CHANNEL_SEQUENCE_INVALID');
      if(current.pendingFence)tx.delete(db.collection('scheduleWorkbookChannelRecovery').doc(current.id));
      tx.set(source,{channelAcceptanceSequence:sequence+1,
        ...(current.pendingFence?{channelPendingCount:pending-1}:{})},{merge:true});
      return receipt;
    });
  }
  return {advance};
}
module.exports={createDriveCandidateAdmission};




