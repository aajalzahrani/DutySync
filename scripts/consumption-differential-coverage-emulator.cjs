'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),admin=require(path.join(root,'functions/node_modules/firebase-admin')),sync=require(path.join(root,'functions/rosterSync'));
a.match(process.env.GCLOUD_PROJECT||'',/^demo-dutysync-differential$/);a.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^127\.0\.0\.1:/);
const app=admin.initializeApp({projectId:process.env.GCLOUD_PROJECT},'differential-only'),real=app.firestore();
let queries=0,returnedDocuments=0,writes=0,commits=0;
const db={collection(name){const collection=real.collection(name);return{doc:id=>collection.doc(id),where(...args){const q=collection.where(...args);return{async get(){queries++;const result=await q.get();returnedDocuments+=result.docs.length;return result;}}}};},batch(){const b=real.batch();return{set(...args){writes++;b.set(...args);return this;},async commit(){commits++;return b.commit();}};}};
const reset=()=>{queries=returnedDocuments=writes=commits=0;},rows=Array.from({length:31},(_,i)=>({date:new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10),rosterType:'cc',shiftCode:'D1',employeeId:'90001',employeeIdNormalized:'90001',employeeName:'Synthetic only'}));
const outcomes=[];
async function run(name,input=rows,importId='fixture-epoch-1'){reset();const value=await sync.__debug.saveCoverageSummaries({admin,db},input,'cc','synthetic.xlsx','fixture-upload',importId);const out={name,queries,returnedDocuments,writes,commits,skipped:value.skipped,written:value.written};outcomes.push(out);return out;}
(async()=>{
const first=await run('initial31days');a.equal(first.writes,62);a.equal(first.queries,2);
const repeat=await run('identical31days');a.equal(repeat.skipped,31);a.equal(repeat.writes,0);a.equal(repeat.queries,4);a.equal(repeat.returnedDocuments,62);
const changed=rows.map((row,i)=>i===0?{...row,shiftCode:'N1'}:row);const delta=await run('oneChangedDay',changed);a.equal(delta.written,1);a.equal(delta.writes,2);a.equal(delta.queries,3);a.equal(delta.skipped,30);a.equal(delta.returnedDocuments,61);
const target=real.collection('rosterDailyCoverage').doc(rows[1].date+'_cc');const pristine=(await target.get()).data();await target.update({onDutyStaffNight:[{employeeIdNormalized:'99999',shiftCode:'N1',shift:'night'}]});
const repair=await run('sameHashTamperedNight',changed);a.equal(repair.writes,2);a.equal(repair.written,1);a.deepEqual((await target.get()).data().onDutyStaffNight,pristine.onDutyStaffNight);
await real.collection('manpowerRosterAttestations').doc(rows[2].date+'_cc').delete();const proof=await run('missingAttestation',changed);a.equal(proof.writes,2);a.equal(proof.written,1);
const epoch=await run('newImportEpoch',changed,'fixture-epoch-2');a.equal(epoch.writes,62);a.equal(epoch.written,31);
const stable=await run('repeatNewEpoch',changed,'fixture-epoch-2');a.equal(stable.writes,0);a.equal(stable.skipped,31);
const sourceFiles=['functions/rosterSync.js','functions/rosterImportBatchWriter.js','functions/shared/domain/manpowerRosterAuthority.js','functions/shared/domain/manpowerRosterImportRepair.js'];const hashes=Object.fromEntries(sourceFiles.map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')]));
const out={status:'PASS',scope:'New independent local Firestore SDK differential-coverage qualification; not full Drive ingestion or active-production source equivalence',outcomes,sourceSHA256:hashes,verifiedExistingOptimization:true,newProductChanges:0,productionCalls:0,readUnits:'Actual local query invocations and returned-document counts; NOT billed production reads',productionSavingsMeasured:false};fs.writeFileSync(path.join(root,'artifacts/consumption-independent-20261217/differential-coverage-results.json'),JSON.stringify(out,null,2));console.log(JSON.stringify(out));
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await real.terminate();await app.delete();});
