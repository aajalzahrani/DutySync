'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto'),p=require('node:path'),cp=require('node:child_process');
const root=p.resolve(__dirname,'../..'),contract=require('../fixtures/home-current-v2.contract.json');
let verified=false;
module.exports=function verifyCurrentHomeLifecycle(source){
 source=source.replace(/\r\n/g,'\n');const start=source.indexOf('const HOME_LIFECYCLE_REFRESH_COOLDOWN_MS'),end=source.indexOf('  return (\n    <SafeAreaView',start);
 assert(start>=0&&end>start,'Home protected lifecycle must be present');
 const lifecycle=require('./premium-dark-home-delta.cjs')(source.slice(start,end));
 assert.equal(crypto.createHash('sha256').update(lifecycle).digest('hex').toUpperCase(),contract.lifecycleSha256,'Reviewed current Home lifecycle changed; independent review and behavior proof required');
 if(!verified){cp.execFileSync(process.execPath,[p.join(root,contract.requiredBehaviorSuite)],{cwd:root,stdio:'inherit'});verified=true;}
 return true;
};
