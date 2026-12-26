'use strict';
// P02-V4 isolated publisher. Never export as client callable. Its adapter must
// be invoked only by trusted server import orchestration after source sealing.
// A new generation is written privately, read back, then a SINGLE Firestore
// transaction switches the ready manifest pointer. No partial generation is ready.
const {planVerifiedIndex}=require('./newEventSearchSourceGate');
const {sortedJson}=require('./newEventRosterEvidenceV2');
const crypto=require('node:crypto');
function digest(x){return crypto.createHash('sha256').update(sortedJson(x)).digest('hex');}
function fail(code){const e=Error('index_generation_blocked');e.code=code;throw e;}
function validEpoch(epoch){return typeof epoch==='string'&&/^[A-Za-z0-9_-]{12,100}$/.test(epoch);}
function createIndexGenerationPublisher({db,readTrustedSource,verifyCertifiedSeal,promoteSource,now=Date.now,batchSize=200}) {
  if (!db||typeof readTrustedSource!=='function'||typeof verifyCertifiedSeal!=='function'
    || !Number.isSafeInteger(batchSize)||batchSize<1||batchSize>300)throw Error('publisher_dependencies_required');
  return async function stageAndPromote({scopeKey='event_global',epoch}={}) {
    if(scopeKey!=='event_global'||!validEpoch(epoch))fail('invalid_scope_epoch');
    // Evidence is produced by the trusted import pipeline, NOT by a client.
    const input=await readTrustedSource({scopeKey});
    if(!input||verifyCertifiedSeal(input.seal,input.sourceProof,input.workforce)!==true)fail('unsealed_source');
    const plan=planVerifiedIndex({workforce:input.workforce,sourceProof:input.sourceProof,scopeKey,epoch});
    if(!plan.ready || !plan.manifest)fail('source_incomplete');
    const revisionId=String(input.seal?.revisionId||'');
    const sourceVersion=String(input.seal?.sourceVersion||'');
    if(!/^[A-Za-z0-9_-]{12,100}$/.test(revisionId)||!sourceVersion)fail('unversioned_source');
    const sealDigest=digest(input.seal);
    const stageRef=db.collection('newEventSearchStageGenerations').doc(epoch);
    const manifestRef=db.collection('newEventEmployeeSearchManifests').doc(scopeKey);
    const revisionRef=db.collection('newEventSearchSourceRevisions').doc(revisionId);
    // Reject staging if a different protected revision is not ready.
    const revision=await revisionRef.get();
    if(!revision.exists||revision.data()?.certified!==true
      ||revision.data()?.sourceVersion!==sourceVersion||revision.data()?.sealDigest!==sealDigest)fail('source_revision_unverified');
    const existing=await stageRef.get();
    if(existing.exists)fail('epoch_already_used');
    const rows=plan.entries.sort((a,b)=>a.id.localeCompare(b.id,'en'));
    const generationDigest=digest(rows);
    await stageRef.create({scopeKey,epoch,status:'staged',complete:false,sourceVersion,
      sourceRevisionId:revisionId,sealDigest,generationDigest,plannedRows:rows.length});
    // Partial writes are safe: search only follows READY manifest pointer.
    for(let i=0;i<rows.length;i+=batchSize) {
      const batch=db.batch();
      for(const row of rows.slice(i,i+batchSize)) {
        batch.create(db.collection('newEventEmployeeSearchEntries').doc(row.id),row);
      }
      await batch.commit();
    }
    // Read back all entries, NOT just a count or a random sample.
    const observed=[];
    for(const row of rows) {
      const snap=await db.collection('newEventEmployeeSearchEntries').doc(row.id).get();
      if(!snap.exists||digest(snap.data())!==digest(row))fail('entry_readback_mismatch');
      observed.push(snap.data());
    }
    if(digest(observed)!==generationDigest)fail('generation_digest_mismatch');
    // Re-resolve from the protected importer before promotion, which rejects
    // changed/incomplete source even if the stage was initially valid.
    const latest=await readTrustedSource({scopeKey});
    if(!latest||verifyCertifiedSeal(latest.seal,latest.sourceProof,latest.workforce)!==true
      ||digest(latest.seal)!==sealDigest)fail('source_changed_during_build');
    await db.runTransaction(async(tx)=>{
      const latestRevision=await tx.get(revisionRef);
      const current=await tx.get(manifestRef);
      const stage=await tx.get(stageRef);
      if(!latestRevision.exists||latestRevision.data()?.certified!==true
        ||latestRevision.data()?.sourceVersion!==sourceVersion||latestRevision.data()?.sealDigest!==sealDigest
        || !stage.exists||stage.data()?.status!=='staged'||stage.data()?.generationDigest!==generationDigest
        || (current.exists && current.data()?.epoch===epoch))fail('atomic_promotion_blocked');
      if (promoteSource) await promoteSource(tx, input.seal);
      tx.set(manifestRef,{...plan.manifest,status:'ready',complete:true,
        publishedRows:rows.length,sourceRows:rows.length,rosterCertified:true,
        publishedAt:new Date(now()),sourceVersion,sourceRevisionId:revisionId,sealDigest,generationDigest});
      tx.update(stageRef,{status:'promoted',complete:true,promotedAt:new Date(now())});
    });
    return {status:'ready',scopeKey,epoch,publishedRows:rows.length,generationDigest};
  };
}
module.exports={createIndexGenerationPublisher};
