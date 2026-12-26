'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const source = path.resolve(process.argv[2]);
const target = path.resolve(process.argv[3]);
assert.ok(!fs.existsSync(target), 'Choose a new cutover output directory');
fs.cpSync(source, target, { recursive: true, errorOnExist: true, force: false });
const destination = name => path.join(target, name);

for (const name of ['scheduleSeedGoogleBindings.cjs', 'scheduleSeedEventAuthority.cjs']) {
  fs.copyFileSync(path.join(__dirname, '../functions', name), destination(name));
}

function replace(name, before, after) {
  const file = destination(name);
  const code = fs.readFileSync(file, 'utf8');
  assert.equal(code.split(before).length, 2, name + ': ' + before);
  fs.writeFileSync(file, code.replace(before, () => after));
}

replace('coordinatedGoogleDriveIntake.cjs', 'return {fileName:m.name,metadata,...(freshness?',
  'return {fileName:m.name,metadata,inventoryDigest:verifiedInventory?.inventoryDigest,...(freshness?');
replace('scheduleCutoverRuntimeBindings.cjs', "const {runtimeRead}=require('./coordinatedGoogleDriveIntake.cjs');",
  `const {runtimeRead}=require('./coordinatedGoogleDriveIntake.cjs');
const {createSeedStager}=require('./scheduleSeedStager.cjs');
const {createRuntimeGoogleSeedResolver}=require('./scheduleSeedGoogleBindings.cjs');
const {candidateEvidence}=require('./workbookFreshness.cjs');
const protectedProvider=require('./legacyProtectedProvider.cjs');`);
replace('scheduleCutoverRuntimeBindings.cjs', 'scopeResolver,scopeProofs}) {',
  'scopeResolver,scopeProofs,trustedCutover}) {');
replace('scheduleCutoverRuntimeBindings.cjs', "!['draining','versioned'].includes(state.mode)",
  "!(trustedCutover?['legacy','draining','versioned']:['draining','versioned']).includes(state.mode)");
replace('scheduleCutoverRuntimeBindings.cjs', "    if(state.mode!=='versioned')return runtime;",
  `    if (trustedCutover) {
      const {authorizeRelease, verifyStoreAvailability}=trustedCutover;
      if (typeof authorizeRelease!=='function'||typeof verifyStoreAvailability!=='function') {
        throw Error('TRUSTED_CUTOVER_OPERATOR_UNBOUND');
      }
      const resolveWorkbookBindings=createRuntimeGoogleSeedResolver({db,runtimeRead:driveRead,classify,
        scopeResolver:scopedRouting,scopeProofs:proofs,protectedProvider,candidateEvidence});
      const release=runtime.createReleaseControl({authorizeRelease,verifyStoreAvailability,resolveWorkbookBindings});
      const seeder=createSeedStager({db,admin,authorizeSeed:authorizeRelease,resolveWorkbookBindings});
      return {release,seeder};
    }
    if(state.mode!=='versioned')return runtime;`);

const stager = 'scheduleSeedStager.cjs';
const controller = 'scheduleCutoverControl.cjs';
replace('unifiedReleaseRuntime.cjs',
  'createReleaseControl({authorizeRelease,verifyStoreAvailability,allowContinuityOnly=false})',
  'createReleaseControl({authorizeRelease,verifyStoreAvailability,allowContinuityOnly=false,resolveWorkbookBindings})');
replace('unifiedReleaseRuntime.cjs',
  'return createCutoverControl({db,admin,authorizeRelease,verifyStoreAvailability,allowContinuityOnly,',
  'return createCutoverControl({db,admin,authorizeRelease,verifyStoreAvailability,allowContinuityOnly,resolveWorkbookBindings,');
replace(controller, 'verifyStoreAvailability,prepareContinuityEvidence,',
  'verifyStoreAvailability,prepareContinuityEvidence,resolveWorkbookBindings,');
replace(controller, "    const seedRef=db.doc('scheduleImportCutoverSeeds/'+seedId);",
  `    const seedRef=db.doc('scheduleImportCutoverSeeds/'+seedId);
    need(typeof resolveWorkbookBindings==='function','SEED_GOOGLE_REVALIDATION_REQUIRED');
    const preflight=await seedRef.get();
    need(preflight.data()?.releaseId===releaseId&&preflight.data()?.readbackVerified===true,'COMMITTED_SEED_EVIDENCE_REQUIRED');
    const currentBindings=await resolveWorkbookBindings({releaseId,editSequence:preflight.data().editSequence});`);
replace(controller, '      const continuity=seed.continuity||{};',
  `      need(seedSnapshot.updateTime?.isEqual(preflight.updateTime),'SEED_GOOGLE_BINDING_SNAPSHOT_CHANGED');
      for(const type of Object.keys(types)){
        const bound=seed.workbooks?.[type], current=currentBindings[type];
        need(current?.verified&&bound?.activationId===current.activationId&&bound.workbookHash===current.workbookHash&&
          isDeepStrictEqual(bound.freshness,current.freshness),'SEED_GOOGLE_APPROVED_HEAD_CHANGED_'+type);
      }
      const continuity=seed.continuity||{};`);
const companionFence = `
const auxiliaryFencePaths=['scheduleStaffDirectoryAuthority/current','schedulePersonnelReviewAuthority/current'];
function auxiliaryFence(snapshots){
  return snapshots.map(snapshot=>{
    const sequence=snapshot.data()?.sequence??0;
    if(!Number.isSafeInteger(sequence)||sequence<0)throw Error('SEED_AUXILIARY_FENCE_INVALID');
    return sequence;
  });
}
`;
fs.writeFileSync(destination('scheduleSeedAuxiliaryFence.cjs'),
  "'use strict';\n"+companionFence+"module.exports={auxiliaryFence,auxiliaryFencePaths};\n");
for (const module of [stager, controller]) {
  replace(module, "'use strict';", "'use strict';\nconst {auxiliaryFence,auxiliaryFencePaths}=require('./scheduleSeedAuxiliaryFence.cjs');");
}
replace(stager, "  const edits=db.doc('scheduleOperationalEdits/current');",
  "  const edits=db.doc('scheduleOperationalEdits/current');\n  const auxiliaryRefs=auxiliaryFencePaths.map(path=>db.doc(path));");
replace(stager, "    const [state,watermark,lease]=await db.getAll(control,edits,importLease);",
  "    const [state,watermark,lease,...auxiliary]=await db.getAll(control,edits,importLease,...auxiliaryRefs);\n    const auxiliarySequence=auxiliaryFence(auxiliary);");
replace(stager, 'prior.editSequence===editSequence&&prior.readbackVerified',
  "prior.editSequence===editSequence&&JSON.stringify(prior.auxiliarySequence)===JSON.stringify(auxiliarySequence)&&prior.readbackVerified");
replace(stager, '    if(previous.exists)return publishedResponse(previous);',
  `    if(previous.exists){
      const {isDeepStrictEqual}=require('node:util');
      function refreshedEntries(prior){
        return Object.fromEntries(Object.entries(prior.workbooks).map(([type,binding])=>{
          const head=verifiedWorkbookBindings[type];
          requireState(head?.verified&&head.workbookHash===binding.workbookHash&&head.activationId===binding.activationId,
            'SEED_PRIOR_SOURCE_CHANGED');
          return [type,{...binding,freshness:head.freshness}];
        }));
      }
      const result=publishedResponse(previous);
      const initial=previous.data();
      if(isDeepStrictEqual(refreshedEntries(initial),initial.workbooks))return result;
      return db.runTransaction(async tx=>{
        const [latest,liveEdits,lock,current,...auxiliary]=await tx.getAll(control,edits,importLease,seedRef,...auxiliaryRefs);
        captureFence(latest.data(),liveEdits.data(),lock.data(),{releaseId,expectedRevision,editSequence});
        requireState(isDeepStrictEqual(auxiliaryFence(auxiliary),auxiliarySequence)&&current.updateTime?.isEqual(previous.updateTime),
          'SEED_SOURCE_REFRESH_RACE');
        const stages=await tx.getAll(...requiredFamilies.map(family=>db.doc('scheduleDatasets/'+initial.families[family])));
        const workbooks=refreshedEntries(initial);
        requireState(stages.every((snapshot,index)=>snapshot.data()?.status==='seeded'&&snapshot.data()?.seedId===id&&
          snapshot.data()?.family===requiredFamilies[index]),'SEED_SOURCE_REFRESH_RACE');
        for(const [index,family] of requiredFamilies.entries()){
          tx.update(stages[index].ref,{workbookEntries:Object.fromEntries(Object.entries(workbooks).filter(([type])=>types[type]===family))});
        }
        tx.update(seedRef,{workbooks,sourceBindingsRefreshedAt:stamps()});
        return result;
      });
    }`);
replace(stager, "    const digest=createHash('sha256').update(JSON.stringify([familyDigests,counts])).digest('hex');",
  "    const digest=createHash('sha256').update(JSON.stringify([familyDigests,counts,auxiliarySequence])).digest('hex');");
replace(stager, '      for(const [i,[family]] of generations.entries()){',
  `      const latestAuxiliary=auxiliaryFence(await tx.getAll(...auxiliaryRefs));
      requireState(JSON.stringify(latestAuxiliary)===JSON.stringify(auxiliarySequence),'SEED_AUXILIARY_FENCE_CHANGED');
      for(const [i,[family]] of generations.entries()){`);
replace(stager, 'tx.create(seedRef,{releaseId,editSequence,digest,',
  'tx.create(seedRef,{releaseId,editSequence,auxiliarySequence,digest,');
replace(controller, '      const eventsSource=await verifySeedEventAuthority',
  `      const auxiliary=auxiliaryFence(await tx.getAll(...auxiliaryFencePaths.map(path=>db.doc(path))));
      need(isDeepStrictEqual(seed.auxiliarySequence,auxiliary),'SEED_AUXILIARY_FENCE_CHANGED');
      const eventsSource=await verifySeedEventAuthority`);
replace(stager, '    const [state,manifest,watermark,lease]=await db.getAll(control,head,edits,importLease);\n    const active=manifest.data(),editSequence=watermark.data()?.sequence;',
  `    const [state,manifest,watermark,lease,...auxiliary]=await db.getAll(control,head,edits,importLease,...auxiliaryRefs);
    const recoveryAuxiliary=auxiliaryFence(auxiliary);
    const active=manifest.data(),editSequence=watermark.data()?.sequence;`);
replace(stager, '      tx.create(ref,{releaseId,revision:expectedRevision,manifestSequence:active.sequence,editSequence,',
  `      const currentAuxiliary=auxiliaryFence(await tx.getAll(...auxiliaryRefs));
      requireState(JSON.stringify(recoveryAuxiliary)===JSON.stringify(currentAuxiliary),'RECOVERY_AUXILIARY_FENCE_CHANGED');
      tx.create(ref,{releaseId,revision:expectedRevision,manifestSequence:active.sequence,editSequence,
        auxiliarySequence:recoveryAuxiliary,`);
replace(controller, `      if(evidence.manifestUpdateTime){
        need(published.updateTime?.isEqual(evidence.manifestUpdateTime),'LEGACY_RECOVERY_READBACK_REQUIRED');
      }`, `      need(evidence.revision===expectedRevision&&evidence.manifestUpdateTime&&
        published.updateTime?.isEqual(evidence.manifestUpdateTime),'LEGACY_RECOVERY_READBACK_REQUIRED');
      const auxiliary=auxiliaryFence(await tx.getAll(...auxiliaryFencePaths.map(path=>db.doc(path))));
      need(isDeepStrictEqual(evidence.auxiliarySequence,auxiliary),'RECOVERY_AUXILIARY_FENCE_CHANGED');`);

const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files = fs.readdirSync(target, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => path.relative(target, path.join(entry.parentPath, entry.name)).replaceAll(path.sep, '/'))
  .sort();
const manifest = Object.fromEntries(files.map(name => [name, digest(destination(name))]));
fs.writeFileSync(destination('trusted-cutover-files.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ files: files.length, manifestSha256: digest(destination('trusted-cutover-files.json')) }));
