'use strict';

const {parseInstant} = require('./workbookFreshness.cjs');

const SHA256 = /^[a-f0-9]{64}$/;
const MD5 = /^[a-f0-9]{32}$/;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function candidate(scope, source, evidenceKind, revision, freshnessAt, sha256) {
  if (!SHA256.test(sha256 || '') || !revision) throw Error('CONTENT_IDENTITY_UNVERIFIED');
  return {...scope,source,evidenceKind,revision,freshnessAt:parseInstant(freshnessAt).utc,sha256,validation:'unvalidated'};
}

function bindGoogleDriveHead(scope, folderId, before, revision, after) {
  const head = item => JSON.stringify([item.id,item.headRevisionId,item.sha256Checksum,item.md5Checksum,item.size]);
  const belongs = item => item.trashed === false && item.mimeType === XLSX &&
    item.parents?.length === 1 && item.parents[0] === folderId;
  if (!folderId || !belongs(before) || !belongs(after) || before.name !== after.name ||
      head(before) !== head(after) || revision.id !== before.headRevisionId ||
      !MD5.test(before.md5Checksum || '') || before.md5Checksum !== revision.md5Checksum ||
      String(before.size) !== String(revision.size)) {
    throw Error('GOOGLE_HEAD_REVISION_CHANGED');
  }
  return candidate(scope,'google_drive','drive_blob_head_revision',before.id + '/' + revision.id,
    revision.modifiedTime,before.sha256Checksum);
}

// Graph must supply an authorized current version carrying a content tag. The
// digest must be from bytes read under that same tag or a recorded binding from
// an earlier verified read. Item-level eTag and lastModifiedDateTime are ignored.
function bindGraphContentRevision(scope, before, version, after, verifiedContent) {
  if (!before.id || before.id !== after.id || !before.file || !after.file ||
      !before.cTag || before.cTag !== after.cTag || before.name !== after.name ||
      before.currentVersionId !== after.currentVersionId || version.id !== before.currentVersionId ||
      version.size !== before.size || version.size !== after.size ||
      verifiedContent?.itemId !== before.id || verifiedContent?.cTag !== before.cTag ||
      verifiedContent?.versionId !== version.id) {
    throw Error('ONEDRIVE_CONTENT_REVISION_UNVERIFIED');
  }
  return candidate(scope,'onedrive','graph_content_revision',before.id + '/' + version.id + '/' + before.cTag,
    version.lastModifiedDateTime,verifiedContent.sha256);
}

// Call this only for a durably stored receipt created by the authenticated
// server with its commit timestamp after validating the actual uploaded bytes.
function bindManualAcceptance(scope, receipt) {
  if (!receipt?.acceptedAt || receipt.status !== 'accepted' || !receipt.acceptanceId) {
    throw Error('MANUAL_ACCEPTANCE_UNVERIFIED');
  }
  return candidate(scope,'manual_upload','server_manual_acceptance',receipt.acceptanceId,receipt.acceptedAt,receipt.sha256);
}

module.exports={bindGoogleDriveHead,bindGraphContentRevision,bindManualAcceptance};
