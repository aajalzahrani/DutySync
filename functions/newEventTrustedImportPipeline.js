'use strict';
// Server-only staged certification pipeline. No mobile export. A receipt is
// written only after the trusted OneDrive importer returned success. A receipt
// alone is NOT a complete-source certificate; every source is read back.
const crypto=require('node:crypto');
const {planVerifiedIndex,fingerprint}=require('./newEventSearchSourceGate');
const {createImportSeal,verifyImportSeal,WORKBOOK_SOURCE_CONTRACT}=require('./newEventImportSeal');
const {verifyV2Attestation,sortedJson,canonicalEmployeeId}=require('./newEventRosterEvidenceV2');
const {createIndexGenerationPublisher}=require('./newEventSearchIndexPublisherV2');
const {summarizeDirectory}=require('./newEventDirectoryFreshness');
const {assertOfficialPeriodDates}=require('./newEventOfficialPeriod');
const CATEGORIES=['staff_data','orientee_data','cc','gc','admin','ambulatory'];
const ROSTERS=['cc','gc','admin','ambulatory'];
const MAX_EMPLOYEES=20000;
const MAX_ROSTER_DAYS=42;
const CERT_MAX_AGE=24*3600*1000;
// A certified manifest expires after 24h. Re-check every real receipt and
// official roster again before renewal; never prolong an old seal in-place.
const RENEWAL_WINDOW_MS=60*60*1000;
function renewalDue(state,nowMs){
  return state?.status==='ready'
    && typeof state.sourceVersion==='string' && /^[a-f0-9]{64}$/.test(state.sourceVersion)
    && typeof state.revisionId==='string' && /^revision_[a-f0-9]{40}$/.test(state.revisionId)
    && typeof state.sealDigest==='string' && /^[a-f0-9]{64}$/.test(state.sealDigest)
    && Number.isSafeInteger(state.validUntilMs)
    && state.validUntilMs<=nowMs+RENEWAL_WINDOW_MS;
}
function hash(x){return crypto.createHash('sha256').update(typeof x==='string'?x:sortedJson(x)).digest('hex');}
function text(x){return String(x??'').trim();}
function fail(code){const e=Error('new_event_source_not_ready');e.code=code;throw e;}
function validSourceReceipt(row,type){return row&&row.type===type&&row.source==='onedrive'
  &&row.resultOk===true&&row.errorsCount===0&&row.warningsCount===0
  &&/^[a-f0-9]{64}$/i.test(text(row.contentHash))
  &&Number.isSafeInteger(row.rowsCount)&&row.rowsCount>0
  &&typeof row.importId==='string'&&row.importId.length>8
  &&(!ROSTERS.includes(type)||(
    row.sourcePhysicalCalendarVerified===true
    &&/^[a-f0-9]{64}$/i.test(text(row.sourceWorkbookSha256))));}
function keyFromEnv(variable){const value=text(process.env[variable]);if(!/^[a-f0-9]{64}$/i.test(value))return null;return Buffer.from(value,'hex');}
function stateRef(db){return db.collection('newEventSearchSourceState').doc('event_global');}
async function invalidateOnImport(db,{source,type}) {
  if(!CATEGORIES.includes(type)) return;
  // Invalidate even for manual uploads. No attacker-controlled flags can promote.
  const generation=crypto.randomBytes(16).toString('hex');
  await stateRef(db).set({status:'importing',type,source,
    generation,invalidatedAt:new Date()}, {merge:true});
  return generation;
}
async function recordTrustedImport({db,source,type,contentHash,result,importId,sourceGeneration,sourceWorkbookSha256}) {
  if(source!=='onedrive'||!CATEGORIES.includes(type)||!result||result.ok===false) {
    await stateRef(db).set({status:'pending_certification',reason:'non_onedrive_or_unverified_import'}, {merge:true});
    return {certified:false,reason:'non_onedrive_import'};
  }
  const current=await stateRef(db).get();
  if(!sourceGeneration || current.data()?.generation!==sourceGeneration
    || current.data()?.status!=='importing')fail('import_generation_changed');
  const requiresCalendar=ROSTERS.includes(type);
  const rawSha=text(sourceWorkbookSha256).toLowerCase();
  const provenCalendar=!requiresCalendar || (
    result.sourcePhysicalCalendarVerified===true
    &&/^[a-f0-9]{64}$/.test(rawSha)
    &&text(result.sourceWorkbookSha256).toLowerCase()===rawSha);
  if(!provenCalendar){
    // Preserve the original successful workbook import. It cannot certify the
    // search index. Clear an older receipt atomically so it cannot re-promote.
    await db.runTransaction(async tx=>{
      const state=await tx.get(stateRef(db));
      if(state.data()?.generation!==sourceGeneration||state.data()?.status!=='importing')fail('import_generation_changed');
      tx.delete(db.collection('newEventSourceImportReceipts').doc(type));
      tx.set(stateRef(db),{status:'pending_certification',
        reason:'roster_physical_columns_not_verified',lastCompletedType:type},{merge:true});
    });
    return {certified:false,reason:'roster_physical_columns_not_verified'};
  }
  const receipt={type,source:'onedrive',contentHash:text(contentHash),importId:text(importId),
    resultOk:true,errorsCount:Number(result.errorsCount||0),warningsCount:Number(result.warningsCount||0),
    rowsCount:Number(result.rowsCount||0),employeesCount:Number(result.employeesCount||0),
    sourceIdentityDigest:text(result.sourceIdentityDigest),
    readbackIdentityDigest:text(result.readbackIdentityDigest),
    readbackVerified:result.sourceReadbackVerified===true,
    directorySnapshotDigest:text(result.directorySnapshotDigest),
    directorySnapshotCount:Number(result.directorySnapshotCount||0),
    sourceRosterDates:Array.isArray(result.sourceRosterDates)?result.sourceRosterDates:[],
    sourcePhysicalCalendarVerified:requiresCalendar?true:null,
    sourceWorkbookSha256:requiresCalendar?rawSha:'',
    // Originating from the same trusted importer as sourceRosterDates.
    period:Number.isSafeInteger(result.period)?result.period:null,
    year:Number.isSafeInteger(result.year)?result.year:null,
    duplicates:Number(result.sourceDuplicateCount||0),
    sourceFile:text(result.fileName), recordedAt:new Date()};
  // Atomic generation check: a later overlapping import or employee mutation
  // must not be overwritten by an earlier import's delayed receipt.
  await db.runTransaction(async(tx)=>{
    const state=await tx.get(stateRef(db));
    if(state.data()?.generation!==sourceGeneration||state.data()?.status!=='importing')fail('import_generation_changed');
    tx.set(db.collection('newEventSourceImportReceipts').doc(type),receipt);
    tx.set(stateRef(db),{status:'pending_certification',lastCompletedType:type}, {merge:true});
  });
  return {certified:false,reason:'awaiting_full_source_readback'};
}
function validateWorkforce(employees,settings,receipts,today) {
  const rows=[],allIds=new Set();let staffDocs=0,orienteeDocs=0;
  for(const doc of employees) {
    const e=doc.data()||{};
    const id=canonicalEmployeeId(e.employeeIdNormalized||e.employeeId);
    const exact=text(e.employeeIdRaw||e.employeeIdExact||e.employeeId||e.employeeIdNormalized);
    if(!id||!exact||!text(e.fullName||e.employeeName))fail('bad_employee_identity');
    if(allIds.has(id))fail('duplicate_employee_identity');allIds.add(id);
    if(e.staffProfile&&e.staffDataHash)staffDocs++;
    if(e.orienteeProfileSummary&&e.orienteeDataHash)orienteeDocs++;
    // The roster directory cannot be supplemented by a manually created
    // employee with no attested OneDrive source identity. Inactive records
    // remain invisible; actor authorization is separately verified.
    const verifiedStaff=e.staffSourceActive===true&&!!e.staffProfile&&!!e.staffDataHash;
    const verifiedOrientee=e.orienteeSourceActive===true&&!!e.orienteeProfileSummary&&!!e.orienteeDataHash;
    if(!verifiedStaff&&!verifiedOrientee){
      if(e.effectiveAccessActive===true && e.isActive!==false)fail('active_identity_without_source');
      continue;
    }
    if(e.isActive===false)continue;
    const key=text(doc.id), name=text(e.fullName||e.employeeName);
    if(!/^[A-Za-z0-9_-]{1,128}$/.test(key)||name.length>160)fail('unverified_employee_document_key');
    rows.push({identityKey:key,employeeIdExact:exact,fullName:name,identityVerified:true,currentSourceActive:true});
  }
  if(!rows.length||rows.length>MAX_EMPLOYEES)fail('workforce_unbounded');
  // Imported source counts must agree with READ-BACK, not a success flag.
  if(staffDocs!==receipts.staff_data.employeesCount
    ||orienteeDocs!==receipts.orientee_data.employeesCount
    ||Number(settings.staff?.lastSyncEmployees)!==receipts.staff_data.employeesCount
    ||Number(settings.orientee?.lastSyncEmployees)!==receipts.orientee_data.employeesCount
    ||settings.staff?.lastSource!=='onedrive'||settings.orientee?.lastSource!=='onedrive') fail('directory_source_incomplete');
  const staffCurrent=summarizeDirectory(employees,'staff_data');
  const orienteeCurrent=summarizeDirectory(employees,'orientee_data');
  if(staffCurrent.rows!==receipts.staff_data.directorySnapshotCount
    ||orienteeCurrent.rows!==receipts.orientee_data.directorySnapshotCount
    ||staffCurrent.digest!==receipts.staff_data.directorySnapshotDigest
    ||orienteeCurrent.digest!==receipts.orientee_data.directorySnapshotDigest)
    fail('directory_changed_after_import');
  if(receipts.staff_data.readbackVerified!==true||receipts.orientee_data.readbackVerified!==true
    ||receipts.staff_data.duplicates!==0||receipts.orientee_data.duplicates!==0
    ||receipts.staff_data.sourceIdentityDigest!==receipts.staff_data.readbackIdentityDigest
    ||receipts.orientee_data.sourceIdentityDigest!==receipts.orientee_data.readbackIdentityDigest)fail('directory_readback_unverified');
  return rows;
}
async function readBounded(db,query,max) {
  const snap=await query.limit(max+1).get();if(snap.size>max)fail('source_unbounded');return snap.docs;
}
async function inspectSource(db,{now=Date.now()}={}) {
  const docs=await Promise.all(CATEGORIES.map(t=>db.collection('newEventSourceImportReceipts').doc(t).get()));
  const receipts={};
  CATEGORIES.forEach((type,i)=>{const data=docs[i].exists?docs[i].data():null;if(!validSourceReceipt(data,type))fail('missing_source_'+type);receipts[type]=data;});
  const [staffSnap,orienteeSnap,employeeDocs]=await Promise.all([
    db.collection('settings').doc('staffDataDirectory').get(),
    db.collection('settings').doc('orienteeDataDirectory').get(),
    readBounded(db,db.collection('employees'),MAX_EMPLOYEES),
  ]);
  const workforce=validateWorkforce(employeeDocs,{staff:staffSnap.data(),orientee:orienteeSnap.data()},receipts);
  const byRoster={},sets=[];
  for(const type of ROSTERS) {
    const expected=receipts[type].sourceRosterDates;
    if(!Array.isArray(expected)||expected.length!==MAX_ROSTER_DAYS
      ||new Set(expected).size!==expected.length
      ||expected.some(d=>!/^\d{4}-\d{2}-\d{2}$/.test(d)
        ||new Date(d+'T12:00:00Z').toISOString().slice(0,10)!==d))fail('unverified_roster_dates');
    try {
      assertOfficialPeriodDates(expected,{period:receipts[type].period,year:receipts[type].year,requireMetadata:true});
    } catch {
      fail('roster_official_period_mismatch');
    }
    const docs=await readBounded(db,db.collection('rosterDailyCoverage').where('importId','==',receipts[type].importId),MAX_ROSTER_DAYS);
    if(!docs.length)fail('roster_missing_'+type);
    const dates=new Map();
    for(const doc of docs){const row=doc.data()||{},id=`${row.date}_${type}`;
      if(doc.id!==id||row.rosterType!==type)fail('roster_wrong_type');
      const proofSnap=await db.collection('manpowerRosterAttestations').doc(id).get();
      if(!proofSnap.exists||!verifyV2Attestation(row,proofSnap.data(),{date:row.date,area:type})
        ||text(proofSnap.data().importId)!==receipts[type].importId)fail('roster_readback_not_certified');
      if(dates.has(row.date))fail('roster_duplicate_date');dates.set(row.date,hash({id,roster:row,proof:proofSnap.data().eventFullRosterDigestV2}));
    }
    if(dates.size!==expected.length || expected.some(d=>!dates.has(d)))
      fail('roster_date_coverage_incomplete');
    byRoster[type]=dates;sets.push(new Set(expected));
  }
  const dates=[...sets[0]].sort();
  if(dates.length<1||dates.length>MAX_ROSTER_DAYS
    ||sets.some(set=>set.size!==dates.length||dates.some(d=>!set.has(d))))
    fail('roster_period_mismatch');
  // A period that omits the middle day is NOT complete, even if every area
  // shares the same omission. Period length is source-derived, not invented.
  for(let i=1;i<dates.length;i++){
    const previous=Date.parse(dates[i-1]+'T12:00:00Z');
    if(Date.parse(dates[i]+'T12:00:00Z')-previous!==86400000)fail('roster_date_hole');
  }
  // No implicit OFF for areas/dates absent from all four certified workbooks.
  const coveredSlots=dates.flatMap(date=>ROSTERS.map(area=>`${date}_${area}`));
  // Versioned source-provenance contract. The semantic contentHash is NOT the
  // workbook bytes hash. Bind BOTH values to the signed sourceVersion and
  // importDigest, so an altered protected receipt invalidates the old seal.
  const sourceReceipts=CATEGORIES.map(type=>{
    const receipt=receipts[type],isRoster=ROSTERS.includes(type);
    const rawWorkbookSha256=isRoster?text(receipt.sourceWorkbookSha256).toLowerCase():null;
    if(isRoster && (receipt.sourcePhysicalCalendarVerified!==true
      || !/^[a-f0-9]{64}$/.test(rawWorkbookSha256)))fail('raw_workbook_source_unverified');
    return {type,contentHash:receipt.contentHash,importId:receipt.importId,
      rowsCount:receipt.rowsCount,
      directorySnapshotDigest:receipt.directorySnapshotDigest||'',
      sourceRosterDates:receipt.sourceRosterDates||[],
      period:receipt.period??null,year:receipt.year??null,
      sourceProvenanceContract:isRoster?'trusted_onedrive_raw_workbook_sha256_v1':'directory_semantic_hash_v1',
      sourceWorkbookSha256:rawWorkbookSha256,
      sourcePhysicalCalendarVerified:isRoster?true:null};
  });
  const sourceVersion=hash({sourceContract:WORKBOOK_SOURCE_CONTRACT,
    sourceReceipts,coveredSlots,rosterDigests:ROSTERS.map(t=>[t,[...byRoster[t]]])});
  const normalized=workforce.map(row=>({identityKey:row.identityKey,employeeIdExact:row.employeeIdExact,fullName:row.fullName})).sort((a,b)=>a.identityKey.localeCompare(b.identityKey,'en'));
  const workforceDigest=fingerprint(normalized),sourceProof={rosterCertified:true,importComplete:true,
    importDigest:hash({sourceVersion,sourceReceipts}),workforceDigest,
    sourceRows:workforce.length,invalidIdentities:0,duplicateIdentities:0};
  return {sourceVersion,workforce,sourceProof,coveredSlots,
    rosterWorkbookHashes:Object.fromEntries(ROSTERS.map(t=>[t,text(receipts[t].sourceWorkbookSha256).toLowerCase()])),
    rosterSemanticHashes:Object.fromEntries(ROSTERS.map(t=>[t,receipts[t].contentHash])),
    rosterImportIds:Object.fromEntries(ROSTERS.map(t=>[t,receipts[t].importId]))};
}
function createTrustedIndexOrchestrator({db,sealKey,cursorNow=Date.now}) {
  if(!db||!Buffer.isBuffer(sealKey)||sealKey.length!==32)throw Error('trusted_source_key_required');
  async function readTrustedSource() {
    const readback=await inspectSource(db,{now:cursorNow()});
    const revisionId='revision_'+hash({version:readback.sourceVersion,workforce:readback.sourceProof.workforceDigest}).slice(0,40);
    const ref=db.collection('newEventSearchSourceRevisions').doc(revisionId);
    const snap=await ref.get();const revision=snap.exists?snap.data():null;
    if(!revision||revision.certified!==true||revision.sourceVersion!==readback.sourceVersion)fail('revision_unverified');
    const workforceDigest=readback.sourceProof.workforceDigest;
    if(!verifyImportSeal({key:sealKey,seal:revision.seal,sourceProof:readback.sourceProof,
      workforceDigest,maxAgeMs:CERT_MAX_AGE,now:cursorNow()}))fail('seal_invalid');
    return {...readback,seal:revision.seal};
  }
  function verifyCertifiedSeal(seal,proof,workforce) {
    const rows=workforce.map(row=>({identityKey:row.identityKey,employeeIdExact:row.employeeIdExact,fullName:row.fullName})).sort((a,b)=>a.identityKey.localeCompare(b.identityKey,'en'));
    return proof.workforceDigest===fingerprint(rows)&&verifyImportSeal({key:sealKey,seal,sourceProof:proof,
      workforceDigest:proof.workforceDigest,maxAgeMs:CERT_MAX_AGE,now:cursorNow()});
  }
  async function certifyAndPublish() {
    const stateSnap=await stateRef(db).get(); const state=stateSnap.exists?stateSnap.data():null;
    if(!state)fail('source_state_missing');
    if(state.status==='ready' && !renewalDue(state,cursorNow())) {
      return {certified:false,reason:'current_certificate_not_due'};
    }
    let generation=state.generation;
    let snapshot;
    if(renewalDue(state,cursorNow())) {
      // Read all six genuine import receipts and every attested roster first.
      // Do NOT invent new receipts or replay any OneDrive import.
      snapshot=await inspectSource(db,{now:cursorNow()});
      if(snapshot.sourceVersion!==state.sourceVersion)fail('certified_source_changed');
      const replacementGeneration=crypto.randomBytes(16).toString('hex');
      await db.runTransaction(async tx=>{
        const latestSnap=await tx.get(stateRef(db));
        const latest=latestSnap.exists?latestSnap.data():null;
        if(!renewalDue(latest,cursorNow())||latest.sourceVersion!==state.sourceVersion
          ||latest.revisionId!==state.revisionId||latest.sealDigest!==state.sealDigest
          ||latest.generation!==state.generation||latest.validUntilMs!==state.validUntilMs)
          fail('concurrent_source_state_change');
        tx.set(stateRef(db),{status:'pending_certification',generation:replacementGeneration,
          reason:'scheduled_verified_same_source_renewal',invalidatedAt:new Date(cursorNow())}, {merge:true});
      });
      generation=replacementGeneration;
    } else if(state.status!=='pending_certification'||!text(generation)) {
      fail('source_state_not_pending');
    }
    snapshot=snapshot||await inspectSource(db,{now:cursorNow()});
    const revisionId='revision_'+hash({version:snapshot.sourceVersion,workforce:snapshot.sourceProof.workforceDigest}).slice(0,40);
    const nowMs=cursorNow(),issuedAt=nowMs;
    const seal=createImportSeal({key:sealKey,revisionId,sourceVersion:snapshot.sourceVersion,
      issuedAt,sourceProof:snapshot.sourceProof,workforceDigest:snapshot.sourceProof.workforceDigest});
    const sealDigest=hash(seal);
    const revRef=db.collection('newEventSearchSourceRevisions').doc(revisionId);
    const stateNow=await stateRef(db).get();
    if(stateNow.data()?.generation!==generation||stateNow.data()?.status!=='pending_certification')fail('source_changed_during_audit');
    await revRef.set({certified:true,sourceVersion:snapshot.sourceVersion,sealDigest,seal,
      coveredSlots:snapshot.coveredSlots,rosterImportIds:snapshot.rosterImportIds,
      sourceContract:WORKBOOK_SOURCE_CONTRACT,
      rosterWorkbookHashes:snapshot.rosterWorkbookHashes,
      rosterSemanticHashes:snapshot.rosterSemanticHashes,
      validUntilMs:issuedAt+CERT_MAX_AGE,createdAt:new Date(issuedAt)});
    const publisher=createIndexGenerationPublisher({db,readTrustedSource,verifyCertifiedSeal,now:cursorNow});
    // Unique epoch per re-certification; never reuse staged rows.
    const epoch='event_'+crypto.randomBytes(15).toString('hex');
    const promoted=await publisher({scopeKey:'event_global',epoch});
    await db.runTransaction(async tx=>{
      const stateCheck=await tx.get(stateRef(db));
      if(stateCheck.data()?.generation!==generation||stateCheck.data()?.status!=='pending_certification')fail('source_changed_during_promotion');
      tx.set(stateRef(db),{status:'ready',revisionId,sealDigest,sourceVersion:snapshot.sourceVersion,
        validUntilMs:issuedAt+CERT_MAX_AGE,generation,updatedAt:new Date()}, {merge:true});
    });
    return {certified:true,revisionId,epoch:promoted.epoch,rows:promoted.publishedRows};
  }
  return {readTrustedSource,verifyCertifiedSeal,certifyAndPublish};
}
module.exports={CATEGORIES,ROSTERS,CERT_MAX_AGE,RENEWAL_WINDOW_MS,renewalDue,hash,keyFromEnv,validateWorkforce,
  inspectSource,invalidateOnImport,recordTrustedImport,createTrustedIndexOrchestrator};
