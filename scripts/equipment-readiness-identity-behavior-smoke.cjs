'use strict';
const assert=require('node:assert/strict');
const {productionFunction}=require('./helpers/production-source-harness.cjs');
const source='app/RespiratoryEquipmentScreen.tsx';
for(const [name,detail,item,expectedName]of [
  ['canonical readiness category',{row:{deviceTypeName:'Canonical ventilator'}},{documentId:'real-doc',assetTag:'visible-tag',serialNumber:'serial',deviceTypeName:'stale'},'Canonical ventilator'],
  ['same category',{row:{deviceTypeName:'Canonical ventilator'}},{documentId:'real-doc',deviceTypeName:'Canonical ventilator'},'Canonical ventilator'],
  ['no readiness category',null,{documentId:'real-doc',deviceTypeName:'Retained'},'Retained'],
  ['blank readiness category',{row:{deviceTypeName:''}},{documentId:'real-doc',deviceTypeName:'Retained'},'Retained'],
  ['no display identifier',null,{documentId:'real-doc'},undefined],
]){
  const before={...item},events=[];
  const open=productionFunction(source,'openReadinessDevice',{
    readinessDetail:detail,closeReadinessSheet:()=>events.push('close'),
    openLoadedDevice:(device,options)=>events.push({device,options}),
  });
  open(item);
  assert.equal(events.length,2);assert.equal(events[0],'close');
  assert.equal(events[1].device.documentId,'real-doc');
  assert.equal(events[1].device.deviceTypeName,expectedName);
  assert.equal(events[1].options.syncIdentifier,true);
  assert.deepEqual(item,before,'Readiness identity handoff must not mutate loaded source row');
  console.log('PASS Actual Equipment readiness identity: '+name);
}
