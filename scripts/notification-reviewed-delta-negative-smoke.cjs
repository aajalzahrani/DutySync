'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),original=require('./helpers/reviewed-notification-release-delta.cjs');
let passed=0;
for(const file of ['functions/index.js','app.json']){
 const bytes=fs.readFileSync(require('node:path').resolve(__dirname,'..',file));assert(Buffer.isBuffer(original(file,bytes)));passed++;
 for(const changed of [Buffer.concat([bytes,Buffer.from('\n')]),Buffer.from(bytes.toString().replace(file==='app.json'?'"userInterfaceStyle": "light"':'exports.sendPushOnNotificationCreated',file==='app.json'?'"userInterfaceStyle": "automatic"':'exports.unsafeRenamedTrigger'))]){assert.throws(()=>original(file,changed));passed++;}
}
assert.throws(()=>original('functions/unknown.js',Buffer.from('')));passed++;
console.log(`Reviewed release delta negative smoke: ${passed}/${passed} PASS; original fingerprints retained.`);
