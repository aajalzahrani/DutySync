'use strict';

const { createHash } = require('node:crypto');
const sha = value => createHash('sha256').update(value).digest('hex');
const WORKBOOK = /\.(?:xlsx|xlsm|xls)$/i;
const unavailable = () => { throw Error('INTAKE_UNAVAILABLE'); };

function createPortalPrincipal({firebaseAuth,resolveUploader,identities}) {
  async function portalPrincipal(token) {
    if (typeof token !== 'string' || !token || token.length > 8192) throw Error('AUTH_REQUIRED');
    const claims = await firebaseAuth.verifyIdToken(token, true);
    const email = String(claims.email || '').trim().toLowerCase();
    if (claims.firebase?.tenant != null || !claims.uid || await identities.get(email) !== claims.uid) {
      throw Error('UPLOADER_NOT_AUTHORIZED');
    }
    const actor = await resolveUploader(claims.uid, email);
    if (actor?.uid !== claims.uid || actor.email !== email || actor.active !== true ||
        (!['owner', 'operation'].includes(actor.role) && !(email === 'mmalgahtani@kfmc.med.sa' && actor.role === 'line_manager'))) throw Error('UPLOADER_NOT_AUTHORIZED');
    return claims.uid;
  }
  return portalPrincipal;
}

function createChannelIntake({ firebaseAuth, resolveUploader, resolveVerifiedSmtpAttachment,
  identities, controls, authorizeAttempt, canonicalValidate, stageCreateOnly, commitReceipt, maxWorkbookBytes }) {
  if (!Number.isSafeInteger(maxWorkbookBytes) || maxWorkbookBytes < 1) unavailable();

  const portalPrincipal=createPortalPrincipal({firebaseAuth,resolveUploader,identities});

  return async function accept(input) {
    const { channel } = input;
    if (!['email', 'web'].includes(channel) || (await controls())[channel] !== true) unavailable();
    let actor, fileName, bytes, receivedAt, replayKey;
    if (channel === 'web') {
      actor = await portalPrincipal(input.token);
      ({ fileName, bytes } = input);
      replayKey = input.requestId;
    } else {
      const proof = await resolveVerifiedSmtpAttachment(input);
      if (proof?.verified !== true || typeof proof.sender !== 'string' ||
          !Number.isSafeInteger(proof.internalDate) || proof.internalDate <= 0 ||
          proof.messageId !== input.messageId || proof.partId !== input.partId) {
        throw Error('SMTP_IDENTITY_UNVERIFIED');
      }
      actor = await identities.get(proof.sender);
      const live = actor ? await resolveUploader(actor, proof.sender) : null;
      if (live?.uid !== actor || !actor || live.active !== true || !['owner', 'operation'].includes(live.role)) {
        throw Error('SMTP_IDENTITY_UNVERIFIED');
      }
      ({ fileName, bytes } = proof);
      receivedAt = proof.internalDate;
      replayKey = sha(JSON.stringify([proof.mailbox, proof.messageId, proof.partId]));
    }
    if (typeof replayKey !== 'string' || !/^[a-zA-Z0-9_-]{16,96}$/.test(replayKey) ||
        typeof fileName !== 'string' || fileName.length > 250 || /[\x00-\x1f/\\]/.test(fileName) ||
        !WORKBOOK.test(fileName)) throw Error('WORKBOOK_INPUT_INVALID');
    if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > maxWorkbookBytes) {
      throw Error('WORKBOOK_SIZE_INVALID');
    }
    if (authorizeAttempt && !await authorizeAttempt(channel, actor)) throw Error('RETRY_LATER');
    const digest = sha(bytes);
    const scope = await canonicalValidate({ fileName, bytes, sha256: digest });
    const globalType = ['staff_data', 'personnel_file'].includes(scope?.type);
    if (!scope?.valid || (globalType ? scope.period !== null || scope.year !== null :
        !['cc', 'gc', 'ambulatory', 'admin'].includes(scope.type) ||
        !Number.isInteger(scope.period) || scope.period < 1 || !Number.isInteger(scope.year))) throw Error('WORKBOOK_INVALID');
    const id = sha(JSON.stringify([channel, actor, replayKey]));
    const blob = await stageCreateOnly({ id, sha256: digest, bytes });
    if (blob?.sha256 !== digest || !blob.generation) throw Error('STAGED_BYTES_UNVERIFIED');
    if ((await controls())[channel] !== true) unavailable();
    if (channel === 'web' && await portalPrincipal(input.token) !== actor) throw Error('UPLOADER_NOT_AUTHORIZED');
    // Persistence owns the atomic replay/receipt decision and server clock.
    // Only a separately verified Drive binding may become an eligible candidate.
    const result = await commitReceipt({
      id, channel, source: 'google_drive', actor, fileName, sha256: digest,
      type: scope.type, period: scope.period, year: scope.year, receivedAt, blob,
      ...(channel === 'email' && input.mailboxMessageId ? {mailboxMessageId:input.mailboxMessageId} : {})
    });
    if (!result || result.sha256 !== digest || result.id !== id) throw Error('INGESTION_RECEIPT_UNVERIFIED');
    return { status: result.status === 'SUPERSEDED' ? 'STALE' : result.status === 'DRIVE_VERIFIED' ? 'DRIVE_VERIFIED' : 'ACCEPTED_PRIVATE', id, type: scope.type, period: scope.period, year: scope.year };
  };
}

module.exports = { createChannelIntake, createPortalPrincipal };






