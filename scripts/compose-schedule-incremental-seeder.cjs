const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = process.argv[2];
const from = path.join(root, 'verified-canonical13/transition-candidate/scheduleSeedStager.cjs');
const target = path.join(root, 'versioned-serving-candidate');
let code = fs.readFileSync(from, 'utf8').replace(/\r\n/g, '\n');
function edit(before, after) {
  assert.equal(code.split(before).length, 2, before);
  code = code.replace(before, after);
}
edit("const {replayPersonnelPolicyToLegacy}", "const {reconcileSeedCollection}=require('./scheduleSeedShadowReconciliation.cjs');\nconst {replayPersonnelPolicyToLegacy}");
edit('const HASH=/^[a-f0-9]{64}$/;', 'const HASH=/^[a-f0-9]{64}$/;\nconst UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;');
edit('async function seed({actor,releaseId,expectedRevision})', 'async function seed({actor,releaseId,expectedRevision,shadowVersions})');
edit(`    const id=randomUUID();
    const families={},workbooks={},continuity={},counts={},familyDigests={};`, `    const requestedShadow=shadowVersions!==undefined;
    const seedApproval=acceptance.shadowSeed;
    const requiredFamilies=Object.keys(FAMILY_COLLECTIONS);
    if(requestedShadow) {
      requireState(shadowVersions&&typeof shadowVersions==='object'&&
        Object.keys(shadowVersions).length===requiredFamilies.length&&
        new Set(Object.values(shadowVersions)).size===requiredFamilies.length&&
        requiredFamilies.every(family=>UUID.test(shadowVersions[family]||'')&&shadowVersions[family]===seedApproval?.versions?.[family])&&
        UUID.test(seedApproval?.id||''), 'SEED_SHADOW_NOT_AUTHORIZED');
    }
    const id=requestedShadow?seedApproval.id:randomUUID();
    const families={},workbooks={},continuity={},counts={},familyDigests={},reconciledChanges={};`);
edit(`      const generation=randomUUID();
      families[family]=generation;
      const destination=db.doc('scheduleDatasets/'+generation);
      await destination.create({family,seedId:id,status:'building',startedAt:stamps()});`, `      const generation=requestedShadow?shadowVersions[family]:randomUUID();
      families[family]=generation;
      const destination=db.doc('scheduleDatasets/'+generation);
      if(requestedShadow) {
        await db.runTransaction(async tx=>{
          const [latest,liveEdits,lock,stage]=await tx.getAll(control,edits,importLease,destination);
          captureFence(latest.data(),liveEdits.data(),lock.data(),{releaseId,expectedRevision,editSequence});
          const data=stage.data();
          requireState(data?.family===family&&data.shadowSourceReadTime?.constructor?.name==='Timestamp'&&
            (data.status==='shadow_verification_only'||(data.status==='building'&&data.seedId===id&&
              data.shadowReleaseId===releaseId&&data.shadowEditSequence===editSequence)),
            'SEED_SHADOW_OWNERSHIP_CHANGED');
          if(data.status==='shadow_verification_only') {
            tx.update(destination,{seedId:id,status:'building',shadowReleaseId:releaseId,
              shadowEditSequence:editSequence,startedAt:stamps()});
          }
        });
      } else {
        await destination.create({family,seedId:id,status:'building',startedAt:stamps()});
      }`);
edit(`        let count=0,copied=0,confirmed=0;
        for await (const doc of ordered(loadBase(family,collection))){
          written.update(note(family,collection,doc));
          await writer.set(destination.collection(collection).doc(doc.id),doc.data());
          count++;
        }
        await writer.flush();`, `        let copied=0,confirmed=0;
        const stagedCollection=destination.collection(collection);
        const source=ordered(loadBase(family,collection));
        async function* fingerprintedSource(){
          for await(const doc of source){
            written.update(note(family,collection,doc));
            yield doc;
          }
        }
        const {count,changes}=await reconcileSeedCollection({
          source:fingerprintedSource(),target:ordered(stagedCollection),writer,
          targetRef:docId=>stagedCollection.doc(docId),digestRow:doc=>note(family,collection,doc),
        });
        reconciledChanges[family+'/'+collection]=changes;`);
edit('readbackVerified:true,createdAt:stamps()', 'readbackVerified:true,reconciledChanges,createdAt:stamps()');
edit('return {seedId:id,editSequence,digest,counts};','return {seedId:id,editSequence,digest,counts,reconciledChanges};');
edit('  async function seed({actor,releaseId,expectedRevision,shadowVersions})', `  function guardedStageWriter(destination,family,{releaseId,expectedRevision,editSequence,id}) {
    return createBoundedBatchWriter({db:{batch(){
      const writes=[];
      return {
        set(ref,data,options){writes.push(tx=>options===undefined?tx.set(ref,data):tx.set(ref,data,options));},
        delete(ref){writes.push(tx=>tx.delete(ref));},
        commit(){return db.runTransaction(async tx=>{
          const [latest,liveEdits,lock,target]=await tx.getAll(control,edits,importLease,destination);
          captureFence(latest.data(),liveEdits.data(),lock.data(),{releaseId,expectedRevision,editSequence});
          requireState(target.data()?.status==='building'&&target.data()?.family===family&&target.data()?.seedId===id,
            'SEED_STAGE_WRITE_FENCE_CHANGED');
          for(const write of writes)write(tx);
        });}
      };
    }}});
  }
  async function seed({actor,releaseId,expectedRevision,shadowVersions})`);
edit("    const families={},workbooks={},continuity={},counts={},familyDigests={},reconciledChanges={};", `    const seedRef=db.doc('scheduleImportCutoverSeeds/'+id);
    function publishedResponse(snapshot){
      const prior=snapshot?.data();
      if(!snapshot?.exists)return null;
      requireState(prior.releaseId===releaseId&&prior.editSequence===editSequence&&prior.readbackVerified===true&&
        HASH.test(prior.digest||'')&&(!requestedShadow||requiredFamilies.every(family=>prior.families?.[family]===shadowVersions[family])),
        'SEED_PRIOR_RESULT_CHANGED');
      return {seedId:id,editSequence,digest:prior.digest,counts:prior.counts,reconciledChanges:prior.reconciledChanges};
    }
    const previous=await seedRef.get();
    if(previous.exists)return publishedResponse(previous);
    const families={},workbooks={},continuity={},counts={},familyDigests={},reconciledChanges={};`);
edit('      const writer=createBoundedBatchWriter({db});','      const writer=guardedStageWriter(destination,family,{releaseId,expectedRevision,editSequence,id});');
edit("    const seedRef=db.doc('scheduleImportCutoverSeeds/'+id);\n    await db.runTransaction(async tx=>{", "    try { await db.runTransaction(async tx=>{");
edit("    });\n    return {seedId:id,editSequence,digest,counts,reconciledChanges};","    }); } catch(error) {\n      const prior=publishedResponse(await seedRef.get());\n      if(!prior||prior.digest!==digest)throw error;\n      return prior;\n    }\n    return {seedId:id,editSequence,digest,counts,reconciledChanges};");
fs.writeFileSync(path.join(target, 'scheduleSeedStager.cjs'), code);
fs.copyFileSync(path.resolve(__dirname, '../functions/scheduleSeedShadowReconciliation.cjs'),path.join(target,'scheduleSeedShadowReconciliation.cjs'));

