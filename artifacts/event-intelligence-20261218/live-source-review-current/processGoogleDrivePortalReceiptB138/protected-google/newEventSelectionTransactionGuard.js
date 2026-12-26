'use strict';
// Server selection guard wired into the Event create transaction.
// All reads use the PROVIDED Firestore transaction before its first write.
const crypto = require('node:crypto');
const {validManifest} = require('./newEventSearchAuthority');
const {WORKBOOK_ROSTER_TYPES,verifyWorkbookReceiptContinuity,verifyActiveWorkbookReceipts}=require('./newEventImportSeal');
const {canonicalEmployeeId} = require('./newEventRosterEvidenceV2');
const VALID_SCOPES=new Set(['event_global']);
const ROLES=new Set(['owner','operation','line_manager','supervisor']);
function clean(v) {return String(v??'').trim();}
function reject(reason) { const e=Error('new_event_selection_not_verified'); e.code=reason;throw e; }
function checkDate(v) {if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const d=new Date(v+'T12:00:00Z');return Number.isFinite(d.valueOf())&&d.toISOString().slice(0,10)===v;}
function checkForm(form) { return form && checkDate(form.date) && ['day','night'].includes(form.shift)
  && typeof form.area==='string' && /^[a-z0-9_-]{2,48}$/.test(form.area)
  && typeof form.eventType==='string' && form.eventType.length>0 && form.eventType.length<=64
  && Number.isSafeInteger(form.durationDays) && form.durationDays>=1 && form.durationDays<=31; }
function entryId(scope,epoch,identityKey) {return crypto.createHash('sha256').update(scope+'|'+epoch+'|'+identityKey).digest('hex');}
function createNewEventSelectionTransactionGuard({db,now=Date.now,principalCurrent,personCurrent,normalizeRole,
    canonicalId=canonicalEmployeeId,readEffectiveDuty,maxManifestAgeMs=86400000}) {
  if(!db||typeof principalCurrent!=='function'||typeof personCurrent!=='function'
    ||typeof normalizeRole!=='function'||typeof readEffectiveDuty!=='function')throw Error('selection_dependencies_required');
  return async function assertSelection({transaction,context,actor,selection,event,form,dates}) {
    if(!transaction||typeof transaction.get!=='function'||typeof context?.auth?.uid!=='string'||!context.auth.uid
      ||context.auth.token?.firebase?.tenant||!selection||!event||!checkForm(form))reject('invalid_input');
    if(!Array.isArray(dates)||dates.length<1||dates.length>31||dates.length!==form.durationDays
      ||dates.some(d=>!checkDate(d)) ||new Set(dates).size!==dates.length)reject('invalid_dates');
    const startMs=new Date(form.date+'T12:00:00Z').valueOf();
    for(let i=0;i<dates.length;i++) {
      const expectedDate=new Date(startMs+i*86400000).toISOString().slice(0,10);
      if(dates[i]!==expectedDate)reject('invalid_dates');
    }
    if(!VALID_SCOPES.has(selection.scopeKey)||typeof selection.epoch!=='string'
      || !/^[a-zA-Z0-9_-]{12,100}$/.test(selection.epoch)
      ||typeof selection.identityKey!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(selection.identityKey))reject('invalid_selection');
    const uid=context.auth.uid;
    // This authority is read within the mutation transaction, NOT reused
    // from a previous search or a cached UI role.
    const principalSnap=await transaction.get(db.collection('employeeAccessPrincipals').doc(uid));
    const principal=principalSnap.exists?principalSnap.data():null;
    if(!principalCurrent(principal,uid,now()))reject('principal_revoked');
    const actorDocId=clean(principal.employeeDocumentId);
    if(!actorDocId||actorDocId.includes('/'))reject('invalid_actor');
    const actorSnap=await transaction.get(db.collection('employees').doc(actorDocId));
    const actorRecord=actorSnap.exists?actorSnap.data():null;
    const role=normalizeRole(principal.role);
    if(!ROLES.has(role)||!actorRecord||actorRecord.authUid!==uid||normalizeRole(actorRecord.role)!==role
      ||!personCurrent(actorRecord)||canonicalId(actorRecord.employeeIdNormalized||actorRecord.employeeId)!==canonicalId(principal.employeeId)
      ||canonicalId(actor.employeeId)!==canonicalId(principal.employeeId))reject('actor_not_eligible');
    if(selection.scopeKey!=='event_global')reject('unsupported_scope');
    const manifestSnap=await transaction.get(db.collection('newEventEmployeeSearchManifests').doc(selection.scopeKey));
    const manifest=manifestSnap.exists?manifestSnap.data():null;
    if(!validManifest(manifest,selection.scopeKey,now(),maxManifestAgeMs)||manifest.epoch!==selection.epoch)reject('stale_index');
    // A workbook receipt can change after certification without a new READY
    // manifest. Read the protected revision and all four source receipts in
    // the same save transaction, before any Event/revision write.
    if(typeof manifest.sourceRevisionId!=='string'
      ||!/^[A-Za-z0-9_-]{12,100}$/.test(manifest.sourceRevisionId))reject('stale_index');
    const revisionSnap=await transaction.get(db.collection('newEventSearchSourceRevisions')
      .doc(manifest.sourceRevisionId));
    const revision=revisionSnap.exists?revisionSnap.data():null;
    if(!revision||revision.certified!==true||revision.sourceVersion!==manifest.sourceVersion
      ||revision.sealDigest!==manifest.sealDigest)reject('stale_index');
    const sourceReceiptSnaps=[];
    for(const type of WORKBOOK_ROSTER_TYPES){
      sourceReceiptSnaps.push(await transaction.get(db.collection('newEventSourceImportReceipts').doc(type)));
    }
    const currentReceipts=Object.fromEntries(WORKBOOK_ROSTER_TYPES.map((type,i)=>
      [type,sourceReceiptSnaps[i].exists?sourceReceiptSnaps[i].data():null]));
    if(!verifyWorkbookReceiptContinuity(revision,currentReceipts)
      || !await verifyActiveWorkbookReceipts(db,currentReceipts,ref=>transaction.get(ref)))reject('stale_index');
    const entrySnap=await transaction.get(db.collection('newEventEmployeeSearchEntries')
      .doc(entryId(selection.scopeKey,selection.epoch,selection.identityKey)));
    const entry=entrySnap.exists?entrySnap.data():null;
    if(!entry||entry.scopeKey!==selection.scopeKey||entry.epoch!==selection.epoch
      ||entry.identityKey!==selection.identityKey||entry.ambiguousIdentity===true
      ||!canonicalId(entry.employeeIdCanonical))reject('index_identity_not_verified');
    const targetSnap=await transaction.get(db.collection('employees').doc(selection.identityKey));
    const target=targetSnap.exists?targetSnap.data():null;
    const effectiveId=canonicalId(target?.employeeIdNormalized||target?.employeeId);
    const currentName=clean(target?.fullName||target?.employeeName);
    if(!target||!personCurrent(target)||currentName!==clean(entry.displayName)
      ||effectiveId!==canonicalId(entry.employeeIdCanonical)
      ||canonicalId(event.employeeId)!==effectiveId ||canonicalId(selection.employeeId)!==effectiveId)
      reject('selected_employee_changed');
    // A missing effective roster is not treated as OFF. A search result with
    // UNKNOWN duty can be displayed, but cannot silently pass this save gate.
    const duty=[];
    for(const date of dates) {
      const proof=await readEffectiveDuty({transaction,db,identityKey:selection.identityKey,
        employeeId:effectiveId,form:{...form,date},manifest,actorUid:uid});
      if(!proof||proof.complete!==true||proof.fresh!==true
        ||!['ON_DUTY','OFF_DUTY'].includes(proof.status))reject('roster_unverified');
      // Attendance records require a working operational slot, not merely a known slot.
      if (['early_leave','late_coming'].includes(form.eventType) && proof.status !== 'ON_DUTY')
        reject('employee_unavailable');
      duty.push({date,status:proof?.status||'UNKNOWN',sourceVersion:proof?.sourceVersion||''});
    }
    return {verified:true,employeeId:effectiveId,identityKey:selection.identityKey,
      scopeKey:selection.scopeKey,epoch:selection.epoch,role,duty};
  };
}
module.exports={entryId,createNewEventSelectionTransactionGuard};
