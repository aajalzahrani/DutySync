/** DutySync notification schema identity guard v1.0.0 (offline, synthetic-only).
 * Invoked with node; never opens Firebase or production, never mutates test data.
 * Loads exact server source + client source compiled in memory for parity.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app/notifications/notificationQuery.ts'), 'utf8');
const ts = require(require.resolve('typescript', { paths: [root] }));
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  reportDiagnostics: true,
});
const errors = (compiled.diagnostics || []).filter(x => x.category === ts.DiagnosticCategory.Error);
assert.equal(errors.length, 0, 'TypeScript transpile diagnostics');
const clientModule = { exports: {} };
const fakeFirestore = Object.freeze({
  collection() { throw Error('Network access forbidden in schema smoke'); },
  query() { throw Error('Network access forbidden in schema smoke'); },
  where() { throw Error('Network access forbidden in schema smoke'); },
  orderBy() { throw Error('Network access forbidden in schema smoke'); },
  limit() { throw Error('Network access forbidden in schema smoke'); },
});
const clientWrapper = vm.runInNewContext(
  '(function(require, module, exports) {\n' + compiled.outputText + '\n})',
  {},
  { filename: 'notificationQuery.ts-transpiled', timeout: 1000 },
);
clientWrapper(specifier => {
  if (specifier !== 'firebase/firestore') throw Error('Unexpected client dependency: ' + specifier);
  return fakeFirestore;
}, clientModule, clientModule.exports);
const {notificationHasIdentityConflict, notificationMatchesIdentity} = clientModule.exports;
const {historicalBindingConflict} = require(path.join(root, 'functions/notificationIdentityConsistency.js'));
const reader = {uid:'uid_test_alpha', documentId:'doc_test_alpha', exactId:'AA35', legacyId:'AA35'};
const clientIdentity = {authUid:reader.uid, employeeDocumentId:reader.documentId,
  employeeIdExact:reader.exactId, employeeIdLegacyNormalized:reader.legacyId, legacyUnique:true};
const current = {recipientAuthUid:reader.uid, recipientEmployeeDocumentId:reader.documentId,
  recipientEmployeeIdExact:reader.exactId, recipientEmployeeId:reader.legacyId};
const legacy = {recipientEmployeeId:reader.legacyId};
let cases = 0;
function check(label, row, accepted) {
  const backendConflict = historicalBindingConflict(row, reader);
  const clientConflict = notificationHasIdentityConflict(row, clientIdentity);
  const clientVisible = notificationMatchesIdentity(row, clientIdentity);
  assert.equal(backendConflict, !accepted, label + ': server');
  assert.equal(clientConflict, !accepted, label + ': client conflict');
  assert.equal(clientVisible, accepted, label + ': client visibility');
  cases += 3;
}
for (const [label, version] of [
  ['absent', undefined], ['legacy numeric', 1], ['current numeric', 2], ['historical null', null],
]) {
  check('valid current '+label, {...current, ...(version === undefined ? {} : {recipientIdentitySchemaVersion:version})}, true);
}
for (const [label, version] of [
  ['string-one', '1'], ['string-two', '2'], ['empty-string', ''], ['unknown-text','invalid'],
  ['zero',0], ['negative',-1], ['unknown-future',3], ['fraction',1.5],
  ['nan',NaN], ['infinity',Infinity], ['array',[]], ['object',{}], ['boolean',true],
]) {
  check('invalid current '+label,{...current,recipientIdentitySchemaVersion:version},false);
  check('invalid legacy '+label,{...legacy,recipientIdentitySchemaVersion:version},false);
}
check('canonical mismatched UID', {...current,recipientAuthUid:'uid_foreign',recipientIdentitySchemaVersion:2},false);
check('canonical conflicting doc', {...current,employeeDocId:'doc_foreign',recipientIdentitySchemaVersion:2},false);
{
  const row = {...legacy,recipientIdentitySchemaVersion:1};
  assert.equal(historicalBindingConflict(row, reader), false, 'legacy missing UID: not contradictory');
  assert.equal(notificationHasIdentityConflict(row, clientIdentity), false, 'legacy missing UID: not contradictory on client');
  assert.equal(notificationMatchesIdentity(row, clientIdentity), false, 'legacy missing UID: still lacks ownership authority');
  cases += 3;
}
console.log('PASS: Notification schema guard, ' + cases + ' cross-layer assertions, synthetic fixtures only.');
