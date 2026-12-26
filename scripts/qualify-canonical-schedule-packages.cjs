'use strict';

const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const exec = promisify(execFile);
const noNetworkProject = 'demo-dutysync-route-loading';
const emulatorSink = '127.0.0.1:1';
const probe = 'const handler = require(process.argv[1]); if (typeof handler[process.argv[2]] !== "function") process.exit(3);';

async function qualify(root, nodeModules) {
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'CANONICAL-SOURCE-MANIFEST.json'), 'utf8'));
  const paths = Object.entries(manifest.entries).filter(([name]) => name.startsWith('services/'));
  const routes = new Map();
  for (const [name, expected] of paths) {
    assert.match(name, /^services\/[a-zA-Z0-9_]+\/[a-zA-Z0-9_./-]+$/);
    assert.ok(!name.split('/').includes('..'), 'UNTRUSTED_PACKAGE_PATH');
    const contents = await fs.readFile(path.join(root, name));
    assert.equal(createHash('sha256').update(contents).digest('hex'), expected, name);
    const route = name.split('/')[1];
    routes.set(route, (routes.get(route) || 0) + 1);
  }
  const results = [];
  const waiting = [...routes].entries();
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (const [index, [route, files]] of waiting) {
      const entry = path.join(root, 'services', route, 'index.js');
      let status = 'export_loaded', code = null;
      try {
        await exec(process.execPath, ['-e', probe, entry, route], {
          timeout: 12000, maxBuffer: 32768, windowsHide: true,
          env: {
            SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, TEMP: process.env.TEMP,
            NODE_PATH: nodeModules, GCLOUD_PROJECT: noNetworkProject,
            GOOGLE_CLOUD_PROJECT: noNetworkProject,
            FIREBASE_CONFIG: JSON.stringify({ projectId: noNetworkProject, storageBucket: noNetworkProject + '.appspot.com' }),
            FIRESTORE_EMULATOR_HOST: emulatorSink, FIREBASE_AUTH_EMULATOR_HOST: emulatorSink,
            STORAGE_EMULATOR_HOST: 'http://' + emulatorSink,
          },
        });
      } catch (error) {
        status = 'export_unavailable';
        const missingModule = /Cannot find module '([^']+)'/.exec(error.stderr || '')?.[1];
        code = error.code === 3 ? 'EXPORT_NOT_DEFINED' : missingModule ? 'MISSING_MODULE:' + missingModule
          : error.killed ? 'LOAD_TIMEOUT' : String(error.code || 'MODULE_LOAD_ERROR');
      }
      results[index] = { route, files, status, code };
    }
  }));
  return { authenticatedRuntimeQualified: false, productionDeploymentQualified: false,
    archivesMarkedComplete: manifest.sharedOperationsAppliedToAllServingExports === true,
    sourceFilesVerified: paths.length, routes: results };
}

qualify(path.resolve(process.argv[2]), path.resolve(process.argv[3])).then(result => {
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
