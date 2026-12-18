'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const load = createRequire(require.resolve('../functions/package.json'));
const { GoogleAuth } = load('google-auth-library');
const [, , input, output, sample] = process.argv;
const project = 'staff-request-app';
const region = 'us-central1';
const functions = 'cloudfunctions.googleapis.com';
const run = 'run.googleapis.com';
const maxArchiveBytes = 40 * 1024 * 1024;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function main() {
  const routes = JSON.parse((await fs.readFile(input, 'utf8')).replace(/^\uFEFF/, ''));
  const selected = sample && sample !== '--unverified' ? routes.filter(route => sample.split(',').includes(route.name)) : routes;
  assert.ok(selected.length && routes.every(route => /^[A-Za-z][A-Za-z0-9_]{1,79}$/.test(route.name)));
  await fs.mkdir(output, { recursive: true });
  const client = await new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] }).getClient();
  const request = (host, resource, data) => client.request({ url: `https://${host}/${resource}`,
    method: data ? 'POST' : 'GET', data, timeout: 30000, retry: true }).then(response => response.data);
  const list = new Map();
  let pageToken;
  do {
    const query = new URLSearchParams({ pageSize: '100', ...(pageToken ? { pageToken } : {}) });
    const page = await request(run, 'v2/projects/' + project + '/locations/' + region + '/services?' + query);
    for (const service of page.services || []) list.set(service.name, service.trafficStatuses || []);
    pageToken = page.nextPageToken;
  } while (pageToken);

  async function collectZip(stream) {
    const bytes = [];
    let size = 0;
    for await (const chunk of stream) {
      size += chunk.length;
      assert.ok(size <= maxArchiveBytes, 'SOURCE_ARCHIVE_LIMIT');
      bytes.push(chunk);
    }
    const zip = Buffer.concat(bytes);
    assert.equal(zip.subarray(0, 2).toString(), 'PK', 'SOURCE_ARCHIVE_FORMAT');
    return zip;
  }

  async function fetchZip(url) {
    const remote = new URL(url);
    assert.ok(remote.protocol === 'https:' && (remote.hostname === 'storage.googleapis.com' ||
      remote.hostname.endsWith('.storage.googleapis.com')), 'SOURCE_DOWNLOAD_HOST_UNVERIFIED');
    const response = await fetch(remote, { signal: AbortSignal.timeout(60000), redirect: 'error' });
    if (!response.ok) throw Error('SOURCE_DOWNLOAD_HTTP_' + response.status);
    return collectZip(response.body);
  }

  async function fetchPinnedStorage(source) {
    assert.ok(['run-sources-staff-request-app-us-central1', 'gcf-v2-sources-440521834388-us-central1'].includes(source?.bucket) &&
      /^services\/[a-z0-9-]+\/[A-Za-z0-9_.-]+\.zip$/.test(source.object) && /^\d+$/.test(source.generation), 'PINNED_SOURCE_LOCATION_UNVERIFIED');
    const response = await client.request({ url: 'https://storage.googleapis.com/download/storage/v1/b/' + source.bucket +
      '/o/' + encodeURIComponent(source.object), params: { alt:'media', generation:source.generation },
    responseType:'stream', retry:false, timeout:30000 });
    return collectZip(response.data);
  }

  async function routeEvidence(route) {
    const environment = route.environment || (route.service ? 'GEN_2' : 'GEN_1');
    const result = { name: route.name, environment, runtime: route.runtime, entryPoint: route.entryPoint };
    try {
      if (sample === '--unverified') {
        const file = await fs.readFile(path.join(output, route.name + '.json'), 'utf8').catch(error => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        });
        const prior = file && JSON.parse(file);
        if (prior?.archiveStatus === 'FUNCTION_MANAGED_ARCHIVE_VERIFIED') return prior;
      }
      const version = environment === 'GEN_1' ? 'v1' : 'v2';
      const resource = `projects/${project}/locations/${region}/functions/${route.name}`;
      const fn = await request(functions, version + '/' + resource);
      result.functionVersion = fn.versionId || fn.serviceConfig?.revision || null;
      result.trigger = fn.eventTrigger ? { eventType:fn.eventTrigger.eventType, trigger:fn.eventTrigger.resource || fn.eventTrigger.trigger || null } : { eventType: 'http_or_managed_scheduler' };
      const source = fn.buildConfig?.sourceProvenance?.resolvedStorageSource || fn.buildConfig?.source?.storageSource;
      result.storageSource = source?.bucket && source.object ? { bucket: source.bucket, object: source.object,
        generation: source.generation || null } : null;
      result.servingRevisions = (list.get(fn.serviceConfig?.service) || []).filter(row => row.percent > 0)
        .map(row => ({ revision: row.revision?.split('/').at(-1) || null, allocation: row.percent }));
      let bytes;
      try {
        const minted = await request(functions, version + '/' + resource + ':generateDownloadUrl',
          version === 'v1' && fn.versionId ? { versionId: fn.versionId } : {});
        bytes = await fetchZip(minted.downloadUrl);
        result.archiveAcquisition = 'deployed_function_download_url';
      } catch (error) {
        if (error.response?.status !== 404) throw error;
        bytes = await fetchPinnedStorage(result.storageSource);
        result.archiveAcquisition = 'exact_storage_generation';
      }
      result.archiveSha256 = hash(bytes);
      const archivePath = path.join(output, result.archiveSha256 + '.zip');
      try { await fs.writeFile(archivePath, bytes, { flag: 'wx' }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      result.archiveStatus = 'FUNCTION_MANAGED_ARCHIVE_VERIFIED';
      result.managedRevisionMatchesTraffic = version === 'v1' ? null : Boolean(result.functionVersion &&
        result.servingRevisions.length === 1 && result.servingRevisions[0].revision === result.functionVersion && result.servingRevisions[0].allocation === 100);
    } catch (error) {
      result.archiveStatus = 'UNVERIFIED';
      result.error = error.response?.status ? 'CLOUD_HTTP_' + error.response.status :
        /^[A-Z0-9_]{2,90}$/.test(error.message || '') ? error.message : 'SOURCE_LOOKUP_UNCONFIRMED';
    }
    await fs.writeFile(path.join(output, route.name + '.json'), JSON.stringify(result, null, 2));
    return result;
  }

  let cursor = 0;
  const results = [];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (;;) {
      const route = selected[cursor++];
      if (!route) break;
      results.push(await routeEvidence(route));
    }
  }));
  results.sort((a, b) => a.name.localeCompare(b.name));
  console.log(JSON.stringify(results, null, 2));
}

main().catch(error => { console.error(error.response?.status ? 'CLOUD_HTTP_' + error.response.status : 'PROVENANCE_COLLECTION_FAILED'); process.exitCode = 1; });
