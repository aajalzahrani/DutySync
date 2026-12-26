'use strict';
const {verifyEmptySuccessor}=require('./officialPeriodRollover.cjs');
const {requireType}=require('./versionedScheduleStore.js');
const {selectLatest,parseInstant,TYPES}=require('./workbookFreshness.cjs');
const {GOOGLE,policy,sources,samePolicy}=require('./providerPolicy.cjs');

function fail(code) {
  throw Object.assign(new Error(code),{code});
}
function scopeKey(scope) {
  if (!scope || !TYPES.includes(scope.type)) fail('FRESHNESS_SCOPE_INVALID');
  if (['staff_data','personnel_file'].includes(scope.type)) {
    if (scope.period !== null || scope.year !== null) fail('FRESHNESS_SCOPE_INVALID');
    return scope.type;
  }
  if (!Number.isSafeInteger(scope.period)||scope.period<1||!Number.isSafeInteger(scope.year)||scope.year<1) {
    fail('FRESHNESS_SCOPE_INVALID');
  }
  return scope.type+'_'+scope.year+'_p'+scope.period;
}
function sameScope(a,b) {
  return a?.type===b.type&&a.year===b.year&&a.period===b.period;
}
function matchOwnerBaseline(baseline,active) {
  if (baseline.evidenceKind!=='owner_approved_active_import_time'||!sameScope(active,baseline)||
      !['cc','gc'].includes(baseline.type)||baseline.source!=='onedrive'||
      active.source!=='onedrive'||active.currentPhase!=='completed'||active.sourceWorkbookSha256!==baseline.sha256||
      parseInstant(active.uploadedAt).utc!==parseInstant(baseline.freshnessAt).utc) {
    fail('OWNER_BASELINE_ACTIVE_SOURCE_CHANGED');
  }
  return {source:'onedrive',sha256:baseline.sha256,freshnessAt:parseInstant(baseline.freshnessAt).utc,
    evidenceKind:baseline.evidenceKind,lastSuccessfulImportAt:parseInstant(active.uploadedAt).utc};
}
function acceptanceSnapshotsCurrent(sheet) {
  return (sheet?.observedManualAcceptanceSequence ?? 0) === (sheet?.manualAcceptanceSequence ?? 0) &&
    (sheet?.observedChannelAcceptanceSequence ?? 0) === (sheet?.channelAcceptanceSequence ?? 0);
}
function cutoverReady(cutover,config) {
  return cutover?.mode==='versioned' && config?.unifiedEnabled===true &&
    Boolean(cutover.releaseId) && cutover.releaseId===config.cutoverReadyReleaseId;
}
function createFreshnessFence(db) {
  return async ({tx,prepared,manifest,permit}) => {
    if (!permit || permit.scope?.type!==prepared.type || !permit.operationId || !permit.expectedEpoch) {
      fail('FRESHNESS_PERMIT_REQUIRED');
    }
    const key=scopeKey(permit.scope);
    const ref=db.doc('scheduleImportFreshness/'+key);
    const [snapshot,control,cutover]=await tx.getAll(ref,db.doc('scheduleImportFreshnessControl/current'),db.doc('scheduleImportCutover/current'));
    const sourcePolicy=policy(control.data()?.providerPolicy);
    if(!samePolicy(cutover.data()?.providerPolicy,sourcePolicy)||!samePolicy(snapshot.data()?.providerPolicy,sourcePolicy))fail('FRESHNESS_PROVIDER_POLICY_CHANGED');
    if(sourcePolicy===GOOGLE){
      const [legacy,google]=await tx.getAll(db.doc('settings/oneDriveScheduleSync'),db.doc('googleDriveScheduleSync/control'));
      if(legacy.data()?.enabled!==false||google.data()?.autoEnabled!==false)fail('FRESHNESS_COMPETING_PROVIDER');
    }
    if(!cutoverReady(cutover.data(),control.data()))fail('FRESHNESS_CUTOVER_CHANGED');
    if(manifest?.continuity?.[prepared.type])fail('FRESHNESS_CONTINUITY_BASELINE_REQUIRED');
    const sheet=snapshot.data();
    if (control.data()?.officialScopes?.[prepared.type]!==key) fail('FRESHNESS_OFFICIAL_SCOPE_CHANGED');
    if (!sheet || sheet.epoch!==permit.expectedEpoch || !acceptanceSnapshotsCurrent(sheet) ||
        !sources(sourcePolicy).every(source=>Object.hasOwn(sheet.observations||{},source))) {
      fail('FRESHNESS_SOURCE_SNAPSHOT_CHANGED');
    }
    const entry=manifest?.workbooks?.[prepared.type];
    const current=entry?.latestEvidence||entry?.freshness;
    const active=(sameScope(current,permit.scope) ? current : null)||sheet.approvedBaseline||null;
    if(!active && manifest?.families?.[requireType(prepared.type)]?.version &&
        !await verifyEmptySuccessor({db,read:ref=>tx.get(ref),scope:permit.scope,manifest,priorFreshness:current})){
      fail('FRESHNESS_SUCCESSOR_SCOPE_UNVERIFIED');
    }
    const decision=selectLatest(permit.scope,sheet.observations,active,sourcePolicy);
    const winner=decision.winner;
    if (decision.status!=='changed'||winner.sha256!==prepared.workbookHash||
        winner.source!==prepared.provider||winner.revision!==permit.revision||
        winner.freshnessAt!==permit.freshnessAt) fail('FRESHNESS_WINNER_CHANGED');
    return {
      receiptRef:ref.collection('receipts').doc(permit.operationId),
      freshness:{...permit.scope,source:winner.source,revision:winner.revision,sha256:winner.sha256,
        contentHash:winner.contentHash||winner.sha256,freshnessAt:winner.freshnessAt,evidenceKind:winner.evidenceKind},
    };
  };
}
async function recordUnchangedFreshness({db,admin,scope,expectedVersion,expectedEpoch,leaseId,winner,operationId}) {
  const key=scopeKey(scope);
  const head=db.doc('scheduleImportManifests/current');
  const evidence=db.doc('scheduleImportFreshness/'+key);
  const receipt=evidence.collection('receipts').doc(operationId);
  return db.runTransaction(async tx=>{
    const [active,snapshot,control,lease,previous,cutover]=await tx.getAll(head,evidence,
      db.doc('scheduleImportFreshnessControl/current'),db.doc('settings/oneDriveScheduleSync'),receipt,
      db.doc('scheduleImportCutover/current'));
    if(!cutoverReady(cutover.data(),control.data()))fail('FRESHNESS_CUTOVER_CHANGED');
    const sourcePolicy=policy(control.data()?.providerPolicy);
    if(!samePolicy(cutover.data()?.providerPolicy,sourcePolicy)||!samePolicy(snapshot.data()?.providerPolicy,sourcePolicy))fail('FRESHNESS_PROVIDER_POLICY_CHANGED');
    if(sourcePolicy===GOOGLE){
      const google=await tx.get(db.doc('googleDriveScheduleSync/control'));
      if(lease.data()?.enabled!==false||google.data()?.autoEnabled!==false)fail('FRESHNESS_COMPETING_PROVIDER');
    }
    const manifest=active.data();
    if(manifest?.continuity?.[scope.type])fail('FRESHNESS_CONTINUITY_BASELINE_REQUIRED');
    const entry=manifest?.workbooks?.[scope.type];
    const activeVersion=manifest?.families?.[requireType(scope.type)]?.version===expectedVersion;
    const latest=entry?.latestEvidence||entry?.freshness;
    if (!activeVersion||!sameScope(latest,scope)||control.data()?.officialScopes?.[scope.type]!==key||
      snapshot.data()?.epoch!==expectedEpoch||!acceptanceSnapshotsCurrent(snapshot.data())||lease.data()?.importLockJobId!==leaseId||
      !(lease.data()?.importLockUntil?.toMillis()>Date.now())) fail('FRESHNESS_METADATA_PRECONDITION_CHANGED');
    const selected=selectLatest(scope,snapshot.data().observations,latest,sourcePolicy);
    if (selected.status!=='unchanged'||selected.winner.revision!==winner.revision||
        selected.winner.source!==winner.source||selected.winner.freshnessAt!==winner.freshnessAt||
        selected.winner.sha256!==winner.sha256) fail('FRESHNESS_WINNER_CHANGED');
    const {revision,source,freshnessAt,sha256,evidenceKind,contentHash}=selected.winner;
    if (latest.revision===revision&&latest.source===source&&latest.freshnessAt===freshnessAt&&latest.sha256===sha256) {
      return {status:'unchanged',metadataWritten:false};
    }
    if (previous.exists) fail('FRESHNESS_OPERATION_ALREADY_RECONCILED');
    const verified={...scope,revision,source,freshnessAt,sha256,evidenceKind,contentHash:contentHash||sha256};
    tx.update(head,{['workbooks.'+scope.type+'.latestEvidence']:verified});
    tx.create(receipt,{version:expectedVersion,...verified,status:'unchanged',recordedAt:admin.firestore.FieldValue.serverTimestamp()});
    return {status:'unchanged',metadataWritten:true};
  });
}
module.exports={scopeKey,matchOwnerBaseline,createFreshnessFence,recordUnchangedFreshness};



