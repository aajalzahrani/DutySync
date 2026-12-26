'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const details = require('../dashboard-universal-visibility-r1.contract.json');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
function undo(label, bytes) {
 const item = details.delta[label];
 assert(item, 'Unknown reviewed dashboard source');
 assert.equal(sha(bytes), item.afterSha256, 'Dashboard release source differs from reviewed postimage: ' + label);
 let source = Buffer.from(bytes).toString('utf8');
 for (const [oldText,newText] of [...item.pairs].reverse()) {
  assert.equal(source.split(newText).length - 1, 1, 'Reviewed delta is not reversible: ' + label);
  source = source.replace(newText, oldText);
 }
 const original=Buffer.from(source,'utf8');
 assert.equal(sha(original),item.beforeSha256,'Dashboard historical preimage not recovered');
 return original;
}
function originalCoverageRead(bytes){return undo('functions/dashboardCoverageRead.js',bytes);}
function originalReviewedR3Helper(bytes){return undo('scripts/helpers/reviewed-dashboard-coverage-r3.cjs',bytes);}
module.exports={originalCoverageRead,originalReviewedR3Helper};
