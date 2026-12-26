'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),crypto=require('crypto');
const source=fs.readFileSync('app/coverageSettings.ts','utf8');
const expected='// Generated from app/coverageSettings.ts; source SHA256 '+crypto.createHash('sha256').update(source).digest('hex')+'\n'+ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
assert.equal(fs.readFileSync('functions/shared/domain/coverageSettings.js','utf8'),expected,'Server calculations must be generated from the actual client Coverage contract');
const server=require('../functions/shared/domain/coverageSettings');
const {productionModule}=require('./helpers/production-source-harness.cjs'),client=productionModule('app/coverageSettings.ts',{});
for(const input of [null,{}, {ccAreas:{GICU:{idealHours:12,minDay:7,minNight:4}},erArea:{idealHours:14}}, {version:1,ccIdealCount:50,gcIdealCount:30}]){
  const a=server.normalizeCoverageSettings(input,null),b=client.normalizeCoverageSettings(input,null);
  assert.equal(JSON.stringify(a),JSON.stringify(b));
  for(const group of ['cc','gc','er'])for(const shift of ['day','night'])assert.equal(server.getCoverageMinimumTotal(a,group,shift),client.getCoverageMinimumTotal(b,group,shift));
}
console.log('PASS Exact generated server/client Coverage parity; defaults, legacy mirrors, idealHours and area minima unchanged');
