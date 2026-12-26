'use strict';

const {createHash} = require('node:crypto');
const {DUAL,policy,sources}=require('./providerPolicy.cjs');

const SOURCES = Object.freeze(['google_drive', 'onedrive', 'manual_upload']);
const TYPES = Object.freeze(['cc', 'gc', 'ambulatory', 'admin', 'staff_data', 'personnel_file']);
const TIME_ZONE = 'Asia/Riyadh';
const SCHEDULE = '0 8-16/2 * * *';
const EVIDENCE_KIND = Object.freeze({
  google_drive: 'drive_blob_head_revision',
  onedrive: 'graph_content_revision',
  manual_upload: 'server_manual_acceptance',
});
const HASH = /^[a-f0-9]{64}$/;

function parseInstant(value) {
  const match = typeof value === 'string' && /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d:\d\d)$/.exec(value);
  if (!match) throw Error('INVALID_AUTHORITATIVE_TIMESTAMP');
  const [, date, time, fraction = '', zone] = match;
  const wallClock = new Date(date + 'T' + time + 'Z');
  const milliseconds = Date.parse(date + 'T' + time + zone);
  if (!Number.isFinite(milliseconds) || wallClock.toISOString().slice(0, 19) !== date + 'T' + time) {
    throw Error('INVALID_AUTHORITATIVE_TIMESTAMP');
  }
  return {
    nanos: BigInt(milliseconds) * 1_000_000n + BigInt(fraction.padEnd(9, '0')),
    utc: new Date(milliseconds).toISOString().slice(0, 19) + '.' + fraction.padEnd(9, '0') + 'Z',
  };
}

function validateScope(scope) {
  if (!TYPES.includes(scope?.type)) throw Error('UNSUPPORTED_WORKBOOK_TYPE');
  if (['staff_data', 'personnel_file'].includes(scope.type)) {
    if (scope.period !== null || scope.year !== null) throw Error('INVALID_DIRECTORY_SCOPE');
    return;
  }
  if (!Number.isInteger(scope.period) || scope.period < 1 || !Number.isInteger(scope.year) || scope.year < 1) {
    throw Error('OFFICIAL_SCOPE_REQUIRED');
  }
}

function sameScope(a, b) {
  return a?.type === b.type && a.period === b.period && a.year === b.year;
}

function candidateEvidence(candidate, source, scope) {
  if (!candidate || !SOURCES.includes(source) || !sameScope(candidate, scope) || candidate.source !== source ||
      (candidate.evidenceKind !== EVIDENCE_KIND[source] &&
       !(source==='google_drive' && candidate.evidenceKind==='drive_verified_channel_receipt') &&
       !(source==='onedrive' && candidate.evidenceKind==='power_automate_content_revision')) || typeof candidate.revision !== 'string' ||
      !candidate.revision || !HASH.test(candidate.sha256 || '') ||
      (candidate.contentHash && !HASH.test(candidate.contentHash)) ||
      !['valid', 'invalid', 'unvalidated'].includes(candidate.validation)) {
    throw Error('UNVERIFIED_SOURCE_EVIDENCE');
  }
  return {...candidate, ...parseInstant(candidate.freshnessAt)};
}

function identical(a,b) {
  return a.sha256 === b.sha256 || Boolean(a.contentHash && b.contentHash && a.contentHash === b.contentHash);
}

function selectLatest(scope, observations, active, sourcePolicy=DUAL) {
  validateScope(scope);
  const candidates = [];
  for (const source of sources(sourcePolicy)) {
    const observation = observations[source];
    if (!observation || !['verified_empty', 'verified'].includes(observation.status)) {
      return {status:'source_unavailable', source, code:observation?.code || 'SOURCE_UNCHECKED'};
    }
    if (!Array.isArray(observation.candidates) ||
        (observation.status === 'verified_empty') !== (observation.candidates.length === 0)) {
      return {status:'source_unavailable',source,code:'INVALID_SOURCE_SNAPSHOT'};
    }
    try {
      for (const item of observation.candidates) candidates.push(candidateEvidence(item,source,scope));
    } catch (error) {
      return {status:'source_unavailable',source,code:error.message};
    }
  }
  if (!candidates.length) return {status:'no_source_workbook'};
  candidates.sort((a,b) => a.nanos === b.nanos ? 0 : a.nanos > b.nanos ? -1 : 1);
  const newest = candidates.filter(item => item.nanos === candidates[0].nanos);
  if (active?.freshnessAt && HASH.test(active.sha256 || '')) {
    try {
      if (newest[0].nanos < parseInstant(active.freshnessAt).nanos) {
        return {status:'older_than_active'};
      }
    } catch { /* Invalid active evidence is handled before any commit. */ }
  }
  if (newest.some(item => item.validation === 'invalid')) return {status:'latest_invalid',freshnessAt:newest[0].utc};
  const unvalidated = newest.filter(item => item.validation === 'unvalidated');
  if (unvalidated.length) {
    return {status:'validation_required',pending:unvalidated.map(({nanos,utc,...item}) => ({...item,freshnessAt:utc}))};
  }
  if (newest.some(item => !identical(item,newest[0]))) {
    return {status:'freshness_conflict',sources:[...new Set(newest.map(item=>item.source))].sort(),freshnessAt:newest[0].utc};
  }
  const chosen = newest.find(item => active && item.source === active.source) ||
    newest.sort((a,b) => a.revision.localeCompare(b.revision) || a.source.localeCompare(b.source))[0];
  const {nanos, utc, ...publicCandidate} = chosen;
  const winner = {...publicCandidate,freshnessAt:utc};
  if (active) {
    let latest;
    try {
      if (!HASH.test(active.sha256 || '')) throw Error('ACTIVE_CONTENT_UNKNOWN');
      latest = parseInstant(active.freshnessAt);
    } catch {
      return {status:'active_baseline_unverified',winner};
    }
    if (nanos < latest.nanos) return {status:'older_than_active',winner};
    if (nanos === latest.nanos && !identical(chosen,active)) return {status:'freshness_conflict',winner};
  }
  return {status:active && identical(chosen,active) ? 'unchanged' : 'changed',winner};
}

function sameRevision(a,b) {
  return Boolean(a && b && a.source === b.source && a.revision === b.revision &&
    a.sha256 === b.sha256 && a.freshnessAt === b.freshnessAt);
}

function decisionStamp(decision) {
  return JSON.stringify([decision.status, decision.winner?.source, decision.winner?.revision,
    decision.winner?.sha256, decision.winner?.freshnessAt]);
}

// Both manual acceptance and scheduled scans use this coordinator. The caller
// must bind the ports to authenticated intake, lease/fence and coherent storage.
async function synchronize(scope, ports) {
  validateScope(scope);
  const sourcePolicy=policy(ports.sourcePolicy);
  return ports.withScopeLease(scope, async lease => {
    const pending = await ports.reconcilePending(scope,lease);
    if (pending?.status === 'commit_pending') return pending;
    const active = await ports.readActive(scope);
    if(active?.continuityBaselineUnknown===true)return {status:'active_baseline_unverified'};
    const comparisonActive = active?.emptySuccessorVerified === true ? null : active;
    const select = async (validated = []) => {
      if (ports.inspectAll) {
        const snapshot=await ports.inspectAll(scope,validated);
        if(policy(snapshot.providerPolicy)!==sourcePolicy)throw Error('FRESHNESS_PROVIDER_POLICY_CHANGED');
        return {...selectLatest(scope,snapshot.observations,comparisonActive,sourcePolicy),sourceEpoch:snapshot.epoch};
      }
      const entries = await Promise.all(sources(sourcePolicy).map(async source => {
        try {
          const snapshot = await ports.inspect(source,scope);
          if (!validated.length || !Array.isArray(snapshot?.candidates)) return [source,snapshot];
          return [source,{...snapshot,candidates:snapshot.candidates.map(candidate => {
            const result = validated.find(item => sameRevision({...candidate,freshnessAt:parseInstant(candidate.freshnessAt).utc},item));
            return result && candidate.validation === 'unvalidated'
              ? {...candidate,validation:'valid',contentHash:result.contentHash}
              : candidate;
          })}];
        } catch {
          return [source,{status:'unavailable',code:'SOURCE_READ_FAILED'}];
        }
      }));
      return selectLatest(scope,Object.fromEntries(entries),comparisonActive,sourcePolicy);
    };
    let selected = await select();
    const validated = [];
    if (selected.status === 'validation_required') {
      for (const pending of selected.pending) {
        const item = await ports.validate(scope,pending);
        if (item?.validation !== 'valid' || !sameRevision(pending,item) ||
            !HASH.test(item.contentHash || '')) {
          return {status:'latest_invalid',winner:pending};
        }
        validated.push(item);
      }
      selected = await select(validated);
    }
    if (!['changed','unchanged'].includes(selected.status)) return selected;
    let prepared;
    if (selected.status === 'changed') {
      if (!ports.coherentActivationVerified) return {status:'activation_safety_hold',winner:selected.winner};
      prepared = await ports.prepareIsolated(scope,selected.winner,lease);
      if (!prepared) return {status:'preparation_unconfirmed',winner:selected.winner};
    }
    const rechecked = await select(validated);
    if (decisionStamp(rechecked) !== decisionStamp(selected)) {
      return {status:'freshness_changed_before_commit',currentStatus:rechecked.status,
        source:rechecked.source,code:rechecked.code,winner:rechecked.winner};
    }
    // The commit port compares active generation and lease in the transaction.
    // For unchanged content it updates provenance only. For changed content it
    // publishes the already prepared dataset and successful status atomically.
    const unchanged = selected.status === 'unchanged';
    const winner = selected.winner;
    if (unchanged && sameRevision(winner,{...active,freshnessAt:parseInstant(active.freshnessAt).utc})) {
      return {status:'unchanged',winner};
    }
    const expectedGeneration = active?.generation ?? null;
    const operationId = createHash('sha256').update(JSON.stringify([
      scope.type,scope.period,scope.year,expectedGeneration,winner.source,winner.revision,winner.sha256,winner.freshnessAt,
    ])).digest('hex');
    try {
      return await ports.commitIfCurrent(scope,{operationId,expectedGeneration,lease,winner,prepared,unchanged,sourceEpoch:rechecked.sourceEpoch});
    } catch (error) {
      if (![4,14,'DEADLINE_EXCEEDED','UNAVAILABLE'].includes(error?.code)) throw error;
      const observed = await ports.readCommit(scope,operationId).catch(() => null);
      return observed || {status:'commit_pending',operationId};
    }
  });
}

module.exports={selectLatest,synchronize,parseInstant,candidateEvidence,SOURCES,TYPES,TIME_ZONE,SCHEDULE};




