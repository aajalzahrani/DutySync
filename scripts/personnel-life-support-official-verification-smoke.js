'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const submission = require('../functions/personnelSubmission');
const intelligence = require('../functions/personnelDocumentIntelligence');
const qr = require('../functions/personnelQrDecoder');

let passed = 0;

function pass(name) {
  passed += 1;
  console.log(`PASS ${String(passed).padStart(2, '0')} ${name}`);
}

function check(name, fn) {
  try {
    fn();
    pass(name);
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    pass(name);
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

function ahaHomeForm() {
  return '<form action="https://ecards.heart.org/student/myecards"><div>Employer Verify AHA eCards</div><textarea name="eCardCode" placeholder="eCard Code"></textarea><button type="submit" name="verify" value="Verify">Verify</button></form>';
}

function shaHomeForm() {
  return '<form action="https://shacpr.org.sa/Certificates/VerifyECertificate"><div>Enter eCertificate ID</div><input name="eCertificateID" placeholder="Enter eCertificate ID"><button type="submit" name="verify" value="Verify">Verify</button></form>';
}

function ahaResolutionArgs(overrides = {}) {
  return {
    key: 'bls_certificate',
    buffer: Buffer.from('%PDF-1.6 deterministic fixture'),
    ocrText: 'American Heart Association BLS Provider Basic Life Support Certificate Holder Name: Test User Issue Date: 29 Jul 2025 Renew By Jul2027 eCard Code 2523901879210',
    barcodeValues: [],
    legacyVerificationUrl: null,
    source: submission.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
    employeeName: 'Test User',
    documentExpiryDate: '2027-07-31',
    detectedFamily: 'pdf',
    previewPages: [],
    maxPages: 1,
    qrDecoder: async () => [],
    ...overrides,
  };
}

function shaResolutionArgs(overrides = {}) {
  return {
    key: 'bls_certificate',
    buffer: Buffer.from('%PDF-1.6 deterministic fixture'),
    ocrText: 'Saudi Heart Association BLS Provider Certificate Holder Name: Test User Issue Date: 19 Apr 2024 Certificate Expiry Date: 19 Apr 2026 eCertificate ID SHA123456',
    barcodeValues: [],
    legacyVerificationUrl: null,
    source: submission.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
    employeeName: 'Test User',
    documentExpiryDate: '2026-04-19',
    detectedFamily: 'pdf',
    previewPages: [],
    maxPages: 1,
    qrDecoder: async () => [],
    ...overrides,
  };
}

function shaResult({ holder = 'Test User', course = 'BLS Provider', start = '19 Apr 2024', expiry = '19 Apr 2026', credentialStatus = 'Active' } = {}) {
  const status = credentialStatus == null ? '' : ` Certificate Status: ${credentialStatus}`;
  return `Certificate Holder Name: ${holder} Course Name: ${course} Certificate Valid From: ${start} Certificate Expiry Date: ${expiry}${status} About Us`;
}

async function withMockFetch(handler, fn) {
  const originalFetch = global.fetch;
  global.fetch = handler;
  try {
    return await fn();
  } finally {
    global.fetch = originalFetch;
  }
}

check('compact month-only Renew By keeps month precision', () => {
  assert.deepStrictEqual(submission.parseDocumentDate('Jul2027'), { date: '2027-07-31', precision: 'month' });
  assert.strictEqual(intelligence.parseDocumentDate('Jul2027'), '2027-07-31');
});

check('spaced month-only Renew By keeps month precision', () => {
  assert.deepStrictEqual(submission.parseDocumentDate('Jul 2027'), { date: '2027-07-31', precision: 'month' });
});

check('AHA contextual eCard extraction preserves 13 digits', () => {
  assert.strictEqual(submission.extractLookupValue('eCard Code 2523901879210', 'aha'), '2523901879210');
});

check('AHA extraction ignores arbitrary numeric substrings', () => {
  assert.strictEqual(submission.extractLookupValue('Instructor ID 05101856667 Training Center ID ZZ20809', 'aha'), '');
});

check('printed eCard Code and QR card UID remain separate', () => {
  const url = 'https://ecards.heart.org/student/myecards/openecard?eCardGuid=75D27115-430B-8EB3-4A6D-25C996D48D73';
  assert.strictEqual(submission.extractAhaCodeFromTrustedUrl(url), '');
  assert.strictEqual(submission.extractAhaQrCardUid(url), '75D27115-430B-8EB3-4A6D-25C996D48D73');
});

check('same-type printed and QR identifiers expose contradiction', () => {
  const candidate = submission.buildVerificationCandidate({
    key: 'bls_certificate',
    signalText: 'American Heart Association BLS Provider eCard Code 2523901879210',
    legacyVerificationUrl: null,
    source: submission.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
    barcodeValues: ['https://ecards.heart.org/international?ecardcode=9999999999999'],
  });
  assert.strictEqual(candidate.printedLookupValue, '2523901879210');
  assert.strictEqual(candidate.qrLookupValue, '9999999999999');
  assert.strictEqual(candidate.identifierConflict, true);
});

check('AHA Unicode homograph QR is rejected and IDNA host retained internally', () => {
  const raw = 'https://ecards.hearł.org/student/eCards?cid=75D27115-430B-8EB3-4A6D-25C996D48D73';
  assert.strictEqual(submission.trustedAhaBarcodeUrl(raw), null);
  const facts = submission.buildCertificateFacts({ key: 'bls_certificate', signalText: 'American Heart Association BLS Provider', employeeName: '', barcodeValues: [raw] });
  assert.strictEqual(facts.securityEvidence.suspiciousLink, true);
  assert.deepStrictEqual(facts.securityEvidence.suspiciousHosts, ['ecards.xn--hear-31a.org']);
});

check('AHA allowlist rejects URL credentials', () => {
  assert.strictEqual(submission.trustedAhaBarcodeUrl('https://user:pass@ecards.heart.org/international'), null);
});

check('AHA allowlist rejects non-standard port', () => {
  assert.strictEqual(submission.trustedAhaBarcodeUrl('https://ecards.heart.org:444/international'), null);
});

check('AHA allowlist rejects suffix attack and unexpected path', () => {
  assert.strictEqual(submission.trustedAhaBarcodeUrl('https://ecards.heart.org.attacker.example/international'), null);
  assert.strictEqual(submission.trustedAhaBarcodeUrl('https://ecards.heart.org/redirect'), null);
});

check('AHA employer action allowlist is exact', () => {
  assert(submission.trustedAhaEmployerActionUrl('https://ecards.heart.org/student/myecards'));
  assert.strictEqual(submission.trustedAhaEmployerActionUrl('https://ecards.heart.org/attacker'), null);
});

check('SHACPR result, form, and eCertificate-ID allowlists are exact', () => {
  assert(submission.trustedShaResultUrl('https://shacpr.org.sa/Certificates/VerifyCertificate?param=abc'));
  assert.strictEqual(submission.trustedShaResultUrl('https://evil.shacpr.org.sa/Certificates/VerifyCertificate?param=abc'), null);
  assert(submission.trustedShaFormAction('https://shacpr.org.sa/Certificates/VerifyECertificate'));
  assert.strictEqual(submission.trustedShaFormAction('https://shacpr.org.sa/home/Index'), null);
  assert(submission.trustedShaIdResultUrl('https://shacpr.org.sa/Certificates/VerifyECertificate/SHA123456', 'SHA123456'));
  assert.strictEqual(submission.trustedShaIdResultUrl('http://shacpr.org.sa/Certificates/VerifyECertificate/SHA123456', 'SHA123456'), null);
  assert.strictEqual(submission.trustedShaIdResultUrl('https://user:pass@shacpr.org.sa/Certificates/VerifyECertificate/SHA123456', 'SHA123456'), null);
  assert.strictEqual(submission.trustedShaIdResultUrl('https://shacpr.org.sa:444/Certificates/VerifyECertificate/SHA123456', 'SHA123456'), null);
  assert.strictEqual(submission.trustedShaIdResultUrl('https://shacpr.org.sa.attacker.example/Certificates/VerifyECertificate/SHA123456', 'SHA123456'), null);
  assert.strictEqual(submission.trustedShaIdResultUrl('https://shacpr.org.sa/Certificates/VerifyECertificate/SHA123456/extra', 'SHA123456'), null);
  assert.strictEqual(submission.trustedShaIdResultUrl('https://shacpr.org.sa/Certificates/VerifyECertificate/SHA123456?next=https://evil.example', 'SHA123456'), null);
  assert.strictEqual(submission.trustedShaIdResultUrl('https://shacpr.org.sa/Certificates/VerifyECertificate/OTHER999', 'SHA123456'), null);
});

check('printed official URL alone never becomes QR trust', () => {
  const facts = submission.buildCertificateFacts({
    key: 'bls_certificate',
    signalText: 'American Heart Association BLS Provider eCard Code 2523901879210 https://ecards.heart.org/international',
    employeeName: 'Test User',
    barcodeValues: [],
  });
  assert.strictEqual(facts.barcodeDetected, false);
  assert.strictEqual(facts.barcodeTrusted, null);
  assert.strictEqual(facts.securityEvidence.qrPresent, false);
});

check('BLS Provider classifies as BLS independently of ACLS requirement', () => {
  const facts = submission.buildCertificateFacts({ key: 'acls_certificate', signalText: 'American Heart Association BLS Provider Basic Life Support', employeeName: '', barcodeValues: [] });
  assert.strictEqual(facts.courseName, 'BLS Provider');
  assert.strictEqual(facts.courseMatched, false);
});


check('Life Support course classifier ignores bare binary-like acronym noise', () => {
  const facts = submission.buildCertificateFacts({
    key: 'acls_certificate',
    signalText: 'Saudi Heart Association ACLS Provider Course Test User Registration ID: 123456 Issued: Apr 14 2026 Expired: Apr 14 2028 eCertificateID: SHA123456 random $BLS a F b binary text',
    employeeName: 'Test User',
    barcodeValues: [],
  });
  assert.strictEqual(facts.courseName, 'ACLS Provider');
  assert.strictEqual(facts.courseMatched, true);
  assert.strictEqual(facts.issueDate, '2026-04-14');
  assert.strictEqual(facts.expiryDate, '2028-04-14');
});

check('SHA holder extraction rejects certificate boilerplate and prefers Registration ID context', () => {
  const text = 'This certifies that the holder of this card has successfully completed the course. TEST USER Registration ID: 123456 Issued: Apr 14 2026';
  const submissionFacts = submission.buildCertificateFacts({ key: 'acls_certificate', signalText: text, employeeName: '', barcodeValues: [] });
  assert.strictEqual(submissionFacts.holderName, 'TEST USER');
  const intelligenceFacts = intelligence.buildDocumentFacts({
    text,
    requirement: { key: 'acls_certificate', displayName: 'ACLS Certificate', expiryRequired: true },
    catalog: [{ key: 'acls_certificate', displayName: 'ACLS Certificate' }],
    expectedEmployee: { employeeId: '', employeeName: '' },
  });
  assert.strictEqual(intelligenceFacts.holderName, 'TEST USER');
});

check('boilerplate holder phrase alone is never treated as a person', () => {
  const text = 'This certifies that the holder of this card has successfully completed ACLS Provider Course';
  const facts = intelligence.buildDocumentFacts({
    text,
    requirement: { key: 'acls_certificate', displayName: 'ACLS Certificate', expiryRequired: true },
    catalog: [{ key: 'acls_certificate', displayName: 'ACLS Certificate' }],
    expectedEmployee: { employeeId: '', employeeName: '' },
  });
  assert.strictEqual(facts.holderName, '');
});

check('official auto approval has explicit duplicate and SHA status gates', () => {
  const verification = {
    provider: 'sha',
    status: 'officially_verified',
    officialCredentialStatusAcceptable: true,
    officialEvidence: { attempted: true, status: 'found' },
    nameMatched: true,
    courseMatched: true,
    expiryDate: '2028-04-14',
    securityEvidence: { suspiciousLink: false },
    identifierConflict: false,
    documentEvidenceConflict: false,
  };
  assert.strictEqual(submission.officialAutoApprovalEligibleForSubmission({ key: 'acls_certificate', verification, duplicate: false }), true);
  assert.strictEqual(submission.officialAutoApprovalEligibleForSubmission({ key: 'acls_certificate', verification, duplicate: true }), false);
  assert.strictEqual(submission.officialAutoApprovalEligibleForSubmission({ key: 'acls_certificate', verification: { ...verification, officialCredentialStatusAcceptable: false }, duplicate: false }), false);
  assert.strictEqual(submission.officialAutoApprovalEligibleForSubmission({ key: 'acls_certificate', verification: { ...verification, documentEvidenceConflict: true }, duplicate: false }), false);
  assert.strictEqual(submission.officialAutoApprovalEligibleForSubmission({ key: 'acls_certificate', verification: { ...verification, officialEvidence: { attempted: false, status: 'found' } }, duplicate: false }), false);
  assert.strictEqual(submission.officialAutoApprovalEligibleForSubmission({ key: 'acls_certificate', verification: { ...verification, officialEvidence: { attempted: true, status: 'not_performed' } }, duplicate: false }), false);
});

check('Life Support document intelligence cannot bypass authoritative verification', () => {
  assert.strictEqual(submission.internalAutoApprovalEligibleForSubmission({ key: 'acls_certificate', analysis: { internalAutoApprovalEligible: true }, duplicate: false }), false);
  assert.strictEqual(submission.internalAutoApprovalEligibleForSubmission({ key: 'fire_response_certificate', analysis: { internalAutoApprovalEligible: true }, duplicate: false }), true);
  assert.strictEqual(submission.internalAutoApprovalEligibleForSubmission({ key: 'fire_response_certificate', analysis: { internalAutoApprovalEligible: true }, duplicate: true }), false);
});

check('AHA parser returns active holder/course/month expiry', () => {
  const html = '<table><tr><td>2523901879210</td><td>Test User</td><td>BLS Provider</td><td>Active</td><td>Jul 2027</td></tr></table>';
  const parsed = submission.parseAhaEmployerVerificationHtml(html, '2523901879210');
  assert.deepStrictEqual({ status: parsed.status, course: parsed.courseName, expiry: parsed.expiryDate, precision: parsed.expiryPrecision }, { status: 'found', course: 'BLS Provider', expiry: '2027-07-31', precision: 'month' });
});

check('AHA parser distinguishes invalid, not found, revoked, and challenge', () => {
  assert.strictEqual(submission.parseAhaEmployerVerificationHtml('<tr><td>2523901879210</td><td>Invalid</td></tr>', '2523901879210').status, 'invalid');
  assert.strictEqual(submission.parseAhaEmployerVerificationHtml('<p>No matching eCards were found.</p>', '2523901879210').status, 'not_found');
  assert.strictEqual(submission.parseAhaEmployerVerificationHtml('<tr><td>2523901879210</td><td>Revoked</td></tr>', '2523901879210').status, 'revoked');
  assert.strictEqual(submission.parseAhaEmployerVerificationHtml('<div>Verify you are human with reCAPTCHA</div>', '2523901879210').status, 'captcha_required');
});

check('SHACPR parser preserves authoritative credential status', () => {
  const parsed = submission.parseSaudiHeartVerificationHtml(shaResult());
  assert.strictEqual(parsed.status, 'found');
  assert.strictEqual(parsed.credentialStatus, 'Active');
  assert.strictEqual(parsed.holderName, 'Test User');
  assert.strictEqual(parsed.courseName, 'BLS Provider');
  assert.strictEqual(parsed.validFrom, '2024-04-19');
  assert.strictEqual(parsed.expiryDate, '2026-04-19');
});

check('SHACPR parser distinguishes invalid, not found, revoked, and challenge', () => {
  assert.strictEqual(submission.parseSaudiHeartVerificationHtml('Invalid eCertificate ID').status, 'invalid');
  assert.strictEqual(submission.parseSaudiHeartVerificationHtml('Certificate not found').status, 'not_found');
  assert.strictEqual(submission.parseSaudiHeartVerificationHtml(shaResult({ credentialStatus: 'Revoked' })).status, 'revoked');
  assert.strictEqual(submission.parseSaudiHeartVerificationHtml('Verify you are human with CAPTCHA').status, 'captcha_required');
});

check('SHACPR credential status policy is explicit and fail-closed', () => {
  assert.strictEqual(submission.shaCredentialStatusDisposition('Active'), 'acceptable');
  assert.strictEqual(submission.shaCredentialStatusDisposition('Valid'), 'review');
  assert.strictEqual(submission.shaCredentialStatusDisposition('Revoked'), 'revoked');
  assert.strictEqual(submission.shaCredentialStatusDisposition('Suspended'), 'review');
  assert.strictEqual(submission.shaCredentialStatusDisposition(''), 'missing');
});

check('SHACPR date parser rejects impossible calendar dates', () => {
  assert.strictEqual(submission.parseShaDate('31-Feb-2026'), '');
});

check('AAP NRP routes to provider-specific human review', () => {
  const candidate = submission.buildVerificationCandidate({ key: 'nrp_certificate', signalText: 'American Academy of Pediatrics Neonatal Resuscitation Program NRP eCard', legacyVerificationUrl: null, source: submission.DEFAULT_VERIFICATION_SOURCES.nrp_certificate, barcodeValues: [] });
  assert.strictEqual(candidate.provider, 'aap_nrp');
  assert.strictEqual(candidate.status, 'official_unsupported');
});

check('SHA NRP routes to SHACPR', () => {
  const candidate = submission.buildVerificationCandidate({ key: 'nrp_certificate', signalText: 'Saudi Heart Association SHA NRP Provider eCertificate ID ABC123456', legacyVerificationUrl: null, source: submission.DEFAULT_VERIFICATION_SOURCES.nrp_certificate, barcodeValues: [] });
  assert.strictEqual(candidate.provider, 'sha');
});

check('unknown NRP provider never routes to generic AHA', () => {
  const candidate = submission.buildVerificationCandidate({ key: 'nrp_certificate', signalText: 'NRP Provider credential', legacyVerificationUrl: null, source: submission.DEFAULT_VERIFICATION_SOURCES.nrp_certificate, barcodeValues: [] });
  assert.strictEqual(candidate.provider, 'heart_unknown');
});

check('SHACPR current and legacy cutoff routes are explicit', () => {
  const legacy = submission.buildVerificationCandidate({ key: 'bls_certificate', signalText: 'Saudi Heart Association BLS Issue Date 17 Apr 2024 eCertificate ID ABC123456', legacyVerificationUrl: null, source: submission.DEFAULT_VERIFICATION_SOURCES.bls_certificate, barcodeValues: [] });
  const current = submission.buildVerificationCandidate({ key: 'bls_certificate', signalText: 'Saudi Heart Association BLS Issue Date 18 Apr 2024 eCertificate ID ABC123456', legacyVerificationUrl: null, source: submission.DEFAULT_VERIFICATION_SOURCES.bls_certificate, barcodeValues: [] });
  assert.strictEqual(legacy.legacy, true);
  assert.strictEqual(legacy.status, 'official_unsupported');
  assert.strictEqual(current.legacy, false);
  assert.strictEqual(current.status, 'auto_pending');
});

check('Arabic identity comparison remains supported', () => {
  assert.strictEqual(submission.comparePersonName('يزيد منصور العتيبي', 'يزيد   منصور العتيبي'), true);
});

check('document intelligence preserves month expiry without generic plus-one-year', () => {
  const catalog = [{ key: 'bls_certificate', displayName: 'BLS Certificate' }, { key: 'acls_certificate', displayName: 'ACLS Certificate' }];
  const facts = intelligence.buildDocumentFacts({
    text: 'American Heart Association BLS Provider Basic Life Support Issue Date 29 Jul 2025 Renew By Jul2027 Training Center ID ZZ20809',
    requirement: { key: 'bls_certificate', displayName: 'BLS Certificate', expiryRequired: true },
    catalog,
    expectedEmployee: { employeeId: '', employeeName: '' },
  });
  assert.strictEqual(facts.expiryDate, '2027-07-31');
  assert.strictEqual(facts.expiryPrecision, 'month');
  assert.strictEqual(facts.expirySource, 'printed');
});

check('Training Center ID text conflict never becomes issuer', () => {
  const facts = intelligence.buildDocumentFacts({
    text: 'American Heart Association BLS Provider Basic Life Support Training Center ID 77)0809 Renew By Jul2027',
    requirement: { key: 'bls_certificate', displayName: 'BLS Certificate', expiryRequired: true },
    catalog: [{ key: 'bls_certificate', displayName: 'BLS Certificate' }],
    expectedEmployee: { employeeId: '', employeeName: '' },
  });
  assert(/american heart association/i.test(facts.issuer));
  assert(!/77\)0809/.test(facts.issuer));
});

check('safe presentation DTO strips raw forensic evidence', () => {
  const dto = submission.publicVerification({
    provider: 'aha', providerName: 'American Heart Association', status: 'official_invalid', errorCode: 'raw_internal',
    securityEvidence: { qrPresent: true, qrHostTrusted: false, suspiciousLink: true, suspiciousHosts: ['ecards.xn--hear-31a.org'], qrPayloads: ['secret'] },
    officialEvidence: { status: 'invalid', rawResponse: '<html>secret</html>' },
  });
  assert.strictEqual(dto.securityState, 'suspicious');
  assert.strictEqual(dto.officialStatus, 'invalid');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(dto, 'errorCode'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(dto, 'securityEvidence'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(dto, 'officialEvidence'), false);
});

check('definitive failures reject and technical failures review', () => {
  for (const status of ['official_invalid', 'official_not_found', 'official_revoked', 'official_identity_mismatch', 'official_credential_mismatch', 'official_date_conflict']) assert.strictEqual(submission.officialVerificationDisposition(status), 'reject');
  for (const status of ['source_unavailable', 'official_timeout', 'official_rate_limited', 'official_captcha_required', 'official_inconclusive', 'official_unsupported', 'suspicious_verification_link']) assert.strictEqual(submission.officialVerificationDisposition(status), 'review');
});

(async () => {
  await checkAsync('AHA authoritative valid result becomes officially verified', async () => {
    await withMockFetch(async (_url, options = {}) => new Response(String(options.method || 'GET').toUpperCase() === 'GET' ? ahaHomeForm() : '<table><tr><td>2523901879210</td><td>Test User</td><td>BLS Provider</td><td>Active</td><td>Jul 2027</td></tr></table>', { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(ahaResolutionArgs());
      assert.strictEqual(result.status, 'officially_verified');
      assert.strictEqual(result.officialEvidence.status, 'found');
    });
  });

  for (const [name, row, expected] of [
    ['invalid', '<tr><td>2523901879210</td><td>Invalid</td></tr>', 'official_invalid'],
    ['not found', '<p>No matching eCards were found.</p>', 'official_not_found'],
    ['revoked', '<tr><td>2523901879210</td><td>Revoked</td></tr>', 'official_revoked'],
  ]) {
    await checkAsync(`AHA authoritative ${name} remains definitive`, async () => {
      await withMockFetch(async (_url, options = {}) => new Response(String(options.method || 'GET').toUpperCase() === 'GET' ? ahaHomeForm() : row, { status: 200 }), async () => {
        const result = await submission.resolveSubmissionVerification(ahaResolutionArgs());
        assert.strictEqual(result.status, expected);
        assert.strictEqual(submission.officialVerificationDisposition(result.status), 'reject');
      });
    });
  }

  await checkAsync('AHA holder mismatch is a hard rejection', async () => {
    await withMockFetch(async (_url, options = {}) => new Response(String(options.method || 'GET').toUpperCase() === 'GET' ? ahaHomeForm() : '<tr><td>2523901879210</td><td>Another Person</td><td>BLS Provider</td><td>Active</td><td>Jul 2027</td></tr>', { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(ahaResolutionArgs());
      assert.strictEqual(result.status, 'official_identity_mismatch');
    });
  });

  await checkAsync('AHA credential mismatch is a hard rejection', async () => {
    await withMockFetch(async (_url, options = {}) => new Response(String(options.method || 'GET').toUpperCase() === 'GET' ? ahaHomeForm() : '<tr><td>2523901879210</td><td>Test User</td><td>ACLS Provider</td><td>Active</td><td>Jul 2027</td></tr>', { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(ahaResolutionArgs());
      assert.strictEqual(result.status, 'official_credential_mismatch');
    });
  });

  await checkAsync('AHA day-vs-month expiry in the same month is consistent', async () => {
    await withMockFetch(async (_url, options = {}) => new Response(String(options.method || 'GET').toUpperCase() === 'GET' ? ahaHomeForm() : '<tr><td>2523901879210</td><td>Test User</td><td>BLS Provider</td><td>Active</td><td>15 Jul 2027</td></tr>', { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(ahaResolutionArgs());
      assert.strictEqual(result.status, 'officially_verified');
      assert.strictEqual(result.expiryMatched, true);
    });
  });

  await checkAsync('AHA expiry month conflict is a hard rejection', async () => {
    await withMockFetch(async (_url, options = {}) => new Response(String(options.method || 'GET').toUpperCase() === 'GET' ? ahaHomeForm() : '<tr><td>2523901879210</td><td>Test User</td><td>BLS Provider</td><td>Active</td><td>Aug 2027</td></tr>', { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(ahaResolutionArgs());
      assert.strictEqual(result.status, 'official_date_conflict');
    });
  });

  await checkAsync('AHA CAPTCHA becomes bounded human review', async () => {
    await withMockFetch(async () => new Response('<div>Verify you are human with reCAPTCHA</div>', { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(ahaResolutionArgs());
      assert.strictEqual(result.status, 'official_captcha_required');
    });
  });

  await checkAsync('AHA rate limiting remains technical review', async () => {
    await withMockFetch(async () => new Response('Too many requests', { status: 429 }), async () => {
      const result = await submission.resolveSubmissionVerification(ahaResolutionArgs());
      assert.strictEqual(result.status, 'official_rate_limited');
      assert.strictEqual(result.officialEvidence.status, 'rate_limited');
    });
  });

  await checkAsync('AHA timeout remains technical review', async () => {
    await withMockFetch(async () => { const error = new Error('timeout'); error.name = 'AbortError'; throw error; }, async () => {
      const result = await submission.resolveSubmissionVerification(ahaResolutionArgs());
      assert.strictEqual(result.status, 'official_timeout');
      assert.strictEqual(result.officialEvidence.status, 'timeout');
    });
  });

  await checkAsync('suspicious homograph QR is recorded but never requested', async () => {
    const urls = [];
    await withMockFetch(async (url, options = {}) => {
      urls.push(String(url));
      return new Response(String(options.method || 'GET').toUpperCase() === 'GET' ? ahaHomeForm() : '<tr><td>2523901879210</td><td>Invalid</td></tr>', { status: 200 });
    }, async () => {
      const result = await submission.resolveSubmissionVerification(ahaResolutionArgs({ qrDecoder: async () => ['https://ecards.hearł.org/student/eCards?cid=75D27115-430B-8EB3-4A6D-25C996D48D73'] }));
      assert.strictEqual(result.status, 'official_invalid');
      assert.strictEqual(result.securityEvidence.suspiciousLink, true);
      assert(urls.length >= 2);
      assert(urls.every((value) => new URL(value).hostname === 'ecards.heart.org'));
    });
  });

  await checkAsync('trusted QR card UID is not compared as an eCard Code', async () => {
    const direct = 'https://ecards.heart.org/student/myecards/openecard?eCardGuid=75D27115-430B-8EB3-4A6D-25C996D48D73';
    await withMockFetch(async (url) => {
      assert.strictEqual(new URL(String(url)).hostname, 'ecards.heart.org');
      return new Response('Certificate Holder Name: Test User Course Name: BLS Provider Renew By: Jul 2027 eCard Code: 2523901879210', { status: 200, headers: { 'content-type': 'text/html' } });
    }, async () => {
      const result = await submission.resolveSubmissionVerification(ahaResolutionArgs({ qrDecoder: async () => [direct] }));
      assert.strictEqual(result.identifierConflict, false);
      assert.strictEqual(result.documentEvidence.qrCardUid, '75D27115-430B-8EB3-4A6D-25C996D48D73');
      assert.strictEqual(result.documentEvidence.printedIdentifier, '2523901879210');
      assert.strictEqual(result.status, 'officially_verified');
    });
  });

  await checkAsync('same-type QR vs printed identifier conflict cannot auto-approve', async () => {
    await withMockFetch(async (_url, options = {}) => new Response(String(options.method || 'GET').toUpperCase() === 'GET' ? ahaHomeForm() : '<tr><td>2523901879210</td><td>Test User</td><td>BLS Provider</td><td>Active</td><td>Jul 2027</td></tr>', { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(ahaResolutionArgs({ qrDecoder: async () => ['https://ecards.heart.org/international?ecardcode=9999999999999'] }));
      assert.strictEqual(result.identifierConflict, true);
      assert.strictEqual(result.status, 'official_inconclusive');
    });
  });

  await checkAsync('AHA malicious redirect is rejected before follow-up request', async () => {
    let calls = 0;
    await withMockFetch(async () => { calls += 1; return new Response('', { status: 302, headers: { location: 'https://attacker.example/card' } }); }, async () => {
      await assert.rejects(() => submission.fetchTrustedAhaOfficialCard('https://ecards.heart.org/student/myecards/openecard?eCardGuid=75D27115-430B-8EB3-4A6D-25C996D48D73'), /aha_redirect_untrusted/);
      assert.strictEqual(calls, 1);
    });
  });

  for (const [name, body, expected] of [
    ['valid', shaResult(), 'officially_verified'],
    ['invalid', 'Invalid eCertificate ID', 'official_invalid'],
    ['not found', 'Certificate not found', 'official_not_found'],
    ['revoked', shaResult({ credentialStatus: 'Revoked' }), 'official_revoked'],
    ['challenge', 'Verify you are human with CAPTCHA', 'official_captcha_required'],
  ]) {
    await checkAsync(`SHACPR ${name} response has explicit semantics`, async () => {
      await withMockFetch(async () => new Response(body, { status: 200 }), async () => {
        const result = await submission.resolveSubmissionVerification(shaResolutionArgs());
        assert.strictEqual(result.status, expected);
      });
    });
  }

  await checkAsync('SHACPR eCertificate ID route is preferred over trusted QR when both exist', async () => {
    const calls = [];
    await withMockFetch(async (url) => {
      calls.push(String(url));
      return new Response(shaResult(), { status: 200 });
    }, async () => {
      const result = await submission.resolveSubmissionVerification(shaResolutionArgs({
        barcodeValues: ['https://shacpr.org.sa/Certificates/VerifyCertificate?param=abc123'],
      }));
      assert.strictEqual(result.status, 'officially_verified');
      assert.strictEqual(result.officialEvidence.credentialStatus, 'Active');
      assert(calls.length >= 1);
      assert.strictEqual(new URL(calls[0]).pathname, '/Certificates/VerifyECertificate/SHA123456');
      assert(calls.every((value) => !new URL(value).pathname.includes('/VerifyCertificate')));
    });
  });

  await checkAsync('SHACPR missing credential status cannot produce clean verification', async () => {
    await withMockFetch(async () => new Response(shaResult({ credentialStatus: null }), { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(shaResolutionArgs());
      assert.strictEqual(result.status, 'official_inconclusive');
      assert.strictEqual(result.officialCredentialStatusAcceptable, false);
    });
  });

  await checkAsync('SHACPR unknown credential status remains Human Review', async () => {
    await withMockFetch(async () => new Response(shaResult({ credentialStatus: 'Suspended' }), { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(shaResolutionArgs());
      assert.strictEqual(result.status, 'official_inconclusive');
    });
  });

  await checkAsync('SHACPR holder mismatch is a hard rejection', async () => {
    await withMockFetch(async () => new Response(shaResult({ holder: 'Another Person' }), { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(shaResolutionArgs());
      assert.strictEqual(result.status, 'official_identity_mismatch');
    });
  });

  await checkAsync('SHACPR credential mismatch is a hard rejection', async () => {
    await withMockFetch(async () => new Response(shaResult({ course: 'ACLS Provider' }), { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(shaResolutionArgs());
      assert.strictEqual(result.status, 'official_credential_mismatch');
    });
  });

  await checkAsync('SHACPR document holder contradiction blocks official verification', async () => {
    await withMockFetch(async () => new Response(shaResult({ holder: 'Test User' }), { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(shaResolutionArgs({
        ocrText: 'Saudi Heart Association BLS Provider Certificate Holder Name: Different Person Issue Date: 19 Apr 2024 Certificate Expiry Date: 19 Apr 2026 eCertificate ID SHA123456',
      }));
      assert.strictEqual(result.documentHolderMatched, false);
      assert.strictEqual(result.status, 'official_identity_mismatch');
    });
  });

  await checkAsync('SHACPR document course contradiction blocks official verification', async () => {
    await withMockFetch(async () => new Response(shaResult({ course: 'BLS Provider' }), { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(shaResolutionArgs({
        ocrText: 'Saudi Heart Association ACLS Provider Certificate Holder Name: Test User Issue Date: 19 Apr 2024 Certificate Expiry Date: 19 Apr 2026 eCertificate ID SHA123456',
      }));
      assert.strictEqual(result.courseMatched, true);
      assert.strictEqual(result.documentCredentialMatched, false);
      assert.strictEqual(result.status, 'official_credential_mismatch');
    });
  });

  await checkAsync('SHACPR document issue date conflict is a hard date conflict', async () => {
    await withMockFetch(async () => new Response(shaResult({ start: '19 Apr 2024' }), { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(shaResolutionArgs({
        ocrText: 'Saudi Heart Association BLS Provider Certificate Holder Name: Test User Issue Date: 20 Apr 2024 Certificate Expiry Date: 19 Apr 2026 eCertificate ID SHA123456',
      }));
      assert.strictEqual(result.documentIssueDateMatched, false);
      assert.strictEqual(result.status, 'official_date_conflict');
    });
  });

  await checkAsync('SHACPR missing document holder does not create a fake mismatch', async () => {
    await withMockFetch(async () => new Response(shaResult({ holder: 'Test User' }), { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(shaResolutionArgs({
        ocrText: 'Saudi Heart Association BLS Provider Issue Date: 19 Apr 2024 Certificate Expiry Date: 19 Apr 2026 eCertificate ID SHA123456',
      }));
      assert.strictEqual(result.documentHolderMatched, null);
      assert.strictEqual(result.nameMatched, true);
      assert.strictEqual(result.status, 'officially_verified');
    });
  });


  await checkAsync('SHACPR unavailability remains technical review', async () => {
    await withMockFetch(async () => { throw new Error('network unavailable'); }, async () => {
      const result = await submission.resolveSubmissionVerification(shaResolutionArgs());
      assert.strictEqual(result.status, 'source_unavailable');
    });
  });

  await checkAsync('SHACPR eCertificate ID malicious redirect is rejected before follow-up request', async () => {
    let calls = 0;
    await withMockFetch(async () => { calls += 1; return new Response('', { status: 302, headers: { location: 'https://attacker.example/result' } }); }, async () => {
      await assert.rejects(() => submission.fetchTrustedShaIdResult('SHA123456'), /sha_id_redirect_untrusted/);
      assert.strictEqual(calls, 1);
    });
  });

  await checkAsync('SHACPR malicious redirect is rejected before follow-up request', async () => {
    let calls = 0;
    await withMockFetch(async () => { calls += 1; return new Response('', { status: 302, headers: { location: 'https://attacker.example/result' } }); }, async () => {
      await assert.rejects(() => submission.fetchTrustedShaHtml('https://shacpr.org.sa/Certificates/VerifyCertificate?param=abc'), /sha_redirect_untrusted/);
      assert.strictEqual(calls, 1);
    });
  });

  await checkAsync('unreadable QR does not manufacture trust', async () => {
    await withMockFetch(async (_url, options = {}) => new Response(String(options.method || 'GET').toUpperCase() === 'GET' ? ahaHomeForm() : '<tr><td>2523901879210</td><td>Invalid</td></tr>', { status: 200 }), async () => {
      const result = await submission.resolveSubmissionVerification(ahaResolutionArgs({ qrDecoder: async () => { throw new Error('qr_unreadable'); } }));
      assert.strictEqual(result.securityEvidence.qrPresent, false);
      assert.strictEqual(result.securityEvidence.qrDecodeError, 'qr_unreadable');
    });
  });

  await checkAsync('QR worker crash is contained outside the API process', async () => {
    await assert.rejects(
      () => qr.decodeQrValuesFromImages([{ buffer: Buffer.from('not-an-image') }], { workerPath: process.execPath, timeoutMs: 5000 }),
      (error) => ['qr_decoder_crashed', 'qr_decoder_output_invalid'].includes(String(error?.code || '')),
    );
  });

  const positiveShaFixture = process.env.DUTYSYNC_SHA_POSITIVE_FIXTURE;
  if (positiveShaFixture) {
    await checkAsync('real SHA positive PDF exposes a contextual ID and only trusted SHA QR values', async () => {
      const pdf = fs.readFileSync(path.resolve(positiveShaFixture));
      const signal = submission.extractPdfVerificationSignals(pdf);
      const id = submission.extractLookupValue(signal, 'sha');
      assert(id, 'Expected contextual SHA eCertificate ID in the real positive PDF');
      const facts = submission.buildCertificateFacts({ key: 'acls_certificate', signalText: signal, employeeName: '', barcodeValues: [] });
      assert(facts.holderName && !/holder of this card/i.test(facts.holderName), `Unexpected holder extraction: ${facts.holderName}`);
      assert.strictEqual(facts.issueDate, '2026-04-14');
      assert.strictEqual(facts.expiryDate, '2028-04-14');
      const values = await qr.decodeSubmissionQrValues({ buffer: pdf, detectedFamily: 'pdf', maxPages: 1 });
      assert(values.length > 0, 'Expected a QR value in the real SHA positive PDF');
      assert(values.every((value) => !!submission.trustedShaResultUrl(value)), `Expected only trusted SHACPR QR values, got ${JSON.stringify(values)}`);
    });
  }

  const fixture = process.env.DUTYSYNC_BLS_SECURITY_FIXTURE;
  assert(fixture, 'DUTYSYNC_BLS_SECURITY_FIXTURE is required; real PDF regression may not be skipped');
  await checkAsync('real supplied PDF QR decodes as untrusted homograph', async () => {
    const pdf = fs.readFileSync(path.resolve(fixture));
    const values = await qr.decodeSubmissionQrValues({ buffer: pdf, detectedFamily: 'pdf', maxPages: 1 });
    assert(values.some((value) => /ecards\.hearł\.org\/student\/eCards/i.test(value)), `Expected homograph QR, got ${JSON.stringify(values)}`);
    assert(values.every((value) => !submission.trustedAhaBarcodeUrl(value)), 'Suspicious QR must never enter the AHA trusted allowlist');
  });

  await checkAsync('real PDF follows native extraction and full verification reconciliation path', async () => {
    const pdf = fs.readFileSync(path.resolve(fixture));
    const catalog = [
      { key: 'bls_certificate', displayName: 'BLS Certificate' },
      { key: 'acls_certificate', displayName: 'ACLS Certificate' },
    ];
    const analysis = await intelligence.analyzePersonnelDocument({
      buffer: pdf,
      detectedFamily: 'pdf',
      requirement: { key: 'bls_certificate', displayName: 'BLS Certificate', expiryRequired: true },
      catalog,
      expectedEmployee: { employeeId: '', employeeName: 'Yazeed Mansour Alotaibi' },
      maxPages: 5,
      ocrProvider: async () => { throw new Error('OCR must not run when native Life Support evidence is sufficient'); },
    });
    assert.strictEqual(analysis.extractionMethod, 'native_pdf_text');
    assert.strictEqual(analysis.ocrUsed, false);
    assert.strictEqual(analysis.facts.certificateTypeKey, 'bls_certificate');
    assert.strictEqual(analysis.facts.expiryDate, '2027-07-31');
    assert.strictEqual(analysis.facts.expiryPrecision, 'month');
    assert(!/77\)0809/.test(analysis.facts.issuer));

    const urls = [];
    await withMockFetch(async (url, options = {}) => {
      urls.push(String(url));
      return new Response(String(options.method || 'GET').toUpperCase() === 'GET' ? ahaHomeForm() : '<tr><td>2523901879210</td><td>Invalid</td></tr>', { status: 200 });
    }, async () => {
      const result = await submission.resolveSubmissionVerification({
        key: 'acls_certificate',
        buffer: pdf,
        ocrText: analysis.extractedText,
        barcodeValues: [],
        legacyVerificationUrl: null,
        source: submission.DEFAULT_VERIFICATION_SOURCES.acls_certificate,
        employeeName: 'Yazeed Mansour Alotaibi',
        documentExpiryDate: analysis.facts.expiryDate,
        detectedFamily: 'pdf',
        previewPages: analysis.previewPages,
        maxPages: 5,
      });
      assert.strictEqual(result.documentEvidence.credential, 'BLS Provider');
      assert.strictEqual(result.documentEvidence.printedIdentifier, '2523901879210');
      assert.strictEqual(result.securityEvidence.suspiciousLink, true);
      assert.strictEqual(result.status, 'official_invalid');
      assert.strictEqual(result.courseMatched, null);
      assert(urls.every((value) => new URL(value).hostname === 'ecards.heart.org'));
    });
  });

  console.log(`LIFE SUPPORT OFFICIAL VERIFICATION SMOKE: ${passed} PASS`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
