'use strict';

const HASH=/^[a-f0-9]{64}$/;
const MAX_DELAY=6*60*60*1000;

function createDriveReceiptRecovery({db,config,advance,now=Date.now}) {
  const queue=db.collection('scheduleWorkbookChannelRecovery');
  const receipts=db.collection('scheduleWorkbookChannelReceipts');
  async function reconcilePendingDrive({limit=4}={}) {
    if(!Number.isInteger(limit)||limit<1||limit>8)throw Error('DRIVE_RECOVERY_LIMIT_INVALID');
    if((await config.get()).data()?.driveStagingEnabled!==true)return {status:'disabled'};
    const due=await queue.where('nextAttemptAt','<=',now()).orderBy('nextAttemptAt').limit(limit).get();
    const outcome={status:'checked',verified:0,deferred:0};
    for(const item of due.docs){
      if(!HASH.test(item.id))throw Error('DRIVE_RECOVERY_ID_INVALID');
      const task=queue.doc(item.id);
      const receipt=receipts.doc(item.id);
      const claimed=await db.runTransaction(async tx=>{
        const [flags,pending,row]=await tx.getAll(config,task,receipt);
        if(flags.data()?.driveStagingEnabled!==true)return false;
        const work=pending.data(),source=row.data();
        if(!work||!Number.isSafeInteger(work.nextAttemptAt))return false;
        if(['DRIVE_VERIFIED','SUPERSEDED'].includes(source?.status)){
          tx.delete(task);
          return false;
        }
        if(work.nextAttemptAt>now()||!source||source.status!=='ACCEPTED_PRIVATE'||source.pendingFence!==true||
            flags.data()?.[source.channel]!==true)return false;
        const attempts=(work.attempts??0)+1;
        const delay=Math.min(MAX_DELAY,30000*2**Math.min(attempts,10));
        tx.update(task,{attempts,nextAttemptAt:now()+delay});
        return true;
      });
      if(!claimed)continue;
      try{
        const status=await advance(receipt);
        if(['DRIVE_VERIFIED','SUPERSEDED'].includes(status?.status))outcome.verified++;
        else outcome.deferred++;
      }catch(_){
        // The reservation remains fenced, and retries reconcile the same Drive ID.
        outcome.deferred++;
      }
    }
    return outcome;
  }
  return {reconcilePendingDrive};
}
module.exports={createDriveReceiptRecovery};


