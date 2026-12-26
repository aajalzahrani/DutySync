'use strict';
const a=require('node:assert/strict'),crypto=require('node:crypto');
const approved=require('../fixtures/premium-dark-legacy-presentation.json').files;
const hash=s=>crypto.createHash('sha256').update(s).digest('hex').toUpperCase();
/** Reconstruct only the exact independently reviewed presentation delta before
 * applying the ORIGINAL legacy byte pins. Any new source change fails closed,
 * including changes inside a UI hunk. This never blesses new business logic. */
function restoreReviewedPresentationText(file,source){
 const contract=approved[file];a.ok(contract,'No reviewed presentation contract '+file);
 let current=source.replace(/\r\n/g,'\n');
 if(hash(current)===contract.beforeLF)return current;
 a.equal(hash(current),contract.afterLF,'Unreviewed current source '+file);
 for(const hunk of [...contract.hunks].reverse()){
  a.ok(hunk.after.length,'Deletion-only presentation hunks require contextual review');
  a.equal(current.split(hunk.after).length-1,1,'Ambiguous/missing presentation hunk '+file);
  current=current.replace(hunk.after,hunk.before);
 }
 a.equal(hash(current),contract.beforeLF,'Original source reconstruction failed '+file);
 return current;
}
module.exports={restoreReviewedPresentationText};
