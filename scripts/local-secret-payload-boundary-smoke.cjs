'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ignore=require('ignore');
const root=path.resolve(__dirname,'..'),results=[];
for(const name of ['.gitignore','.easignore']){
  const rules=ignore().add(fs.readFileSync(path.join(root,name),'utf8'));
  for(const file of ['.env','.env.local','functions/.env','functions/.env.local','.secret.local','functions/.secret.local','functions/.secret.test.local','serviceAccountKey.json','credentials.json']){
    assert.equal(rules.ignores(file),true,name+' must exclude '+file);
    results.push({policy:name,file,pass:true});
  }
  for(const file of ['App.tsx','functions/notificationHistory.js','functions/shared/asciiControls.js','scripts/event-create-authority-contract-smoke.cjs']){
    assert.equal(rules.ignores(file),false,name+' must retain '+file);
    results.push({policy:name,file,pass:true});
  }
}
// Android client configuration is intentionally allowed only by the existing
// EAS exception. It remains untracked in Git; this is not a service account.
assert.equal(ignore().add(fs.readFileSync(path.join(root,'.gitignore'),'utf8')).ignores('google-services.json'),true);
assert.equal(ignore().add(fs.readFileSync(path.join(root,'.easignore'),'utf8')).ignores('google-services.json'),false);
console.log(JSON.stringify({status:'PASS',checks:results.length+2,sourceWrites:0,cloudCalls:0}));
