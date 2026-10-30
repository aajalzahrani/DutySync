'use strict';
// A single coverage contract, generated from the actual client domain. No
// Firebase initialization or transport is allowed into the server bundle.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict'),esbuild=require('esbuild');
const root=path.resolve(__dirname,'..'),output=path.join(root,'functions/dashboardCoveragePure.generated.js'),pinsFile=path.join(root,'scripts/dashboard-coverage-pure-inputs.json');
const entry=[
 "export {selectCoverageDayFromDocuments,selectCoverageDayWithEventImpacts,normalizeCoverageEmployeeId} from './app/dashboard/coverage/coverageSelectors';",
 "export {normalizeBookingLeaveImpacts} from './app/bookingScheduleImpact';",
 "export {getPeriodForDate} from './app/usePeriodCalculation';",
 "export {selectAvailableShiftCodeTargets} from './app/events/shiftCodeAvailability';",
].join('\n');
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
(async()=>{const result=await esbuild.build({absWorkingDir:root,stdin:{contents:entry,resolveDir:root,sourcefile:'dashboardCoveragePure.entry.ts',loader:'ts'},write:false,bundle:true,platform:'node',format:'cjs',target:'node22',metafile:true,treeShaking:true,plugins:[{name:'forbid-client-io',setup(build){build.onResolve({filter:/firebaseConfig$/},()=>({path:'config',namespace:'no-io'}));build.onResolve({filter:/^firebase\/firestore$/},()=>({path:'firestore',namespace:'no-io'}));build.onLoad({filter:/.*/,namespace:'no-io'},args=>({contents:args.path==='config'?'export const db=null;':'export const collection=()=>{throw Error("CLIENT_IO_FORBIDDEN")};export const getDocs=collection;export const query=collection;export const where=collection;export const limit=collection;',loader:'js'}));}}]});
 const bytes=result.outputFiles[0].contents;const pins={schemaVersion:1,generatorVersion:esbuild.version,entrySha256:sha(entry),bundleSha256:sha(bytes),inputs:Object.keys(result.metafile.inputs).filter(p=>!p.startsWith('no-io:')&&p!=='dashboardCoveragePure.entry.ts').sort().map(p=>({path:p,sha256:sha(fs.readFileSync(path.join(root,p)))}))};
 assert(!Buffer.from(bytes).toString().includes('firebaseConfig'),'Client initialization must be tree-shaken');
 if(process.argv.includes('--write')){fs.writeFileSync(output,bytes);fs.writeFileSync(pinsFile,JSON.stringify(pins,null,2)+'\n');console.log('Generated exact client-domain server coverage bundle');}
 else{assert.equal(sha(fs.readFileSync(output)),pins.bundleSha256);assert.deepEqual(JSON.parse(fs.readFileSync(pinsFile,'utf8')),pins);console.log('PASS exact generated coverage bytes, entry and all source-input hashes; no network');}
})().catch(error=>{console.error(error);process.exitCode=1;});
