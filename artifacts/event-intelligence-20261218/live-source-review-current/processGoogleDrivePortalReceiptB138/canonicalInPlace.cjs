'use strict';
// Canonical scope publication serializes portal writes; named direct editors are allowed. Not an atomic Drive compare-and-swap.
// No production qualification can be inferred from these local functions.
const MODE='single_scope_v1',CANONICAL='1ZIjc9fsHH-RjWXbcTKmf0hKHSGrnCcGw';
const ID=/^[A-Za-z0-9_-]{10,200}$/,HASH=/^[a-f0-9]{64}$/,REV=/^[A-Za-z0-9_-]{1,200}$/,VERSION=/^[1-9]\d{0,25}$/;
const {scopeEqual}=require('./periodInventory.cjs');
const scopeKey=scope=>require('./versionedFreshnessFence.cjs').scopeKey(scope);
const {isDeepStrictEqual:equal}=require('node:util');
function need(ok,code){if(!ok)throw Error(code);}
function validatePlan(p){
 need(p?.mode===MODE&&p.folderId===CANONICAL&&['create','update_existing','unchanged'].includes(p.action)&&ID.test(p.fileId||'')&&
  HASH.test(p.receiptId||'')&&HASH.test(p.digest||'')&&HASH.test(p.contentHash||'')&&HASH.test(p.inventoryDigest||'')&&
  Number.isSafeInteger(p.order)&&p.order>0&&Number.isSafeInteger(p.size)&&p.size>0&&p.size<=16*1024*1024&&
  typeof p.fileName==='string'&&p.fileName.length<=240&&p.fileName===p.fileName.trim()&&/\.xlsx$/i.test(p.fileName)&&!/[\x00-\x1f\x7f/\\]/.test(p.fileName)&&! /^(?:~\$|\.|DutySync-B138-)/i.test(p.fileName)&&p.scopeKey===scopeKey(p.scope),'CANONICAL_PLAN_INVALID');
 if(p.action==='create')need(p.expectedRevision===null&&p.expectedVersion===null&&p.expectedDigest===null&&p.expectedSize===null,'CANONICAL_PLAN_INVALID');
 else need(REV.test(p.expectedRevision||'')&&VERSION.test(p.expectedVersion||'')&&HASH.test(p.expectedDigest||'')&&Number.isSafeInteger(p.expectedSize)&&p.expectedSize>0&&p.expectedSize<=16*1024*1024,'CANONICAL_PLAN_INVALID');
 return p;
}
function verifyProof(p,proof){
 validatePlan(p);const unchanged=p.action==='unchanged';
 need(proof?.mode===MODE&&proof.fileId===p.fileId&&proof.folderId===CANONICAL&&proof.fileName===p.fileName&&proof.receiptId===p.receiptId&&proof.scopeKey===p.scopeKey&&proof.order===p.order&&proof.contentHash===p.contentHash&&proof.unchanged===unchanged&&
  proof.sha256===(unchanged?p.expectedDigest:p.digest)&&proof.size===(unchanged?p.expectedSize:p.size)&&REV.test(proof.revision||'')&&VERSION.test(proof.version||'')&&
  (unchanged?proof.revision===p.expectedRevision&&proof.version===p.expectedVersion:p.action==='create'||proof.revision!==p.expectedRevision),'CANONICAL_PROOF_INVALID');
 return {mode:MODE,fileId:p.fileId,folderId:CANONICAL,fileName:p.fileName,receiptId:p.receiptId,scopeKey:p.scopeKey,order:p.order,contentHash:p.contentHash,unchanged,sha256:proof.sha256,size:proof.size,revision:proof.revision,version:proof.version};
}
function createPlanFactory({routing,inventoryFor}){
 return async ({receipt,bytes,allocate})=>{
  const incoming=await routing.resolve({fileName:receipt.fileName,bytes});
  need(scopeEqual(incoming,receipt),'CANONICAL_RECEIPT_SCOPE_CHANGED');
  const listing=await inventoryFor(incoming.type);
  need(listing?.folderId===CANONICAL&&listing.complete===true,'CANONICAL_INVENTORY_REQUIRED');
  const decision=routing.plan({incoming,...listing});
  const row=listing.inventory.find(r=>r.id===decision.fileId);
  const p={mode:MODE,folderId:CANONICAL,action:decision.action,fileId:decision.action==='create'?await allocate():decision.fileId,
   fileName:decision.fileName,scope:{type:incoming.type,year:incoming.year,period:incoming.period},scopeKey:decision.scopeKey,
   receiptId:receipt.id,order:receipt.acceptanceOrder,digest:receipt.sha256,size:bytes.length,contentHash:incoming.contentHash,inventoryDigest:listing.inventoryDigest,
   expectedRevision:row?.revision??null,expectedVersion:row?.version??null,expectedDigest:row?.sha256Checksum??null,expectedSize:row?Number(row.size):null};
  return validatePlan(p);
 };
}
// A single durable global intent serializes all canonical operations. It is
// never stolen on timeout. An unconfirmed remote PATCH must be reconciled
// using its exact prior plan, never re-planned with a fresh baseline.
function createCanonicalPublisher({db,drive,makePlan,readControls,releaseId}){
 need(typeof makePlan==='function'&&typeof drive?.publishScope==='function'&&typeof releaseId==='string'&&releaseId,'CANONICAL_PUBLISHER_UNAVAILABLE');
 const intent=db.doc('scheduleImportFreshnessControl/canonicalWriteIntent');
 const task=id=>db.collection('scheduleWorkbookChannelRecovery').doc(id);
 return async function publish({receiptRef,initial,bytes,stage,source}){
  const id=initial.id,order=initial.acceptanceOrder;
  need(HASH.test(id||'')&&Number.isSafeInteger(order)&&order>0&&initial.pendingFence===true,'CANONICAL_ACCEPTANCE_ORDER_REQUIRED');
  function verifyCurrent(current){need(current?.id===id&&current.sha256===initial.sha256&&current.acceptanceOrder===order&&current.driveFileId===stage.fileId&&current.blob?.generation===initial.blob?.generation,'CANONICAL_RECEIPT_CHANGED');}
  const identity={releaseId,receiptId:id,sha256:initial.sha256,order,scopeKey:scopeKey(initial)};
  function checkIntent(current){need(current&&Object.entries(identity).every(([k,v])=>current[k]===v),'CANONICAL_INTENT_BUSY_OR_CHANGED');}
  function finish(tx,receipt,state,status,extra={}){
   const pending=state?.channelPendingCount,seq=state?.channelAcceptanceSequence;
   need(Number.isSafeInteger(pending)&&pending>=1&&Number.isSafeInteger(seq)&&seq>=order&&seq<Number.MAX_SAFE_INTEGER,'CANONICAL_SEQUENCE_INVALID');
   tx.update(receiptRef,{status,...extra});tx.delete(task(id));
   tx.set(source,{channelPendingCount:pending-1,channelAcceptanceSequence:seq+1,...(status==='DRIVE_VERIFIED'?{lastCanonicalOrder:order}:{})},{merge:true});
   return {...receipt,status,...extra};
  }
  const claimed=await db.runTransaction(async tx=>{
   need(await readControls(tx),'CANONICAL_PUBLICATION_DISABLED');
   const [r,s,l]=await tx.getAll(receiptRef,source,intent);const current=r.data(),state=s.data(),lock=l.data();verifyCurrent(current);
   if(['DRIVE_VERIFIED','SUPERSEDED'].includes(current.status))return {done:current};
   need(current.status==='ACCEPTED_PRIVATE','CANONICAL_RECEIPT_CHANGED');
   if(lock){checkIntent(lock);return {plan:lock.plan||null};}
   const last=state?.lastCanonicalOrder??0;need(Number.isSafeInteger(last)&&last>=0,'CANONICAL_SEQUENCE_INVALID');
   if(last>=order)return {done:finish(tx,current,state,'SUPERSEDED')};
   tx.create(intent,{...identity,plan:null});return {plan:null};
  });
  if(claimed.done)return claimed.done;
  let plan=claimed.plan;
  if(!plan){
   const computed=await makePlan({receipt:initial,bytes,allocate:()=>drive.allocate()});validatePlan(computed);
   plan=await db.runTransaction(async tx=>{
    need(await readControls(tx),'CANONICAL_PUBLICATION_DISABLED');
    const [l,r]=await tx.getAll(intent,receiptRef);const lock=l.data();checkIntent(lock);verifyCurrent(r.data());
    need(r.data().status==='ACCEPTED_PRIVATE','CANONICAL_RECEIPT_CHANGED');
    if(lock.plan)return validatePlan(lock.plan);
    tx.update(intent,{plan:computed});return computed;
   });
  }
  validatePlan(plan);need(plan.receiptId===id&&plan.digest===initial.sha256&&plan.order===order&&plan.scopeKey===identity.scopeKey&&plan.size===bytes.length&&plan.fileId!==stage.fileId,'CANONICAL_PLAN_CHANGED');
  const proof=verifyProof(plan,await drive.publishScope({plan,stage}));
  return db.runTransaction(async tx=>{
   need(await readControls(tx),'CANONICAL_PUBLICATION_DISABLED');
   const [l,r,s]=await tx.getAll(intent,receiptRef,source);const lock=l.data(),current=r.data(),state=s.data();verifyCurrent(current);
   if(current.status==='DRIVE_VERIFIED'){need(equal(current.canonical,proof),'CANONICAL_PROOF_CHANGED');return current;}
   checkIntent(lock);need(equal(lock.plan,plan)&&current.status==='ACCEPTED_PRIVATE'&&(state?.lastCanonicalOrder??0)<order,'CANONICAL_INTENT_CHANGED');
   const result=finish(tx,current,state,'DRIVE_VERIFIED',{drive:stage,canonical:proof,canonicalReleaseId:releaseId});tx.delete(intent);return result;
  });
 };
}
module.exports={MODE,CANONICAL,validatePlan,verifyProof,createPlanFactory,createCanonicalPublisher};
