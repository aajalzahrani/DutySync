'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex').toUpperCase();
const ownGet=`      // Preserve R3's existing own-profile GET, with both document key and
      // stored employee binding checked against the protected principal.
      allow get: if rehearsalAccess()
        && profileId == currentAccessPrincipal().data.employeeId
        && resource.data.employeeId == currentAccessPrincipal().data.employeeId;
`;
module.exports=function verify(bytes,secureBytes){
 bytes=require('./reviewed-dashboard-coverage-r3.cjs').canonicalRules(bytes);
 const text=bytes.toString('utf8'),secure=secureBytes.toString('utf8');
 assert.equal(sha(bytes),'E3F0354C33409C2FD4AAFDC69421AF8425D51A8B1B9750FF802F725506C48F25');
 assert.equal(sha(secureBytes),'899A68F14426FB3B15C5E2C71639F104BFA585987BC274FB53A9DADFABFD615E');
 const start=text.indexOf('    // Compatibility with Build 136/137 direct notification writers:'),end=text.indexOf('    match /notifications/',start);
 const oldStart=secure.indexOf('    function rehearsalLinkedNotification() {'),oldEnd=secure.indexOf('    match /notifications/',oldStart);
 assert.ok(start>0&&end>start&&oldStart>0&&oldEnd>oldStart);assert.equal(text.split(ownGet).length,2);
 let inverse=text.slice(0,start)+secure.slice(oldStart,oldEnd)+text.slice(end);
 inverse=inverse.replace(ownGet,'').replace('&& r3ClientLinkedNotification();','&& rehearsalLinkedNotification();').replace("'hiddenFromAlerts', 'shouldPush', 'delivery', 'createdAt'])","'hiddenFromAlerts', 'createdAt'])");
 assert.equal(sha(inverse),sha(secureBytes),'Any delta outside reviewed notification/audit and own-profile GET blocks is refused');return true;
};
module.exports.excludesCollection=function(text,collection){
 assert.match(collection,/^[A-Za-z][A-Za-z0-9]*$/);
 const secure=require('fs').readFileSync(require('path').resolve(__dirname,'../../security/firestore.final-closure-candidate.rules'));
 const approved=require('./b137-approved18-source-provenance.cjs').beforeProtected('firestore.rules',Buffer.from(text));
 module.exports(approved,secure);
 assert.ok(text.includes('match /'+collection+'/'));
 assert.ok(!text.includes('match /{collectionId}/'));
 assert.match(text,/match \/\{document=\*\*\} \{\r?\n\s*allow read, write: if false;/);
 return true;
};
