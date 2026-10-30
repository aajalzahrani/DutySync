'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const output=process.env.DUTYSYNC_APPEARANCE_AUDIT_OUTPUT;if(!output||!path.resolve(output).startsWith(path.resolve(process.env.USERPROFILE,'Downloads')+path.sep))throw Error('Explicit external Downloads output required');
const root=path.resolve(__dirname,'..'),hash=()=>crypto.createHash('sha256').update(fs.readFileSync(root+'/App.tsx')).digest('hex'),before=hash();
const run=cp.spawnSync(process.execPath,[path.join(__dirname,'premium-appearance-route-audit.cjs'),output],{cwd:root,windowsHide:true,encoding:'utf8'});assert.equal(run.status,0,run.stderr);const data=JSON.parse(fs.readFileSync(output));
assert.equal(data.registeredLiteralRoutes,70);for(const name of ['PolicyScreen','Onboarding','MainTabs','ProfileGroupDetail'])assert.equal(data.routes.find(r=>r.name===name)?.componentResolution,'RESOLVED_LOCAL_JSX_DECLARATION',name);
assert(data.runtimeEdges.some(e=>e.kind==='dynamic-import'&&e.resolved.some(f=>f.includes('PortalOperationalModule'))));assert(data.runtimeEdges.some(e=>e.kind==='require'&&e.resolved.some(f=>f.includes('dailyClinicalProgress'))));assert(data.runtimeEdges.every(e=>e.resolved.every(f=>!f.includes('\\')&&!f.startsWith('../'))));
assert(data.routes.every(r=>r.visualQA==='NOT_RUN'&&r.releaseReady===false));assert.equal(data.darkEnabled,false);assert.equal(hash(),before);
console.log('PASS 70 route registrations, four local wrappers, literal lazy/CJS edges, portable paths, honest NOT_RUN and unchanged App source');
