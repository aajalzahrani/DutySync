'use strict';

const {validId,recoveryRef,supersedeQueued}=require('./asyncWorkbookQueue.cjs');
const actions=new Set(['ownerCapability','ownerHistory','ownerList','ownerDetail','ownerRetry','ownerRecover','ownerCancel','ownerClearObsolete','ownerSyncNow']);
const retryActions=new Set(['ownerRetry','ownerRecover','ownerSyncNow']);
const textDate=value=>value?.toDate?.().toISOString()??null;
const errorCodes=new Set(['RATE_LIMIT','SERVICE_UNAVAILABLE','NETWORK_ERROR','RECONCILIATION_REQUIRED','ACCESS_DENIED','INTEGRITY_ERROR','RETRY_BUDGET_EXHAUSTED','DISPATCH_BUDGET_EXHAUSTED']);

function createOwnerSync({ db, firebaseAuth, identities, resolveUploader, stamp, controls, describe, now=Date.now }) {
  const jobs=db.collection('scheduleWorkbookChannelRecovery');
  const receipts=db.collection('scheduleWorkbookChannelReceipts');
  function view(receipt, job, intent) {
    return { id:receipt.id, type:receipt.type, year:receipt.year, period:receipt.period,
      receiptStatus:receipt.status, acceptedUtc:textDate(receipt.acceptedAt),
      attempts:job?.attempts??0, nextAttemptAt:job?.nextAttemptAt??null,
      retryBudget:10,attemptSequence:job?.attemptSequence??job?.attempts??0,
      lastProgressAt:job?.lastProgressAt??null,leaseUntil:job?.leaseUntil??null,
      phase:job?.phase??null, reason:errorCodes.has(job?.reason)?job.reason:null,
      supersededBy:receipt.supersededBy??null,
      reserved:typeof receipt.driveFileId==='string',
      canonicalWriteHeld:intent?.receiptId===receipt.id,
      driveVerified:receipt.status==='DRIVE_VERIFIED' };
  }
  return async function handle({token,body}) {
    const {action,id,cursor,requestId}=body;
    if(!actions.has(action)||Object.keys(body).some(k=>!['action','id','cursor','requestId'].includes(k)))throw Error('WORKBOOK_INPUT_INVALID');
    const claims=await firebaseAuth.verifyIdToken(token,true);
    const email=String(claims.email??'').trim().toLowerCase();
    if(!claims.uid||claims.firebase?.tenant!=null||await identities.get(email)!==claims.uid||
        (await resolveUploader(claims.uid,email))?.role!=='owner')throw Error('UPLOADER_NOT_AUTHORIZED');
    const flags=await controls();
    if(flags.web!==true||flags.driveStagingEnabled!==true)throw Error('INTAKE_UNAVAILABLE');
    if(action==='ownerCapability')return {status:'OWNER_CAPABILITY'};
    const intentRef=db.doc('scheduleImportFreshnessControl/canonicalWriteIntent');
    if(action==='ownerList'){
      const offset=cursor===undefined?null:await jobs.doc(validId(cursor)?cursor:'invalid').get();
      if(cursor!==undefined&&!offset?.exists)throw Error('WORKBOOK_INPUT_INVALID');
      let query=jobs.orderBy('nextAttemptAt');
      if(offset)query=query.startAfter(offset);
      const page=(await query.limit(21).get()).docs;
      const selected=page.slice(0,20);
      const docs=await db.getAll(...selected.map(job=>receipts.doc(job.id)),intentRef);
      const intent=docs.pop()?.data();
      const overview=await require('./ownerSyncProjection.cjs').readOverview(db,jobs,now);
      return {status:'OWNER_QUEUE',nextCursor:page.length>20?selected.at(-1).id:null,
        overview,canonicalWriteHeld:!!intent,
        jobs:selected.flatMap((job,i)=>docs[i]?.exists?[view(docs[i].data(),job.data(),intent)]:[])};
    }
    if(action!=='ownerHistory'&&!validId(id))throw Error('WORKBOOK_INPUT_INVALID');
    if(action==='ownerHistory'){
      const page=await receipts.orderBy('acceptedAt','desc').limit(12).get();
      const rows=page.docs.map(row=>row.data()).filter(row=>validId(row?.id)&&row.channel==='web'&&row.source==='google_drive');
      const viewRows=await Promise.all(rows.map(async row=>{
        const status=await describe(db,row);
        return {id:row.id,type:row.type,year:row.year,period:row.period,acceptedUtc:textDate(row.acceptedAt),
          synchronizationStatus:status.status,publicationStatus:status.publicationStatus??null,lastSyncUtc:status.lastSyncUtc??null};
      }));
      return {status:'OWNER_HISTORY',jobs:viewRows};
    }
    const ref=receipts.doc(id),jobRef=recoveryRef(db,id);
    if(action==='ownerDetail'){
      const [receipt,job,intent]=await db.getAll(ref,jobRef,intentRef);
      if(receipt.data()?.channel!=='web')throw Error('WORKBOOK_INPUT_INVALID');
      const history=await jobRef.collection('attempts').orderBy('attemptSequence','desc').limit(10).get();
      const dispatches=await jobRef.collection('dispatches').orderBy('recoveryAttempt','desc').limit(10).get();
      const synchronization=await describe(db,receipt.data());
      return {status:'OWNER_DETAIL',job:view(receipt.data(),job.data(),intent.data()),
        synchronization,history:history.docs.map(s=>s.data()),dispatches:dispatches.docs.map(s=>s.data()),historyLimited:history.size===10||dispatches.size===10};
    }
    if(typeof requestId!=='string'||!/^[a-f0-9-]{36}$/.test(requestId))throw Error('WORKBOOK_INPUT_INVALID');
    const audit=db.collection('scheduleWorkbookChannelOwnerAudit').doc(requestId);
    return db.runTransaction(async tx=>{
      if((await resolveUploader(claims.uid,email,undefined,tx))?.role!=='owner')throw Error('UPLOADER_NOT_AUTHORIZED');
      const liveFlags=await controls(tx);
      if(liveFlags.web!==true||liveFlags.driveStagingEnabled!==true)throw Error('INTAKE_UNAVAILABLE');
      const [receipt,job,prior]=await tx.getAll(ref,jobRef,audit);
      const row=receipt.data();
      if(row?.channel!=='web'||row.source!=='google_drive')throw Error('WORKBOOK_INPUT_INVALID');
      if(prior.exists){
        const auditRow=prior.data();
        if(auditRow.uid!==claims.uid||auditRow.id!==id||auditRow.action!==action)throw Error('INGESTION_REPLAY_CONFLICT');
        return {status:auditRow.result};
      }
      let result='OWNER_NO_CHANGE';
      if(row.status==='ACCEPTED_PRIVATE'&&job.exists){
        if(retryActions.has(action)){
          const before=row.recoveryAttempt??0;
          const work=job.data();
          if(!Number.isSafeInteger(before)||before<0||before>=Number.MAX_SAFE_INTEGER)throw Error('RETRY_LATER');
          if(!(work.ownerDispatchAfter>now())&&!(work.dispatchNotBefore>now())&&!(work.leaseUntil>now())&&!(work.retryNotBefore>now())){
            tx.update(ref,{recoveryAttempt:before+1});
            tx.update(jobRef,{nextAttemptAt:now(),ownerDispatchAfter:now()+60000,
              ...(action==='ownerRecover'?{phase:'RECOVERING',attempts:0,dispatchAttempts:0,reason:null}:{})});
            result='OWNER_DISPATCH_REQUESTED';
          }
        }else if(await supersedeQueued({db,tx,ref,current:row,stamp})){
          result='OWNER_SUPERSEDED';
        }else result='OWNER_UNSAFE_TO_CANCEL';
      }
      tx.create(audit,{uid:claims.uid,id,action,result,at:stamp()});
      return {status:result};
    });
  };
}
module.exports={createOwnerSync};
