'use strict';
// Current B138 topology proof. Historical B137 corpus hashes remain in their
// original smoke and protection contract, not reinterpreted as current source.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const read=rel=>JSON.parse(fs.readFileSync(path.join(root,rel),'utf8'));
const functionsPackage=read('functions/package.json');
const lock=read('functions/package-lock.json');
const firebase=read('firebase.json');
const contract=read('scripts/b138-protection/firebase-production-release-gate.b138.contract.json');
assert.equal(functionsPackage.main,'index.js');
assert.equal(functionsPackage.engines?.node,'22');
assert.equal(lock.packages?.['']?.engines?.node,'22');
assert.equal(lock.packages?.['node_modules/firebase-functions']?.version,'6.6.0');
assert.equal(contract.expectedRuntime.functionsNode,'22');
assert.equal(contract.expectedRuntime.firebaseFunctions,'6.6.0');
assert.equal(contract.expectedFunctions.length,170);
assert.equal(new Set(contract.expectedFunctions.map(row=>row.name)).size,170);
assert(contract.expectedFunctions.every(row=>row.runtime==='nodejs22'));
const definitions=Array.isArray(firebase.functions)?firebase.functions:[firebase.functions];
assert(definitions.every(row=>row && row.runtime===undefined));
const files=[];
function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  if(entry.name==='node_modules'||entry.name==='dist'||entry.name==='build')continue;
  const file=path.join(dir,entry.name);
  if(entry.isDirectory())walk(file);else if(entry.isFile()&&file.endsWith('.js'))files.push(file);
}}
walk(path.join(root,'functions'));
for(const file of files)new vm.Script(fs.readFileSync(file,'utf8'),{filename:file});
assert(contract.expectedFunctions.some(row=>row.name==='getMyNotificationHistory'&&row.trigger==='callable'));
assert(contract.expectedFunctions.some(row=>row.name==='mutateShiftEventOperational'&&row.version==='v2'));
assert(!contract.expectedFunctions.some(row=>row.name==='readPublishedSchedulingCalendar'),
  'deferred scheduling callable must not be silently deployed');
console.log(`B138 NODE22 SOURCE CONTRACT: ${contract.expectedFunctions.length} functions pinned, ${files.length} backend modules parse, runtime metadata PASS; execution under Node 22 not claimed`);
