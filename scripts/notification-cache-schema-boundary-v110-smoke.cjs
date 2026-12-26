/** DutySync R3 unified cache schema boundary — synthetic-only, no backend I/O. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const ts = require(require.resolve('typescript', { paths: [root] }));
const queryPath = path.join(root, 'app/notifications/notificationQuery.ts');
const cachePath = path.join(root, 'app/notifications/notificationCachePolicy.ts');
const fake = Object.freeze({
  collection() { throw Error('Network calls forbidden'); },
  query() { throw Error('Network calls forbidden'); },
  where() { throw Error('Network calls forbidden'); },
  orderBy() { throw Error('Network calls forbidden'); },
  limit() { throw Error('Network calls forbidden'); },
});
function load(file, dependencies) {
  const source = fs.readFileSync(file, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true,
  });
  assert.equal((transpiled.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
  const mod = {exports:{}};
  const wrapper = vm.runInNewContext('(function(require,module,exports) {\n'+transpiled.outputText+'\n})', {}, {timeout:2000, filename:path.basename(file)});
  wrapper(request => {
    if (!Object.prototype.hasOwnProperty.call(dependencies,request)) throw Error('Unexpected module: '+request);
    return dependencies[request];
  }, mod, mod.exports);
  return mod.exports;
}
const query = load(queryPath, {'firebase/firestore':fake});
const cache = load(cachePath, {'./notificationQuery':query});
const id={authUid:'synthetic-uid',employeeDocumentId:'synthetic-doc',employeeIdExact:'AA35',employeeIdLegacyNormalized:'AA35',legacyUnique:true};
const uid=id.authUid, key='current-verified-session';
let count=0;
function assertCache(label,row,allow) {
  const record={id:'synthetic-notification',recipientAuthUid:uid,...row};
  // Both entry paths must fail closed. In particular, omitted identity is
  // never an excuse to accept an unsupported schema version.
  for (const fullIdentity of [undefined,id]) {
    const cached=cache.createNotificationCache([record],uid,key,false,1700000000000,fullIdentity);
    assert.equal(cached.rows.length, allow?1:0, label+' creation '+!!fullIdentity);
    count++;
    const persisted={version:cache.NOTIFICATION_CACHE_VERSION,readerAuthUid:uid,readerIdentityKey:key,
      historyVerified:false,cachedAt:1700000000000,rows:[record]};
    assert.equal(cache.readNotificationCache(persisted,uid,key,fullIdentity).length,allow?1:0,label+' reload '+!!fullIdentity);
    count++;
  }
}
for(const v of [undefined,null,1,2]) assertCache('supported '+String(v), v===undefined?{}:{recipientIdentitySchemaVersion:v}, true);
for(const v of ['1','2','',3,0,-1,1.5,NaN,Infinity,-Infinity,true,false,{},[],{valueOf:()=>1}])
  assertCache('rejected '+String(v), {recipientIdentitySchemaVersion:v}, false);
assert.equal(cache.readNotificationCache({version:2,readerAuthUid:'foreign',readerIdentityKey:key,
  historyVerified:false,cachedAt:1700000000000,rows:[{id:'a',recipientAuthUid:uid}]},uid,key,id).length,0);
count++;
assert.equal(cache.readNotificationCache({version:2,readerAuthUid:uid,readerIdentityKey:'stale-key',
  historyVerified:false,cachedAt:1700000000000,rows:[{id:'a',recipientAuthUid:uid}]},uid,key,id).length,0);
count++;
assert.equal(cache.readNotificationCache({version:1,readerAuthUid:uid,readerIdentityKey:key,
  historyVerified:false,cachedAt:1700000000000,rows:[{id:'a',recipientAuthUid:uid}]},uid,key,id).length,0);
count++;
assert.equal(cache.readNotificationCache({version:2,readerAuthUid:uid,readerIdentityKey:key,
  historyVerified:false,cachedAt:1700000000000,rows:[{id:'a',recipientAuthUid:uid}]},uid,key,id).length,0);
count++;
assert.equal(cache.readNotificationCache({version:2,readerAuthUid:uid,readerIdentityKey:key,
  historyVerified:false,cachedAt:1700000000000,rows:[{id:'a',recipientAuthUid:uid}]},uid,key,id).length,0);
count++;
console.log(`PASS: ${count} synthetic cache boundary assertions; no network, secrets or production records.`);
