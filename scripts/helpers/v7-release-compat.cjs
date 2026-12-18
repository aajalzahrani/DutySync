"use strict";
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const NAME='readShiftEventAdministrativeClosures';
const ROW=Object.freeze({name:NAME,version:'v2',trigger:'callable',location:'us-central1',memory:'256',runtime:'nodejs22'});
const PRE_NODE_SHA='899A9472BEA09AEE210E93C59C0DDE7E3ACC4E7164B8DD21327055BEC66435BA';
// Compatibility proof for the reviewed October 30 Education-only additions.
// The unchanged historical 7.1 receipt is recovered through five exact, unique inverses.
const HISTORIC_POST_NODE_SHA='59EF897D96901232FCBF6C7A29CDDAD47D35CFB1758C31C4206E18429AEA0A61';
const POST_NODE_SHA='E0B6715738BEC57276F7B65141A7E183FD69C345CBCF85382FCAFDF268F1C395';
const EDUCATION_NODE_INVERSE_PAIRS = Object.freeze([
 [
  "  const files = walkJavaScript(path.join(root, \"functions\")).sort().filter(absolute=>{const rel=path.relative(root,absolute).replace(/\\\\/g,'/');return !m13Review.isAdded(rel) && !['functions/historicalAdministrativeClosure.js','functions/historicalCutoffClassifier.js'].includes(rel)\n",
  "  const files = walkJavaScript(path.join(root, \"functions\")).sort().filter(absolute=>{const rel=path.relative(root,absolute).replace(/\\\\/g,'/');return !m13Review.isAdded(rel) && !['functions/historicalAdministrativeClosure.js','functions/historicalCutoffClassifier.js',\n    // Reviewed prospective Education helper: proved separately below; never part of historical baseline.\n    'functions/educationTimingPolicy.js'].includes(rel)\n"
 ],
 [
  "  \"functions/educatorHub.js\": \"27A8AB85C1B6B9DA2FC9F777134D77EC986401637BD5F27D2D739DDA71C6A0B9\",\n",
  "  \"functions/educatorHub.js\": \"59F28A73D3820EF2CFD45249C4561B46A4F2B84128EC9F56013F980C2F8DC860\",\n  \"functions/educatorSummative.js\": \"E46FF82907BB0A87AF24BD0D4DD0905A336156C8EC3F4E3BDB05574535172BA1\",\n"
 ],
 [
  "  const educatorBefore = read('scripts/reviewed-9d-weekend-before.txt');\n",
  "  // Exact October 30 pre-change Summative implementation for the immutable historical digest.\n  const summativeBefore = read('scripts/reviewed-education-timing-summative-before.txt');\n  assert.equal(sha256(summativeBefore), 'EB21133E43054CE80A53F22F1283918A1AE12784A52C9C63B24D16AEE4A20E83', 'Education timing historic Summative source must be pinned');\n  const educatorBefore = read('scripts/reviewed-9d-weekend-before.txt');\n"
 ],
 [
  "    'functions/educatorHub.js': educatorBefore,\n",
  "    'functions/educatorHub.js': educatorBefore,\n    'functions/educatorSummative.js': summativeBefore,\n"
 ],
 [
  "});\n\ncheck(\"Functions dependency declarations match the reviewed server document runtime\", () => {\n",
  "});\n\ncheck('Education timing helper matches independently reviewed SHA256', () => {\n  assert.equal(fileSha256('functions/educationTimingPolicy.js'), 'A0C699133A7732DC552AAC2B05D6CFD97131EF08B827E93297FFAD74A4985715');\n});\n\ncheck(\"Functions dependency declarations match the reviewed server document runtime\", () => {\n"
 ]
]);

function historicalContract(contract){
 assert.equal(contract.projectId,'staff-request-app');
 assert.ok(Array.isArray(contract.expectedFunctions));
 const names=contract.expectedFunctions.map(row=>row.name);
 assert.equal(new Set(names).size,names.length,'Duplicate Function in active contract');
 // The approved current B137 source adds precisely two independent Gen2
 // Events index/search functions. They are not part of the v7.1 historical corpus.
 const B137_ADDITIONS=Object.freeze([
  {name:'certifyNewEventEmployeeSearchIndex',version:'v2',trigger:'scheduled',location:'us-central1',memory:'1024',runtime:'nodejs22'},
  {name:'searchNewEventEmployees',version:'v2',trigger:'callable',location:'us-central1',memory:'512',runtime:'nodejs22'},
 ]);
 let legacy=contract;
 if(names.length===170){
  require('./b137-approved18-source-provenance.cjs').verify();
  for(const row of B137_ADDITIONS)assert.deepEqual(contract.expectedFunctions.find(x=>x.name===row.name),row,'Gen2 Events metadata changed');
  const excluded=new Set(B137_ADDITIONS.map(x=>x.name));
  legacy={...contract,expectedFunctions:contract.expectedFunctions.filter(row=>!excluded.has(row.name))};
  assert.equal(legacy.expectedFunctions.length,168,'Gen2 historical inverse failed');
 }
 const historicalNames=legacy.expectedFunctions.map(row=>row.name);
 if(historicalNames.length===167){
  assert.ok(!historicalNames.includes(NAME),'Invalid 167-row baseline includes historical closure read');
  return legacy;
 }
 assert.equal(historicalNames.length,168,'Historical release permits only previously reviewed callables');
 assert.deepEqual(legacy.expectedFunctions.find(row=>row.name===NAME),ROW);
 const old={...legacy,expectedFunctions:legacy.expectedFunctions.filter(row=>row.name!==NAME)};
 assert.equal(old.expectedFunctions.length,167);
 return old;
}

// Exact B137 Node22 test evolution. Both current scripts are SHA-pinned;
// the historical inverse is allowed only for these fully reviewed bytes.
// This is NOT a bypass for unknown source/test changes.
const APPROVED_B137_NODE_V2_SHA='87FA876FF9B2846D5AF022C867575EC090AD65AA1F79664BE7978115E221842D';
const APPROVED_B137_NODE_V3_SHA='3BA735D495464EA6712027597C8EE5EEAB0B0E33F7245B91F2D06F79E89E85F6';
const B137_NODE_PREIMAGE_SHA='F825018EEF8AAE3D8679DB19D608ED455C380A0B17DDC237A82C7CA23B7A3981';
const B137_NODE_V3_INDEX_AFTER="  // Reviewed B137 has exactly 52 indexes: the immutable v5 set of 50 plus\n  // two explicitly approved Events employee-search indexes.  Recover and\n  // verify BOTH historical receipts; never silently bless an extra index.\n  assert.equal(sha256(current), '8F3F62FF645E89F0F0FB89C1A2C292A4042DAEFF7A9FF4F8183E941615272CD0',\n    'Only the pinned B137 52-index file is approved');\n  require('./helpers/index-evolution-contract.cjs')(JSON.parse(current));\n  const reviewedV5 = releaseV7.historicalIndexes(current);\n  assert.equal(sha256(reviewedV5), releaseV7.REVIEWED_V5_INDEX_SHA,\n    'The exact reviewed 50-index v5 source must survive');\n  const historical = releaseV7.historicalIndexes(reviewedV5);\n  assert.equal(sha256(historical), candidate.files['firestore.indexes.json'],\n    'Original SDK54 47-index receipt must remain unchanged');";
const B137_NODE_V3_INDEX_BEFORE="  assert.equal(sha256(current), releaseV7.REVIEWED_V5_INDEX_SHA,\n    'Current reviewed indexes must match pinned v5 source exactly');\n  const historical = releaseV7.historicalIndexes(current);\n  assert.equal(sha256(historical), candidate.files['firestore.indexes.json'],\n    'Original SDK54 index receipt must remain unchanged');";
const B137_NODE_INVERSE_PAIRS=Object.freeze([
 ["  return relative === 'functions/shiftEventMutation.js' ? canonical : m13Review.original(relative, canonical);","  const reviewed=relative === 'functions/shiftEventMutation.js' ? canonical : m13Review.original(relative, canonical);\n  return require('./helpers/b137-approved18-source-provenance.cjs').originalNode22Backend(relative,reviewed);"],
 ["function functionJavaScriptDigest(replacement = null, reviewedViewAs = null) {","const approvedB137Modules=require('./helpers/b137-approved18-new-modules.cjs');\napprovedB137Modules.verify();\nfunction functionJavaScriptDigest(replacement = null, reviewedViewAs = null) {"],
 ["return !m13Review.isAdded(rel) && !['functions/historicalAdministrativeClosure.js'","return !m13Review.isAdded(rel) && !approvedB137Modules.files.includes(rel) && !['functions/historicalAdministrativeClosure.js'"]
]);
function undoB137Node22(byteSource){
 let bytes=Buffer.from(byteSource);
 if(sha(bytes)===APPROVED_B137_NODE_V3_SHA){
  const restored=bytes.toString('utf8');
  assert.equal(restored.split(B137_NODE_V3_INDEX_AFTER).length,2,'Unreviewed B137 index proof');
  bytes=Buffer.from(restored.replace(B137_NODE_V3_INDEX_AFTER,B137_NODE_V3_INDEX_BEFORE),'utf8');
  assert.equal(sha(bytes),APPROVED_B137_NODE_V2_SHA,'Reviewed B137 v2 Node22 bytes not reconstructed');
 }
 if(sha(bytes)===APPROVED_B137_NODE_V2_SHA){
  let text=bytes.toString('utf8');
  for(const [oldText,approvedText] of B137_NODE_INVERSE_PAIRS){
   assert.equal(text.split(approvedText).length,2,'B137 Node22 historical inverse must be unique');
   text=text.replace(approvedText,oldText);
  }
  bytes=Buffer.from(text,'utf8');
  assert.equal(sha(bytes),B137_NODE_PREIMAGE_SHA,'Unreviewed B137 Node22 history');
 }
 return bytes;
}

function historicalNodeRuntime(newSource){
 let bytes=undoB137Node22(newSource);
 // Only the complete SHA-pinned incident delta may precede historic v7 proof.
 if(sha(bytes)==='F825018EEF8AAE3D8679DB19D608ED455C380A0B17DDC237A82C7CA23B7A3981'){
  let restored=bytes.toString('utf8');
  for(const [now,before] of [["require('./helpers/reviewed-events-shift-mutation-r1-r2.cjs').originalShiftEventMutation(require('./helpers/reviewed-hanin-faisal-coverage-delta.cjs').undo(relative, bytes))","require('./helpers/reviewed-events-shift-mutation-r1-r2.cjs').originalShiftEventMutation(bytes)"],["  return relative === 'functions/shiftEventMutation.js' ? canonical : m13Review.original(relative, canonical);","  return m13Review.original(relative, canonical);"]]){
   assert.equal(restored.split(now).length,2,'Incident Node22 inverse not unique');
   restored=restored.replace(now,before);
  }
  bytes=Buffer.from(restored,'utf8');
  assert.equal(sha(bytes),POST_NODE_SHA,'Exact pre-incident Node22 source not recovered');
 }
 const digest=sha(bytes);
 // Only the exact historical release and the exact, reviewed Education release are admissible.
 assert.ok(digest===POST_NODE_SHA||digest===HISTORIC_POST_NODE_SHA,'Unreviewed Node22 patch source');
 if(digest===POST_NODE_SHA){
  let recovered=bytes.toString('utf8');
  for(const [before,after] of [...EDUCATION_NODE_INVERSE_PAIRS].reverse()){
   assert.equal(recovered.split(after).length,2,'Education Node22 inverse not unique');
   recovered=recovered.replace(after,before);
  }
  assert.equal(sha(Buffer.from(recovered,'utf8')),HISTORIC_POST_NODE_SHA,'Historical Node22 postimage not recovered');
 }
 const pre=fs.readFileSync(path.join(__dirname,'../reviewed-v7-node-preimage.txt'));
 assert.equal(sha(pre),PRE_NODE_SHA,'Historical Node22 proof fixture changed');
 return pre.toString('utf8');
}

// Historical SDK54 index receipt remains immutable. The approved v5 migration
// appended exactly three shiftEvents indexes, without changing previous indexes.
const ORIGINAL_INDEX_SHA='4455C221E0F74931C193FA4948C825F1486223C10213A1FA4EA93511B9666C8F';
const REVIEWED_V5_INDEX_SHA='30B72726D97025B67B7FEE1C9A4439DDE9143D43362E31DBDECEB8A00FFEC625';
const V5_ADDED_INDEXES=[
 {collectionGroup:'shiftEvents',queryScope:'COLLECTION',fields:[
  {fieldPath:'employeeIdNormalized',order:'ASCENDING'},
  {fieldPath:'status',order:'ASCENDING'},
  {fieldPath:'endDate',order:'ASCENDING'}]},
 {collectionGroup:'shiftEvents',queryScope:'COLLECTION',fields:[
  {fieldPath:'employeeIdNormalized',order:'ASCENDING'},
  {fieldPath:'status',order:'ASCENDING'},
  {fieldPath:'eventType',order:'ASCENDING'},
  {fieldPath:'endDate',order:'ASCENDING'}]},
 {collectionGroup:'shiftEvents',queryScope:'COLLECTION',fields:[
  {fieldPath:'status',order:'ASCENDING'},
  {fieldPath:'eventType',order:'ASCENDING'},
  {fieldPath:'endDate',order:'ASCENDING'}]},
];
function historicalIndexes(current){
 const bytes=Buffer.isBuffer(current)?current:Buffer.from(current);
 if(sha(bytes)==='8F3F62FF645E89F0F0FB89C1A2C292A4042DAEFF7A9FF4F8183E941615272CD0'){
  const approved=require('./b137-approved18-source-provenance.cjs');
  approved.verify();
  const current=JSON.parse(bytes.toString('utf8'));
  assert.equal(current.indexes.length,52);
  const old=fs.readFileSync(path.join(__dirname,'../b137-approved18/history/reviewed-v5-indexes.json'));
  assert.equal(sha(old),REVIEWED_V5_INDEX_SHA,'Historical 50-index v5 fixture changed');
  const historic=JSON.parse(old.toString('utf8'));
  assert.deepEqual(current.indexes.slice(0,50),historic.indexes,'The historical 50 index definitions changed');
  assert.deepEqual(current.fieldOverrides,historic.fieldOverrides,'Index field overrides changed');
  assert.deepEqual(current.indexes.slice(50),[
   {collectionGroup:'newEventEmployeeSearchEntries',queryScope:'COLLECTION',fields:[
    {fieldPath:'scopeKey',order:'ASCENDING'},{fieldPath:'epoch',order:'ASCENDING'},
    {fieldPath:'employeeIdCanonical',order:'ASCENDING'},{fieldPath:'sortName',order:'ASCENDING'}]},
   {collectionGroup:'newEventEmployeeSearchEntries',queryScope:'COLLECTION',fields:[
    {fieldPath:'scopeKey',order:'ASCENDING'},{fieldPath:'epoch',order:'ASCENDING'},
    {fieldPath:'grams',arrayConfig:'CONTAINS'},{fieldPath:'sortName',order:'ASCENDING'}]}
  ],'Two Event search indexes changed');
  return old;
 }
 assert.equal(sha(bytes),REVIEWED_V5_INDEX_SHA,'Unreviewed v5 index file bytes');
 const text=bytes.toString('utf8');
 const parsed=JSON.parse(text);
 assert.equal(parsed.indexes?.length,50,'Review exactly 47 original plus three appended indexes');
 assert.deepEqual(parsed.indexes.slice(-3),V5_ADDED_INDEXES,'Changes to reviewed v5 index definitions or order');
 const marker='\n                    {\n                        "collectionGroup": "shiftEvents",\n                        "queryScope": "COLLECTION",\n                        "fields": [\n                            { "fieldPath": "employeeIdNormalized", "order": "ASCENDING" },\n                            { "fieldPath": "status", "order": "ASCENDING" },\n                            { "fieldPath": "endDate", "order": "ASCENDING" }\n                        ]\n                    }';
 const start=text.indexOf(marker);
 assert.ok(start>1 && text.indexOf(marker,start+1)===-1,'Reviewed index append block start must be unique');
 assert.equal(text[start-1],',','Reviewed index append separator changed');
 const end=text.indexOf('\n                ],\n    "fieldOverrides"',start);
 assert.ok(end>start,'Reviewed index append block end missing');
 const historical=text.slice(0,start-1)+text.slice(end);
 assert.equal(sha(Buffer.from(historical)),ORIGINAL_INDEX_SHA,'Original 47-index SDK54 byte receipt changed');
 const old=JSON.parse(historical);
 assert.equal(old.indexes.length,47);
 assert.deepEqual(old.indexes,parsed.indexes.slice(0,-3));
 assert.deepEqual(old.fieldOverrides,parsed.fieldOverrides);
 return Buffer.from(historical);
}

module.exports={historicalContract,historicalNodeRuntime,historicalIndexes,ROW,NAME,POST_NODE_SHA,HISTORIC_POST_NODE_SHA,ORIGINAL_INDEX_SHA,REVIEWED_V5_INDEX_SHA};
