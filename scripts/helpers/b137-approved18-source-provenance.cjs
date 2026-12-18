'use strict';
// Exact reviewed source lineage. Every fast path is SHA-256 pinned; no wildcard approvals.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const ROOT=path.resolve(__dirname,'../..');
const DIR=path.join(ROOT,'scripts','b137-approved18');
const manifest=JSON.parse(fs.readFileSync(path.join(DIR,'CURRENT-13-MANIFEST.json')));
const deltas=JSON.parse(fs.readFileSync(path.join(DIR,'EXACT-APPROVED-DELTA.json')));
const files=Object.fromEntries(manifest.files.map(x=>[x.file,x]));
const TRUSTED_CHAIN_INTERMEDIATES=Object.freeze({
  'functions/index.js':'CC1BADA633FAF5A005D3213B91BC0D5069BE22C5477625419127F5CAEF950DD8',
  'functions/shiftEventMutation.js':'172FA4D36D0010BF05573F15295B054E3E0E2F9D29907DDEEEE643B086447E5F',
  'functions/traineeAttendance.js':'3B95FB2CF818357CB0A58F3E1A64780131FC24BC36D5EBE9853475FFD9E15F10',
});
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
function approvedSource(rel,bytes){
  rel=String(rel).replace(/\\/g,'/');const entry=files[rel];
  assert.ok(entry,'B137_UNAPPROVED_SOURCE_PATH '+rel);
  bytes=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);
  assert.equal(sha(bytes),entry.currentSHA256,'B137_CURRENT_SOURCE_CHANGED '+rel);
  return entry;
}
function restore(rel,bytes){
  const entry=approvedSource(rel,bytes);
  const delta=deltas[rel];
  if(delta){
    let output=delta.normalizeNewlines?Buffer.from(bytes.toString('utf8').replace(/\r\n/g,'\n')):Buffer.from(bytes);
    for(const edit of [...delta.edits].reverse()){
      const previous=Buffer.from(edit.before,'utf8'),current=Buffer.from(edit.after,'utf8');
      assert.equal(Buffer.compare(output.subarray(edit.offset,edit.offset+current.length),current),0,'B137_APPROVED_HUNK_CHANGED '+rel);
      output=Buffer.concat([output.subarray(0,edit.offset),previous,output.subarray(edit.offset+current.length)]);
    }
    assert.equal(sha(output),delta.historicalSHA256,'B137_HISTORICAL_INVERSE_FAILED '+rel);
    if(entry.provenance==='RECONSTRUCTED_PIN_PLUS_LOCAL_INVERSE_1'){
      const bridged=fs.readFileSync(path.join(DIR,'history',...rel.split('/')));
      assert.equal(sha(bridged),entry.historicalSHA256,'B137_PINNED_HISTORY_CHANGED '+rel);
      return bridged;
    }
    assert.equal(sha(output),entry.historicalSHA256,'B137_HISTORY_AND_PROTECTED_PIN_DISAGREE '+rel);
    return output;
  }
  assert.equal(entry.provenance,'GIT_EXACT_HISTORICAL_PREIMAGE_4');
  const historical=fs.readFileSync(path.join(DIR,'history',...rel.split('/')));
  assert.equal(sha(historical),entry.historicalSHA256,'B137_PINNED_GIT_BLOB_CHANGED '+rel);
  return historical;
}
function beforeProtected(rel,bytes){
  const entry=files[String(rel).replace(/\\/g,'/')];
  if(!entry) return Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);
  const data=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);
  const digest=sha(data);
  if(digest===entry.historicalSHA256 || digest===TRUSTED_CHAIN_INTERMEDIATES[rel])return data;
  return restore(rel,data);
}
function verify(){
  assert.equal(manifest.files.length,13);
  for(const entry of manifest.files){
    const original=fs.readFileSync(path.join(ROOT,...entry.file.split('/')));
    assert.equal(sha(original),entry.currentSHA256,'B137_SOURCE_DRIFT '+entry.file);
    const previous=restore(entry.file,original);
    assert.equal(sha(previous),entry.historicalSHA256,'B137_HISTORICAL_PIN_UNVERIFIED '+entry.file);
    assert.throws(()=>restore(entry.file,Buffer.concat([original,Buffer.from('tamper')])));
  }
  const rules=fs.readFileSync(path.join(ROOT,'firestore.rules'),'utf8');
  assert.match(rules,/match \/notifications\/\{notificationPath=\*\*\} \{\s*allow read, write: if false;/);
  const event=fs.readFileSync(path.join(ROOT,'functions/shiftEventMutation.js'),'utf8');
  for(const anchor of [
    'const EVENT_OPERATIONS_ROLES = new Set(["owner", "operation"]);',
    'const BULK_ACTOR_ROLES = new Set(["owner", "operation"]);',
    'await assertCurrentEventPrincipal({',
    'await transaction.get(db.collection("employeeAccessPrincipals").doc(uid))',
    'await transaction.get(db.collection("employees").doc(docId))',
    '!sameEventCreator(current, actor, canonicalEmployeeId)'])assert(event.includes(anchor),'B137_EVENT_SECURITY_MISSING '+anchor);
  const ind=JSON.parse(fs.readFileSync(path.join(ROOT,'firestore.indexes.json')));
  assert.equal(ind.indexes.length,52);
  assert.equal(sha(fs.readFileSync(path.join(ROOT,'firestore.indexes.json'))),'8F3F62FF645E89F0F0FB89C1A2C292A4042DAEFF7A9FF4F8183E941615272CD0');
  console.log('B137_APPROVED_18_SOURCE_LINEAGE=13/13_PASS');
  return true;
}
// Cross-check the exact current source and a Git-recovered historical receipt.
// No historical preimage means a hard hold, never adoption of the new hash.
function originalNode22Backend(rel,bytes){
 const rows=require('../b137-approved18/HISTORICAL-EIGHT.json').files;
 const item=rows[rel];
 if(!item)return bytes;
 assert.equal(sha(bytes),item.currentSHA256,'B137_NODE22_SOURCE_DRIFT '+rel);
 const previous=fs.readFileSync(path.join(DIR,'history','git',...rel.split('/')));
 assert.equal(sha(previous),item.preimageSHA256,'B137_NODE22_GIT_PREIMAGE_MISMATCH '+rel);
 return previous;
}
module.exports={files,sha,restore,beforeProtected,verify,originalNode22Backend};
if(require.main===module)verify();
