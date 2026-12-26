'use strict';

const {isDeepStrictEqual}=require('node:util');
const {GOOGLE,policy,samePolicy,writerBinding}=require('./providerPolicy.cjs');
const MODE='single_scope_v1';
const {candidateEvidence}=require('./workbookFreshness.cjs');
const {stageDashboardPublicationSignals}=require('./dashboardPublicationSignals.cjs');
const due=['roster','staff','personnel'];
const types={cc:'roster',gc:'roster',ambulatory:'roster',admin:'roster',staff_data:'staff',personnel_file:'personnel'};
const directory=new Set(['staff_data','personnel_file']);
const HASH=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function need(ok,code){if(!ok)throw Object.assign(Error(code),{code});}
function createCutoverControl({db,admin,authorizeRelease,verifyStoreAvailability,prepareContinuityEvidence,
  allowContinuityOnly=false,now=Date.now}) {
  const control=db.doc('scheduleImportCutover/current');
  const canonicalIntent=db.doc('scheduleImportFreshnessControl/canonicalWriteIntent');
  const provider=db.doc('scheduleImportFreshnessControl/current');
  const legacy=db.doc('settings/oneDriveScheduleSync');
  const drive=db.doc('googleDriveScheduleSync/control');
  const manifest=db.doc('scheduleImportManifests/current');
  const view=db.doc('scheduleImportClientViews/current');
  const clientMode=db.doc('scheduleImportClientMode/current');
  const editFence=db.doc('scheduleOperationalEdits/current');
  const releasePolicy=db.doc('appControlRuntime/current');
  const legacyFloor=db.doc('settings/appVersionControl');
  const stamp=()=>admin.firestore.FieldValue.serverTimestamp();
  const noLease=doc=>!(doc?.importLockUntil?.toMillis()>now());
  const mode=d=>d?.mode||'legacy';
  const queue=()=>db.collection('oneDriveScheduleSyncQueue').where('status','in',['queued','processing','importing','running','retry_queued']).limit(1);
  function approvalMatches(approval,releaseId) {
    need(approval?.releaseId===releaseId&&approval.compatibleExecutors===true&&approval.readerCutoverVerified===true,'RELEASE_ACCEPTANCE_REQUIRED');
  }
  function requireGoogleOnlyQualification(approval,configured,releaseId){
    const sourcePolicy=policy(configured?.providerPolicy);
    need(samePolicy(approval?.providerPolicy,sourcePolicy),'RELEASE_PROVIDER_POLICY_NOT_AUTHORIZED');
    if(sourcePolicy===GOOGLE){
      const binding=writerBinding(configured.providerBindings?.channelDriveRecovery);
      const proof=approval.googleOnlyQualification;
      need(proof?.releaseId===releaseId&&proof.independentlyVerified===true&&
        proof.writerFolderId===binding.folderId&&proof.writerEndpoint===binding.endpoint&&
        proof.writerSecretVersion===binding.secretVersion&&proof.ownerWriterVerified===true&&
        binding.publicationMode===MODE&&proof.publicationMode===MODE&&proof.canonicalPromotionVerified===true&&proof.sharedEditorAclVerified===true&&proof.directEditorRiskAccepted===true&&proof.periodAwareReaderVerified===true&&proof.sixScopesVerified===true&&
        proof.privateBucketEffectiveAccessVerified===true&&proof.legacyQueueReconciled===true&&
        proof.portalEndToEndVerified===true&&proof.rollbackReconciled===true,
        'GOOGLE_ONLY_RELEASE_QUALIFICATION_REQUIRED');
    }
    return sourcePolicy;
  }
  function requireEffectiveFloor(policy, legacyPolicy, storeProof) {
    need(policy?.status==='published'&&policy.mode==='mandatory_store'&&
      policy.revision===storeProof.policyRevision&&
      policy.android?.minimumApplicationVersion===storeProof.version&&
      policy.ios?.minimumApplicationVersion===storeProof.version&&
      policy.android?.minimumVersionCode===storeProof.androidBuild&&
      policy.ios?.minimumBuildNumber===storeProof.iosBuild&&
      legacyPolicy?.forceUpdate===true&&legacyPolicy.appControlRevision===policy.revision&&
      legacyPolicy.minimumAndroidVersionCode===storeProof.androidBuild&&
      legacyPolicy.minimumIosBuildNumber===storeProof.iosBuild,'LIVE_B138_MINIMUM_NOT_VERIFIED');
  }
  async function startDrain(request) {
    const {actor,releaseId,expectedRevision,windowEnd,notificationId}=request;
    const approval=await authorizeRelease(actor,releaseId);
    approvalMatches(approval,releaseId);
    const storeProof=await verifyStoreAvailability(approval);
    need(storeProof?.releaseId===releaseId&&storeProof.allEmployeeStoresVerified,'EMPLOYEE_STORE_AVAILABILITY_REQUIRED');
    need(typeof notificationId==='string'&&notificationId&&Number.isSafeInteger(windowEnd)&&windowEnd>now(),'CUTOVER_WINDOW_REQUIRED');
    return db.runTransaction(async tx=>{
      const [state,o,g,w,policy,floor,configured,pendingCanonical]=await tx.getAll(control,legacy,drive,editFence,releasePolicy,legacyFloor,provider,canonicalIntent);
      need(!pendingCanonical.exists,'CANONICAL_WRITE_RECONCILIATION_REQUIRED');
      const sourcePolicy=requireGoogleOnlyQualification(approval,configured.data(),releaseId);
      requireEffectiveFloor(policy.data(),floor.data(),storeProof);
      const active=state.data();
      need(mode(active)==='legacy'&&(active?.revision||0)===expectedRevision,'CUTOVER_STATE_CHANGED');
      need(Number.isSafeInteger(w.data()?.sequence),'EDIT_FENCE_UNVERIFIED');
      const revision=expectedRevision+1;
      tx.set(control,{mode:'draining',revision,releaseId,windowEnd,notificationId,startedAt:stamp(),providerPolicy:sourcePolicy,
        legacyProviderState:{oneDrive:o.data()?.enabled===true,googleDrive:g.data()?.autoEnabled===true},
        ...(active?.restoredSequence?{restoredSequence:active.restoredSequence}:{})});
      tx.set(clientMode,{mode:'draining',revision});
      return {revision,mode:'draining'};
    });
  }
  async function activate(request) {
    const {actor,releaseId,expectedRevision,seedId}=request;
    const approval=await authorizeRelease(actor,releaseId);
    approvalMatches(approval,releaseId);
    const storeProof=await verifyStoreAvailability(approval);
    need(storeProof?.releaseId===releaseId&&storeProof.allEmployeeStoresVerified,'EMPLOYEE_STORE_AVAILABILITY_REQUIRED');
    need(typeof seedId==='string'&&UUID.test(seedId),'INVALID_SEED_ID');
    const seedRef=db.doc('scheduleImportCutoverSeeds/'+seedId);
    return db.runTransaction(async tx=>{
      const [state,o,old,w,seedSnapshot,coordinator,policy,floor,pendingCanonical]=await tx.getAll(control,legacy,manifest,editFence,seedRef,provider,releasePolicy,legacyFloor,canonicalIntent);
      need(!pendingCanonical.exists,'CANONICAL_WRITE_RECONCILIATION_REQUIRED');
      requireEffectiveFloor(policy.data(),floor.data(),storeProof);
      const data=state.data(),seed=seedSnapshot.data();
      const sourcePolicy=requireGoogleOnlyQualification(approval,coordinator.data(),releaseId);
      need(samePolicy(data?.providerPolicy,sourcePolicy),'RELEASE_PROVIDER_POLICY_CHANGED');
      need(mode(data)==='draining'&&data.releaseId===releaseId&&data.revision===expectedRevision&&data.windowEnd>now(),'CUTOVER_STATE_CHANGED');
      need((!old.exists||old.data()?.sequence===data.restoredSequence)&&noLease(o.data())&&(await tx.get(queue())).empty,'IMPORT_QUEUE_NOT_DRAINED');
      need(seed?.releaseId===releaseId&&seed.readbackVerified===true&&seed.editSequence===w.data()?.sequence&&
        HASH.test(seed.digest||'')&&due.every(family=>UUID.test(seed.families?.[family]||'')),'COMMITTED_SEED_EVIDENCE_REQUIRED');
      need(coordinator.data()?.cutoverReadyReleaseId===releaseId,'COORDINATOR_NOT_READY');
      const continuity=seed.continuity||{};
      need(Object.keys(continuity).every(type=>directory.has(type)),'INVALID_CONTINUITY_WORKBOOK_TYPE');
      for(const type of Object.keys(types)) {
        const row=seed.workbooks?.[type];
        const carried=continuity[type];
        if(carried){
          need(allowContinuityOnly&&approval.continuityOnlyTypes?.includes(type)&&!row&&
            carried.proof==='active_dataset_readback_v1'&&carried.status==='source_baseline_unknown'&&
            carried.version===seed.families[types[type]]&&HASH.test(carried.datasetDigest||'')&&
            carried.datasetDigest===seed.familyDigests?.[types[type]]&&carried.activation&&
            !['workbookHash','sha256','freshness','revision','freshnessAt'].some(field=>Object.hasOwn(carried,field)),
            'CONTINUITY_SEED_NOT_AUTHORIZED');
        }else{
          need(row?.version===seed.families[types[type]]&&HASH.test(row.workbookHash||''),'WORKBOOK_SEED_BINDING_MISSING');
        }
      }
      const staged=await tx.getAll(...due.map(family=>db.doc('scheduleDatasets/'+seed.families[family])));
      need(staged.every((snap,i)=>snap.data()?.status==='seeded'&&snap.data()?.family===due[i]&&snap.data()?.seedId===seedId),'SEED_STAGING_NOT_READY');
      for(const [type,carried] of Object.entries(continuity)){
        const stage=staged[due.indexOf(types[type])].data();
        need(stage.datasetDigest===carried.datasetDigest&&isDeepStrictEqual(stage.continuityEntries?.[type],carried),
          'CONTINUITY_SEED_READBACK_CHANGED');
      }
      const sequence=(old.data()?.sequence||0)+1;
      const families=Object.fromEntries(due.map(family=>[family,{version:seed.families[family],previousVersion:null}]));
      const revision=expectedRevision+1;
      for(const snap of staged)tx.update(snap.ref,{status:'committed',committedAt:stamp()});
      tx.set(manifest,{schema:1,sequence,families,workbooks:seed.workbooks,
        ...(Object.keys(continuity).length?{continuity}:{}),publishedAt:stamp()});
      tx.set(view,{schema:1,sequence,versions:seed.families,publishedAt:stamp()});
      stageDashboardPublicationSignals({tx,db,admin,now:now()});
      tx.set(provider,{unifiedEnabled:true,automatic:true}, {merge:true});
      tx.set(legacy,{enabled:false}, {merge:true});
      tx.set(drive,{autoEnabled:false}, {merge:true});
      tx.update(control,{mode:'versioned',revision,seedId,activatedAt:stamp()});
      tx.set(clientMode,{mode:'versioned',revision});
      tx.set(editFence,{rosterJournalStartSequence:w.data().sequence},{merge:true});
      return {mode:'versioned',revision,sequence};
    });
  }
  async function bindContinuityBaseline({actor,releaseId,type,proofId}) {
    need(allowContinuityOnly&&directory.has(type)&&UUID.test(proofId||'')&&
      typeof prepareContinuityEvidence==='function','CONTINUITY_BASELINE_VERIFIER_REQUIRED');
    const approval=await authorizeRelease(actor,releaseId);
    need(approval?.releaseId===releaseId&&approval.continuityOnlyTypes?.includes(type)&&
      approval.continuityBaselineVerified===true,'CONTINUITY_BASELINE_NOT_AUTHORIZED');
    const audit=db.doc('scheduleImportCutoverBaselineBindings/'+proofId);
    const [stateBefore,headBefore,leaseBefore,priorBefore]=await db.getAll(control,manifest,legacy,audit);
    need(mode(stateBefore.data())==='versioned'&&stateBefore.data().releaseId===releaseId&&noLease(leaseBefore.data()),
      'CONTINUITY_BASELINE_STATE_CHANGED');
    const verifyEvidence=priorBefore.exists?null:await prepareContinuityEvidence({
      proofId,releaseId,type,pending:headBefore.data()?.continuity?.[type]});
    return db.runTransaction(async tx=>{
      const [state,head,lease,prior]=await tx.getAll(control,manifest,legacy,audit);
      const current=head.data(),pending=current?.continuity?.[type];
      need(mode(state.data())==='versioned'&&state.data().releaseId===releaseId&&noLease(lease.data()),
        'CONTINUITY_BASELINE_STATE_CHANGED');
      if(prior.exists){
        need(prior.data().type===type&&prior.data().releaseId===releaseId,'CONTINUITY_BASELINE_BINDING_CONFLICT');
        return {type,replayed:true};
      }
      need(pending?.version===current?.families?.[types[type]]?.version&&
        pending?.status==='source_baseline_unknown'&&!current.workbooks?.[type],
        'CONTINUITY_BASELINE_STATE_CHANGED');
      const root=db.doc('scheduleDatasets/'+pending.version);
      const stage=(await tx.get(root)).data();
      need(stage?.status==='committed'&&isDeepStrictEqual(stage.continuityEntries?.[type],pending),
        'CONTINUITY_BASELINE_STATE_CHANGED');
      const proof=await verifyEvidence?.(tx,pending);
      need(proof?.independentlyVerified===true&&proof.datasetDigest===pending.datasetDigest&&
        isDeepStrictEqual(proof.activation,pending.activation),'CONTINUITY_BASELINE_PROOF_MISMATCH');
      const scope={type,year:null,period:null};
      const evidence=candidateEvidence(proof.evidence,proof.evidence?.source,scope);
      need(evidence.validation==='valid','CONTINUITY_BASELINE_PROOF_MISMATCH');
      const freshness={...scope,source:evidence.source,revision:evidence.revision,sha256:evidence.sha256,
        freshnessAt:evidence.utc,evidenceKind:evidence.evidenceKind,
        ...(evidence.contentHash?{contentHash:evidence.contentHash}:{})};
      const workbook={version:pending.version,workbookHash:freshness.sha256,freshness};
      const remove=admin.firestore.FieldValue.delete();
      tx.update(manifest,{['continuity.'+type]:remove,['workbooks.'+type]:workbook});
      tx.update(root,{['continuityEntries.'+type]:remove,['workbookEntries.'+type]:workbook});
      tx.create(audit,{type,releaseId,proofId,continuity:pending,workbook,
        ...(proof.protectedActivationRecordDigest?{protectedActivationRecordDigest:proof.protectedActivationRecordDigest}:{}),
        boundAt:stamp()});
      return {type,replayed:false};
    });
  }
  async function abortBeforeActivation({actor,releaseId,expectedRevision}) {
    const approval=await authorizeRelease(actor,releaseId);
    need(approval?.releaseId===releaseId,'RELEASE_ACCEPTANCE_REQUIRED');
    return db.runTransaction(async tx=>{
      const [state,published]=await tx.getAll(control,manifest);
      const data=state.data();
      need(mode(data)==='draining'&&data.releaseId===releaseId&&data.revision===expectedRevision&&(!published.exists||published.data()?.sequence===data.restoredSequence),'CUTOVER_ROLLBACK_REQUIRES_RECONCILIATION');
      const revision=expectedRevision+1;
      tx.update(control,{mode:'legacy',revision,abortedAt:stamp()});
      tx.set(clientMode,{mode:'legacy',revision});
      return {mode:'legacy',revision};
    });
  }
  async function restoreLegacy({actor,releaseId,expectedRevision,recoveryId}) {
    const approval=await authorizeRelease(actor,releaseId);
    need(approval?.releaseId===releaseId&&approval.legacyExecutorsReconciled===true,'RELEASE_ROLLBACK_NOT_AUTHORIZED');
    need(UUID.test(recoveryId||''),'INVALID_RECOVERY_ID');
    return db.runTransaction(async tx=>{
      const [state,o,w,published,proof,pendingCanonical]=await tx.getAll(control,legacy,editFence,manifest,db.doc('scheduleImportCutoverRecovery/'+recoveryId),canonicalIntent);
      need(!pendingCanonical.exists,'CANONICAL_WRITE_RECONCILIATION_REQUIRED');
      const data=state.data(), evidence=proof.data();
      need(mode(data)==='versioned'&&data.releaseId===releaseId&&data.revision===expectedRevision&&noLease(o.data()),'CUTOVER_STATE_CHANGED');
      need(evidence?.releaseId===releaseId&&evidence.verified===true&&evidence.editSequence===w.data()?.sequence&&
        evidence.manifestSequence===published.data()?.sequence&&HASH.test(evidence.digest||''),'LEGACY_RECOVERY_READBACK_REQUIRED');
      if(published.data()?.continuity&&Object.keys(published.data().continuity).length){
        need(evidence.revision===expectedRevision&&published.updateTime?.isEqual(evidence.manifestUpdateTime)&&evidence.evidence&&
          ['staff/employees','staff/settings','personnel/personnelFiles','personnel/settings'].every(key=>
            Number.isSafeInteger(evidence.evidence[key]?.count)&&HASH.test(evidence.evidence[key]?.digest||'')),
          'CONTINUITY_RECOVERY_READBACK_REQUIRED');
      }
      if(evidence.manifestUpdateTime){
        need(published.updateTime?.isEqual(evidence.manifestUpdateTime),'LEGACY_RECOVERY_READBACK_REQUIRED');
      }
      const revision=expectedRevision+1;
      tx.set(provider,{unifiedEnabled:false,automatic:false},{merge:true});
      tx.set(legacy,{enabled:data.legacyProviderState.oneDrive},{merge:true});
      tx.set(drive,{autoEnabled:data.legacyProviderState.googleDrive},{merge:true});
      tx.update(control,{mode:'legacy',revision,recoveryId,restoredSequence:published.data().sequence,restoredAt:stamp()});
      tx.set(clientMode,{mode:'legacy',revision});
      stageDashboardPublicationSignals({tx,db,admin,now:now()});
      return {mode:'legacy',revision};
    });
  }
  return {startDrain,activate,bindContinuityBaseline,abortBeforeActivation,restoreLegacy};
}
module.exports={createCutoverControl};

