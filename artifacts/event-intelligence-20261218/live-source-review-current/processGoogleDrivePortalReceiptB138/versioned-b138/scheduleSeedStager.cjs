'use strict';

const {createHash,randomUUID}=require('node:crypto');
const {createBoundedBatchWriter}=require('./rosterImportBatchWriter');
const {FAMILY_COLLECTIONS,SOURCE_SETTINGS}=require('./versionedScheduleStore');
const {reconcileSeedCollection}=require('./scheduleSeedShadowReconciliation.cjs');
const {replayPersonnelPolicyToLegacy}=require('./personnelPolicyReconciliation.cjs');
const types={cc:'roster',gc:'roster',ambulatory:'roster',admin:'roster',staff_data:'staff',personnel_file:'personnel'};
const HASH=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const DIRECTORY_TYPES=new Set(['staff_data','personnel_file']);

function stable(data) {
  if (data===null) return ['null'];
  if (typeof data==='number') return ['number',Object.is(data,-0)?'-0':String(data)];
  if (typeof data==='boolean'||typeof data==='string') return [typeof data,data];
  if (Buffer.isBuffer(data)||data instanceof Uint8Array)return ['bytes',Buffer.from(data).toString('base64')];
  if (Array.isArray(data)) return ['array',data.map(stable)];
  if (data?.constructor?.name==='Timestamp')return ['timestamp',data.seconds,data.nanoseconds];
  if (data instanceof Date)return ['date',data.toISOString()];
  if (data?.constructor?.name==='GeoPoint')return ['point',data.latitude,data.longitude];
  if (data?.constructor?.name==='DocumentReference')return ['ref',data.firestore.projectId,data.firestore.databaseId,data.path];
  if (data?.constructor?.name==='VectorValue')return ['vector',data.toArray().map(stable)];
  requireState(data&&[Object.prototype,null].includes(Object.getPrototypeOf(data)),'SEED_UNSUPPORTED_FIRESTORE_VALUE');
  return ['map',Object.keys(data).sort().map(key=>[key,stable(data[key])])];
}
function requireState(ok,code){if(!ok)throw Object.assign(Error(code),{code});}
function directoryActivation(record) {
  const id=record?.importId||record?.lastWorkbookActivationId;
  if(typeof id==='string'&&id)return {id};
  const time=record?.lastSyncAt;
  if(time?.constructor?.name==='Timestamp')return {seconds:time.seconds,nanoseconds:time.nanoseconds};
  return null;
}
function createSeedStager({db,admin,authorizeSeed,resolveWorkbookBindings,allowContinuityOnly=false,now=Date.now}) {
  const control=db.doc('scheduleImportCutover/current');
  const edits=db.doc('scheduleOperationalEdits/current');
  const importLease=db.doc('settings/oneDriveScheduleSync');
  const stamps=()=>admin.firestore.FieldValue.serverTimestamp();
  async function* ordered(query) {
    const source=query.orderBy(admin.firestore.FieldPath.documentId()).limit(100);
    let last;
    do {
      const snapshot=await (last?source.startAfter(last):source).get();
      for(const doc of snapshot.docs)yield doc;
      last=snapshot.size===100?snapshot.docs.at(-1):null;
    }while(last);
  }
  function loadBase(family,collection) {
    const ref=db.collection(collection);
    return collection==='settings'?ref.where(admin.firestore.FieldPath.documentId(),'==',SOURCE_SETTINGS[family]):ref;
  }
  const note=(family,collection,doc)=>JSON.stringify([family,collection,doc.id,stable(doc.data())])+'\n';
  function captureFence(state,watermark,lease,{releaseId,expectedRevision,editSequence}) {
    requireState(state?.mode==='draining'&&state.releaseId===releaseId&&state.revision===expectedRevision&&
      state.windowEnd>now()&&Number.isSafeInteger(watermark?.sequence)&&
      watermark.sequence===(editSequence??watermark.sequence)&&!(lease?.importLockUntil?.toMillis()>now()),
      'SEED_EDIT_OR_LEASE_CHANGED');
  }
  function guardedStageWriter(destination,family,{releaseId,expectedRevision,editSequence,id}) {
    return createBoundedBatchWriter({db:{batch(){
      const writes=[];
      return {
        set(ref,data,options){writes.push(tx=>options===undefined?tx.set(ref,data):tx.set(ref,data,options));},
        delete(ref){writes.push(tx=>tx.delete(ref));},
        commit(){return db.runTransaction(async tx=>{
          const [latest,liveEdits,lock,target]=await tx.getAll(control,edits,importLease,destination);
          captureFence(latest.data(),liveEdits.data(),lock.data(),{releaseId,expectedRevision,editSequence});
          requireState(target.data()?.status==='building'&&target.data()?.family===family&&target.data()?.seedId===id,
            'SEED_STAGE_WRITE_FENCE_CHANGED');
          for(const write of writes)write(tx);
        });}
      };
    }}});
  }
  async function seed({actor,releaseId,expectedRevision,shadowVersions}) {
    const acceptance=await authorizeSeed(actor,releaseId);
    requireState(acceptance?.releaseId===releaseId&&acceptance.legacyWriterFencingVerified===true,'SEED_WRITE_FENCE_UNVERIFIED');
    const [state,watermark,lease]=await db.getAll(control,edits,importLease);
    const start=state.data(),editSequence=watermark.data()?.sequence;
    captureFence(start,watermark.data(),lease.data(),{releaseId,expectedRevision,editSequence});
    const verifiedWorkbookBindings=await resolveWorkbookBindings({releaseId,editSequence});
    const requestedShadow=shadowVersions!==undefined;
    const seedApproval=acceptance.shadowSeed;
    const requiredFamilies=Object.keys(FAMILY_COLLECTIONS);
    if(requestedShadow) {
      requireState(shadowVersions&&typeof shadowVersions==='object'&&
        Object.keys(shadowVersions).length===requiredFamilies.length&&
        new Set(Object.values(shadowVersions)).size===requiredFamilies.length&&
        requiredFamilies.every(family=>UUID.test(shadowVersions[family]||'')&&shadowVersions[family]===seedApproval?.versions?.[family])&&
        UUID.test(seedApproval?.id||''), 'SEED_SHADOW_NOT_AUTHORIZED');
    }
    const id=requestedShadow?seedApproval.id:randomUUID();
    const seedRef=db.doc('scheduleImportCutoverSeeds/'+id);
    function publishedResponse(snapshot){
      const prior=snapshot?.data();
      if(!snapshot?.exists)return null;
      requireState(prior.releaseId===releaseId&&prior.editSequence===editSequence&&prior.readbackVerified===true&&
        HASH.test(prior.digest||'')&&(!requestedShadow||requiredFamilies.every(family=>prior.families?.[family]===shadowVersions[family])),
        'SEED_PRIOR_RESULT_CHANGED');
      return {seedId:id,editSequence,digest:prior.digest,counts:prior.counts,reconciledChanges:prior.reconciledChanges};
    }
    const previous=await seedRef.get();
    if(previous.exists)return publishedResponse(previous);
    const families={},workbooks={},continuity={},counts={},familyDigests={},reconciledChanges={};
    for(const [family,collections] of Object.entries(FAMILY_COLLECTIONS)){
      const generation=requestedShadow?shadowVersions[family]:randomUUID();
      families[family]=generation;
      const destination=db.doc('scheduleDatasets/'+generation);
      if(requestedShadow) {
        await db.runTransaction(async tx=>{
          const [latest,liveEdits,lock,stage]=await tx.getAll(control,edits,importLease,destination);
          captureFence(latest.data(),liveEdits.data(),lock.data(),{releaseId,expectedRevision,editSequence});
          const data=stage.data();
          requireState(data?.family===family&&data.shadowSourceReadTime?.constructor?.name==='Timestamp'&&
            (data.status==='shadow_verification_only'||(data.status==='building'&&data.seedId===id&&
              data.shadowReleaseId===releaseId&&data.shadowEditSequence===editSequence)),
            'SEED_SHADOW_OWNERSHIP_CHANGED');
          if(data.status==='shadow_verification_only') {
            tx.update(destination,{seedId:id,status:'building',shadowReleaseId:releaseId,
              shadowEditSequence:editSequence,startedAt:stamps()});
          }
        });
      } else {
        await destination.create({family,seedId:id,status:'building',startedAt:stamps()});
      }
      const writer=guardedStageWriter(destination,family,{releaseId,expectedRevision,editSequence,id});
      const written=createHash('sha256'),verifiedSource=createHash('sha256'),readback=createHash('sha256');
      for(const collection of collections) {
        let copied=0,confirmed=0;
        const stagedCollection=destination.collection(collection);
        const source=ordered(loadBase(family,collection));
        async function* fingerprintedSource(){
          for await(const doc of source){
            written.update(note(family,collection,doc));
            yield doc;
          }
        }
        const {count,changes}=await reconcileSeedCollection({
          source:fingerprintedSource(),target:ordered(stagedCollection),writer,
          targetRef:docId=>stagedCollection.doc(docId),digestRow:doc=>note(family,collection,doc),
        });
        reconciledChanges[family+'/'+collection]=changes;
        for await(const doc of ordered(loadBase(family,collection))){
          verifiedSource.update(note(family,collection,doc));
          confirmed++;
        }
        for await(const doc of ordered(destination.collection(collection))){
          readback.update(note(family,collection,doc));
          copied++;
        }
        requireState(count===copied&&count===confirmed,'SEED_COLLECTION_COUNT_CHANGED');
        counts[family+'/'+collection]=count;
      }
      const digest=written.digest('hex');
      requireState(digest===verifiedSource.digest('hex')&&digest===readback.digest('hex'),'SEED_READBACK_CHANGED');
      familyDigests[family]=digest;
    }
    const digest=createHash('sha256').update(JSON.stringify([familyDigests,counts])).digest('hex');
    for(const [type,family] of Object.entries(types)){
      const binding=verifiedWorkbookBindings?.[type];
      const generation=db.doc('scheduleDatasets/'+families[family]);
      if(binding?.uploadDocumentId!==undefined)requireState(family==='roster'&&new RegExp('^'+type+'_20[0-9]{2}_p(?:[1-9]|10)$').test(binding.uploadDocumentId),'SEED_WORKBOOK_SCOPE_INVALID');
      const record=family==='roster'?generation.collection('rosterUploads').doc(binding?.uploadDocumentId||type):generation.collection('settings').doc(SOURCE_SETTINGS[family]);
      const imported=(await record.get()).data();
      const activation=directoryActivation(imported);
      if(binding?.historicalSourceUnavailable===true&&binding.verified!==true){
        requireState(allowContinuityOnly&&DIRECTORY_TYPES.has(type)&&acceptance.continuityOnlyTypes?.includes(type)&&
          activation&&JSON.stringify(stable(activation))===JSON.stringify(stable(binding.activeActivation??null)),
          'SEED_CONTINUITY_NOT_AUTHORIZED_OR_ACTIVATION_CHANGED');
        continuity[type]={proof:'active_dataset_readback_v1',status:'source_baseline_unknown',version:families[family],
          datasetDigest:familyDigests[family],activation};
        continue;
      }
      requireState(binding?.verified===true&&binding.evidenceType&&binding.source===(imported?.source||imported?.lastSource||imported?.lastSyncSource)&&
        HASH.test(binding.workbookHash||'')&&binding.activationId&&
        (imported.importId||imported.lastWorkbookActivationId||imported.lastSyncAt?.toDate().toISOString())===binding.activationId&&
        (family!=='roster'||imported.sourceWorkbookSha256===binding.workbookHash),'SEED_WORKBOOK_BINDING_UNVERIFIED');
      workbooks[type]={workbookHash:binding.workbookHash,activationId:binding.activationId,version:families[family],...(binding.freshness?{freshness:binding.freshness}:{})};
    }
    try { await db.runTransaction(async tx=>{
      const generations=Object.entries(families);
      const [latest,liveEdits,lock,...staged]=await tx.getAll(control,edits,importLease,
        ...generations.map(([,version])=>db.doc('scheduleDatasets/'+version)));
      captureFence(latest.data(),liveEdits.data(),lock.data(),{releaseId,expectedRevision,editSequence});
      for(const [i,[family]] of generations.entries()){
        requireState(staged[i].data()?.status==='building'&&staged[i].data()?.seedId===id,'SEED_STAGE_CHANGED');
        tx.update(staged[i].ref,{status:'seeded',datasetDigest:familyDigests[family],proofDigest:familyDigests[family],
          workbookEntries:Object.fromEntries(Object.entries(workbooks).filter(([type])=>types[type]===family)),
          continuityEntries:Object.fromEntries(Object.entries(continuity).filter(([type])=>types[type]===family)),
          verifiedAt:stamps()});
      }
      tx.create(seedRef,{releaseId,editSequence,digest,families,workbooks,continuity,familyDigests,counts,
        readbackVerified:true,reconciledChanges,createdAt:stamps()});
    }); } catch(error) {
      const prior=publishedResponse(await seedRef.get());
      if(!prior||prior.digest!==digest)throw error;
      return prior;
    }
    return {seedId:id,editSequence,digest,counts,reconciledChanges};
  }
  async function verifyLegacyRecovery({actor,releaseId,expectedRevision}) {
    const acceptance=await authorizeSeed(actor,releaseId);
    requireState(acceptance?.releaseId===releaseId&&acceptance.recoveryWriterFencingVerified===true,
      'RECOVERY_WRITE_FENCE_UNVERIFIED');
    const head=db.doc('scheduleImportManifests/current');
    const [state,manifest,watermark,lease]=await db.getAll(control,head,edits,importLease);
    const active=manifest.data(),editSequence=watermark.data()?.sequence;
    const confirm=(controlDoc,headDoc,editDoc,leaseDoc)=>{
      requireState(controlDoc.data()?.mode==='versioned'&&controlDoc.data().releaseId===releaseId&&
        controlDoc.data().revision===expectedRevision&&headDoc.updateTime?.isEqual(manifest.updateTime)&&
        editDoc.data()?.sequence===editSequence&&Number.isSafeInteger(editSequence)&&
        !(leaseDoc.data()?.importLockUntil?.toMillis()>now()),'RECOVERY_FENCE_CHANGED');
    };
    confirm(state,manifest,watermark,lease);
    const evidence={};
    for(const [family,collections] of Object.entries(FAMILY_COLLECTIONS)){
      const generation=active?.families?.[family]?.version;
      requireState(typeof generation==='string'&&/^[a-f0-9-]{36}$/.test(generation),'RECOVERY_GENERATION_MISSING');
      const committed=db.doc('scheduleDatasets/'+generation);
      requireState((await committed.get()).data()?.status==='committed','RECOVERY_GENERATION_MISSING');
      for(const collection of collections){
        const digest=async query=>{
          const hash=createHash('sha256');
          let count=0;
          for await(const doc of ordered(query)){hash.update(note(family,collection,doc));count++;}
          return {count,digest:hash.digest('hex')};
        };
        const [current,readback]=await Promise.all([digest(committed.collection(collection)),digest(loadBase(family,collection))]);
        requireState(current.count===readback.count&&current.digest===readback.digest,'RECOVERY_LEGACY_CONTENT_NOT_RECONCILED');
        evidence[family+'/'+collection]=current;
      }
    }
    const digest=createHash('sha256').update(JSON.stringify(evidence)).digest('hex');
    const ref=db.doc('scheduleImportCutoverRecovery/'+randomUUID());
    await db.runTransaction(async tx=>{
      confirm(...await tx.getAll(control,head,edits,importLease));
      tx.create(ref,{releaseId,revision:expectedRevision,manifestSequence:active.sequence,editSequence,
        manifestUpdateTime:manifest.updateTime,verified:true,digest,evidence,verifiedAt:stamps()});
    });
    return {recoveryId:ref.id,digest};
  }
  async function recoverLegacyPersonnelPolicy({actor,releaseId,expectedRevision}){
    const acceptance=await authorizeSeed(actor,releaseId);
    requireState(acceptance?.releaseId===releaseId&&acceptance.recoveryWriterFencingVerified===true&&
      acceptance.personnelPolicyRecoveryVerified===true,'RECOVERY_WRITE_FENCE_UNVERIFIED');
    const head=db.doc('scheduleImportManifests/current');
    const [state,manifest,watermark,lease]=await db.getAll(control,head,edits,importLease);
    const generation=manifest.data()?.families?.personnel?.version;
    const {rosterJournalStartSequence:from,sequence:through}=watermark.data()||{};
    function confirm(stateDoc,headDoc,editDoc,leaseDoc){
      const data=stateDoc.data();
      requireState(data?.mode==='versioned'&&data.releaseId===releaseId&&data.revision===expectedRevision&&
        headDoc.updateTime?.isEqual(manifest.updateTime)&&editDoc.data()?.sequence===through&&
        editDoc.data()?.rosterJournalStartSequence===from&&!(leaseDoc.data()?.importLockUntil?.toMillis()>now()),
        'RECOVERY_FENCE_CHANGED');
    }
    confirm(state,manifest,watermark,lease);
    return replayPersonnelPolicyToLegacy({db,admin,from,through,generation,
      verifyFence:async tx=>confirm(...await tx.getAll(control,head,edits,importLease))});
  }
  return {seed,verifyLegacyRecovery,recoverLegacyPersonnelPolicy};
}
module.exports={createSeedStager};

