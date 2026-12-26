#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const base = __dirname;
const contract = JSON.parse(fs.readFileSync(path.join(base, 'B138-LIVE-174-OBSERVED-CONTRACT-CANDIDATE.json')));
const firebase = JSON.parse(fs.readFileSync(path.join(base, 'live-functions-refresh-20261220.json'))).result;
const gcloud = JSON.parse(fs.readFileSync(path.join(base, 'live-functions-gcloud-refresh-20261220.json')));
const f = new Map(firebase.map(row => [row.id, row]));
const g = new Map(gcloud.map(row => [row.name.split('/').pop(), row]));
const sorted = rows => JSON.stringify((rows || []).map(row => ({role:row.role,members:[...(row.members||[])].sort()})).sort((a,b)=>a.role.localeCompare(b.role)));
function validate(rows, liveF=f, liveG=g) {
  if (rows.length !== 174 || new Set(rows.map(r=>r.name)).size !== 174) return false;
  if (liveF.size !== 174 || liveG.size !== 174) return false;
  for (const pin of rows) {
    const a=liveF.get(pin.name), b=liveG.get(pin.name);
    if (!a || !b || a.region!==pin.region || a.entryPoint!==pin.entryPoint) return false;
    const gen=b.environment==='GEN_2'?'v2':'v1';
    const runtime=gen==='v2'?b.buildConfig?.runtime:b.runtime;
    const build=gen==='v2'?b.buildConfig?.build:b.buildName;
    const revision=gen==='v2'?b.serviceConfig?.revision:b.versionId;
    const account=gen==='v2'?b.serviceConfig?.serviceAccountEmail:b.serviceAccountEmail;
    const source=gen==='v2'?b.buildConfig?.sourceProvenance?.resolvedStorageSource:pin.sourceObject;
    const triggerKeys=Object.keys(a).filter(k=>k.endsWith('Trigger')).sort();
    if (gen!==pin.generation || runtime!==pin.runtime || build!==pin.build || String(revision??'')!==String(pin.revision??'') || account!==pin.serviceAccount || a.availableMemoryMb!==pin.memoryMb || (source && JSON.stringify(source)!==JSON.stringify(pin.sourceObject)) || JSON.stringify(triggerKeys)!==JSON.stringify(pin.triggerKeys)) {
      if (process.env.B138_LIVE_GATE_DEBUG) console.error(pin.name,{gen,runtime,build,revision,account,memory:a.availableMemoryMb,source,triggerKeys},pin);
      return false;
    }
    if (pin.review.exactCurrentArchiveVerified) {
      const hash=crypto.createHash('sha256').update(fs.readFileSync(path.join(base,`live-source-${pin.name}.zip`))).digest('hex').toUpperCase();
      if (hash!==pin.sourceArchiveSha256) return false;
    }
    if (pin.review.functionIam) {
      const now=JSON.parse(fs.readFileSync(path.join(base, `live-iam-refresh-${pin.name}.json`))).bindings;
      if (sorted(now)!==sorted(pin.review.functionIam)) return false;
    }
    const runName={googleDriveScheduleSyncApi:'googledriveschedulesyncapi',processGoogleDriveScheduleSync:'processgoogledriveschedulesync'}[pin.name];
    if (runName) {
      const now=JSON.parse(fs.readFileSync(path.join(base, `live-run-iam-refresh-${runName}.json`))).bindings;
      if (sorted(now)!==sorted(pin.review.runIam)) return false;
    }
  }
  return true;
}
const clone=()=>structuredClone(contract.functions);
assert(validate(clone()), 'current exact 174-row metadata must match');
const mutate=(name,fn)=>{const rows=clone(); fn(rows); assert(!validate(rows),`${name} must fail closed`); console.log(`PASS ${name} rejected`);};
mutate('unauthorized extra Function',rows=>rows.push({...rows[0],name:'unapprovedExtra'}));
mutate('missing required Function',rows=>rows.pop());
mutate('unauthorized runtime',rows=>{rows[0].runtime='nodejs22'});
mutate('unauthorized generation',rows=>{rows[0].generation='v1'});
mutate('unauthorized trigger',rows=>{rows[0].triggerKeys=['httpsTrigger']});
mutate('unauthorized IAM',rows=>{rows.find(r=>r.name==='dutysyncWorkbookPortalB138').review.functionIam=[]});
mutate('unauthorized source hash',rows=>{rows.find(r=>r.name==='googleDriveScheduleSyncApi').sourceArchiveSha256='0'.repeat(64)});
mutate('unauthorized service account',rows=>{rows.find(r=>r.name==='googleDriveScheduleSyncApi').serviceAccount='untrusted@example.com'});
mutate('unauthorized revision',rows=>{rows[0].revision='unreviewed'});
assert.equal(contract.notApprovedForStrictGate,true,'review hold must remain explicit');
console.log('B138 LIVE 174 EXACT CONTRACT NEGATIVE SMOKE: 9/9 tamper checks PASS; strict release approval remains HOLD');
