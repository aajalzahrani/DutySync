'use strict';
const {DUAL,policy}=require('./providerPolicy.cjs');
const {verifyEmptySuccessor}=require('./officialPeriodRollover.cjs');
const {randomUUID}=require('node:crypto');
const {scopeKey,createFreshnessFence,recordUnchangedFreshness}=require('./versionedFreshnessFence.cjs');
const {createVersionedImportStore,requireType}=require('./versionedScheduleStore.js');
const {preparePlanBaselinePublication}=require('./planBaselinePublication.cjs');
const {prepareVersionedWorkbook,readback}=require('./versionedCanonicalImport.js');

function createVersionedPorts({db,admin,importers,lease,verifyCoherentReaders,probeSources,validate,readWorkbook,sourcePolicy=DUAL}) {
  sourcePolicy=policy(sourcePolicy);
  const store=createVersionedImportStore({db,admin,preparePlanBaseline:preparePlanBaselinePublication,verifyFreshness:createFreshnessFence(db),
    validatePublish:(prepared,result)=>readback({db,admin,prepared,result})});
  const settingsRef=db.doc('settings/oneDriveScheduleSync');
  const scopeRef=scope=>db.doc('scheduleImportFreshness/'+scopeKey(scope));
  const receiptRef=(scope,id)=>scopeRef(scope).collection('receipts').doc(id);
  const pendingRef=scope=>scopeRef(scope).collection('control').doc('pending');
  const stamp=()=>admin.firestore.FieldValue.serverTimestamp();

  async function readCommit(scope,id) {
    const receipt=(await receiptRef(scope,id).get()).data();
    if(!receipt)return null;
    return {status:receipt.status==='unchanged'?'unchanged':'imported',revision:receipt.revision,version:receipt.version};
  }
  return {
    sourcePolicy,
    async withScopeLease(scope,run) {
      const jobId='unified_'+randomUUID();
      const held=await lease.acquire({db,admin,settingsRef,jobId,rosterType:scope.type,statusNeutral:true});
      if(!held.acquired)return {status:'busy'};
      try {return await run({id:jobId,readersVerified:await verifyCoherentReaders(scope)});}
      finally {await lease.release({db,admin,settingsRef,jobId});}
    },
    async reconcilePending(scope, held) {
      const ref=pendingRef(scope);
      return db.runTransaction(async tx=>{
        const [intent, lock]=await tx.getAll(ref,settingsRef);
        const pending=intent.data();
        if(!pending)return null;
        if(!held?.id||lock.data()?.importLockJobId!==held.id||
           !(lock.data()?.importLockUntil?.toMillis()>Date.now()))throw Error('IMPORT_RECOVERY_LEASE_REQUIRED');
        const receipt=(await tx.get(receiptRef(scope,pending.operationId))).data();
        if(receipt){
          tx.delete(ref);
          return {status:receipt.status==='unchanged'?'unchanged':'imported',revision:receipt.revision,version:receipt.version};
        }
        // A different active lease fences the earlier publisher inside either
        // commit transaction. A consistent missing receipt proves no publish.
        if(pending.leaseId&&pending.leaseId!==held.id){
          tx.delete(ref);
          return null;
        }
        return {status:'commit_pending',operationId:pending.operationId};
      });
    },
    async readActive(scope) {
      const manifest=await store.getManifest();
      const current=manifest?.workbooks?.[scope.type];
      const freshness=current?.latestEvidence||current?.freshness;
      const generation=manifest?.families?.[requireType(scope.type)]?.version;
      if(manifest?.continuity?.[scope.type])return {generation,continuityBaselineUnknown:true};
      if(freshness&&freshness.year===scope.year&&freshness.period===scope.period) {
        return {...freshness,generation};
      }
      const baseline=(await scopeRef(scope).get()).data()?.approvedBaseline;
      if(baseline)return {...baseline,generation};
      if(generation&&await verifyEmptySuccessor({db,read:ref=>ref.get(),scope,manifest,priorFreshness:freshness})){
        return {generation,emptySuccessorVerified:true};
      }
      return generation?{generation}:null;
    },
    async inspectAll(scope,validated) {
      // probeSources reads current authoritative metadata and records the
      // complete scoped snapshot. It must fail closed on missing connectors.
      const snapshot=await probeSources(scope,validated);
      const stored=(await scopeRef(scope).get()).data();
      if(!snapshot?.epoch||stored?.epoch!==snapshot.epoch||policy(stored.providerPolicy)!==sourcePolicy||policy(snapshot.providerPolicy)!==sourcePolicy)throw Error('FRESHNESS_SOURCE_SNAPSHOT_UNVERIFIED');
      return {epoch:stored.epoch,providerPolicy:sourcePolicy,observations:stored.observations};
    },
    validate,
    get coherentActivationVerified(){return true;},
    async prepareIsolated(scope,winner,held) {
      if(!held.readersVerified)throw Error('COMPATIBLE_READERS_UNVERIFIED');
      const workbook=await readWorkbook(scope,winner);
      if(workbook?.source!==winner.source||workbook?.rosterType!==scope.type)throw Error('FRESHNESS_WORKBOOK_IDENTITY_CHANGED');
      const expectedVersion=(await store.getManifest())?.families?.[requireType(scope.type)]?.version;
      const outcome=await prepareVersionedWorkbook({admin,store,importers,expectedVersion,leaseId:held.id,workbook});
      if(outcome.replayed||outcome.prepared.workbookHash!==winner.sha256)throw Error('FRESHNESS_WORKBOOK_IDENTITY_CHANGED');
      return outcome;
    },
    async commitIfCurrent(scope,{operationId,expectedGeneration,lease:held,winner,prepared,unchanged,sourceEpoch}) {
      if(!held.readersVerified||!sourceEpoch)throw Error('FRESHNESS_COMMIT_PRECONDITIONS_FAILED');
      const intent=pendingRef(scope);
      await intent.create({operationId,leaseId:held.id,createdAt:stamp()});
      let result;
      try {
        if(unchanged) {
          result=await recordUnchangedFreshness({db,admin,scope,expectedVersion:expectedGeneration,
            expectedEpoch:sourceEpoch,leaseId:held.id,winner,operationId});
        } else {
          if(prepared.prepared.baseVersion!==expectedGeneration)throw Error('FRESHNESS_ACTIVE_GENERATION_CHANGED');
          const published=await store.publish(prepared.prepared,prepared.result,{scope,operationId,
            expectedEpoch:sourceEpoch,revision:winner.revision,freshnessAt:winner.freshnessAt});
          result={status:'imported',version:published.version,result:published.result};
        }
      } catch(error) {
        if ([4,14,'DEADLINE_EXCEEDED','UNAVAILABLE'].includes(error?.code)) throw error;
        if(error?.message==='PERSONNEL_REVIEW_PUBLICATION_SOURCE_CHANGED'&&prepared?.prepared){
          await store.abandonPersonnelReviewRace(prepared.prepared);
        }
        if(error?.message==='STAFF_DIRECTORY_PUBLICATION_SOURCE_CHANGED'&&prepared?.prepared){
          await store.abandonStaffDirectoryRace(prepared.prepared);
        }
        await intent.delete();
        throw error;
      }
      await intent.delete();
      return result;
    },
    readCommit,
  };
}
module.exports={createVersionedPorts};

