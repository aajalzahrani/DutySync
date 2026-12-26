'use strict';
const assert=require('node:assert/strict');
const {productionFunction}=require('./helpers/production-source-harness.cjs');
const file='app/educatorHub/TraineeEventsWorkspace.tsx';
const pending=[];const itemsRequestRef={current:0},requestRef={current:0};let selected={directoryId:'A'},items=[],loading=false,error='';
const loadTraineeEvents=({directoryId})=>new Promise((resolve,reject)=>pending.push({directoryId,resolve,reject}));
const g={itemsRequestRef,requestRef,loadTraineeEvents,get selected(){return selected},setItems:v=>items=v,setLoadingItems:v=>loading=v,setError:v=>error=v,setSelected:v=>selected=v,setSearching:()=>{},setResults:()=>{},setQueryText:()=>{},setEditorOpen:()=>{},setEditing:()=>{},console};
(async()=>{
const refresh=productionFunction(file,'refreshItems',g),choose=productionFunction(file,'chooseTrainee',g);
const old=refresh();assert.equal(loading,true);choose({directoryId:'B'});assert.equal(JSON.stringify(items),JSON.stringify([]));assert.equal(loading,false);
const current=refresh();pending[0].resolve({items:[{id:'old'}]});await old;assert.equal(JSON.stringify(items),JSON.stringify([]));assert.equal(loading,true);
pending[1].resolve({items:[{id:'new'}]});await current;assert.equal(JSON.stringify(items),JSON.stringify([{id:'new'}]));assert.equal(loading,false);
const older=refresh(),newer=refresh();pending[2].reject(Error('stale failure'));await older;assert.equal(error,'');assert.equal(loading,true);pending[3].resolve({items:[{id:'latest'}]});await newer;assert.equal(JSON.stringify(items),JSON.stringify([{id:'latest'}]));assert.equal(error,'');assert.equal(loading,false);
console.log(JSON.stringify({status:'PASS',oldTraineeCompletionIgnored:true,oldFailureIgnored:true,latestRequestWins:true,loadingScopedToLatest:true}));
})().catch(e=>{console.error(e);process.exitCode=1});
