'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const gate=require('../functions/shared/domain/manpowerOneDriveCertificationGate');
const authority=require('../functions/shared/domain/manpowerRosterAuthority');
let count=0;async function test(name,fn){await fn();count++;console.log('PASS '+name);}
const at=s=>new Date(s+'+03:00');
function fixture({missingRoster=false,missingProof=false,change,now=at('2026-10-26T12:00:00')}={}){
 const rows=new Map(),calls=[];
 for(const date of gate.certificationDates(now)){
  const id=date+'_admin',roster={date,rosterType:'admin',onDutyStaffDay:[],coverageStaff:[{employeeIdNormalized:'synthetic',shift:'admin',shiftCode:'9'}]};
  const proof=authority.attestationForRoster(roster,id,'synthetic-import');
  if(!missingRoster)rows.set('rosterDailyCoverage/'+id,roster);
  if(!missingProof)rows.set('manpowerRosterAttestations/'+id,proof);
 }
 if(change)change(rows);
 const db={collection:col=>({doc:id=>({get:async()=>{const path=col+'/'+id;calls.push(path);if(calls.length>4)throw Error('unbounded_certification_reads');const value=rows.get(path);return{exists:value!==undefined,data:()=>value};}})})};
 return{db,rows,calls,now};
}
const needs=h=>gate.needsOneDriveCertificationImport({db:h.db,rosterType:'admin',now:h.now});
(async()=>{
 for(const [name,time,expected]of [
 ['Monday before13','2026-10-26T12:59:00',['2026-10-26']],
 ['Monday13 includes current reply and next issue','2026-10-26T13:00:00',['2026-10-26','2026-10-27']],
 ['15:59 keeps current proof','2026-10-26T15:59:00',['2026-10-26','2026-10-27']],
 ['16:00 next workday only','2026-10-26T16:00:00',['2026-10-27']],
 ['Thursday before13','2026-10-29T12:00:00',['2026-10-29']],
 ['Thursday13 skips Friday and Saturday','2026-10-29T13:00:00',['2026-10-29','2026-11-01']],
 ['Thursday16 Sunday only','2026-10-29T16:00:00',['2026-11-01']],
 ['Friday no dispatch workday','2026-10-30T10:00:00',['2026-11-01']],
 ['Saturday no dispatch workday','2026-10-31T10:00:00',['2026-11-01']],
 ['Sunday is workday','2026-11-01T08:00:00',['2026-11-01']],
 ])await test(name,()=>assert.deepEqual(gate.certificationDates(at(time)),expected));
 await test('Invalid clock fails closed',()=>assert.throws(()=>gate.certificationDates(new Date(NaN))));
 for(const type of ['staff_data','orientee_data','personnel_file','admin/forged'])await test('Unrelated input has zero certification reads '+type,async()=>{const h=fixture();assert.equal(await gate.needsOneDriveCertificationImport({...h,rosterType:type}),false);assert.equal(h.calls.length,0);});
 await test('Valid roster and protected proof permit unchanged skip',async()=>assert.equal(await needs(fixture()),false));
 await test('Missing proof requires actual workbook import',async()=>assert.equal(await needs(fixture({missingProof:true})),true));
 await test('Missing roster cannot be certified by proof alone',async()=>assert.equal(await needs(fixture({missingRoster:true})),true));
 for(const [name,change]of [
 ['wrong source',x=>x.source='client'],['wrong schema',x=>x.schemaVersion=2],
 ['untrusted flag',x=>x.serverAuthorized=false],['wrong roster ID',x=>x.rosterId='other'],
 ['digest mismatch',x=>x.digest='0'.repeat(64)],
 ])await test('Reject '+name,async()=>{const h=fixture({change:rows=>change(rows.get('manpowerRosterAttestations/2026-10-26_admin'))});assert.equal(await needs(h),true);});
 await test('Changed raw staff cannot reuse old proof',async()=>{const h=fixture({change:rows=>rows.get('rosterDailyCoverage/2026-10-26_admin').coverageStaff[0].shiftCode='9D'});assert.equal(await needs(h),true);});
 await test('Wrong date cannot reuse proof',async()=>{const h=fixture({change:rows=>rows.get('rosterDailyCoverage/2026-10-26_admin').date='2026-10-25'});assert.equal(await needs(h),true);});
 await test('Wrong roster group cannot reuse proof',async()=>{const h=fixture({change:rows=>rows.get('rosterDailyCoverage/2026-10-26_admin').rosterType='gc'});assert.equal(await needs(h),true);});
 await test('Both current and next workday bounded to four point reads',async()=>{const h=fixture({now:at('2026-10-26T13:00:00')});assert.equal(await needs(h),false);assert.equal(h.calls.length,4);});
 await test('Missing next day proof prevents unchanged skip',async()=>{const h=fixture({now:at('2026-10-26T13:00:00'),change:rows=>rows.delete('manpowerRosterAttestations/2026-10-27_admin')});assert.equal(await needs(h),true);});
 await test('Transport/permission error cannot turn into valid certification',async()=>{const h=fixture();h.db.collection=()=>({doc:()=>({get:async()=>{throw Error('permission-denied')}})});await assert.rejects(()=>needs(h),/permission-denied/);});
 await test('Gate has no Firestore writer or synthetic proof generator',()=>{const s=fs.readFileSync(require.resolve('../functions/shared/domain/manpowerOneDriveCertificationGate'),'utf8');assert.doesNotMatch(s,/\.set\(|\.create\(|\.update\(|\.delete\(|attestationForRoster\(/);});
 await test('B138 published OneDrive link retains three bounded certification checks and rejects edits',()=>{
  const s=fs.readFileSync(require.resolve('../functions/index.js'),'utf8');
  const published=require('node:child_process').execFileSync('git',['show','1bb6a31c032ff1059ffb10d485c4708a1ca31f67:functions/index.js'],{cwd:require('node:path').resolve(__dirname,'..')}).toString('utf8');
  const normal=value=>value.replace(/\r\n/g,'\n');
  assert.equal(normal(s),normal(published));
  assert.equal((s.match(/await needsOneDriveCertificationImport\(\{db, rosterType\}\)/g)||[]).length,3);
  assert.notEqual(normal(s+'\n// unreviewed change'),normal(published));
 });
 assert.equal(count,31);console.log(`M13 ONEDRIVE CERTIFICATION: ${count}/31 PASS; no network or Production access`);
})().catch(e=>{console.error(e);process.exitCode=1});
