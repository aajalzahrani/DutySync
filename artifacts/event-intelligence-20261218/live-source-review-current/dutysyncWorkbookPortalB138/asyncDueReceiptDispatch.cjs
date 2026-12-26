'use strict';
const {validId}=require('./asyncWorkbookQueue.cjs');
const MAX_BATCH=4,ACK_WAIT_MS=120000,MAX_DISPATCH_ATTEMPTS=20;
function createDueReceiptDispatch({db,now=Date.now}){
 return async()=>{
  const at=now(),queue=db.collection('scheduleWorkbookChannelRecovery');
  const due=await queue.where('nextAttemptAt','<=',at).orderBy('nextAttemptAt').limit(MAX_BATCH).get();
  const result={scanned:due.size,dispatched:0,deferred:0,needs_attention:0,settled:0,errors:0};
  for(const row of due.docs){
   if(!validId(row.id)){result.errors++;continue;}
   try{const status=await db.runTransaction(async tx=>{
    const ref=db.collection('scheduleWorkbookChannelReceipts').doc(row.id);
    const [receipt,task]=await tx.getAll(ref,row.ref);const r=receipt.data(),t=task.data(),time=now();
    if(!t)return 'settled';
    if(['DRIVE_VERIFIED','SUPERSEDED'].includes(r?.status)){
     const intent=await tx.get(db.doc('scheduleImportFreshnessControl/canonicalWriteIntent'));
     if(intent.data()?.receiptId===row.id||t.leaseUntil>time){tx.update(row.ref,{nextAttemptAt:Math.max(t.leaseUntil||0,time+ACK_WAIT_MS)});return 'deferred';}
     tx.delete(row.ref);return 'settled';
    }
    if(r?.status!=='ACCEPTED_PRIVATE'||r.pendingFence!==true||r.channel!=='web'||r.source!=='google_drive'){
     tx.update(row.ref,{phase:'NEEDS_ATTENTION',reason:'RECONCILIATION_REQUIRED',nextAttemptAt:Number.MAX_SAFE_INTEGER});return 'needs_attention';
    }
    if(t.phase==='NEEDS_ATTENTION'){
     if(t.nextAttemptAt!==Number.MAX_SAFE_INTEGER)tx.update(row.ref,{nextAttemptAt:Number.MAX_SAFE_INTEGER});return 'needs_attention';
    }
    if(t.leaseUntil>time||t.nextAttemptAt>time||t.retryNotBefore>time||t.dispatchNotBefore>time||t.ownerDispatchAfter>time)return 'deferred';
    const count=t.dispatchAttempts??0,attempt=r.recoveryAttempt??0;
    if(!Number.isSafeInteger(count)||count<0||!Number.isSafeInteger(attempt)||attempt<0||attempt>=Number.MAX_SAFE_INTEGER)throw Error('DISPATCH_STATE_INVALID');
    if(count>=MAX_DISPATCH_ATTEMPTS){tx.update(row.ref,{phase:'NEEDS_ATTENTION',reason:'DISPATCH_BUDGET_EXHAUSTED',nextAttemptAt:Number.MAX_SAFE_INTEGER});return 'needs_attention';}
    // A new durable event, not a retry of the original failed delivery. The
    // existing long-running receipt worker owns all external Drive activity.
    tx.create(row.ref.collection('dispatches').doc(String(attempt+1).padStart(16,'0')),{recoveryAttempt:attempt+1,dispatchedAt:time,source:'scheduled_outbox_recovery'});
    tx.update(ref,{recoveryAttempt:attempt+1});
    tx.update(row.ref,{dispatchAttempts:count+1,lastDispatchedRecoveryAttempt:attempt+1,dispatchNotBefore:time+ACK_WAIT_MS,nextAttemptAt:time+ACK_WAIT_MS,lastDispatchedAt:time});
    return 'dispatched';
   });result[status]++;}catch{result.errors++;}
  }
  return result;
 };
}
module.exports={createDueReceiptDispatch,MAX_BATCH,ACK_WAIT_MS,MAX_DISPATCH_ATTEMPTS};
