'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {productionFunction}=require('./helpers/production-source-harness.cjs');
const source=process.env.DUTYSYNC_EQUIPMENT_BEHAVIOR_SOURCE?path.relative(path.resolve(__dirname,'..'),process.env.DUTYSYNC_EQUIPMENT_BEHAVIOR_SOURCE):'app/RespiratoryEquipmentScreen.tsx';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
function setup(patch={}){
 const events=[],pending=deferred(),globals={console:{log(){}},normalizeEquipmentIdentifier:s=>s.toUpperCase(),Alert:{alert:(...a)=>events.push(['alert',...a])},lastDeviceLookupRef:{current:''},deviceRequestRef:{current:0},localDeviceCacheRef:{current:new Map()},inFlightDeviceLookupRef:{current:new Map()},demo:false,demoMode:{state:{}},findDemoEquipment:()=>[],findEquipmentByUniversalIdentifier:()=>[],lookupRespiratoryDevices:()=>{events.push(['lookup']);return pending.promise;},openLoadedDevice:async(...a)=>events.push(['open',...a]),hydrateForm:v=>events.push(['hydrate',v]),...patch};
 for(const key of ['setLoading','setLookupFeedback','setLogs'])globals[key]=v=>events.push([key,v]);
 return{events,pending,globals,load:productionFunction(source,'loadDevice',globals)};
}
async function main(){let count=0;async function test(label,fn){await fn();console.log('PASS Actual Equipment lookup: '+label);count++;}
 for(const [label,patch,expected]of [['unauthorized',{canView:false},'idle'],['already ready',{lookupsState:'ready'},'ready'],['already loading',{lookupsState:'loading'},'loading'],['demo',{demo:true},'ready']])await test('lookup options '+label,async()=>{
  let state=patch.lookupsState||'idle',reads=0,rows=null;
  const globals={canView:true,lookupsState:state,demo:false,emptyLookups:{},getDemoEquipmentLookups:()=>({synthetic:true}),loadRespiratoryLookups:async()=>{reads++;return{};},setLookups:x=>{rows=x;},setLookupsError(){},setLookupsState:x=>{state=x;},...patch};
  await productionFunction(source,'loadEquipmentLookups',globals)();assert.equal(reads,0);assert.equal(state,expected);if(patch.demo)assert.equal(rows.synthetic,true);
 });
 await test('lookup option rejection is explicit and recoverable',async()=>{let state,feedback;await productionFunction(source,'loadEquipmentLookups',{canView:true,lookupsState:'idle',demo:false,console:{log(){}},loadRespiratoryLookups:async()=>{throw Error('offline');},setLookupsState:x=>{state=x;},setLookupsError:x=>{feedback=x;}})();assert.equal(state,'error');assert.equal(feedback,'offline');});
 await test('blank input never reads',async()=>{const x=setup();await x.load('  ');assert.equal(x.events.filter(e=>e[0]==='lookup').length,0);assert.equal(x.events[0][0],'alert');});
 await test('cached device opens without IO',async()=>{const device={documentId:'synthetic'};const x=setup({findEquipmentByUniversalIdentifier:()=>[{device}]});await x.load(' abc ');assert.equal(x.events.filter(e=>e[0]==='lookup').length,0);assert.equal(x.events.find(e=>e[0]==='open')[1],device);});
 await test('demo stays local',async()=>{const x=setup({demo:true,findDemoEquipment:()=>[{device:{documentId:'demo'}}]});await x.load('abc');assert.equal(x.events.filter(e=>e[0]==='lookup').length,0);assert.equal(x.events.find(e=>e[0]==='open')[1].documentId,'demo');});
 await test('concurrent same identifier coalesces IO and opens only latest result',async()=>{const x=setup(),a=x.load('abc'),b=x.load('abc');assert.equal(x.events.filter(e=>e[0]==='lookup').length,1);x.pending.resolve({matches:[{device:{documentId:'real'}}]});await Promise.all([a,b]);assert.equal(x.events.filter(e=>e[0]==='open').length,1);assert.equal(x.globals.inFlightDeviceLookupRef.current.size,0);});
 await test('stale completion does not hydrate or clear new loading state',async()=>{const x=setup(),a=x.load('abc');x.globals.deviceRequestRef.current++;x.pending.resolve({matches:[{device:{documentId:'old'}}]});await a;assert.equal(x.events.filter(e=>e[0]==='open').length,0);assert.equal(x.events.filter(e=>e[0]==='setLoading'&&e[1]===false).length,0);});
 await test('stale rejection cannot overwrite feedback, alert, or retry state',async()=>{const x=setup(),a=x.load('abc');x.globals.deviceRequestRef.current++;x.events.length=0;x.pending.reject(Error('old request'));await a;assert.deepEqual(x.events,[]);assert.equal(x.globals.lastDeviceLookupRef.current,'ABC');});
 await test('current error explicitly permits retry and clears busy',async()=>{const x=setup(),a=x.load('abc');x.pending.reject(Error('offline'));await a;assert.equal(x.globals.lastDeviceLookupRef.current,'');assert.equal(x.events.at(-1)[0],'setLoading');assert.equal(x.events.at(-1)[1],false);assert.ok(x.events.some(e=>e[0]==='setLookupFeedback'&&e[1]==='Lookup failed.'));});
 await test('multiple matches never invent device identity',async()=>{const x=setup(),a=x.load('abc');x.pending.resolve({matches:[{device:{}},{device:{}}]});await a;assert.equal(x.events.filter(e=>e[0]==='open').length,0);assert.ok(x.events.some(e=>e[0]==='hydrate'&&e[1]===null));});
 console.log(`Equipment lookup behavior ${count}/${count} PASS`);
}main().catch(e=>{console.error(e);process.exitCode=1;});
