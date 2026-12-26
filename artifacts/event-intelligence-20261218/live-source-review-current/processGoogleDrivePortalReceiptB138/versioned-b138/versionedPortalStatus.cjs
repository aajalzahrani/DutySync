'use strict';
const {CANONICAL,MODE}=require('./canonicalInPlace.cjs');
const {scopeKey}=require('./versionedFreshnessFence.cjs');
const {publicInfo}=require('./portalStatusProjection.cjs');
const {requireType}=require('./versionedScheduleStore.js');
const HASH=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function stamp(value){
 const time=typeof value?.toMillis==='function'?value.toMillis():Date.parse(value||'');
 return Number.isFinite(time)?new Date(time).toISOString():null;
}
async function describeVersioned(db,receipt){
 const out=(status,extra={})=>({...publicInfo(receipt),status,validation:{name:true,content:true,
  period:receipt.year===null?'not_applicable':'verified'},...extra});
 if(receipt.status==='SUPERSEDED')return out('STALE');
 if(receipt.status==='ACCEPTED_PRIVATE')return out('ACCEPTED_PRIVATE');
 const canonical=receipt.canonical;
 const key=scopeKey(receipt);
 if(receipt.status!=='DRIVE_VERIFIED'||!canonical||canonical.mode!==MODE||
    canonical.folderId!==CANONICAL||canonical.scopeKey!==key||canonical.receiptId!==receipt.id||
    canonical.order!==receipt.acceptanceOrder||!Number.isSafeInteger(canonical.order)||canonical.order<1||
    !HASH.test(canonical.sha256||'')||!HASH.test(receipt.sha256||'')||
    typeof canonical.unchanged!=='boolean'||(!canonical.unchanged&&canonical.sha256!==receipt.sha256)||
    !/^[A-Za-z0-9_-]{10,200}$/.test(canonical.fileId||'')||!/^[A-Za-z0-9_-]{1,200}$/.test(canonical.revision||'')){
  return out('REVIEW_REQUIRED');
 }
 const [head,scope]=await db.getAll(db.doc('scheduleImportManifests/current'),db.doc('scheduleImportFreshness/'+key));
 const order=scope.data()?.lastCanonicalOrder;
 if(order>canonical.order)return out('STALE');
 if(order!==canonical.order)return out('DRIVE_VERIFIED');
 const manifest=head.data(),entry=manifest?.workbooks?.[receipt.type];
 const latest=entry?.latestEvidence||entry?.freshness;
 const revision=canonical.fileId+'/'+canonical.revision;
 if(latest?.source!=='google_drive'||latest?.type!==receipt.type||latest.year!==receipt.year||
    latest.period!==receipt.period||latest.revision!==revision||latest.sha256!==canonical.sha256){
  return out('DRIVE_VERIFIED');
 }
 const family=requireType(receipt.type),version=entry.version,active=manifest?.families?.[family]?.version;
 if(!UUID.test(version||'')||!UUID.test(active||''))return out('VERIFYING_IMPORT');
 const refs=[...new Set([version,active])].map(id=>db.doc('scheduleDatasets/'+id));
 const generations=(await db.getAll(...refs)).map(snapshot=>snapshot.data());
 if(!generations.every(row=>row?.family===family&&row.status==='committed'))return out('VERIFYING_IMPORT');
 const imported=entry.workbookHash===canonical.sha256&&entry.freshness?.revision===revision;
 const lastSyncUtc=stamp(entry.freshness?.lastSuccessfulImportAt)||stamp(generations[0].committedAt);
 return out(canonical.unchanged||!imported?'UNCHANGED':'IMPORTED',lastSyncUtc?{lastSyncUtc}:{});
}
module.exports={describeVersioned};
