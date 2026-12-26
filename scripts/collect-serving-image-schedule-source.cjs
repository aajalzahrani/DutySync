'use strict';

const fs = require('node:fs/promises');
const { createWriteStream, createReadStream } = require('node:fs');
const path = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createRequire } = require('node:module');
const { GoogleAuth } = createRequire(require.resolve('../functions/package.json'))('google-auth-library');
const exec = promisify(execFile);
const [, , input, output] = process.argv;
const sha = buffer => createHash('sha256').update(buffer).digest('hex');
const registry = 'https://us-central1-docker.pkg.dev/v2/';
const content = /^sha256:([a-f0-9]{64})$/;

async function main() {
  const routes = JSON.parse((await fs.readFile(input, 'utf8')).replace(/^\uFEFF/, ''));
  const cache = path.join(output, 'verified-layers');
  const client = await new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] }).getClient();
  await fs.mkdir(cache, { recursive: true });
  const inFlight = new Map();

  async function cacheLayer(repo, layer) {
    const digest = content.exec(layer.digest)?.[1];
    if (!digest || !Number.isSafeInteger(layer.size) || layer.size < 1 || layer.size > 250_000_000) throw Error('LAYER_METADATA_INVALID');
    const file = path.join(cache, digest + '.tar');
    if (!inFlight.has(digest)) inFlight.set(digest, (async () => {
      try {
        const prior = await fs.stat(file);
        if (prior.size === layer.size) {
          const verify = createHash('sha256');
          for await (const chunk of createReadStream(file)) verify.update(chunk);
          if (verify.digest('hex') === digest) return file;
        }
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const result = await client.request({ url: registry + repo + '/blobs/' + layer.digest,
        responseType: 'stream', retry: false, timeout: layer.size >= 8_000_000 ? 480000 : 90000 });
      const hash = createHash('sha256');
      let size = 0;
      const limiter = new Transform({ transform(buffer, _, done) {
        size += buffer.length;
        if (size > layer.size) return done(Error('LAYER_SIZE_CHANGED'));
        hash.update(buffer);
        return done(null, buffer);
      } });
      const temp = file + '.partial';
      await pipeline(result.data, limiter, createWriteStream(temp));
      if (size !== layer.size || hash.digest('hex') !== digest) throw Error('LAYER_DIGEST_CHANGED');
      await fs.rename(temp, file);
      return file;
    })());
    return inFlight.get(digest);
  }

  const results = [];
  let cursor = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (;;) {
      const row = routes[cursor++];
      if (!row) break;
      const evidence = { name: row.name, revision: row.revision, imageDigest: row.imageDigest, allocation: row.allocation };
      try {
        const image = /^us-central1-docker\.pkg\.dev\/(staff-request-app\/[A-Za-z0-9_./-]+)@(sha256:[a-f0-9]{64})$/.exec(row.imageDigest || '');
        if (!image || /\.\./.test(image[1])) throw Error('UNVERIFIED_IMAGE_REFERENCE');
        const [, repo, digest] = image;
        const response = await client.request({ url: registry + repo + '/manifests/' + digest,
          headers: { Accept: 'application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json' },
          responseType: 'arraybuffer', retry: false, timeout: 30000 });
        const bytes = Buffer.from(response.data);
        if ('sha256:' + sha(bytes) !== digest) throw Error('MANIFEST_DIGEST_CHANGED');
        const imageManifest = JSON.parse(bytes);
        if (!imageManifest.layers?.length || imageManifest.layers.length > 32) throw Error('UNSUPPORTED_IMAGE_MANIFEST');
        const layers = [];
        for (const descriptor of imageManifest.layers) layers.push(await cacheLayer(repo, descriptor));
        const candidate = path.join(output, row.name + '-' + digest.slice(-12) + '.zip');
        await exec('python', [path.join(__dirname, 'extract-schedule-image-source.py'), candidate, ...layers], { windowsHide: true, timeout: 90000 });
        const archive = await fs.readFile(candidate);
        evidence.archiveSha256 = sha(archive);
        const permanent = path.join(output, evidence.archiveSha256 + '.zip');
        try { await fs.writeFile(permanent, archive, { flag: 'wx' }); }
        catch (error) { if (error.code !== 'EEXIST') throw error; }
        await fs.unlink(candidate);
        evidence.status = 'SERVING_IMAGE_APPLICATION_SOURCE_VERIFIED';
        evidence.layersVerified = layers.length;
      } catch (error) {
        evidence.status = 'UNVERIFIED';
        evidence.error = error.response?.status ? 'REGISTRY_HTTP_' + error.response.status :
          /^[A-Z_0-9]+$/.test(error.message || '') ? error.message :
            /\b(IMAGE_SOURCE_VIEW_UNAVAILABLE|SOURCE_MEMBER_LIMIT|[A-Za-z]+Error)\b/.exec((error.stderr || '').trim().split('\n').at(-1) || '')?.[1] ||
            (/^[A-Z_0-9]+$/.test(typeof error.code === 'string' ? error.code : '') ? error.code : null) || 'IMAGE_SOURCE_UNAVAILABLE';
        evidence.stage = error.stderr ? 'application_view' : inFlight.size ? 'manifest_or_layer' : 'manifest';
        if (evidence.error === 'IMAGE_SOURCE_UNAVAILABLE') evidence.diagnostic = String(error.message || '')
          .replace(/https?:\/\/\S+/g, '[registry URL]').replace(/[A-Za-z0-9_=-]{40,}/g, '[value]').slice(0, 160);
      }
      await fs.writeFile(path.join(output, row.name + '.image-source.json'), JSON.stringify(evidence, null, 2));
      results.push(evidence);
    }
  }));
  console.log(JSON.stringify(results.sort((a, b) => a.name.localeCompare(b.name)), null, 2));
}

main().catch(error => { console.error(error.response?.status || 'IMAGE_SOURCE_COLLECTION_FAILED'); process.exitCode = 1; });
