'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {historicalBindingConflict} = require('../functions/notificationIdentityConsistency');
const reader = {uid:'uid-701',documentId:'doc-701',exactId:'000701',legacyId:'701',legacyUnique:true};
let count = 0;
function test(name, run) {run(); count++; console.log('PASS '+name);}
function loadRealMutationWithSyntheticDependencies() {
  const file = path.resolve(__dirname,'../functions/notificationIdentityRepair.js');
  const source = fs.readFileSync(file,'utf8');
  const deps = {
    'node:crypto':require('node:crypto'),
    './notificationIdentityConsistency':require('../functions/notificationIdentityConsistency'),
    './notificationInboxAccess':{
      loadInboxReader: async(_db,uid)=>({...reader,uid}),
      ownsInboxNotification:(row,person)=>row.recipientAuthUid===person.uid,
    },
    './employeeDirectoryRead':{principalHasCurrentAccess:(row,uid)=>row?.uid===uid && row.isActive===true},
    './employeeIdentity':{evaluateEmployeeAccess:()=>({allowed:true}),todayIsoRiyadh:()=> '2026-10-18'},
    './notificationHistory':{legacyCreationInWindow:()=>true,legacyRecoveryEligible:()=>true},
  };
  const module={exports:{}};
  vm.runInNewContext(`(function(require,module,exports){${source}\n})`,{Buffer}, {filename:file})(name=>{
    if(!(name in deps))throw Error('Unexpected dependency '+name);
    return deps[name];
  },module,module.exports);
  return module.exports.repairIdentity;
}
function fakeDb(note) {
  const docs = new Map([
    ['employeeAccessPrincipals/admin',{exists:true,data:()=>({uid:'admin',role:'owner',isActive:true})}],
    ['notifications/note',{exists:true,data:()=>note,createTime:{seconds:1792300000,nanoseconds:0}}],
  ]);
  const ops=[];
  const db={
    collection(name){return {doc(id){return {path:`${name}/${id}`};}};},
    async runTransaction(fn){return fn({
      async get(ref){return docs.get(ref.path)||{exists:false};},
      update(ref,changes){ops.push({kind:'update',path:ref.path,changes});},
      create(ref,changes){ops.push({kind:'create',path:ref.path,changes});},
    });},
  };
  return {db,ops};
}
(async()=>{
  test('canonical UID and consistent legacy aliases are nonconflicting',()=>assert.equal(historicalBindingConflict({recipientAuthUid:reader.uid,recipientEmployeeId:'701',userId:'000701',recipientEmployeeDocumentId:reader.documentId,recipientEmployeeIdExact:'000701'},reader),false));
  test('one conflicting old alias is not overwritten during repair',()=>assert.equal(historicalBindingConflict({recipientAuthUid:reader.uid,userId:'other'},reader),true));
  test('all three old aliases validated independently',()=>['recipientEmployeeId','userId','employeeId'].forEach(k=>assert.equal(historicalBindingConflict({recipientAuthUid:reader.uid,[k]:'other'},reader),true)));
  test('foreign document identity cannot be overwritten',()=>assert.equal(historicalBindingConflict({recipientAuthUid:reader.uid,recipientEmployeeDocumentId:'other'},reader),true));
  test('mismatched exact ID cannot be overwritten',()=>assert.equal(historicalBindingConflict({recipientAuthUid:reader.uid,recipientEmployeeIdExact:'OTHER'},reader),true));
  test('non-string references fail closed',()=>assert.equal(historicalBindingConflict({recipientAuthUid:reader.uid,userId:701},reader),true));
  test('non-string authoritative binding fails closed',()=>assert.equal(historicalBindingConflict({recipientAuthUid:42},reader),true));
  test('missing trusted reader binding fails closed',()=>assert.equal(historicalBindingConflict({}, {...reader,exactId:''}),true));
  test('wrong UID is never treated as own',()=>assert.equal(historicalBindingConflict({recipientAuthUid:'other'},reader),true));
  test('empty optional legacy fields do not block valid protected UID',()=>assert.equal(historicalBindingConflict({recipientAuthUid:reader.uid,userId:''},reader),false));
  const repairIdentity = loadRealMutationWithSyntheticDependencies();
  const admin={firestore:{FieldValue:{serverTimestamp:()=> 'MOCK_TIMESTAMP'}}};
  const cases=[
    ['conflicting legacy recipient', {recipientAuthUid:reader.uid,recipientEmployeeId:'other'}],
    ['conflicting legacy userId', {recipientAuthUid:reader.uid,userId:'other'}],
    ['conflicting canonical employee document', {recipientAuthUid:reader.uid,recipientEmployeeDocumentId:'foreign-doc'}],
    ['malformed legacy identifier', {recipientAuthUid:reader.uid,employeeId:123}],
  ];
  for(const [label,row] of cases){
    const {db,ops}=fakeDb(row);
    const result=await repairIdentity({db,admin,notificationId:'note',actorUid:'admin',dryRun:false});
    test('real transaction quarantines '+label+' without audit or writes',()=>{assert.equal(result.state,'quarantined_conflict');assert.equal(result.writes,0);assert.equal(ops.length,0);});
  }
  {
    const {db,ops}=fakeDb({recipientAuthUid:reader.uid,userId:'701'});
    const result=await repairIdentity({db,admin,notificationId:'note',actorUid:'admin'});
    test('dry run preserves a consistent message',()=>{assert.equal(result.state,'eligible_dry_run');assert.equal(ops.length,0);});
  }
  {
    const {db,ops}=fakeDb({recipientAuthUid:reader.uid,userId:'701'});
    const result=await repairIdentity({db,admin,notificationId:'note',actorUid:'admin',dryRun:false});
    test('only explicitly authorized consistent repair writes message and audit atomically',()=>{assert.equal(result.state,'bound');assert.equal(ops.length,2);assert.deepEqual(ops.map(x=>x.kind),['update','create']);});
  }
  {
    const {db,ops}=fakeDb({recipientAuthUid:reader.uid,userId:'701'});
    await assert.rejects(()=>repairIdentity({db,admin,notificationId:'note',actorUid:'not-owner',dryRun:false}),e=>e.code==='permission-denied');
    test('wrong actor never mutates',()=>assert.equal(ops.length,0));
  }
  console.log(`NOTIFICATION IDENTITY CONSISTENCY: ${count}/${count} PASS - SYNTHETIC ONLY`);
})().catch(error=>{console.error(error.stack||error);process.exitCode=1});
