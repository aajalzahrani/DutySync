'use strict';

const fs = require('node:fs');
const path = require('node:path');
const [managedFile, imageDirectory] = process.argv.slice(2);
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const managed = read(managedFile);
const routes = managed.map(row => {
  const statusFile = path.join(imageDirectory, row.name + '.image-source.json');
  if (row.environment === 'GEN_1' && row.archiveStatus === 'FUNCTION_MANAGED_ARCHIVE_VERIFIED' && row.functionVersion) {
    return { ...row, applicationSourceOrigin: 'gen1_versioned_source_download', servingCodeVerified: true };
  }
  const observed = fs.existsSync(statusFile) ? read(statusFile) : null;
  const sameRevision = row.servingRevisions?.some(live => live.revision === observed?.revision && live.allocation === 100);
  if (observed?.status !== 'SERVING_IMAGE_APPLICATION_SOURCE_VERIFIED' || !sameRevision) {
    return { ...row, applicationSourceOrigin: 'managed_archive_unverified_against_serving_code',
      runtimeSourceEvidence: observed || null, servingCodeVerified: false };
  }
  return { ...row, managedArchiveSha256: row.archiveSha256, archiveSha256: observed.archiveSha256,
    applicationSourceOrigin: 'verified_runtime_image_layers', servingCodeVerified: true, runtimeSourceEvidence: observed };
});
console.log(JSON.stringify(routes, null, 2));
