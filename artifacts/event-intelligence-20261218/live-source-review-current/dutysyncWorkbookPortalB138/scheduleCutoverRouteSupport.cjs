'use strict';

const { createHash } = require('node:crypto');
const FIRESTORE_AUTO_ID = /^[a-zA-Z0-9]{20}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function decodeManualUpload(uploader, payload, fileName, base64, rosterTypeHint, HttpsError) {
  const caller = String(uploader?.callerUid || '');
  if (!caller || !(UUID.test(payload.coordinatorUploadId || '') || FIRESTORE_AUTO_ID.test(payload.coordinatorUploadId || ''))) {
    throw new HttpsError('failed-precondition', 'A compatible DutySync upload session is required.');
  }
  const bytes = Buffer.from(base64, 'base64');
  if (!bytes.length || bytes.toString('base64') !== base64) {
    throw new HttpsError('invalid-argument', 'The workbook content could not be decoded.');
  }
  const id = createHash('sha256').update(JSON.stringify([caller, payload.coordinatorUploadId])).digest('hex');
  return {id, bytes, fileName, rosterTypeHint, acceptScheduleIssues:payload.acceptScheduleIssues === true};
}

module.exports = { decodeManualUpload };


