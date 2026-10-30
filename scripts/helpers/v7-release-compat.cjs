"use strict";
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
const NAME='readShiftEventAdministrativeClosures';
const ROW=Object.freeze({name:NAME,version:'v2',trigger:'callable',location:'us-central1',memory:'256',runtime:'nodejs22'});
const PRE_NODE_SHA='899A9472BEA09AEE210E93C59C0DDE7E3ACC4E7164B8DD21327055BEC66435BA';
const POST_NODE_SHA='59EF897D96901232FCBF6C7A29CDDAD47D35CFB1758C31C4206E18429AEA0A61';
function historicalContract(contract){
 assert.equal(contract.projectId,'staff-request-app');
 assert.ok(Array.isArray(contract.expectedFunctions));
 const names=contract.expectedFunctions.map(row=>row.name);
 assert.equal(new Set(names).size,names.length,'Duplicate Function in active contract');
 if(names.length===167){
  assert.ok(!names.includes(NAME),'Invalid 167-row baseline includes historical closure read');
  return contract;
 }
 assert.equal(names.length,168,'Historical release permits exactly one additional callable');
 assert.deepEqual(contract.expectedFunctions.find(row=>row.name===NAME),ROW);
 const legacy={...contract,expectedFunctions:contract.expectedFunctions.filter(row=>row.name!==NAME)};
 assert.equal(legacy.expectedFunctions.length,167);
 return legacy;
}
function historicalNodeRuntime(newSource){
 assert.equal(sha(Buffer.from(newSource)),POST_NODE_SHA,'Unreviewed Node22 patch source');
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

module.exports={historicalContract,historicalNodeRuntime,historicalIndexes,ROW,NAME,POST_NODE_SHA,ORIGINAL_INDEX_SHA,REVIEWED_V5_INDEX_SHA};
