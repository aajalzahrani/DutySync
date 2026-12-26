'use strict';

const {isDeepStrictEqual}=require('node:util');
const {candidateEvidence,parseInstant}=require('./workbookFreshness.cjs');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash=/^[a-f0-9]{64}$/;
const directoryTypes=new Set(['staff_data','personnel_file']);
const mismatch=()=>Error('CONTINUITY_BASELINE_PROOF_MISMATCH');

function createProtectedContinuityEvidence({db,validateWorkbookRevision}){
  if(typeof validateWorkbookRevision!=='function')throw Error('CONTINUITY_PROVIDER_VERIFICATION_REQUIRED');
  return async function prepare({proofId,releaseId,type,pending}){
    if(!uuid.test(proofId||'')||typeof releaseId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(releaseId)||
      !directoryTypes.has(type)||!pending||!uuid.test(pending.version||''))throw mismatch();
    const ref=db.doc('scheduleImportCutoverEvidence/'+releaseId+'/workbookActivationLinks/'+proofId);
    const snapshot=await ref.get();
    const link=snapshot.data();
    if(link?.schema!==1||link.status!=='verified'||link.kind!=='original_activation_link'||
      link.type!==type||link.releaseId!==releaseId||link.generation!==pending.version||
      link.datasetDigest!==pending.datasetDigest||!hash.test(link.datasetDigest||'')||
      !isDeepStrictEqual(link.activation,pending.activation)||!hash.test(link.protectedActivationRecordDigest||''))throw mismatch();
    const scope={type,year:null,period:null};
    const evidence=link.evidence;
    const claimed=candidateEvidence(evidence,evidence?.source,scope);
    if(claimed.validation!=='valid')throw mismatch();
    // The qualified provider reader fetches the pinned revision and checks raw
    // bytes before parsing. A stored metadata row alone cannot release the hold.
    const verified=await validateWorkbookRevision(scope,evidence);
    if(verified?.validation!=='valid'||verified.source!==claimed.source||verified.revision!==claimed.revision||
      verified.sha256!==claimed.sha256||parseInstant(verified.freshnessAt).utc!==claimed.utc||
      !hash.test(verified.contentHash||'')||(evidence.contentHash&&evidence.contentHash!==verified.contentHash))throw mismatch();
    return async (tx,current)=>{
      if(!isDeepStrictEqual(current,pending))throw mismatch();
      const latest=await tx.get(ref);
      if(!latest.updateTime?.isEqual(snapshot.updateTime))throw mismatch();
      return {independentlyVerified:true,datasetDigest:link.datasetDigest,activation:link.activation,
        protectedActivationRecordDigest:link.protectedActivationRecordDigest,
        evidence:{...evidence,contentHash:verified.contentHash}};
    };
  };
}

module.exports={createProtectedContinuityEvidence};
