'use strict';
const {createHash}=require('node:crypto');
const {scopeKey}=require('./versionedFreshnessFence.cjs');

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const HASH=/^[a-f0-9]{64}$/;

function createManualAcceptance({db,admin,privateBlobStore,assertCurrentUploadAccess}) {
  return async ({scope,actor,id,bytes,fileName,sha256,contentHash})=>{
    await assertCurrentUploadAccess(actor,scope);
    if(!actor?.id||!HASH.test(id||'')||!HASH.test(contentHash||'')||
       !Buffer.isBuffer(bytes)||sha(bytes)!==sha256)throw Error('MANUAL_ACCEPTANCE_IDENTITY_INVALID');
    const key=scopeKey(scope);
    const path='unifiedWorkbookInput/manual/'+key+'/'+id;
    const source=db.doc('scheduleImportFreshness/'+key);
    const ref=source.collection('manualAcceptances').doc(id);
    const read=async()=>{
      const prior=(await ref.get()).data();
      if(!prior)return null;
      if(prior.sha256!==sha256||prior.contentHash!==contentHash||prior.actorId!==actor.id) {
        throw Error('MANUAL_ACCEPTANCE_CONFLICT');
      }
      return {status:prior.status,acceptanceId:id,acceptedAt:prior.acceptedAt,sha256};
    };
    const prior=await read();
    if(prior)return prior;
    // Blob storage uses a create-only generation precondition and checks the
    // exact digest when reconciling a previous upload or a lost response.
    const blob=await privateBlobStore.storeCreateOnly(path,bytes,sha256);
    if(blob?.sha256!==sha256||!blob.generation)throw Error('MANUAL_ACCEPTANCE_BLOB_UNCONFIRMED');
    await db.runTransaction(async tx=>{
      const [priorReceipt, sourceState]=await tx.getAll(ref,source);
      const saved=priorReceipt.data();
      if(saved) {
        if(saved.sha256!==sha256||saved.contentHash!==contentHash||saved.actorId!==actor.id)throw Error('MANUAL_ACCEPTANCE_CONFLICT');
        return;
      }
      const sequence=sourceState.data()?.manualAcceptanceSequence ?? 0;
      if(!Number.isSafeInteger(sequence)||sequence<0||sequence>=Number.MAX_SAFE_INTEGER)throw Error('MANUAL_ACCEPTANCE_SEQUENCE_INVALID');
      tx.set(source,{manualAcceptanceSequence:sequence+1},{merge:true});
      tx.create(ref,{...scope,status:'accepted',acceptanceId:id,actorId:actor.id,fileName,sha256,contentHash,
        blob:{path,generation:String(blob.generation)},acceptedAt:admin.firestore.FieldValue.serverTimestamp()});
    });
    const confirmed=await read();
    if(!confirmed?.acceptedAt)throw Error('MANUAL_ACCEPTANCE_UNCONFIRMED');
    return confirmed;
  };
}
module.exports={createManualAcceptance};
