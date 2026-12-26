'use strict';
// This 15-file addition is byte-for-byte present in BOTH independent owner
// archives from Nov 9 and V4 Nov 10. Do not count it in the v7 historical
// Node22 corpus. Real implementation still remains protected against drift.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const manifest=require('../b137-approved18/EXTRA-MODULES.json');
const files=Object.keys(manifest.files);
const sha=b=>crypto.createHash('sha256').update(b).digest('hex').toUpperCase();
function verify(){
 assert.equal(files.length,15,'New backend module count changed');
 for(const rel of files){
  const bytes=fs.readFileSync(path.join(root,rel));
  assert.equal(sha(bytes),manifest.files[rel],'B137_UNREVIEWED_ADDITIONAL_MODULE '+rel);
 }
 return true;
}
module.exports={files,verify};
if(require.main===module){verify();console.log('B137_EXTRA_BACKEND_MODULES=15/15_PASS');}
