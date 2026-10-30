'use strict';
/* Offline evidence-only release drift inventory. NEVER updates release contracts. */
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const ROOT=path.resolve(__dirname,'..');
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').toUpperCase();
const config=JSON.parse(fs.readFileSync(path.join(ROOT,'scripts/firebase-production-release-gate.contract.json'),'utf8'));
const entry=Object.entries(config.protectedFiles||{}).sort(([a],[b])=>a.localeCompare(b));
const drift=[];
for(const [relative,expected] of entry){
  if(!/^[\w./-]+$/.test(relative)||relative.startsWith('/')||relative.split('/').includes('..'))throw Error('Unsafe protected path');
  const full=path.join(ROOT,relative);
  const actual=fs.existsSync(full)?sha(full):null;
  if(actual!==String(expected).toUpperCase())drift.push({path:relative,expectedSha256:expected,actualSha256:actual,status:actual?'REVIEW_REQUIRED':'MISSING_SOURCE'});
}
const fnSource=fs.readFileSync(path.join(ROOT,'functions/index.js'),'utf8');
const actualExports=new Set([...fnSource.matchAll(/^exports\.([A-Za-z][A-Za-z0-9_]*)\s*=/gm)].map(m=>m[1]));
const expectedExports=new Set(config.expectedFunctions.map(fn=>fn.name));
const newExports=[...actualExports].filter(n=>!expectedExports.has(n)).sort();
// Comparing the entire topology still requires Firebase's actual discovery.
// This local scanner intentionally reports only direct exports it can prove.
const query=require('./firebase-production-release-gate').computeQuerySurface();
const current=JSON.parse(fs.readFileSync(path.join(ROOT,'firestore.indexes.json'),'utf8'));
const report={
  schemaVersion:1, generatedFrom:'EXACT_CURRENT_FILES', offlineOnly:true, projectRead:false,
  contractProject:config.projectId,
  protected:{total:entry.length,changed:drift.length,unchanged:entry.length-drift.length,drift},
  directFunctionExports:{unreviewedNewNames:newExports,scanLimitation:'DIRECT_EXPORTS_ONLY; compare v1/v2 topology with release gate'},
  querySurface:{contractSha256:config.querySurface.overallSha256,currentSha256:query.overallSha256,contractFileCount:config.querySurface.fileCount,currentFileCount:query.fileCount,changed:config.querySurface.overallSha256!==query.overallSha256},
  localIndexCount:current.indexes.length, deployedIndexesVerified:false,
  readiness:'HOLD',
  requiredBeforeRelease:['REVIEW_EACH_PROTECTED_DIFF','APPROVE_FUNCTION_AND_QUERY_CONTRACT_WITH_EVIDENCE','DEPLOY_INDEXES_AND_VERIFY_READY','VERIFY_AUTHORIZATION_EMULATOR_AND_REAL_CLIENTS','PROVE_LEGACY_OWNERSHIP_OR_QUARANTINE','COMPLETE_DEVICE_AND_DARK_QA'],
};
if(process.argv.includes('--out')){
  const index=process.argv.indexOf('--out');const out=process.argv[index+1];
  if(!out||!path.isAbsolute(out)||path.resolve(out).startsWith(ROOT+path.sep))throw Error('Output must be an absolute path outside the project');
  fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');
}
console.log(`RELEASE DRIFT: ${drift.length}/${entry.length} protected source changes, ${newExports.length} direct uncontracted exports, query surface ${report.querySurface.changed?'CHANGED':'UNCHANGED'}, ${current.indexes.length} local indexes; release HOLD`);
if(process.env.DUTYSYNC_ROOT_DIFF_STRICT==='1' && (drift.length||newExports.length||report.querySurface.changed))process.exitCode=3;
module.exports={report};
