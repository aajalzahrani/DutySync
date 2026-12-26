'use strict';
// Server-only staged certification pipeline. No mobile export. A receipt is
// written only after the trusted OneDrive importer returned success. A receipt
// alone is NOT a complete-source certificate; every source is read back.
const crypto=require('node:crypto');
const {planVerifiedIndex,fingerprint}=require('./newEventSearchSourceGate');
const { warningProofFrom, warningProofMatches } = require('./newEventRosterWarnings');
const {createImportSeal,verifyImportSeal,WORKBOOK_SOURCE_CONTRACT,matchesActiveWorkbook,verifyActiveWorkbookReceipts}=require('./newEventImportSeal');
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
function allowsImportSource(source,type) {
  return source === 'onedrive' || (type !== 'orientee_data' && ['google_drive','manual_upload'].includes(source));
}
function validSourceReceipt(row,type){return row&&row.type===type&&allowsImportSource(row.source,type)
  &&row.resultOk===true&&row.errorsCount===0
  &&(row.warningsCount===0 ? !row.newEventWarningProof : ROSTERS.includes(type) && row.activationId && !!warningProofFrom(row))
  &&/^[a-f0-9]{64}$/i.test(text(row.contentHash))
  &&Number.isSafeInteger(row.rowsCount)&&row.rowsCount>0
  &&typeof row.importId==='string'&&row.importId.length>8
  &&(!ROSTERS.includes(type)||(
    !!__c2Calendar.certifiableReceiptProof(row,type)
    &&/^[a-f0-9]{64}$/i.test(text(row.sourceWorkbookSha256))));}
function keyFromEnv(variable){const value=text(process.env[variable]);if(!/^[a-f0-9]{64}$/i.test(value))return null;return Buffer.from(value,'hex');}
function stateRef(db){return db.collection('newEventSearchSourceState').doc('event_global');}
async function invalidateOnImport(db,{source,type}) {
  if(!CATEGORIES.includes(type)) return;
  // Invalidate even for manual uploads. No attacker-controlled flags can promote.
  const generation=crypto.randomBytes(16).toString('hex');
  const batch = db.batch();
  batch.delete(db.collection('newEventSourceImportReceipts').doc(type));
  batch.set(stateRef(db),{status:'importing',type,source,
    generation,invalidatedAt:new Date()}, {merge:true});
  await batch.commit();
  return generation;
}
function matchesImportState(state,generation,source,type){
  return !!generation && state?.generation===generation && state.status==='importing'
    && state.source===source && state.type===type;
}
async function recordTrustedImport({db,source,type,contentHash,result,importId,sourceGeneration,sourceWorkbookSha256}) {
  if(!allowsImportSource(source,type)||!CATEGORIES.includes(type)||!result||result.ok===false) {
    if (CATEGORIES.includes(type)) {
      await db.runTransaction(async tx => {
        const state = (await tx.get(stateRef(db))).data();
        if (!matchesImportState(state,sourceGeneration,source,type))
          fail('import_generation_changed');
        tx.delete(db.collection('newEventSourceImportReceipts').doc(type));
        tx.set(stateRef(db), {status:'pending_certification',reason:'unverified_import'}, {merge:true});
      });
    }
    return {certified:false,reason:'unverified_import'};
  }
  const receiptRef = db.collection('newEventSourceImportReceipts').doc(type);
  const current=await stateRef(db).get();
  if(!matchesImportState(current.data(),sourceGeneration,source,type)) {
    if (result.replayed === true) {
      const existing = (await receiptRef.get()).data();
      if (validSourceReceipt(existing,type) && existing.source === source &&
          existing.contentHash === contentHash && existing.importId === importId) {
        return {certified:false,reason:'awaiting_full_source_readback'};
      }
    }
    fail('import_generation_changed');
  }
  const requiresCalendar=ROSTERS.includes(type);
  const rawSha=text(sourceWorkbookSha256).toLowerCase();
  const __c2Proof = requiresCalendar ? __c2Calendar.build(type,result,rawSha,assertOfficialPeriodDates) : null;
    const provenCalendar=!requiresCalendar || (!!__c2Proof&&__c2Proof.method!=='admin_anchored_headers_v2');
  const validResult=Number.isSafeInteger(result.rowsCount)&&result.rowsCount>0
    &&Number.isSafeInteger(result.errorsCount)&&result.errorsCount>=0
    &&Number.isSafeInteger(result.warningsCount)&&result.warningsCount>=0
    &&(!result.rosterType||result.rosterType===type)
    &&(!result.importId||result.importId===importId)
    &&/^[a-f0-9]{64}$/.test(text(contentHash))&&typeof importId==='string'&&importId.length>8;
  if(!provenCalendar||!validResult){
    const reason=validResult?'roster_physical_columns_not_verified':'import_result_unverified';
    // Preserve the original successful workbook import. It cannot certify the
    // search index. Clear an older receipt atomically so it cannot re-promote.
    await db.runTransaction(async tx=>{
      const state=await tx.get(stateRef(db));
      if(!matchesImportState(state.data(),sourceGeneration,source,type))fail('import_generation_changed');
      tx.delete(db.collection('newEventSourceImportReceipts').doc(type));
      tx.set(stateRef(db),{status:'pending_certification',
        reason,lastCompletedType:type},{merge:true});
    });
    return {certified:false,reason};
  }
  const receipt={
      ...(__c2Proof ? {sourceCalendarProof:__c2Proof}:{}),type,source:source,contentHash:text(contentHash),importId:text(importId),
    resultOk:true,errorsCount:Number(result.errorsCount||0),warningsCount:Number(result.warningsCount||0),
    ...(requiresCalendar && result.activationId && result.warningsCount > 0 && warningProofFrom(result, __c2Proof.dates)
      ? {newEventWarningProof: result.newEventWarningProof} : {}),
    rowsCount:Number(result.rowsCount||0),employeesCount:Number(result.employeesCount||0),
    sourceIdentityDigest:text(result.sourceIdentityDigest),
    readbackIdentityDigest:text(result.readbackIdentityDigest),
    readbackVerified:result.sourceReadbackVerified===true,
    directorySnapshotDigest:text(result.directorySnapshotDigest),
    directorySnapshotCount:Number(result.directorySnapshotCount||0),
    sourceRosterDates:Array.isArray(result.sourceRosterDates)?result.sourceRosterDates:[],
    sourcePhysicalCalendarVerified:requiresCalendar ? result.sourcePhysicalCalendarVerified === true : null,
    sourceWorkbookSha256:requiresCalendar?rawSha:'',
    // Originating from the same trusted importer as sourceRosterDates.
    period:Number.isSafeInteger(result.period)?result.period:null,
    year:Number.isSafeInteger(result.year)?result.year:null,
    duplicates:Number(result.sourceDuplicateCount||0),
    ...(result.activationId ? {activationId:result.activationId} : {}),
    sourceFile:text(result.fileName), recordedAt:new Date()};
  // Atomic generation check: a later overlapping import or employee mutation
  // must not be overwritten by an earlier import's delayed receipt.
  await db.runTransaction(async(tx)=>{
    const state=await tx.get(stateRef(db));
    if(!matchesImportState(state.data(),sourceGeneration,source,type))fail('import_generation_changed');
    if (result.activationId) {
      const activeRef = requiresCalendar ? db.collection('rosterUploads').doc(type) : db.collection('settings').doc('staffDataDirectory');
      const active = (await tx.get(activeRef)).data();
      if (active?.lastWorkbookActivationId !== result.activationId) fail('import_activation_changed');
      if (requiresCalendar && !matchesActiveWorkbook(receipt,active)) fail('roster_active_upload_unverified');
      if (!requiresCalendar && (active.lastSyncRows !== result.rowsCount || active.lastSource !== source)) fail('directory_active_upload_unverified');
    }
    if (type === 'staff_data' && source === 'google_drive' && receipt.directorySnapshotCount !== receipt.employeesCount) {
      const ids = result.staffMemberIds;
      if (!Array.isArray(ids) || ids.length !== receipt.employeesCount || ids.length > MAX_EMPLOYEES ||
          !ids.length || ids.some(id => typeof id !== 'string' || !id || id.length > 128 || canonicalEmployeeId(id) !== id) ||
          new Set(ids).size !== ids.length || !receipt.activationId || !receipt.readbackVerified ||
          receipt.duplicates !== 0) fail('staff_membership_unverified');
      const sorted = [...ids].sort();
      const digest = crypto.createHash('sha1').update(JSON.stringify(sorted)).digest('hex');
      if (digest !== receipt.sourceIdentityDigest || digest !== receipt.readbackIdentityDigest)
        fail('staff_membership_digest_mismatch');
      const root = receiptRef.collection('membership').doc(hash([receipt.activationId, digest]));
      for (let start = 0; start < sorted.length; start += 200) {
        const index = start / 200;
        tx.set(root.collection('pages').doc(String(index)), {
          index, activationId: receipt.activationId, sourceIdentityDigest: digest, members: sorted.slice(start, start + 200)
        });
      }
    }
    tx.set(receiptRef,receipt);
    tx.set(stateRef(db),{status:'pending_certification',lastCompletedType:type}, {merge:true});
  });
  return {certified:false,reason:'awaiting_full_source_readback'};
}
function resolveStaffMembership(employees, receipt, membership) {
  const profiles = new Set();
  for (const doc of employees) {
    const e = doc.data();
    if (!e.staffProfile || !e.staffDataHash) continue;
    const id = canonicalEmployeeId(e.employeeIdNormalized || e.employeeId);
    if (!id || profiles.has(id)) fail('staff_directory_identity_ambiguous');
    profiles.add(id);
  }
  const members = membership === undefined ? [...profiles] : membership;
  if (!Array.isArray(members) || members.length !== receipt.employeesCount ||
      members.length > MAX_EMPLOYEES || !members.every(id => profiles.has(id)) ||
      new Set(members).size !== members.length) fail('staff_membership_unverified');
  // Match the importer's exact identity serialization. The directory digest is
  // independently verified over all retained profiles, including historical rows.
  const digest = crypto.createHash('sha1').update(JSON.stringify([...members].sort())).digest('hex');
  if (!receipt.readbackVerified || receipt.duplicates !== 0 ||
      digest !== receipt.sourceIdentityDigest || digest !== receipt.readbackIdentityDigest)
    fail('staff_membership_digest_mismatch');
  return new Set(members);
}

async function readStaffMembership(db, receipt) {
  if (receipt.employeesCount === receipt.directorySnapshotCount) return undefined;
  if (!receipt.activationId || !/^[a-f0-9]{40}$/.test(receipt.sourceIdentityDigest))
    fail('staff_membership_receipt_unverified');
  const ref = db.collection('newEventSourceImportReceipts').doc('staff_data')
    .collection('membership').doc(hash([receipt.activationId, receipt.sourceIdentityDigest]));
  const pages = await ref.collection('pages').orderBy('index').limit(Math.ceil(MAX_EMPLOYEES / 200) + 1).get();
  const members = [];
  for (const [index, doc] of pages.docs.entries()) {
    const page = doc.data();
    if (page.index !== index || page.activationId !== receipt.activationId ||
        page.sourceIdentityDigest !== receipt.sourceIdentityDigest || !Array.isArray(page.members) ||
        !page.members.length || page.members.length > 200) fail('staff_membership_page_invalid');
    members.push(...page.members);
  }
  return members;
}
function validateWorkforce(employees,settings,receipts,today, __c2AppProof = null, membership) {
  if (settings.orientee?.appAuthorityCutoverComplete === true && !__c2AppProof) fail("app_managed_orientee_proof_required");

  const members = __c2AppProof ? resolveStaffMembership(employees, receipts.staff_data, membership) : null;
  const rows=[],allIds=new Set();let staffDocs=0,orienteeDocs=0;
  for(const doc of employees) {
    const e=doc.data()||{};
    const id=canonicalEmployeeId(e.employeeIdNormalized||e.employeeId);
    const exact=text(e.employeeIdRaw||e.employeeIdExact||e.employeeId||e.employeeIdNormalized);
    if(!id||!exact||!text(e.fullName||e.employeeName))fail('bad_employee_identity');
    if(allIds.has(id))fail('duplicate_employee_identity');allIds.add(id);
    if(e.staffProfile&&e.staffDataHash)staffDocs++;
    if(e.orienteeProfileSummary && (__c2AppProof ? __c2AppProof.ids.has(id) : !!e.orienteeDataHash))orienteeDocs++;
    // The roster directory cannot be supplemented by a manually created
    // employee with no attested OneDrive source identity. Inactive records
    // remain invisible; actor authorization is separately verified.
    const hasStaffProfile=!!e.staffProfile && !!e.staffDataHash;
    const verifiedStaff=hasStaffProfile && e.staffSourceActive===true && (!members || members.has(id));
    const verifiedOrientee=e.orienteeSourceActive === true && !!e.orienteeProfileSummary && (__c2AppProof ? __c2AppProof.activeIds.has(id) : !!e.orienteeDataHash);
    if(!verifiedStaff&&!verifiedOrientee){
      // A verified, ended rotation no longer contributes a directory candidate.
      // A Staff Data source can independently qualify the same person above.
      if (__c2AppProof?.outsidePeriodIds?.has(id) || (members && hasStaffProfile && !members.has(id))) continue;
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
  if (__c2AppProof) {
      const staff=receipts.staff_data;
      if (staff.activationId && settings.staff?.lastWorkbookActivationId !== staff.activationId) fail('directory_active_upload_unverified');
      if (staffDocs !== staff.directorySnapshotCount || orienteeDocs !== __c2AppProof.ids.size || Number(settings.staff?.lastSyncEmployees) !== staff.employeesCount || settings.staff?.lastSource !== staff.source) fail('directory_source_incomplete');
      const current=summarizeDirectory(employees,'staff_data');
      if (current.rows!==staff.directorySnapshotCount || current.digest!==staff.directorySnapshotDigest) fail('directory_changed_after_import');
      if (staff.readbackVerified!==true || staff.duplicates!==0 || staff.sourceIdentityDigest!==staff.readbackIdentityDigest) fail('directory_readback_unverified');
      return rows;
    }
    if(staffDocs!==receipts.staff_data.employeesCount
    ||orienteeDocs!==receipts.orientee_data.employeesCount
    ||Number(settings.staff?.lastSyncEmployees)!==receipts.staff_data.employeesCount
    ||Number(settings.orientee?.lastSyncEmployees)!==receipts.orientee_data.employeesCount
    ||settings.staff?.lastSource !== receipts.staff_data.source||settings.orientee?.lastSource!=='onedrive') fail('directory_source_incomplete');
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
    const __c2OrienteeSettings = await db.collection('settings').doc('orienteeDataDirectory').get();
    const __c2AppMode = __c2OrienteeSettings.data()?.appAuthorityCutoverComplete === true;
    const __c2Categories = __c2AppMode ? CATEGORIES.filter(t=>t!=='orientee_data') : CATEGORIES;

  const docs=await Promise.all(__c2Categories.map(t=>db.collection('newEventSourceImportReceipts').doc(t).get()));
  const receipts={};
  __c2Categories.forEach((type,i)=>{const data=docs[i].exists?docs[i].data():null;if(!validSourceReceipt(data,type))fail('missing_source_'+type);receipts[type]=data;});
  const [staffSnap,orienteeSnap,employeeDocs]=await Promise.all([
    db.collection('settings').doc('staffDataDirectory').get(),
    Promise.resolve(__c2OrienteeSettings),
    readBounded(db,db.collection('employees'),MAX_EMPLOYEES),
  ]);
  const __c2AppProof = __c2AppMode ? await __c2ReadAppAuthority(db,orienteeSnap.data(),employeeDocs,now) : null;
    const workforce=validateWorkforce(employeeDocs,{staff:staffSnap.data(),orientee:orienteeSnap.data()},receipts, undefined, __c2AppProof, __c2AppProof ? await readStaffMembership(db,receipts.staff_data) : undefined);
  if (!await verifyActiveWorkbookReceipts(db,receipts)) fail('roster_active_upload_unverified');
  const byRoster={},sets=[],coveredByRoster={};
  for(const type of ROSTERS) {
    const receipt = receipts[type];
    const expected=receipt.sourceRosterDates;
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
    const proof = __c2Calendar.certifiableReceiptProof(receipts[type], type);
    if(!proof||dates.size!==expected.length||expected.some(d=>!dates.has(d)))fail('roster_date_coverage_incomplete');
    if (!warningProofMatches(receipt, docs.map(doc => doc.data()))) fail('roster_warning_readback_unverified');
    if(proof.method==='admin_anchored_headers_v3'){
      const onCallDocs=await readBounded(db,db.collection('onCallDaily').where('importId','==',receipts[type].importId),MAX_ROSTER_DAYS);
      if(onCallDocs.some(doc=>doc.id!==doc.data()?.date)||!__c2Calendar.verifyAdminReadback(proof,docs.map(doc=>doc.data()),onCallDocs.map(doc=>doc.data()),receipts[type].importId))
        fail('admin_on_call_readback_unverified');
      coveredByRoster[type]=new Set(proof.dutyDates);
    }else coveredByRoster[type]=new Set(expected);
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
  const coveredSlots=dates.flatMap(date=>ROSTERS.filter(area=>coveredByRoster[area].has(date)).map(area=>`${date}_${area}`));
  // Versioned source-provenance contract. The semantic contentHash is NOT the
  // workbook bytes hash. Bind BOTH values to the signed sourceVersion and
  // importDigest, so an altered protected receipt invalidates the old seal.
  const __c2Contract = (__c2AppMode || CATEGORIES.some(t=>receipts[t]?.source==='manual_upload'||receipts[t]?.source==='google_drive') || ROSTERS.some(t=>!!receipts[t].sourceCalendarProof)) ? __c2Calendar.CONTRACT : WORKBOOK_SOURCE_CONTRACT;
  if (__c2Contract !== __c2Calendar.CONTRACT && ROSTERS.some(type => receipts[type].warningsCount > 0))
    fail('warning_proof_requires_verified_calendar_contract');
    const sourceReceipts=__c2Categories.map(type=>{
    const receipt=receipts[type],isRoster=ROSTERS.includes(type);
    const rawWorkbookSha256=isRoster?text(receipt.sourceWorkbookSha256).toLowerCase():null;
    if(isRoster && (!__c2Calendar.receiptProof(receipt,type)
      || !/^[a-f0-9]{64}$/.test(rawWorkbookSha256)))fail('raw_workbook_source_unverified');
    return {
      ...(__c2Contract===__c2Calendar.CONTRACT ? {source:receipt.source,...(isRoster?{calendarProof:__c2Calendar.receiptProof(receipt,type),
      ...(receipt.newEventWarningProof ? {warningProof:receipt.newEventWarningProof} : {})}:{})}:{}),type,contentHash:receipt.contentHash,importId:receipt.importId,
      rowsCount:receipt.rowsCount,
      directorySnapshotDigest:receipt.directorySnapshotDigest||'',
      sourceRosterDates:receipt.sourceRosterDates||[],
      period:receipt.period??null,year:receipt.year??null,
      sourceProvenanceContract:isRoster ? (__c2Contract===__c2Calendar.CONTRACT ? 'verified_raw_workbook_calendar_v4' : 'trusted_onedrive_raw_workbook_sha256_v1') : 'directory_semantic_hash_v1',
      sourceWorkbookSha256:rawWorkbookSha256,
      sourcePhysicalCalendarVerified:isRoster ? receipt.sourcePhysicalCalendarVerified === true : null};
  });
  if (__c2AppProof) sourceReceipts.push({type:'orientee_app_authority',contract:'app_managed_orientee_linkage_v1',directoryDigest:__c2AppProof.digest,rowsCount:__c2AppProof.ids.size});
    const sourceVersion=hash({sourceContract:__c2Contract,
    sourceReceipts,coveredSlots,rosterDigests:ROSTERS.map(t=>[t,[...byRoster[t]]])});
  const normalized=workforce.map(row=>({identityKey:row.identityKey,employeeIdExact:row.employeeIdExact,fullName:row.fullName})).sort((a,b)=>a.identityKey.localeCompare(b.identityKey,'en'));
  const workforceDigest=fingerprint(normalized),sourceProof={rosterCertified:true,importComplete:true,
    importDigest:hash({sourceVersion,sourceReceipts}),workforceDigest,
    sourceRows:workforce.length,invalidIdentities:0,duplicateIdentities:0};
  return {
      sourceContract:__c2Contract,...(__c2Contract===__c2Calendar.CONTRACT?{rosterSourceKinds:Object.fromEntries(ROSTERS.map(t=>[t,receipts[t].source])),rosterCalendarDigests:Object.fromEntries(ROSTERS.map(t=>[t,__c2Calendar.receiptContinuityDigest(receipts[t],t)]))}:{}),sourceVersion,workforce,sourceProof,coveredSlots,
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
    await db.runTransaction(async tx => {
      const stateNow=await tx.get(stateRef(db));
      if(stateNow.data()?.generation!==generation||stateNow.data()?.status!=='pending_certification')fail('source_changed_during_audit');
      tx.set(revRef,{
      ...(snapshot.sourceContract===__c2Calendar.CONTRACT?{rosterSourceKinds:snapshot.rosterSourceKinds,rosterCalendarDigests:snapshot.rosterCalendarDigests}:{}),certified:true,sourceVersion:snapshot.sourceVersion,sealDigest,seal,
      coveredSlots:snapshot.coveredSlots,rosterImportIds:snapshot.rosterImportIds,
      sourceContract:snapshot.sourceContract,
      rosterWorkbookHashes:snapshot.rosterWorkbookHashes,
      rosterSemanticHashes:snapshot.rosterSemanticHashes,
      validUntilMs:issuedAt+CERT_MAX_AGE,createdAt:new Date(issuedAt)});
    });
    const promoteSource = async (tx, seal) => {
      const stateCheck=await tx.get(stateRef(db));
      if(stateCheck.data()?.generation!==generation||stateCheck.data()?.status!=='pending_certification'
          || hash(seal)!==sealDigest || cursorNow()>=issuedAt+CERT_MAX_AGE)fail('source_changed_during_promotion');
      tx.set(stateRef(db),{status:'ready',revisionId,sealDigest,sourceVersion:snapshot.sourceVersion,
        validUntilMs:issuedAt+CERT_MAX_AGE,generation,updatedAt:new Date()}, {merge:true});
    };
    const publisher=createIndexGenerationPublisher({db,readTrustedSource,verifyCertifiedSeal,now:cursorNow,promoteSource});
    const epoch='event_'+crypto.randomBytes(15).toString('hex');
    const promoted=await publisher({scopeKey:'event_global',epoch});
    return {certified:true,revisionId,epoch:promoted.epoch,rows:promoted.publishedRows};
  }
  return {readTrustedSource,verifyCertifiedSeal,certifyAndPublish};
}
module.exports={CATEGORIES,ROSTERS,CERT_MAX_AGE,RENEWAL_WINDOW_MS,renewalDue,hash,keyFromEnv,validateWorkforce,
  inspectSource,invalidateOnImport,recordTrustedImport,createTrustedIndexOrchestrator};

const __c2Calendar=require('./newEventCalendarProof.cjs');
const __c2AppValidator=require('./newEventAppManagedAuthority.cjs');
function __c2ClaimRef(db,kind,value) {
    const digest = crypto.createHash('sha256').update(`${kind}:${String(value || '')}`, 'utf8').digest('hex');
    return db.collection('orienteeDirectoryClaims').doc(`${kind}_${digest}`);
  }
async function __c2ReadAppAuthority(db,settings,employees,now){
 const schema={"authority":"dutysync_app","version":1,"writerKeys":["orienteeId","displayName","gender","level","phoneNumber","kfmcEmail","startDate","finishDate","orienteeActive"],"cutoverKeys":["orienteeId","displayName","gender","level","phoneNumber","kfmcEmail","startDate","finishDate","orienteeActive"],"idKind":"id","emailKind":"email"},max=Math.min(MAX_EMPLOYEES,5000);
 const [directory,claimDocs]=await Promise.all([readBounded(db,db.collection('orienteeDirectory'),max),readBounded(db,db.collection('orienteeDirectoryClaims'),max*2)]);
 const dirs=directory.map(doc=>({id:doc.id,data:doc.data()||{}})), people=employees.map(doc=>({id:doc.id,data:doc.data()||{}}));
 const claims=claimDocs.map(doc=>{const data=doc.data()||{},kind=data.kind,key=kind===schema.idKind?data.ownerOrienteeId:kind===schema.emailKind?data.email:null;if(typeof key!=='string'||!key||__c2ClaimRef(db,kind,key).id!==doc.id)fail('orientee_claim_document_unverified');return {kind,key,data};});
 const proof=__c2AppValidator.verifyInternalAuthority({settings,directory:dirs,employees:people,claims,schema,canonicalId:canonicalEmployeeId,maxRows:max});
 if(!proof.verified)fail('orientee_app_authority_unverified');
 const ids=new Set(dirs.map(x=>x.id)),today=new Date(now+3*60*60*1000).toISOString().slice(0,10),activeIds=new Set(dirs.filter(x=>x.data.orienteeActive===true&&x.data.startDate<=today&&today<=x.data.finishDate).map(x=>x.id));
 const directoryDigest=dirs.map(x=>({id:x.id,revision:x.data.profileRevision,authority:x.data.profileAuthority,version:x.data.profileAuthorityVersion,profile:Object.fromEntries(schema.writerKeys.filter(k=>k!=='orienteeId').map(k=>[k,x.data[k]]))})).sort((a,b)=>a.id.localeCompare(b.id,'en'));
 const mirrors=people.filter(x=>ids.has(canonicalEmployeeId(x.data.employeeIdNormalized||x.data.employeeId))).map(x=>({id:x.id,employeeId:x.data.employeeIdNormalized,hash:x.data.orienteeProfileHash,uid:x.data.authUid||'',role:x.data.role||'',staff:x.data.staffSourceActive===true,orientee:x.data.orienteeSourceActive===true,access:x.data.effectiveAccessActive===true,isActive:x.data.isActive!==false})).sort((a,b)=>a.id.localeCompare(b.id,'en'));
 const bindings=claims.map(x=>[x.kind,x.key,x.data.ownerOrienteeId]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b),'en'));
 const outsidePeriodIds = new Set(dirs.filter(({data}) =>
   data.orienteeActive === true && (data.finishDate < today || today < data.startDate)
 ).map(({id}) => id));
 return {ids,activeIds,outsidePeriodIds,digest:hash({directory:directoryDigest,mirrors,bindings,activeIds:[...activeIds].sort()})};
}
