'use strict';
// Server-import only: this HMAC provides integrity and provenance continuity,
// not a substitute for independent proof that an external import is complete.
const crypto=require('node:crypto');
const {sortedJson}=require('./newEventRosterEvidenceV2');
function signingText({revisionId,sourceVersion,issuedAt,sourceProof,workforceDigest}) {
  return sortedJson({revisionId,sourceVersion,issuedAt,sourceProof,workforceDigest});
}
function createImportSeal({key,revisionId,sourceVersion,issuedAt,sourceProof,workforceDigest}) {
  if(!Buffer.isBuffer(key)||key.length!==32||!/^[A-Za-z0-9_-]{12,100}$/.test(revisionId||'')
    ||!/^[A-Za-z0-9_.-]{3,100}$/.test(sourceVersion||'')
    ||!Number.isSafeInteger(issuedAt)||issuedAt<=0
    ||sourceProof?.importComplete!==true||sourceProof?.rosterCertified!==true
    ||sourceProof?.workforceDigest!==workforceDigest||!/^[0-9a-f]{64}$/i.test(workforceDigest||''))
    throw Error('verified_import_seal_inputs_required');
  const source={revisionId,sourceVersion,issuedAt,sourceProof,workforceDigest};
  const signature=crypto.createHmac('sha256',key).update(signingText(source)).digest('hex');
  return {revisionId,sourceVersion,issuedAt,signature,algorithm:'HMAC-SHA256'};
}
function verifyImportSeal({key,seal,sourceProof,workforceDigest,maxAgeMs=3600000,now=Date.now()}) {
  if(!Buffer.isBuffer(key)||key.length!==32||!seal||seal.algorithm!=='HMAC-SHA256'
    ||!/^[a-f0-9]{64}$/i.test(String(seal.signature||''))
    ||!Number.isSafeInteger(seal.issuedAt)||seal.issuedAt>now||now-seal.issuedAt>maxAgeMs
    ||sourceProof?.workforceDigest!==workforceDigest)return false;
  try {
    const expected=createImportSeal({key,revisionId:seal.revisionId,sourceVersion:seal.sourceVersion,
      issuedAt:seal.issuedAt,sourceProof,workforceDigest});
    return crypto.timingSafeEqual(Buffer.from(seal.signature,'hex'),Buffer.from(expected.signature,'hex'));
  }catch{return false;}
}
// A signed revision must remain bound to the protected, current receipts,
// not merely to the manifest's cached status. Used by BOTH search and Event
// save (the latter reads all receipts in the same Firestore transaction).
const WORKBOOK_SOURCE_CONTRACT='event_source_receipts_v3_raw_workbook_sha256';
const WORKBOOK_ROSTER_TYPES=Object.freeze(['cc','gc','admin','ambulatory']);
function verifyWorkbookReceiptContinuity(revision,receipts){
  if (revision?.sourceContract === "event_source_receipts_v4_verified_calendar_and_source") return require('./newEventCalendarProof.cjs').continuity(revision,receipts);

  if(!revision||revision.sourceContract!==WORKBOOK_SOURCE_CONTRACT
    ||!revision.rosterWorkbookHashes||!revision.rosterSemanticHashes
    ||!revision.rosterImportIds||!receipts)return false;
  const hex=/^[a-f0-9]{64}$/;
  for(const type of WORKBOOK_ROSTER_TYPES){
    const record=receipts[type],raw=String(record?.sourceWorkbookSha256||'').trim().toLowerCase();
    const signedRaw=revision.rosterWorkbookHashes[type];
    const semantic=record?.contentHash;
    if(record?.type!==type||record?.source!=='onedrive'||record?.resultOk!==true
      ||record?.sourcePhysicalCalendarVerified!==true
      ||!hex.test(raw)||!hex.test(String(signedRaw||''))
      ||raw!==signedRaw||!hex.test(String(semantic||''))
      ||semantic!==revision.rosterSemanticHashes[type]
      ||!record.importId||record.importId!==revision.rosterImportIds[type])return false;
  }
  return true;
}
function matchesActiveWorkbook(receipt, active) {
  return Boolean(receipt.activationId && active?.lastWorkbookActivationId === receipt.activationId &&
    active.importId === receipt.importId && active.sourceWorkbookSha256 === receipt.sourceWorkbookSha256 &&
    active.source === receipt.source && active.currentPhase === 'completed');
}
async function verifyActiveWorkbookReceipts(db, receipts, read = ref => ref.get()) {
  const candidates = WORKBOOK_ROSTER_TYPES.filter(type => receipts[type]?.activationId);
  const checked = await Promise.all(candidates.map(async type => {
    const active = (await read(db.collection('rosterUploads').doc(type))).data();
    return matchesActiveWorkbook(receipts[type], active);
  }));
  return checked.every(Boolean);
}
module.exports={createImportSeal,verifyImportSeal,WORKBOOK_SOURCE_CONTRACT,matchesActiveWorkbook,verifyActiveWorkbookReceipts,
  WORKBOOK_ROSTER_TYPES,verifyWorkbookReceiptContinuity};
