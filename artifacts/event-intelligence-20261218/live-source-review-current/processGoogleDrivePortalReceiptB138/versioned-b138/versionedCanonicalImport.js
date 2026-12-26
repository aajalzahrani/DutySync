'use strict';

const { createHash } = require('node:crypto');
const { createBoundedBatchWriter } = require('./versionedRosterImportBatchWriter.cjs');
const { requireType, FAMILY_COLLECTIONS, SOURCE_SETTINGS } = require('./versionedScheduleStore');

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value === null || typeof value !== 'object') return value;
  if (Buffer.isBuffer(value)) return { bytes: value.toString('base64') };
  if (typeof value.toDate === 'function' && Number.isInteger(value.seconds)) {
    return { seconds: value.seconds, nanoseconds: value.nanoseconds };
  }
  if (value instanceof Date) return { date: value.toISOString() };
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])); 
}

async function* scan(reference, fieldPath) {
  let previous;
  do {
    const base = reference.orderBy(fieldPath.documentId()).limit(75);
    const page = await (previous ? base.startAfter(previous) : base).get();
    if (page.empty) return;
    for (const item of page.docs) yield item;
    previous = page.size === 75 ? page.docs.at(-1) : null;
  } while (previous);
}

async function verifyRosterScope(db, stage, prepared, result) {
  const {assertOfficialPeriodDates}=require('./newEventOfficialPeriod');
  const {verifiedRoster}=require('./shared/domain/manpowerRosterAuthority');
  const {year,period,importId,sourceRosterDates:dates}=result;
  if(!Array.isArray(dates)||dates.length!==42||new Set(dates).size!==42||
     !Number.isSafeInteger(year)||!Number.isSafeInteger(period)||typeof importId!=='string') {
    throw Error('IMPORT_STAGE_ROSTER_SCOPE_UNVERIFIED');
  }
  assertOfficialPeriodDates(dates,{year,period,requireMetadata:true});
  const scopeId=prepared.type+'_'+year+'_p'+period;
  const ids=dates.map(date=>date+'_'+prepared.type);
  const [scope,...evidence]=await db.getAll(
    stage.collection('rosterUploads').doc(scopeId),
    ...ids.flatMap(id=>[stage.collection('rosterDailyCoverage').doc(id),stage.collection('manpowerRosterAttestations').doc(id)]),
  );
  const row=scope.data();
  if(row?.year!==year||row?.period!==period||row?.rosterType!==prepared.type||row.importId!==importId||
     row.rowsCount!==result.rowsCount||row.sourceWorkbookSha256!==prepared.workbookHash||row.currentPhase!=='completed'){
    throw Error('IMPORT_STAGE_EXACT_ROSTER_SCOPE_MISMATCH');
  }
  for(const [i,id] of ids.entries()){
    const roster=evidence[i*2].data(),attestation=evidence[i*2+1].data();
    if(roster?.date!==dates[i]||roster?.importId!==importId||attestation?.importId!==importId||!verifiedRoster(roster,attestation,id)){
      throw Error('IMPORT_STAGE_COVERAGE_ATTESTATION_UNVERIFIED');
    }
  }
}
async function readback({ db, admin, prepared, result }) {
  const stage = db.collection('scheduleDatasets').doc(prepared.version);
  const before = await stage.get();
  const meta = before.data();
  if (!meta || !['building', 'committed'].includes(meta.status) ||
      !Number.isSafeInteger(meta.writeBatches) || meta.writeBatches < 1) throw Error('IMPORT_STAGE_NOT_WRITTEN');
  const family = prepared.family;
  const target = family === 'roster'
    ? stage.collection('rosterUploads').doc(prepared.type)
    : stage.collection('settings').doc(SOURCE_SETTINGS[family]);
  const activation = (await target.get()).data();
  if (!result || result.ok === false || result.rosterType !== prepared.type ||
      !Number.isSafeInteger(result.rowsCount) || result.rowsCount < 1) throw Error('IMPORT_STAGE_RESULT_NOT_VERIFIED');
  if (family === 'roster') {
    if (!activation || activation.currentPhase !== 'completed' || activation.importId !== result.importId ||
        activation.sourceWorkbookSha256 !== prepared.workbookHash || activation.rowsCount !== result.rowsCount) {
      throw Error('IMPORT_STAGE_ROSTER_READBACK_MISMATCH');
    }
    await verifyRosterScope(db,stage,prepared,result);
  } else if (!activation || activation.lastSyncRows !== result.rowsCount || activation.lastSyncEmployees !== result.employeesCount) {
    throw Error('IMPORT_STAGE_DIRECTORY_READBACK_MISMATCH');
  }
  const hash = createHash('sha256');
  hash.update(JSON.stringify([prepared.family, prepared.type, prepared.workbookHash, prepared.baseVersion]));
  let records = 0;
  const collectionCounts = {};
  for (const name of FAMILY_COLLECTIONS[family]) {
    const ref = stage.collection(name);
    const single = name === 'settings' ? await ref.doc(SOURCE_SETTINGS[family]).get() : null;
    const entries = single ? (single.exists ? [single] : []) : scan(ref, admin.firestore.FieldPath);
    let count = 0;
    for await (const item of entries) {
      hash.update(JSON.stringify([name, item.id, stable(item.data())]) + '\n');
      count += 1;
    }
    collectionCounts[name] = count;
    records += count;
  }
  if (family === 'roster' && (!collectionCounts.employeeRosters || !collectionCounts.rosterDailyCoverage ||
      !collectionCounts.manpowerRosterAttestations || !collectionCounts.rosterUploads)) {
    throw Error('IMPORT_STAGE_ROSTER_COLLECTION_INCOMPLETE');
  }
  if (family === 'staff' && collectionCounts.employees < result.employeesCount) throw Error('IMPORT_STAGE_STAFF_COLLECTION_INCOMPLETE');
  if (family === 'personnel' && collectionCounts.personnelFiles < result.employeesCount) throw Error('IMPORT_STAGE_PERSONNEL_COLLECTION_INCOMPLETE');
  let staffProof = {};
  if (family === 'staff' && result.sourceReadbackVerified === true) {
    const { readDirectorySnapshot } = require('./newEventDirectoryFreshness');
    const projected = await readDirectorySnapshot({ collection: name => stage.collection(name) }, 'staff_data');
    staffProof = { directorySnapshotDigest: projected.digest, directorySnapshotCount: projected.rows };
  }
  const after = await stage.get();
  if (!after.updateTime?.isEqual(before.updateTime)) throw Error('IMPORT_STAGE_CHANGED_DURING_READBACK');
  return { digest: hash.digest('hex'), records, stageUpdateTime: before.updateTime, result: {
    ...result, ...staffProof, activationId: prepared.version, sourceWorkbookSha256: prepared.workbookHash,
  }, collectionCounts };
}

async function copyCommitted({ admin, store, prepared }) {
  if (!prepared.baseVersion) return;
  const current = store.source(prepared.baseVersion);
  const stage = store.stagedFirestore(prepared);
  for (const name of FAMILY_COLLECTIONS[prepared.family]) {
    // The completed-run audit exists in each retained committed generation.
    // Carrying it into every later snapshot would multiply immutable records.
    if (name === 'personnelFileSyncRuns') continue;
    const source = current.collection(name);
    const target = stage.collection(name);
    const writer = createBoundedBatchWriter({ db: stage });
    if (name === 'settings') {
      const snapshot = await source.doc(SOURCE_SETTINGS[prepared.family]).get();
      if (snapshot.exists) await writer.set(target.doc(snapshot.id), snapshot.data());
    } else {
      for await (const doc of scan(source, admin.firestore.FieldPath)) {
        await writer.set(target.doc(doc.id), doc.data());
      }
    }
    await writer.flush();
  }
}

function decodeWorkbook(base64) {
  if (typeof base64 !== 'string' || !base64.trim()) throw Error('IMPORT_WORKBOOK_REQUIRED');
  return Buffer.from(base64.replace(/^data:[^,]+,/, ''), 'base64');
}

async function prepareVersionedWorkbook({
  admin, store, importers, expectedVersion, leaseId, workbook, allowEmptyBootstrap = false,
}) {
  const family = requireType(workbook.rosterType);
  if (!expectedVersion && !allowEmptyBootstrap) throw Error('VERSIONED_IMPORT_BASELINE_MIGRATION_REQUIRED');
  const bytes = decodeWorkbook(workbook.fileContentBase64);
  const workbookHash = createHash('sha256').update(bytes).digest('hex');
  const prepared = await store.begin({
    type: workbook.rosterType, expectedVersion, leaseId, workbookHash,
    provider: workbook.source, fileName: workbook.fileName,
  });
  if (prepared.status === 'replay') return { prepared, result: prepared.result, replayed: true };
  await copyCommitted({ admin, store, prepared });
  const scoped = store.stagedFirestore(prepared);
  const result = await importers[family]({ db: scoped, admin, preserveAppReviewed: family === "personnel" }, {
    ...workbook, fileContentBase64: bytes.toString('base64'), rosterTypeHint: workbook.rosterType,
    importId: workbook.rosterType + '_' + workbookHash.slice(0, 24),
  });
  await store.reconcilePersonnelStage(prepared);
  await store.reconcileStaffStage(prepared);
  await store.reconcileRosterStage(prepared);
  return { prepared, result, replayed: false };
}

async function runVersionedWorkbook({beforePublish = async () => {}, ...options}) {
  const {prepared,result,replayed} = await prepareVersionedWorkbook(options);
  if (replayed) return {version:prepared.version,result,replayed:true};
  const freshnessPermit = await beforePublish(prepared,result);
  return options.store.publish(prepared,result,freshnessPermit);
}

module.exports = { readback, copyCommitted, decodeWorkbook, prepareVersionedWorkbook, runVersionedWorkbook };


