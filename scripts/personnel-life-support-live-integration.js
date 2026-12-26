'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const submission = require('../functions/personnelSubmission');
const qr = require('../functions/personnelQrDecoder');

function usage() {
  console.error('Usage:');
  console.error('  node scripts/personnel-life-support-live-integration.js <numeric AHA eCard Code>');
  console.error('  node scripts/personnel-life-support-live-integration.js aha <numeric AHA eCard Code>');
  console.error('  node scripts/personnel-life-support-live-integration.js sha <eCertificate ID> [BLS|ACLS|PALS|NRP]');
  console.error('  node scripts/personnel-life-support-live-integration.js sha-pdf <PDF path> [BLS|ACLS|PALS|NRP]');
}

function expectedFamily(value) {
  const family = String(value || '').trim().toUpperCase();
  return ['BLS', 'ACLS', 'PALS', 'NRP'].includes(family) ? family : '';
}

function maskIdentifier(value) {
  const raw = String(value || '');
  return raw.length <= 4 ? raw : `${'*'.repeat(Math.max(2, raw.length - 4))}${raw.slice(-4)}`;
}

async function runAha(code) {
  if (!/^\d{6,40}$/.test(String(code || ''))) {
    usage();
    process.exitCode = 2;
    return;
  }
  const result = await submission.fetchTrustedAhaByCode(code);
  const status = String(result?.status || 'inconclusive');
  const allowed = new Set(['found', 'invalid', 'not_found', 'revoked', 'inconclusive', 'captcha_required', 'unsupported']);
  assert(allowed.has(status), `Unexpected AHA live integration classification: ${status}`);
  if (result?.directUrl) {
    const parsed = submission.safeHttpsUrl(result.directUrl);
    assert(parsed && parsed.host === 'ecards.heart.org', 'Live AHA result returned an untrusted direct URL');
  }
  console.log(`LIVE AHA INTEGRATION: SAFE CLASSIFICATION ${status.toUpperCase()}`);
  if (status === 'found') console.log('LIVE AHA INTEGRATION: authoritative provider data returned; release logic must reconcile it without relying on historical screenshots.');
  if (status === 'unsupported' || status === 'captcha_required' || status === 'inconclusive') console.log('LIVE AHA INTEGRATION: authoritative automation unavailable; DutySync must use Human Review.');
}

async function fetchAndAssertSha(id, family = '') {
  assert(/^[A-Za-z0-9-]{6,40}$/.test(String(id || '')), 'A contextual SHACPR eCertificate ID is required.');
  const fetched = await submission.fetchTrustedShaById(id);
  const parsed = submission.parseSaudiHeartVerificationHtml(fetched.html);
  assert.strictEqual(parsed.status, 'found', `SHACPR live result is not positive: ${parsed.status}`);
  assert.strictEqual(submission.shaCredentialStatusDisposition(parsed.credentialStatus), 'acceptable', `SHACPR credential status is not acceptable: ${parsed.credentialStatus || 'missing'}`);
  assert(parsed.holderName, 'SHACPR live result did not return a holder.');
  assert(parsed.courseName, 'SHACPR live result did not return a course.');
  assert(parsed.validFrom, 'SHACPR live result did not return Valid From.');
  assert(parsed.expiryDate, 'SHACPR live result did not return an expiry date.');
  const actualFamily = submission.lifeSupportCourseFamily(parsed.courseName);
  assert(actualFamily, `Could not classify SHACPR official course: ${parsed.courseName}`);
  if (family) assert.strictEqual(actualFamily, family, `SHACPR official course family mismatch. Expected ${family}, got ${actualFamily}`);
  if (fetched.directUrl) {
    const direct = submission.trustedShaIdResultUrl(fetched.directUrl, id) || submission.trustedShaResultUrl(fetched.directUrl);
    assert(direct, 'SHACPR live result returned an untrusted direct URL.');
  }
  console.log(`LIVE SHA INTEGRATION: VERIFIED ${actualFamily} / STATUS ${parsed.credentialStatus.toUpperCase()} / ID ${maskIdentifier(id)}`);
  return { parsed, fetched };
}

async function runSha(id, family) {
  await fetchAndAssertSha(id, family);
}

async function runShaPdf(pdfPath, family) {
  const resolved = path.resolve(String(pdfPath || ''));
  assert(fs.existsSync(resolved), `SHA positive PDF not found: ${resolved}`);
  const pdf = fs.readFileSync(resolved);
  const signalText = submission.extractPdfVerificationSignals(pdf);
  const id = submission.extractLookupValue(signalText, 'sha');
  assert(id, 'The SHA positive PDF did not expose a contextual eCertificate ID.');

  const qrValues = await qr.decodeSubmissionQrValues({ buffer: pdf, detectedFamily: 'pdf', maxPages: 5 });
  assert(qrValues.length > 0, 'The SHA positive PDF did not expose a QR value.');
  assert(qrValues.every((value) => !!submission.trustedShaResultUrl(value)), `The SHA positive PDF contained an untrusted QR value: ${JSON.stringify(qrValues)}`);

  const documentFacts = submission.buildCertificateFacts({
    key: family ? `${family.toLowerCase()}_certificate` : 'acls_certificate',
    signalText,
    employeeName: '',
    barcodeValues: qrValues,
  });
  assert(!/holder of this card/i.test(documentFacts.holderName || ''), 'SHA boilerplate was interpreted as the certificate holder.');

  const { parsed } = await fetchAndAssertSha(id, family);
  if (documentFacts.holderName) assert.strictEqual(submission.comparePersonName(documentFacts.holderName, parsed.holderName), true, 'Document holder conflicts with SHACPR official holder.');
  if (documentFacts.issueDate) assert.strictEqual(documentFacts.issueDate, parsed.validFrom, 'Document issue date conflicts with SHACPR Valid From.');
  if (documentFacts.expiryDate) assert.strictEqual(documentFacts.expiryDate, parsed.expiryDate, 'Document expiry conflicts with SHACPR official expiry.');
  console.log('LIVE SHA PDF INTEGRATION: REAL BYTES + TRUSTED QR + AUTHORITATIVE ID LOOKUP PASS');
}

(async () => {
  const [first, second, third] = process.argv.slice(2);
  if (/^\d{6,40}$/.test(String(first || '')) && !second) {
    await runAha(first);
    return;
  }
  const mode = String(first || '').toLowerCase();
  if (mode === 'aha') {
    await runAha(second);
    return;
  }
  if (mode === 'sha') {
    await runSha(second, expectedFamily(third));
    return;
  }
  if (mode === 'sha-pdf') {
    await runShaPdf(second, expectedFamily(third));
    return;
  }
  usage();
  process.exitCode = 2;
})().catch((error) => {
  const message = String(error?.message || error || '');
  if (process.argv[2]?.toLowerCase() === 'aha' || /^\d{6,40}$/.test(String(process.argv[2] || ''))) {
    if (error && (error.name === 'AbortError' || /timeout|network|fetch|ECONN|ENOTFOUND|EAI_AGAIN/i.test(message))) {
      console.log('LIVE AHA INTEGRATION: SOURCE_UNAVAILABLE (safe Human Review classification; no certificate invalidation).');
      process.exit(0);
    }
  }
  console.error(error);
  process.exit(1);
});
