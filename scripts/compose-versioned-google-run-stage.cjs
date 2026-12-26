'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const [candidate, priorBinding, identities, out] = process.argv.slice(2).map(value => path.resolve(value));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const name = 'legacyProtectedBindings.cjs';
const old = fs.readFileSync(priorBinding);
const priorSha = 'dd9e400ee72ed1789529749fbf5e8c272101c058cd040c3f8d79d9e251ee35bf';
assert.equal(sha(old), priorSha);
fs.mkdirSync(out, { recursive: false });
const overlay = path.join(out, 'overlay');
const versioned = path.join(overlay, 'versioned-b138');
fs.mkdirSync(versioned, { recursive: true });
const files = new Map();

function relativeDependency(owner, reference) {
  const implied = path.join(path.dirname(owner), reference);
  return [implied, implied + '.js', implied + '.cjs', implied + '.json', path.join(implied, 'index.js')]
    .find(file => file.startsWith(candidate + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile());
}

function add(key, bytes, origin) {
  if (files.has(key)) return;
  files.set(key, bytes);
  const file = path.join(versioned, key);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
  if (!/\.[cm]?js$/.test(key)) return;
  for (const dependency of bytes.toString().matchAll(/\b(?:require|import)\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
    const source = relativeDependency(origin, dependency[1]);
    assert.ok(source, 'MISSING_LOCAL_DEPENDENCY ' + key + ' ' + dependency[1]);
    add(path.relative(candidate, source), fs.readFileSync(source), source);
  }
}

const roots = ['scheduleCutoverRuntimeBindings.cjs', 'scheduleSeedStager.cjs', 'roles.js',
  'newEventOfficialPeriod.js', 'employeeDirectoryRead.js', 'oneDriveContentHash.js',
  'rosterSync.js', 'staffDirectorySync.js', 'personnelFileSync.js'];
for (const root of roots) add(root, fs.readFileSync(path.join(candidate, root)), path.join(candidate, root));
const routeName = 'scheduleVersionedGoogleRoute.cjs';
add(routeName, fs.readFileSync(path.join(__dirname, '..', 'functions', routeName)), path.join(candidate, routeName));
const original = old.toString().replace(/\r\n/g, '\n');
assert.equal(original.split(' return createProtectedGoogleProvider(').length, 2);
assert.equal(original.split('module.exports={bind};').length, 2);
const binding = original.replace(' return createProtectedGoogleProvider(', ' const legacy=createProtectedGoogleProvider(')
  .replace('\n}\nmodule.exports={bind};', `
 const {bindVersionedGoogleRoute}=require('./versioned-b138/${routeName}');
 const loadRuntime=state=>require('./versioned-b138/scheduleCutoverRuntimeBindings.cjs').createRuntimeLoader({
   db,admin,classify,xlsx,
   hashWorkbook:require('./versioned-b138/oneDriveContentHash').hashWorkbookSemanticContent,
   roster:require('./versioned-b138/rosterSync'),staff:require('./versioned-b138/staffDirectorySync'),
   personnel:require('./versioned-b138/personnelFileSync'),
   lease:{acquireOneDriveImportLease,releaseOneDriveImportLease},
   principalHasCurrentAccess:require('./versioned-b138/employeeDirectoryRead').principalHasCurrentAccess,
   normalizeRole:require('./versioned-b138/roles').normalizeRole,
   periodDates:require('./versioned-b138/newEventOfficialPeriod').assertOfficialPeriodDates,
   bucketFor: bucketName=>admin.storage().bucket(bucketName),
 })(state);
 return bindVersionedGoogleRoute({db,legacy,loadRuntime,httpsError:(code,message)=>new (require('firebase-functions/v1').https.HttpsError)(code,message)});
}
module.exports={bind};`);
assert.ok(binding.includes('return bindVersionedGoogleRoute('));
fs.writeFileSync(path.join(overlay, name), binding);
files.set('../' + name, Buffer.from(binding));
const manifest = [...files].map(([key, bytes]) => [key.replaceAll('\\', '/'), sha(bytes)]).sort(([a], [b]) => a.localeCompare(b));
const id = sha(JSON.stringify(manifest)).slice(0, 12);
const routes = JSON.parse(fs.readFileSync(identities, 'utf8').replace(/^\uFEFF/, '')).filter(row =>
  ['googledriveschedulesyncapi', 'processgoogledriveschedulesync'].includes(row.service));
assert.equal(routes.length, 2);
for (const row of routes) {
  assert.ok(row.traffic === 100 && row.ready === 'True' && row.runtimeIdentity === 'dutysync-drive-b138-runtime@staff-request-app.iam.gserviceaccount.com');
  assert.match(row.revision, new RegExp('^' + row.service + '-lease-[a-f0-9]{10}$'));
  assert.match(row.imageDigest, new RegExp('^us-central1-docker\\.pkg\\.dev/staff-request-app/gcf-artifacts/' + row.service + '@sha256:[a-f0-9]{64}$'));
  row.tag = row.imageDigest.split('@')[0] + ':b138-versioned-' + id;
  row.stage = row.service + '-ver-' + id;
  fs.writeFileSync(path.join(out, 'Dockerfile.' + row.service), `FROM ${row.imageDigest} AS original
FROM docker.io/library/node@sha256:e484ae3f1e3c378021c967fd42254f343c302a9263e412280eac32bf5bca7008 AS verify
COPY --from=original /workspace/protected-google/${name} /verify/${name}
RUN echo '${priorSha}  /verify/${name}' | sha256sum -c -
COPY overlay/ /verified-overlay/
FROM original
COPY --from=verify /verified-overlay/ /workspace/protected-google/
`);
}
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ id, routes, manifest }, null, 2));
console.log(JSON.stringify({ id, files: manifest.length, routes: routes.map(row => row.stage) }));
