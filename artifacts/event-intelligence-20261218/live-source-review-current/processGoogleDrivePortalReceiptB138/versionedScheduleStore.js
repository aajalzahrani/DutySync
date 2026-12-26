'use strict';

const { createHash, randomUUID } = require('node:crypto');
const {STAFF_REVISION,staffRevision,prepareStaffPage}=require('./staffDirectoryWorkbookEdits.cjs');
const {reviewEpochPath,prepareReviewedProjection}=require('./personnelWorkbookReviewOverlay.cjs');
const {planJournalReplay}=require('./operationalEditReconciliation.cjs');
const {stageDashboardPublicationSignals}=require('./dashboardPublicationSignals.cjs');

const FAMILY_COLLECTIONS = Object.freeze({
  roster: Object.freeze([
    'employeeRosters', 'rosterDailyCoverage', 'rosterUploads', 'swapAvailabilityIndex',
    'onCallDaily', 'manpowerRosterAttestations', 'systemSignals',
  ]),
  staff: Object.freeze(['employees', 'settings']),
  personnel: Object.freeze(['personnelFiles', 'personnelFileSyncRuns', 'settings']),
});
const FAMILY_BY_TYPE = Object.freeze({
  cc: 'roster', gc: 'roster', ambulatory: 'roster', admin: 'roster',
  staff_data: 'staff', personnel_file: 'personnel',
});
const SOURCE_SETTINGS = Object.freeze({ staff: 'staffDataDirectory', personnel: 'personnelFile' });
const TYPES = Object.keys(FAMILY_BY_TYPE);
const VERSION = /^[a-f0-9-]{36}$/;
const HASH = /^[a-f0-9]{64}$/;

function rollbackCopyDigest(data) {
  const canonical=value=>{
    if(Array.isArray(value))return value.map(canonical);
    if(Buffer.isBuffer(value))return {bytes:value.toString('base64')};
    if(value instanceof Date)return {date:value.toISOString()};
    if(value&&typeof value.toDate==='function'&&Number.isInteger(value.seconds)){
      return {timestamp:[value.seconds,value.nanoseconds]};
    }
    if(value?.constructor?.name==='DocumentReference')return {reference:value.path};
    if(value?.constructor?.name==='GeoPoint')return {point:[value.latitude,value.longitude]};
    if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
    return value;
  };
  return createHash('sha256').update(JSON.stringify(canonical(data))).digest('hex');
}
function deny(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function requireType(type) {
  if (!Object.hasOwn(FAMILY_BY_TYPE, type)) deny('VERSIONED_IMPORT_UNKNOWN_TYPE');
  return FAMILY_BY_TYPE[type];
}

function scopedCollection(root, family, collectionName) {
  if (!FAMILY_COLLECTIONS[family]?.includes(collectionName)) deny('VERSIONED_IMPORT_COLLECTION_OUT_OF_SCOPE');
  const ref = root.collection(collectionName);
  if (collectionName !== 'settings') return ref;
  return {
    doc(name) {
      if (name !== SOURCE_SETTINGS[family]) deny('VERSIONED_IMPORT_SETTING_OUT_OF_SCOPE');
      return ref.doc(name);
    },
  };
}

function readVersionPath(type, collectionName, id, manifest) {
  const family = requireType(type);
  const version = manifest?.families?.[family]?.version;
  if (manifest?.schema !== 1 || !VERSION.test(version || '')) deny('VERSIONED_IMPORT_NO_COMMITTED_GENERATION');
  if (!FAMILY_COLLECTIONS[family].includes(collectionName)) deny('VERSIONED_IMPORT_COLLECTION_OUT_OF_SCOPE');
  if (typeof id !== 'string' || !id || id.includes('/') || id === '.' || id === '..') deny('VERSIONED_IMPORT_INVALID_DOCUMENT');
  if (collectionName === 'settings' && id !== SOURCE_SETTINGS[family]) deny('VERSIONED_IMPORT_SETTING_OUT_OF_SCOPE');
  return 'scheduleDatasets/' + version + '/' + collectionName + '/' + id;
}

function createVersionedImportStore({ db, admin, validatePublish, authorizeRollback, verifyFreshness, preparePlanBaseline, now = Date.now }) {
  if (typeof validatePublish !== 'function') deny('VERSIONED_IMPORT_PUBLISH_VALIDATOR_REQUIRED');
  const active = db.doc('scheduleImportManifests/current');
  const leaseRef = db.doc('settings/oneDriveScheduleSync');
  const operationalEdits = db.doc('scheduleOperationalEdits/current');
  const reviewEpoch = db.doc(reviewEpochPath);
  const staffEditRevision = db.doc(STAFF_REVISION);
  function credentialEpoch(snapshot){
    const sequence=snapshot.data()?.sequence??0;
    if(!Number.isSafeInteger(sequence)||sequence<0)deny('PERSONNEL_REVIEW_EPOCH_INVALID');
    return sequence;
  }
  const source = version => db.collection('scheduleDatasets').doc(version);
  const lock = family => db.collection('scheduleImportVersionLocks').doc(family);
  const stamp = () => admin.firestore.FieldValue.serverTimestamp();
  function requireLease(doc, leaseId) {
    if (!leaseId || doc?.importLockJobId !== leaseId || !(doc.importLockUntil?.toMillis() > now())) {
      deny('VERSIONED_IMPORT_LEASE_LOST');
    }
  }
  function familyEntry(manifest, family) {
    return manifest?.families?.[family]?.version || null;
  }
  async function begin({ type, workbookHash, leaseId, provider, fileName, expectedVersion }) {
    const family = requireType(type);
    if (!HASH.test(workbookHash || '')) deny('VERSIONED_IMPORT_WORKBOOK_HASH_REQUIRED');
    if (!['onedrive', 'google_drive', 'manual_upload'].includes(provider)) deny('VERSIONED_IMPORT_PROVIDER_INVALID');
    const version = randomUUID();
    const accepted = lock(family).collection('acceptedWorkbooks').doc(type + '_' + workbookHash);
    return db.runTransaction(async tx => {
      const [lease, published, pending, acceptedDoc, edits] = await tx.getAll(leaseRef, active, lock(family), accepted, operationalEdits);
      const editState=edits.data();
      const baseEditSequence=editState?.sequence??null;
      if(baseEditSequence!==null&&(!Number.isSafeInteger(baseEditSequence)||baseEditSequence<0)){
        deny('VERSIONED_IMPORT_EDIT_WATERMARK_INVALID');
      }
      requireLease(lease.data(), leaseId);
      const current = familyEntry(published.data(), family);
      if(published.data()?.continuity?.[type])deny('FRESHNESS_CONTINUITY_BASELINE_REQUIRED');
      if (acceptedDoc.exists) {
        const saved = acceptedDoc.data();
        if (saved.version === current || saved.version === published.data()?.workbooks?.[type]?.version) {
          return { status: 'replay', version: current, activationVersion: saved.version, result: saved.result };
        }
        deny('VERSIONED_IMPORT_SUPERSEDED_WORKBOOK');
      }
      if (expectedVersion !== current) deny('VERSIONED_IMPORT_BASE_CHANGED');
      const personnelReviewEpoch=family==='personnel'?credentialEpoch(await tx.get(reviewEpoch)):null;
      const directoryRevision=family==='staff'?staffRevision(await tx.get(staffEditRevision)):null;
      const previous = pending.data();
      if (previous?.version && previous.leaseId === leaseId) deny('VERSIONED_IMPORT_ALREADY_IN_PROGRESS');
      if (previous?.version) {
        const orphan = source(previous.version);
        const snapshot = (await tx.get(orphan)).data();
        if (snapshot?.status === 'building') tx.update(orphan, { status: 'abandoned', abandonedAt: stamp() });
      }
      const context = { family, type, workbookHash, provider, fileName, baseVersion: current, version, leaseId, baseEditSequence, personnelReviewEpoch, staffEditRevision:directoryRevision };
      tx.create(source(version), { ...context, status: 'building', startedAt: stamp(), writeBatches: 0 });
      tx.set(lock(family), { version, leaseId });
      return { status: 'building', ...context };
    });
  }
  function requireBuilding(generation, prepared, currentLock) {
    if (generation?.status !== 'building' || generation.version !== prepared.version ||
        generation.leaseId !== prepared.leaseId || currentLock?.version !== prepared.version) {
      deny('VERSIONED_IMPORT_STAGING_FENCED');
    }
  }
  async function stagingTransaction(prepared, work) {
    const target = source(prepared.version);
    return db.runTransaction(async tx => {
      const [generation, currentLease, currentLock] = await tx.getAll(target, leaseRef, lock(prepared.family));
      requireLease(currentLease.data(), prepared.leaseId);
      requireBuilding(generation.data(), prepared, currentLock.data());
      const result = await work(fencedTransaction(tx, prepared));
      tx.update(target, { writeBatches: admin.firestore.FieldValue.increment(1), stagedAt: stamp() });
      return result;
    });
  }
  function fencedTransaction(tx, prepared) {
    const prefix = 'scheduleDatasets/' + prepared.version + '/';
    function check(ref) {
      const parts = ref?.path?.split('/') || [];
      if (parts.length !== 4 || !ref.path.startsWith(prefix)) deny('VERSIONED_IMPORT_WRITE_OUTSIDE_GENERATION');
      if (!FAMILY_COLLECTIONS[prepared.family].includes(parts[2])) deny('VERSIONED_IMPORT_COLLECTION_OUT_OF_SCOPE');
      if (parts[2] === 'settings' && parts[3] !== SOURCE_SETTINGS[prepared.family]) deny('VERSIONED_IMPORT_SETTING_OUT_OF_SCOPE');
    }
    return {
      get(ref) { return tx.get(ref); },
      getAll(...refs) { return tx.getAll(...refs); },
      set(ref, ...args) { check(ref); return tx.set(ref, ...args); },
      create(ref, ...args) { check(ref); return tx.create(ref, ...args); },
      update(ref, ...args) { check(ref); return tx.update(ref, ...args); },
      delete(ref, ...args) { check(ref); return tx.delete(ref, ...args); },
    };
  }
  function stagedFirestore(prepared) {
    const root = source(prepared.version);
    return {
      collection(name) {
        const original = scopedCollection(root, prepared.family, name);
        return new Proxy(original, {
          get(target, key) {
            if (key === 'add' && name !== 'settings') return async data => {
              const ref = target.doc();
              await stagingTransaction(prepared, tx => tx.create(ref, data));
              return ref;
            };
            if (key === 'doc') return (...args) => {
              const ref = target.doc(...args);
              return new Proxy(ref, {
                get(doc, member) {
                  if (['set','delete','create','update'].includes(member)) {
                    return (...inputs) => stagingTransaction(prepared, tx => {
                      tx[member](doc, ...inputs);
                    });
                  }
                  const value = Reflect.get(doc, member);
                  return typeof value === 'function' ? value.bind(doc) : value;
                },
              });
            };
            const value = Reflect.get(target, key);
            return typeof value === 'function' ? value.bind(target) : value;
          },
        });
      },
      getAll: (...refs) => db.getAll(...refs),
      runTransaction: work => stagingTransaction(prepared, work),
      batch() {
        const writes = [];
        let committed = false;
        function add(method, args) {
          if (committed) deny('VERSIONED_IMPORT_BATCH_ALREADY_COMMITTED');
          writes.push({ method, args });
        }
        return {
          set: (...args) => add('set', args),
          create: (...args) => add('create', args),
          update: (...args) => add('update', args),
          delete: (...args) => add('delete', args),
          async commit() {
            if (committed) deny('VERSIONED_IMPORT_BATCH_ALREADY_COMMITTED');
            committed = true;
            if (!writes.length) return [];
            return stagingTransaction(prepared, tx => {
              for (const write of writes) tx[write.method](...write.args);
            });
          },
        };
      },
    };
  }
  async function reconcileRosterStage(prepared) {
    if(prepared.family!=='roster')return;
    const target=source(prepared.version);
    let complete=false;
    while(!complete){
      complete=await db.runTransaction(async tx=>{
        const [stage,lease,familyLock,edits,head]=await tx.getAll(target,leaseRef,lock('roster'),operationalEdits,active);
        requireLease(lease.data(),prepared.leaseId);
        requireBuilding(stage.data(),prepared,familyLock.data());
        const state=edits.data(),base=stage.data();
        if((state?.sequence??null)!==(base.baseEditSequence??null)||familyEntry(head.data(),'roster')!==prepared.baseVersion){
          deny('VERSIONED_IMPORT_BASE_CHANGED');
        }
        if(!Number.isSafeInteger(state?.rosterJournalStartSequence)){
          if(Number.isSafeInteger(state?.unreconciledRosterEditSequence))deny('VERSIONED_IMPORT_OPERATIONAL_EDITS_REQUIRE_RECONCILIATION');
          return true;
        }
        const durable=base.reconciliationCursor??state.rosterJournalStartSequence;
        if(durable===state.sequence)return true;
        const replay=await planJournalReplay({tx,db,root:target.path,paged:true,after:durable,through:state.sequence,
          baselineRoot:prepared.baseVersion?source(prepared.baseVersion).path:null});
        replay.apply();
        const done=replay.through===state.sequence;
        tx.update(target,{reconciliationCursor:replay.through,
          ...(done?{reconciledRosterEditSequence:replay.through,reconciledAt:stamp()}:{}),
          writeBatches:admin.firestore.FieldValue.increment(1)});
        return done;
      });
    }
  }
  async function personnelReviewPage(tx,target,progress){
    if(!progress.personnelPurgeProjectionComplete){
      let query=db.collection('schedulePersonnelPurgeAuthority').orderBy(admin.firestore.FieldPath.documentId()).limit(6);
      if(progress.personnelPurgeCursor)query=query.startAfter(progress.personnelPurgeCursor);
      const retired=(await tx.get(query)).docs;
      if(!retired.length)return {personnelPurgeProjectionComplete:true};
      const files=await tx.getAll(...retired.map(doc=>target.collection('personnelFiles').doc(doc.id)));
      const deleted=[];
      for(const [index,snapshot] of files.entries()){
        if(!snapshot.exists)continue;
        const cutoff=retired[index].data()?.retiredAt,data=snapshot.data();
        const timestamps=['updatedAt','lastSyncedAt','lastPersonnelReviewAt','sourceUpdatedAt'].map(field=>data[field]).filter(Boolean);
        if(!cutoff||!Number.isInteger(cutoff.seconds)||timestamps.some(ts=>!Number.isInteger(ts.seconds)))
          deny('PERSONNEL_PURGE_RECONCILIATION_EVIDENCE_REQUIRED');
        if(!timestamps.length)deny('PERSONNEL_PURGE_RECONCILIATION_EVIDENCE_REQUIRED');
        const newer=timestamps.some(ts=>ts.seconds>cutoff.seconds||ts.seconds===cutoff.seconds&&ts.nanoseconds>cutoff.nanoseconds);
        if(!newer){
          tx.delete(snapshot.ref);
          deleted.push(snapshot.id);
        }
      }
      return {personnelPurgeCursor:retired.at(-1).id,personnelPurgeProjectionComplete:false,
        personnelReviewPageDigest:rollbackCopyDigest(['inactive_purge',deleted]),personnelReviewProjectionComplete:false};
    }
    let query=db.collection('personnelFiles').orderBy('lastPersonnelReviewAt')
      .orderBy(admin.firestore.FieldPath.documentId()).limit(2);
    if(progress.personnelReviewCursor)query=query.startAfter(progress.personnelReviewCursor.at,progress.personnelReviewCursor.id);
    const scanned=(await tx.get(query)).docs;
    if(!scanned.length)return {personnelReviewProjectionComplete:true};
    const {certificateKey,normalizePersonnelSettings,summarizeConsolidatedItems}=require('./personnelFileSync');
    const {canonicalRequirementAlias}=require('./personnelRequirementAliases.cjs');
    const calculator={
      key:value=>canonicalRequirementAlias(value,certificateKey),
      summarize:summarizeConsolidatedItems,
    };
    const refs=scanned.map(doc=>target.collection('personnelFiles').doc(doc.id));
    const [settings,...current]=await tx.getAll(target.collection('settings').doc('personnelFile'),...refs);
    const projections=[];
    for(const [index,document] of scanned.entries()){
      const projection=await prepareReviewedProjection({tx,db,source:document,target:current[index],
        settings:normalizePersonnelSettings(settings.data()),calculator});
      if(projection)projections.push({ref:refs[index],projection});
    }
    for(const {ref,projection} of projections)tx.set(ref,projection,{merge:true});
    const last=scanned.at(-1);
    return {personnelReviewCursor:{id:last.id,at:last.data().lastPersonnelReviewAt},personnelReviewProjectionComplete:false,
      personnelReviewPageDigest:rollbackCopyDigest(projections.map(item=>[item.ref.id,item.projection]))};
  }
  async function reconcilePersonnelStage(prepared){
    if(prepared.family!=='personnel')return;
    const target=source(prepared.version);
    for(;;){
      const done=await db.runTransaction(async tx=>{
        const [stage,lease,current,epoch,head]=await tx.getAll(target,leaseRef,lock('personnel'),reviewEpoch,active);
        requireLease(lease.data(),prepared.leaseId);
        requireBuilding(stage.data(),prepared,current.data());
        const progress=stage.data();
        if(progress.personnelReviewEpoch!==credentialEpoch(epoch)||familyEntry(head.data(),'personnel')!==prepared.baseVersion)
          deny('PERSONNEL_REVIEW_PUBLICATION_SOURCE_CHANGED');
        if(progress.personnelReviewProjectionComplete)return true;
        const page=await personnelReviewPage(tx,target,progress);
        tx.update(target,{...page,writeBatches:admin.firestore.FieldValue.increment(1),stagedAt:stamp()});
        return page.personnelReviewProjectionComplete;
      });
      if(done)return;
    }
  }
  async function abandonPersonnelReviewRace(prepared){
    if(prepared.family!=='personnel')return false;
    const generation=source(prepared.version);
    const accepted=lock('personnel').collection('acceptedWorkbooks').doc(prepared.type+'_'+prepared.workbookHash);
    return db.runTransaction(async tx=>{
      const [stage,head,epoch,pending,lease,receipt]=await tx.getAll(generation,active,reviewEpoch,
        lock('personnel'),leaseRef,accepted);
      requireLease(lease.data(),prepared.leaseId);
      requireBuilding(stage.data(),prepared,pending.data());
      if(receipt.exists||familyEntry(head.data(),'personnel')!==prepared.baseVersion||
        stage.data().personnelReviewEpoch===credentialEpoch(epoch))return false;
      tx.update(generation,{status:'abandoned',reason:'personnel_review_changed',abandonedAt:stamp()});
      tx.delete(pending.ref);
      return true;
    });
  }
  async function preparePersonnelRollback({expectedVersion,operationId,leaseId,approval}){
    const target=source(operationId);
    const audit=db.collection('scheduleImportVersionActivations').doc(operationId);
    for(;;){
      const action=await db.runTransaction(async tx=>{
        const [lease,head,epoch,pending,checkpoint,previousAudit]=await tx.getAll(
          leaseRef,active,reviewEpoch,lock('personnel'),target,audit);
        if(previousAudit.exists)return 'same';
        requireLease(lease.data(),leaseId);
        const manifest=head.data(),before=manifest?.families?.personnel,revision=credentialEpoch(epoch);
        if(pending.exists||before?.version!==expectedVersion)deny('VERSIONED_IMPORT_ROLLBACK_CONFLICT');
        const previous=before.previousVersion;
        if(!VERSION.test(previous||'')||previous===operationId)deny('VERSIONED_IMPORT_ROLLBACK_UNAVAILABLE');
        const previousRef=source(previous);
        const prior=(await tx.get(previousRef)).data();
        if(prior?.status!=='committed'||prior.family!=='personnel'||!HASH.test(prior.proofDigest||''))
          deny('VERSIONED_IMPORT_ROLLBACK_UNAVAILABLE');
        const historic=revision===0&&!checkpoint.exists
          ? await tx.get(db.collection('personnelFiles').orderBy('lastPersonnelReviewAt').limit(1))
          : null;
        if(historic?.empty)return 'same';
        if(!await authorizeRollback({tx,family:'personnel',expectedVersion,previous,approval}))
          deny('VERSIONED_IMPORT_ROLLBACK_UNAUTHORIZED');
        const progress=checkpoint.data();
        if(!progress){
          tx.create(target,{status:'rollback_reconciling',family:'personnel',version:operationId,baseVersion:prior.baseVersion||null,
            rollbackFrom:expectedVersion,rollbackSource:previous,originProofDigest:prior.proofDigest,
            personnelReviewEpoch:revision,copyCollection:0,copyAfter:null,
            rollbackTraceDigest:rollbackCopyDigest([prior.proofDigest,revision]),workbookEntries:prior.workbookEntries||{},
            continuityEntries:prior.continuityEntries||{},startedAt:stamp()});
          return 'continue';
        }
        if(progress.status!=='rollback_reconciling'||progress.rollbackFrom!==expectedVersion||
          progress.rollbackSource!==previous||progress.originProofDigest!==prior.proofDigest||
          progress.personnelReviewEpoch!==revision)deny('PERSONNEL_REVIEW_ROLLBACK_SOURCE_CHANGED');
        const collections=FAMILY_COLLECTIONS.personnel;
        if(progress.copyCollection<collections.length){
          const name=collections[progress.copyCollection];
          let query=previousRef.collection(name).orderBy(admin.firestore.FieldPath.documentId()).limit(4);
          if(progress.copyAfter)query=query.startAfter(progress.copyAfter);
          const scan=(await tx.get(query)).docs;
          for(const doc of scan)tx.create(target.collection(name).doc(doc.id),doc.data());
          tx.update(target,scan.length?{copyAfter:scan.at(-1).id,
            rollbackTraceDigest:rollbackCopyDigest([progress.rollbackTraceDigest,name,scan.map(doc=>[doc.id,rollbackCopyDigest(doc.data())])])}:
            {copyCollection:progress.copyCollection+1,copyAfter:null});
          return 'continue';
        }
        if(progress.personnelReviewProjectionComplete)return 'ready';
        const page=await personnelReviewPage(tx,target,progress);
        tx.update(target,{...page,rollbackTraceDigest:rollbackCopyDigest([progress.rollbackTraceDigest,page])});
        return page.personnelReviewProjectionComplete?'ready':'continue';
      });
      if(action!=='continue')return action==='ready'?target:null;
    }
  }

  async function reconcileStaffStage(prepared){
    if(prepared.family!=='staff')return;
    const target=source(prepared.version);
    for(;;){
      const done=await db.runTransaction(async tx=>{
        const [stage,lease,pending,revision,head]=await tx.getAll(target,leaseRef,lock('staff'),staffEditRevision,active);
        requireLease(lease.data(),prepared.leaseId);
        requireBuilding(stage.data(),prepared,pending.data());
        const progress=stage.data();
        if(progress.staffEditRevision!==staffRevision(revision)||familyEntry(head.data(),'staff')!==prepared.baseVersion)
          deny('STAFF_DIRECTORY_PUBLICATION_SOURCE_CHANGED');
        if(progress.staffEditProjectionComplete)return true;
        const {digestInput,...page}=await prepareStaffPage({db,tx,target,progress,admin});
        tx.update(target,{...page,writeBatches:admin.firestore.FieldValue.increment(1),stagedAt:stamp(),
          staffEditProof:rollbackCopyDigest([progress.staffEditProof||null,page,digestInput])});
        return page.staffEditProjectionComplete;
      });
      if(done)return;
    }
  }
  async function abandonStaffDirectoryRace(prepared){
    if(prepared.family!=='staff')return false;
    const generation=source(prepared.version);
    const accepted=lock('staff').collection('acceptedWorkbooks').doc(prepared.type+'_'+prepared.workbookHash);
    return db.runTransaction(async tx=>{
      const [stage,head,revision,pending,lease,receipt]=await tx.getAll(generation,active,staffEditRevision,
        lock('staff'),leaseRef,accepted);
      requireLease(lease.data(),prepared.leaseId);
      requireBuilding(stage.data(),prepared,pending.data());
      if(receipt.exists||familyEntry(head.data(),'staff')!==prepared.baseVersion||
        stage.data().staffEditRevision===staffRevision(revision))return false;
      tx.update(generation,{status:'abandoned',reason:'staff_directory_edit_changed',abandonedAt:stamp()});
      tx.delete(pending.ref);
      return true;
    });
  }
  async function prepareStaffRollback({expectedVersion,operationId,leaseId,approval}){
    const target=source(operationId);
    const audit=db.collection('scheduleImportVersionActivations').doc(operationId);
    for(;;){
      const action=await db.runTransaction(async tx=>{
        const [lease,head,revision,pending,checkpoint,priorAudit]=await tx.getAll(
          leaseRef,active,staffEditRevision,lock('staff'),target,audit);
        if(priorAudit.exists)return 'same';
        requireLease(lease.data(),leaseId);
        const current=head.data()?.families?.staff,edit=staffRevision(revision);
        if(pending.exists||current?.version!==expectedVersion)deny('VERSIONED_IMPORT_ROLLBACK_CONFLICT');
        const previous=current.previousVersion;
        if(!VERSION.test(previous||'')||previous===operationId)deny('VERSIONED_IMPORT_ROLLBACK_UNAVAILABLE');
        const earlier=source(previous);
        const prior=(await tx.get(earlier)).data();
        if(prior?.status!=='committed'||prior.family!=='staff'||!HASH.test(prior.proofDigest||''))
          deny('VERSIONED_IMPORT_ROLLBACK_UNAVAILABLE');
        if(edit===0&&!checkpoint.exists)return 'same';
        if(!await authorizeRollback({tx,family:'staff',expectedVersion,previous,approval}))
          deny('VERSIONED_IMPORT_ROLLBACK_UNAUTHORIZED');
        const progress=checkpoint.data();
        if(!progress){
          tx.create(target,{status:'rollback_reconciling',family:'staff',version:operationId,baseVersion:prior.baseVersion||null,
            rollbackFrom:expectedVersion,rollbackSource:previous,originProofDigest:prior.proofDigest,staffEditRevision:edit,
            copyCollection:0,copyAfter:null,rollbackTraceDigest:rollbackCopyDigest([prior.proofDigest,edit]),
            workbookEntries:prior.workbookEntries||{},continuityEntries:prior.continuityEntries||{},startedAt:stamp()});
          return 'continue';
        }
        if(progress.status!=='rollback_reconciling'||progress.rollbackFrom!==expectedVersion||
          progress.rollbackSource!==previous||progress.originProofDigest!==prior.proofDigest||progress.staffEditRevision!==edit)
          deny('STAFF_DIRECTORY_ROLLBACK_SOURCE_CHANGED');
        if(progress.copyCollection<FAMILY_COLLECTIONS.staff.length){
          const name=FAMILY_COLLECTIONS.staff[progress.copyCollection];
          let scan=earlier.collection(name).orderBy(admin.firestore.FieldPath.documentId()).limit(6);
          if(progress.copyAfter)scan=scan.startAfter(progress.copyAfter);
          const page=(await tx.get(scan)).docs;
          for(const document of page)tx.create(target.collection(name).doc(document.id),document.data());
          tx.update(target,page.length?{copyAfter:page.at(-1).id,
            rollbackTraceDigest:rollbackCopyDigest([progress.rollbackTraceDigest,name,page.map(doc=>[doc.id,rollbackCopyDigest(doc.data())])])}:
            {copyCollection:progress.copyCollection+1,copyAfter:null});
          return 'continue';
        }
        if(progress.staffEditProjectionComplete)return 'ready';
        const {digestInput,...page}=await prepareStaffPage({db,tx,target,progress,admin});
        tx.update(target,{...page,rollbackTraceDigest:rollbackCopyDigest([progress.rollbackTraceDigest,page,digestInput])});
        return page.staffEditProjectionComplete?'ready':'continue';
      });
      if(action!=='continue')return action==='ready'?target:null;
    }
  }

  async function publish(prepared, proof, freshnessPermit) {
    const verified = await validatePublish(prepared, proof);
    if (!verified || !HASH.test(verified.digest || '') || !Number.isSafeInteger(verified.records) || verified.records < 1) {
      deny('VERSIONED_IMPORT_READBACK_UNVERIFIED');
    }
    const generation = source(prepared.version);
    const accepted = lock(prepared.family).collection('acceptedWorkbooks').doc(prepared.type + '_' + prepared.workbookHash);
    const notification = db.collection('scheduleImportVersionActivations').doc(prepared.version);
    const commit = () => db.runTransaction(async tx => {
      const [lease, activeDoc, stage, currentLock, receipt, edits] = await tx.getAll(
        leaseRef, active, generation, lock(prepared.family), accepted, operationalEdits,
      );
      const manifest = activeDoc.data();
      if(manifest?.continuity?.[prepared.type])deny('FRESHNESS_CONTINUITY_BASELINE_REQUIRED');
      const current = familyEntry(manifest, prepared.family);
      if (receipt.exists && current === prepared.version && stage.data()?.status === 'committed') {
        return { version: prepared.version, result: receipt.data().result, replayed: true };
      }
      requireLease(lease.data(), prepared.leaseId);
      requireBuilding(stage.data(), prepared, currentLock.data());
      if (current !== prepared.baseVersion || receipt.exists) deny('VERSIONED_IMPORT_BASE_CHANGED');
      const editState=edits.data();
      const editSequence=editState?.sequence??null;
      if(editSequence!==(stage.data()?.baseEditSequence??null))deny('VERSIONED_IMPORT_BASE_CHANGED');
      const replayRequired=Number.isSafeInteger(editState?.unreconciledRosterEditSequence)||
        (Number.isSafeInteger(editState?.rosterJournalStartSequence)&&editSequence>editState.rosterJournalStartSequence);
      if(prepared.family==='roster'&&replayRequired&&stage.data()?.reconciledRosterEditSequence!==editSequence){
        deny('VERSIONED_IMPORT_OPERATIONAL_EDITS_REQUIRE_RECONCILIATION');
      }
      // The verified stage is sealed before publishing. All writers fence on
      // this same document, so no staged write may race the published pointer.
      if (!stage.updateTime?.isEqual(verified.stageUpdateTime)) deny('VERSIONED_IMPORT_READBACK_CHANGED');
      const fence = verifyFreshness
        ? await verifyFreshness({tx,prepared,manifest,permit:freshnessPermit})
        : null;
      if(prepared.family==='personnel'){
        const epoch=credentialEpoch(await tx.get(reviewEpoch));
        if(stage.data()?.personnelReviewEpoch!==epoch||!stage.data()?.personnelReviewProjectionComplete)
          deny('PERSONNEL_REVIEW_PUBLICATION_SOURCE_CHANGED');
      }
      if(prepared.family==='staff'){
        const revision=staffRevision(await tx.get(staffEditRevision));
        if(stage.data()?.staffEditRevision!==revision||!stage.data()?.staffEditProjectionComplete)
          deny('STAFF_DIRECTORY_PUBLICATION_SOURCE_CHANGED');
      }
      const result = verified.result;
      const planPublication=preparePlanBaseline?await preparePlanBaseline({db,tx,prepared,result}):null;
      const workbooks = { ...manifest?.workbooks,
        [prepared.type]: { version: prepared.version, workbookHash: prepared.workbookHash, ...(fence ? {freshness:{...fence.freshness,lastSuccessfulImportAt:stamp()}} : {}) } };
      tx.set(active, {
        schema: 1,
        sequence: (manifest?.sequence || 0) + 1,
        families: { ...manifest?.families, [prepared.family]: { version: prepared.version, previousVersion: current } },
        workbooks,
        ...(manifest?.continuity?{continuity:manifest.continuity}:{}),
        publishedAt: stamp(),
      });
      writeClientProjection(tx, (manifest?.sequence || 0) + 1, {
        ...manifest?.families, [prepared.family]: { version: prepared.version },
      });
      if(planPublication){
        tx.create(planPublication.proofRef,planPublication.document);
        tx.set(planPublication.ref,planPublication.document);
      }
      if(prepared.family==='roster')stageDashboardPublicationSignals({tx,db,admin,now:now()});
      tx.update(generation, {
        status: 'committed', proofDigest: verified.digest, records: verified.records, committedAt: stamp(),
        ...(prepared.family==='roster'&&Number.isSafeInteger(edits.data()?.sequence)
          ?{reconciledRosterEditSequence:edits.data().sequence}:{}),
        workbookEntries: Object.fromEntries(Object.entries(workbooks).filter(([type]) => FAMILY_BY_TYPE[type] === prepared.family)),
      });
      if(prepared.family==='roster'&&Number.isSafeInteger(edits.data()?.unreconciledRosterEditSequence)){
        tx.update(operationalEdits,{unreconciledRosterEditSequence:admin.firestore.FieldValue.delete()});
      }
      tx.create(accepted, { version: prepared.version, result, committedAt: stamp() });
      if (fence) tx.create(fence.receiptRef, {version:prepared.version,...fence.freshness,committedAt:stamp()});
      tx.create(notification, { version: prepared.version, family: prepared.family, type: prepared.type, committedAt: stamp() });
      tx.delete(lock(prepared.family));
      return { version: prepared.version, result, replayed: false };
    });
    try {
      return await commit();
    } catch (error) {
      if (![4, 14].includes(error?.code)) throw error;
      const state = await db.runTransaction(async tx => {
        const [receipt, manifest, stage] = await tx.getAll(accepted, active, generation);
        if (receipt.data()?.version === prepared.version && stage.data()?.status === 'committed' &&
            familyEntry(manifest.data(), prepared.family) === prepared.version) {
          return { version: prepared.version, result: receipt.data().result, replayed: true };
        }
        return null;
      });
      if (state) return state;
      throw error;
    }
  }
  function writeClientProjection(tx, sequence, families) {
    const versions = Object.fromEntries(Object.entries(families).map(([family, entry]) => [family, entry.version]));
    tx.set(db.doc('scheduleImportClientViews/current'), { schema: 1, sequence, versions, publishedAt: stamp() });
  }
  async function prepareRosterRollback({expectedVersion,operationId,leaseId,approval}){
    const target=source(operationId);
    const audit=db.collection('scheduleImportVersionActivations').doc(operationId);
    for(;;){
      const action=await db.runTransaction(async tx=>{
        const [lease,head,edits,pending,checkpoint,previousAudit]=await tx.getAll(
          leaseRef,active,operationalEdits,lock('roster'),target,audit);
        if(previousAudit.exists)return null;
        requireLease(lease.data(),leaseId);
        const manifest=head.data(),state=edits.data(),activeRoster=manifest?.families?.roster;
        if(pending.exists||activeRoster?.version!==expectedVersion)deny('VERSIONED_IMPORT_ROLLBACK_CONFLICT');
        const previous=activeRoster.previousVersion;
        if(!VERSION.test(previous||'')||previous===operationId)deny('VERSIONED_IMPORT_ROLLBACK_UNAVAILABLE');
        const priorRef=source(previous);
        const prior=(await tx.get(priorRef)).data();
        if(prior?.status!=='committed'||prior.family!=='roster'||!HASH.test(prior.proofDigest||'')){
          deny('VERSIONED_IMPORT_ROLLBACK_UNAVAILABLE');
        }
        const after=prior.reconciledRosterEditSequence??state?.rosterJournalStartSequence;
        if(!Number.isSafeInteger(after)||!Number.isSafeInteger(state?.sequence)||state.sequence<=after)return null;
        if(!await authorizeRollback({tx,family:'roster',expectedVersion,previous,approval})){
          deny('VERSIONED_IMPORT_ROLLBACK_UNAUTHORIZED');
        }
        const checkpointValue=checkpoint.data();
        if(!checkpointValue){
          tx.create(target,{status:'rollback_reconciling',family:'roster',version:operationId,baseVersion:prior.baseVersion||null,
            rollbackFrom:expectedVersion,rollbackSource:previous,originProofDigest:prior.proofDigest,
            rollbackEditSequence:state.sequence,copyCollection:0,copyAfter:null,reconciliationCursor:after,
            rollbackTraceDigest:rollbackCopyDigest([prior.proofDigest,after,state.sequence]),
            lastCopied:[],workbookEntries:prior.workbookEntries||{},startedAt:stamp()});
          return 'continue';
        }
        const progress=checkpointValue;
        if(progress.status!=='rollback_reconciling'||progress.rollbackFrom!==expectedVersion||progress.rollbackSource!==previous||
            progress.rollbackEditSequence!==state.sequence||progress.originProofDigest!==prior.proofDigest){
          deny('VERSIONED_IMPORT_ROLLBACK_RECONCILIATION_FENCED');
        }
        const collections=FAMILY_COLLECTIONS.roster;
        if(progress.copyCollection<collections.length){
          if(progress.lastCopied.length){
            const copied=await tx.getAll(...progress.lastCopied.map(item=>target.collection(item.collection).doc(item.id)));
            if(copied.some((doc,index)=>!doc.exists||doc.id!==progress.lastCopied[index].id||
                rollbackCopyDigest(doc.data())!==progress.lastCopied[index].digest)){
              deny('VERSIONED_IMPORT_ROLLBACK_COPY_READBACK_FAILED');
            }
          }
          const name=collections[progress.copyCollection];
          let query=priorRef.collection(name).orderBy(admin.firestore.FieldPath.documentId()).limit(4);
          if(progress.copyAfter)query=query.startAfter(progress.copyAfter);
          const slice=(await tx.get(query)).docs;
          if(!slice.length){
            tx.update(target,{copyCollection:progress.copyCollection+1,copyAfter:null,lastCopied:[]});
          }else{
            for(const doc of slice)tx.create(target.collection(name).doc(doc.id),doc.data());
            tx.update(target,{copyAfter:slice.at(-1).id,
              rollbackTraceDigest:rollbackCopyDigest([progress.rollbackTraceDigest,name,slice.map(doc=>[doc.id,rollbackCopyDigest(doc.data())])]),
              lastCopied:slice.map(doc=>({collection:name,id:doc.id,digest:rollbackCopyDigest(doc.data())}))});
          }
          return 'continue';
        }
        if(progress.reconciliationCursor===state.sequence)return 'ready';
        const replay=await planJournalReplay({tx,db,root:target.path,after:progress.reconciliationCursor,
          through:state.sequence,paged:true,baselineRoot:source(expectedVersion).path});
        replay.apply();
        tx.update(target,{reconciliationCursor:replay.through,reconciledAt:stamp(),
          rollbackTraceDigest:rollbackCopyDigest([progress.rollbackTraceDigest,replay.pageDigest])});
        return 'continue';
      });
      if(action!=='continue')return action==='ready'?target:null;
    }
  }
  async function rollback({ type, expectedVersion, operationId, leaseId, approval }) {
    const family = requireType(type);
    if (typeof authorizeRollback !== 'function' || !VERSION.test(operationId || '') ||
        !VERSION.test(expectedVersion || '')) deny('VERSIONED_IMPORT_ROLLBACK_UNAUTHORIZED');
    const audit = db.collection('scheduleImportVersionActivations').doc(operationId);
    const reconciledTarget=family==='roster'
      ?await prepareRosterRollback({expectedVersion,operationId,leaseId,approval})
      :family==='personnel'?await preparePersonnelRollback({expectedVersion,operationId,leaseId,approval})
      :await prepareStaffRollback({expectedVersion,operationId,leaseId,approval});
    return db.runTransaction(async tx => {
      const [lease, activeDoc, pending, priorAudit, edits] = await tx.getAll(leaseRef, active, lock(family), audit, operationalEdits);
      const manifest = activeDoc.data();
      if (priorAudit.exists) {
        const run = priorAudit.data();
        if (run.kind !== 'rollback' || run.from !== expectedVersion || run.family !== family) deny('VERSIONED_IMPORT_ROLLBACK_CONFLICT');
        if (!await authorizeRollback({ tx, family, expectedVersion, previous: run.originalTarget??run.version, approval })) {
          deny('VERSIONED_IMPORT_ROLLBACK_UNAUTHORIZED');
        }
        return { from:run.from, to:run.version, replayed:true };
      }
      requireLease(lease.data(), leaseId);
      if (pending.exists || familyEntry(manifest, family) !== expectedVersion) deny('VERSIONED_IMPORT_ROLLBACK_CONFLICT');
      const previous = manifest.families[family].previousVersion;
      if (!VERSION.test(previous || '')) deny('VERSIONED_IMPORT_ROLLBACK_UNAVAILABLE');
      const prior = (await tx.get(source(previous))).data();
      if (prior?.status !== 'committed' || prior.family !== family || !HASH.test(prior.proofDigest || '')) {
        deny('VERSIONED_IMPORT_ROLLBACK_UNAVAILABLE');
      }
      if (!await authorizeRollback({ tx, family, expectedVersion, previous, approval })) deny('VERSIONED_IMPORT_ROLLBACK_UNAUTHORIZED');
      const editState=edits.data();
      const targetState=reconciledTarget?(await tx.get(reconciledTarget)).data():null;
      if(reconciledTarget&&family==='roster'&&(targetState?.rollbackFrom!==expectedVersion||targetState.rollbackSource!==previous||
          targetState.status!=='rollback_reconciling'||targetState.reconciliationCursor!==editState?.sequence||
          targetState.rollbackEditSequence!==editState?.sequence||targetState.copyCollection!==FAMILY_COLLECTIONS.roster.length||
          targetState.originProofDigest!==prior.proofDigest||!HASH.test(targetState.rollbackTraceDigest||''))){
        deny('VERSIONED_IMPORT_ROLLBACK_RECONCILIATION_FENCED');
      }
      const rollbackReplay=!reconciledTarget&&family==='roster'&&Number.isSafeInteger(editState?.rosterJournalStartSequence)
        ?await planJournalReplay({tx,db,root:source(previous).path,
          after:prior.reconciledRosterEditSequence??editState.rosterJournalStartSequence,through:editState.sequence})
        :null;
      if(family==='personnel'){
        const epoch=credentialEpoch(await tx.get(reviewEpoch));
        if((epoch>0||reconciledTarget)&&(!targetState?.personnelReviewProjectionComplete||
          targetState.personnelReviewEpoch!==epoch||targetState.rollbackFrom!==expectedVersion||
          targetState.rollbackSource!==previous||targetState.originProofDigest!==prior.proofDigest||
          targetState.status!=='rollback_reconciling'||!HASH.test(targetState.rollbackTraceDigest||''))){
          deny('PERSONNEL_REVIEW_ROLLBACK_SOURCE_CHANGED');
        }
      }
      if(family==='staff'){
        const revision=staffRevision(await tx.get(staffEditRevision));
        if((revision>0||reconciledTarget)&&(!targetState?.staffEditProjectionComplete||
          targetState.staffEditRevision!==revision||targetState.rollbackFrom!==expectedVersion||
          targetState.rollbackSource!==previous||targetState.originProofDigest!==prior.proofDigest||
          targetState.status!=='rollback_reconciling'||!HASH.test(targetState.rollbackTraceDigest||''))){
          deny('STAFF_DIRECTORY_ROLLBACK_SOURCE_CHANGED');
        }
      }
      let carriedPolicy;
      if(family==='personnel'){
        const {personnelPolicy}=require('./personnelPolicyReconciliation.cjs');
        const policy=(await tx.get(db.doc('settings/personnelFile'))).data();
        if(!policy)deny('PERSONNEL_POLICY_AUTHORITY_MISSING');
        carriedPolicy=personnelPolicy(policy);
      }
      if(family==='roster'&&Number.isSafeInteger(editState?.unreconciledRosterEditSequence)&&!rollbackReplay&&!reconciledTarget){
        deny('VERSIONED_IMPORT_OPERATIONAL_EDITS_REQUIRE_RECONCILIATION');
      }
      if(rollbackReplay){
        rollbackReplay.apply();
        tx.update(source(previous),{reconciledRosterEditSequence:rollbackReplay.through,reconciledAt:stamp()});
        if(Number.isSafeInteger(editState.unreconciledRosterEditSequence)){
          tx.update(operationalEdits,{unreconciledRosterEditSequence:admin.firestore.FieldValue.delete()});
        }
      }
      const destination=reconciledTarget?.id||previous;
      if(carriedPolicy)tx.set(source(destination).collection('settings').doc('personnelFile'),carriedPolicy,{merge:true});
      if(reconciledTarget&&['personnel','staff'].includes(family)){
        tx.update(reconciledTarget,{status:'committed',proofDigest:targetState.rollbackTraceDigest,committedAt:stamp()});
      }
      if(reconciledTarget&&family==='roster'){
        tx.update(reconciledTarget,{status:'committed',reconciledRosterEditSequence:editState.sequence,
          proofDigest:targetState.rollbackTraceDigest,committedAt:stamp()});
        if(Number.isSafeInteger(editState.unreconciledRosterEditSequence)){
          tx.update(operationalEdits,{unreconciledRosterEditSequence:admin.firestore.FieldValue.delete()});
        }
      }
      const families = { ...manifest.families, [family]: { version: destination, previousVersion: prior.baseVersion || null } };
      const workbooks = {
        ...Object.fromEntries(Object.entries(manifest.workbooks || {}).filter(([key]) => FAMILY_BY_TYPE[key] !== family)),
        ...prior.workbookEntries,
      };
      const sequence = manifest.sequence + 1;
      const continuity={
        ...Object.fromEntries(Object.entries(manifest.continuity||{}).filter(([key])=>FAMILY_BY_TYPE[key]!==family)),
        ...prior.continuityEntries,
      };
      tx.set(active, { schema:1, sequence, families, workbooks,
        ...(Object.keys(continuity).length?{continuity}:{}),publishedAt:stamp() });
      writeClientProjection(tx, sequence, families);
      if(family==='roster')stageDashboardPublicationSignals({tx,db,admin,now:now()});
      tx.create(audit, { kind:'rollback', family, type, from:expectedVersion, version:destination, originalTarget:previous, committedAt:stamp() });
      return { from:expectedVersion, to:destination, replayed:false };
    });
  }
  async function openCommitted(type) {
    const manifest = (await active.get()).data();
    const family = requireType(type);
    const version = familyEntry(manifest, family);
    if (manifest?.schema !== 1 || !VERSION.test(version || '')) deny('VERSIONED_IMPORT_NO_COMMITTED_GENERATION');
    return { version, manifest, collection: name => scopedCollection(source(version), family, name) };
  }
  async function openOperation() {
    const manifest = (await active.get()).data();
    if (manifest?.schema !== 1) deny('VERSIONED_IMPORT_NO_COMMITTED_GENERATION');
    return {
      sequence: manifest.sequence,
      manifest,
      forType(type) {
        const family = requireType(type);
        const version = familyEntry(manifest, family);
        if (!VERSION.test(version || '')) deny('VERSIONED_IMPORT_NO_COMMITTED_GENERATION');
        return { version, collection: name => scopedCollection(source(version), family, name) };
      },
    };
  }
  return { reconcileRosterStage, reconcileStaffStage, abandonStaffDirectoryRace, reconcilePersonnelStage, abandonPersonnelReviewRace, begin, stagedFirestore, publish, rollback, openCommitted, openOperation, getManifest: async () => (await active.get()).data() || null, source };
}

module.exports = { createVersionedImportStore, requireType, readVersionPath, TYPES, FAMILY_COLLECTIONS, SOURCE_SETTINGS };








