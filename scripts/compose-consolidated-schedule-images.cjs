'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const [matrixFile, catalog, out, selection = 'shared'] = process.argv.slice(2);
const matrix = JSON.parse(fs.readFileSync(matrixFile, 'utf8').replace(/^\uFEFF/, ''));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const node = 'docker.io/library/node@sha256:e484ae3f1e3c378021c967fd42254f343c302a9263e412280eac32bf5bca7008';
const common = ['scheduleOperationGuard.cjs', 'rosterOperationScope.cjs'];
const shared = {
  validateActingSupervisorAccess: ['actingSupervisorAccess.js'],
  loadStatsReminder0400: ['loadStatsReminder.js'], loadStatsReminder0645: ['loadStatsReminder.js'],
  loadStatsReminder1600: ['loadStatsReminder.js'], loadStatsReminder1845: ['loadStatsReminder.js'],
  mutateLoadStatsShift: ['loadStatsMutation.js'], issueManpowerNeededAt1300: ['manpowerOperationalDispatcher.js'],
  submitManpowerNeededResponse: ['manpowerOperationalDispatcher.js'],
  readEducation9DCoverage: ['educationCoverageCallable.js'], educatorSummativeApi: ['educatorSummative.js'],
  mutateShiftEventOperational: ['shiftEventMutation.js', 'newEventEffectiveDutyAdapter.js'],
  searchNewEventEmployees: ['newEventEffectiveDutyAdapter.js'],
};
const closure = {
  readDashboardEventCoverage: ['dashboardCoverageRead.js'],
  personnelFileControlApi: ['personnelFilePlatform.js'],
  mutateEmployeeDirectory: ['employeeAuthorityMutation.js', 'staffDirectoryWorkbookEdits.cjs'],
};
assert.ok(['shared', 'closure'].includes(selection));
const groups = selection === 'closure' ? closure : shared;
const code = name => fs.readFileSync(path.join(__dirname, '../functions', name));
const readMember = (archive, name) => execFileSync('python', ['-c', 'import sys,zipfile; sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))', archive, name], { windowsHide: true });
fs.mkdirSync(out);
const routes = [];
const steps = [];
for (const [name, modules] of Object.entries(groups)) {
  const row = matrix.routes.find(item => item.name === name);
  const observed = row?.runtimeSourceEvidence;
  if (row?.environment !== 'GEN_2') continue; // Gen1 must use its versioned Firebase source deployment path.
  assert.ok(row.servingCodeVerified && observed?.allocation === 100 && /^[a-f0-9]{64}$/.test(row.archiveSha256));
  const match = /^(us-central1-docker\.pkg\.dev\/staff-request-app\/[a-z0-9_./-]+)@sha256:[a-f0-9]{64}$/.exec(observed.imageDigest);
  assert.ok(match);
  const dir = path.join(out, name);
  fs.mkdirSync(dir);
  const files = {};
  const source = path.join(catalog, row.archiveSha256 + '.zip');
  for (const module of [...modules, ...common]) {
    let candidate = code(module);
    const original = modules.includes(module) && module !== 'staffDirectoryWorkbookEdits.cjs'
      ? readMember(source, module) : null;
    if (module === 'shiftEventMutation.js') {
      const originalText = original.toString().replace(/\r\n/g, '\n');
      const localText = candidate.toString().replace(/\r\n/g, '\n');
      const begin = 'function createShiftEventMutationHandler(';
      const end = '\n  return async function mutateShiftEventOperational';
      const wrapper = localText.slice(localText.indexOf(begin), localText.indexOf(end));
      const endOriginal = originalText.indexOf(end);
      assert.ok(endOriginal > originalText.indexOf(begin) && wrapper.includes('scope.bindCollections'));
      candidate = Buffer.from(originalText.replace('"use strict";', '"use strict";\nconst { createRosterOperationScope } = require(\'./rosterOperationScope.cjs\');')
        .replace(originalText.slice(originalText.indexOf(begin), endOriginal), () => wrapper));
    }
    fs.writeFileSync(path.join(dir, module), candidate);
    files[module] = { before: original && sha(original), after: sha(candidate) };
  }
  const id = sha(JSON.stringify(files)).slice(0, 12);
  const tag = match[1] + ':b138-unified-' + id;
  const service = observed.revision.slice(0, observed.revision.indexOf('-', name.toLowerCase().length));
  assert.equal(service, name.toLowerCase());
  const docker = [`FROM ${observed.imageDigest} AS original`, `FROM ${node} AS verify`];
  for (const module of modules.filter(name => files[name].before)) {
    docker.push(`COPY --from=original /workspace/${module} /verified-prior/${module}`,
      `RUN echo '${files[module].before}  /verified-prior/${module}' | sha256sum -c -`);
  }
  fs.writeFileSync(path.join(out, 'Dockerfile.' + name), [...docker, `COPY ${name}/ /verified-overlay/`,
    'FROM original', 'COPY --from=verify /verified-overlay/ /workspace/', ''].join('\n'));
  const checks = `set -eu
docker build -f Dockerfile.${name} -t ${tag} .
docker inspect ${observed.imageDigest} > original.json
docker inspect ${tag} > candidate.json
docker run --rm --network none -v /workspace:/stage:ro --entrypoint /usr/local/bin/node ${node} /stage/verify.cjs /stage/original.json /stage/candidate.json
cid=$(docker create --entrypoint /unused ${tag})
trap 'docker rm "$cid" >/dev/null' EXIT
mkdir -p assembled-${name}
docker cp "$cid:/workspace/." assembled-${name}/
docker cp "$cid:/layers/google.nodejs.npm/npm_modules/node_modules/." assembled-${name}/node_modules 2>/dev/null || true
docker run --rm --network none -v /workspace:/stage:ro -e FIRESTORE_EMULATOR_HOST=127.0.0.1:1 -e GCLOUD_PROJECT=demo-dutysync-unified-image --entrypoint /usr/local/bin/node ${node} /stage/verify-package.cjs /stage/assembled-${name} ${name}`;
  steps.push({ id: name, name: 'gcr.io/cloud-builders/docker', entrypoint: 'sh', args: ['-c', checks] });
  routes.push({ name, service, revision: observed.revision, imageDigest: observed.imageDigest, stage: service + '-unified-' + id, tag, files });
}
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ routes }, null, 2));
fs.writeFileSync(path.join(out, 'verify.cjs'), `const a=require('node:assert/strict'),fs=require('node:fs');const [before,after]=process.argv.slice(2).map(f=>JSON.parse(fs.readFileSync(f))[0]);for(const field of ['Env','Entrypoint','Cmd','User','WorkingDir','Healthcheck','Labels','ExposedPorts','StopSignal','Volumes','Shell'])a.deepEqual(after.Config[field],before.Config[field],field);a.equal(after.Os,before.Os);a.equal(after.Architecture,before.Architecture);a.deepEqual(after.RootFS.Layers.slice(0,-1),before.RootFS.Layers);`);
fs.writeFileSync(path.join(out, 'verify-package.cjs'), `const a=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');const [root,name]=process.argv.slice(2);const row=require('./manifest.json').routes.find(r=>r.name===name);for(const [file,proof] of Object.entries(row.files)){const full=path.join(root,file);a.equal(crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex'),proof.after);require(full);}a.match(process.version,/^v24\\./);console.log('Verified exact installed modules and production dependencies: '+name);`);
fs.writeFileSync(path.join(out, 'cloudbuild.json'), JSON.stringify({ steps, images: routes.map(row => row.tag),
  serviceAccount: 'projects/staff-request-app/serviceAccounts/440521834388-compute@developer.gserviceaccount.com',
  options: { logging: 'CLOUD_LOGGING_ONLY', diskSizeGb: '60' }, timeout: '3000s' }, null, 2));
console.log(JSON.stringify({ routes: routes.map(row => row.name), gen1Excluded: Object.keys(groups).filter(name => !routes.some(row => row.name === name)) }));
