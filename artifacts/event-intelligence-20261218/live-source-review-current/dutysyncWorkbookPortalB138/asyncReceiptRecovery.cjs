'use strict';

const {randomUUID,randomInt}=require('node:crypto');
const {recoveryRef}=require('./asyncWorkbookQueue.cjs');
const maxAttempts=10;
const leaseMs=10*60*1000; // Exceeds the deployed receipt worker timeout (540 seconds).
const maxDelay=30*60*1000;

function classify(error) {
  const message=String(error?.message??'');
  const code=Number(error?.status??error?.code);
  if(code===429||/RATE_LIMIT|HTTP_429/.test(message))return {reason:'RATE_LIMIT'};
  if(code===503||/HTTP_503/.test(message))return {reason:'SERVICE_UNAVAILABLE'};
  if([401,403].includes(code)||/HTTP_(401|403)|PERMISSION_DENIED|GOOGLE_OWNER_(?:ACCOUNT_MISMATCH|CANONICAL_OWNER_UNVERIFIED|STAGING_ACL_UNVERIFIED)/.test(message))return {reason:'ACCESS_DENIED',permanent:true};
  if(/TIMEOUT|ECONNRESET|UNAVAILABLE/.test(message))return {reason:'NETWORK_ERROR'};
  if(/DIGEST|INTEGRITY|PROOF_CHANGED|PROOF_INVALID|RECEIPT_MISMATCH|WRITER_RESPONSE_UNVERIFIED/.test(message))return {reason:'INTEGRITY_ERROR',permanent:true};
  return {reason:'RECONCILIATION_REQUIRED'};
}
function retryAfter(value,now) {
  if(typeof value!=='string'&&typeof value!=='number')return 0;
  const delay=/^\d+$/.test(String(value))?Number(value)*1000:Date.parse(value)-now;
  return Number.isFinite(delay)&&delay>0?delay:0;
}
async function runQueuedDrive({db,id,advance,now=Date.now,jitter=randomInt}) {
  const task=recoveryRef(db,id);
  const ref=db.collection('scheduleWorkbookChannelReceipts').doc(id);
  const token=randomUUID();
  const claim=await db.runTransaction(async tx=>{
    const [row,pending]=await tx.getAll(ref,task);
    const current=row.data(),job=pending.data(),at=now();
    if(!job)return {status:'not_pending'};
    if(current?.status!=='ACCEPTED_PRIVATE'){
      // A terminal receipt can outlive an interrupted outbox cleanup. Never
      // remove a task while its remote canonical write still needs settlement.
      const intent=await tx.get(db.doc('scheduleImportFreshnessControl/canonicalWriteIntent'));
      if(['DRIVE_VERIFIED','SUPERSEDED'].includes(current?.status)&&
          intent.data()?.receiptId!==id&&!(job.leaseUntil>at))tx.delete(task);
      else if(['DRIVE_VERIFIED','SUPERSEDED'].includes(current?.status))
        tx.update(task,{nextAttemptAt:Math.max(job.leaseUntil||0,at+60000)});
      else if(!['DRIVE_VERIFIED','SUPERSEDED'].includes(current?.status))
        tx.update(task,{phase:'NEEDS_ATTENTION',reason:'RECONCILIATION_REQUIRED',nextAttemptAt:Number.MAX_SAFE_INTEGER,lastProgressAt:at});
      return {status:'not_pending'};
    }
    if(job.phase==='NEEDS_ATTENTION'){
      if(job.nextAttemptAt!==Number.MAX_SAFE_INTEGER)tx.update(task,{nextAttemptAt:Number.MAX_SAFE_INTEGER});
      return {status:'needs_attention'};
    }
    const freshlyDispatched=Number.isSafeInteger(current.recoveryAttempt)&&current.recoveryAttempt>0&&
      job.lastDispatchedRecoveryAttempt===current.recoveryAttempt&&job.lastClaimedRecoveryAttempt!==current.recoveryAttempt;
    if(job.leaseUntil>at||job.nextAttemptAt>at&&!freshlyDispatched||job.retryNotBefore>at)return {status:'deferred'};
    const attempts=job.attempts??0;
    if(!Number.isSafeInteger(attempts)||attempts<0)throw Error('GOOGLE_RECOVERY_STATE_INVALID');
    if(attempts>=maxAttempts){
      tx.update(task,{phase:'NEEDS_ATTENTION',reason:'RETRY_BUDGET_EXHAUSTED',lastProgressAt:at,nextAttemptAt:Number.MAX_SAFE_INTEGER});
      return {status:'needs_attention'};
    }
    const sequence=(job.attemptSequence??attempts)+1;
    if(!Number.isSafeInteger(sequence)||sequence<1)throw Error('GOOGLE_RECOVERY_STATE_INVALID');
    tx.create(task.collection('attempts').doc(String(sequence).padStart(16,'0')),
      {attemptSequence:sequence,budgetAttempt:attempts+1,startedAt:at,outcome:'CLAIMED'});
    tx.update(task,{attempts:attempts+1,attemptSequence:sequence,...(freshlyDispatched?{lastClaimedRecoveryAttempt:current.recoveryAttempt}:{}),leaseToken:token,leaseUntil:at+leaseMs,
      nextAttemptAt:at+leaseMs,phase:attempts?'RECOVERING':'PROCESSING',lastProgressAt:at});
    return {attempt:attempts+1,sequence};
  });
  if(claim.status)return claim;
  try {
    const renew=()=>db.runTransaction(async tx=>{
      const [receipt,snapshot]=await tx.getAll(ref,task);
      const current=snapshot.data(),at=now();
      if(receipt.data()?.status!=='ACCEPTED_PRIVATE'||current?.leaseToken!==token||current.leaseUntil<=at) {
        throw Error('lease_renewal_lost');
      }
      tx.update(task,{leaseUntil:at+leaseMs,nextAttemptAt:at+leaseMs,lastProgressAt:at});
    });
    const result=await advance({renew});
    if(['DRIVE_VERIFIED','SUPERSEDED'].includes(result?.status)){
      const receipt=(await ref.get()).data();
      if(!['DRIVE_VERIFIED','SUPERSEDED'].includes(receipt?.status))throw Error('GOOGLE_PRIVATE_RECOVERY_UNVERIFIED');
      await task.collection('attempts').doc(String(claim.sequence).padStart(16,'0')).update({outcome:receipt.status,finishedAt:now()});
      return {status:'private_receipt_recovered'};
    }
    throw Error('GOOGLE_PRIVATE_RECOVERY_RETRY');
  } catch(error) {
    const {reason,permanent}=classify(error);
    const at=now(), exhausted=Boolean(permanent||claim.attempt>=maxAttempts);
    const backoff=Math.min(maxDelay,15000*2**claim.attempt)+jitter(0,5001);
    const serviceDelay=retryAfter(error?.retryAfter,at);
    const delay=Math.max(backoff,serviceDelay);
    return db.runTransaction(async tx=>{
      const [pending,receipt]=await tx.getAll(task,ref);
      const current=pending.data();
      const terminal=['DRIVE_VERIFIED','SUPERSEDED'].includes(receipt.data()?.status);
      const audit=task.collection('attempts').doc(String(claim.sequence).padStart(16,'0'));
      if(terminal){
        tx.update(audit,{outcome:receipt.data().status,finishedAt:at});
        return {status:'private_receipt_recovered'};
      }
      if(current?.leaseToken!==token){tx.update(audit,{outcome:'LEASE_CHANGED',finishedAt:at});return {status:'lease_changed'};}
      tx.update(audit,{outcome:exhausted?'NEEDS_ATTENTION':'RETRYING',reason,finishedAt:at});
      tx.update(task,{phase:exhausted?'NEEDS_ATTENTION':'RETRYING',
        reason:!permanent&&exhausted?'RETRY_BUDGET_EXHAUSTED':reason,
        lastProgressAt:at,nextAttemptAt:exhausted?Number.MAX_SAFE_INTEGER:at+delay,retryNotBefore:at+serviceDelay,leaseUntil:0,leaseToken:null});
      return {status:exhausted?'needs_attention':'deferred'};
    });
  }
}
module.exports={runQueuedDrive};
