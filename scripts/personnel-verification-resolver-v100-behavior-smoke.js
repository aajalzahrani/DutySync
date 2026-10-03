"use strict";

const assert = require("assert");
const zlib = require("zlib");
const verification = require("../functions/personnelSubmission");
const platform = require("../functions/personnelFilePlatform");

let checks = 0;
function pass(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS ${name}`);
}

function searchableShaPdf(eCertificateId) {
  const textLayer = [
    "q",
    "BT /F1 35 Tf (YAZEED ALOTAIBI)Tj ET",
    "BT /F1 20 Tf (Registration ID:)Tj ET",
    "BT /F1 20 Tf (351491)Tj ET",
    "BT /F1 20 Tf (Issued:)Tj ET",
    "BT /F1 20 Tf (Apr 14 2026)Tj ET",
    "BT /F1 20 Tf (Expired:)Tj ET",
    "BT /F1 20 Tf (Apr 14 2028)Tj ET",
    "BT /F1 20 Tf (eCertificateID:)Tj ET",
    `BT /F1 20 Tf (${eCertificateId})Tj ET`,
    "BT /F1 20 Tf (Training Center:)Tj ET",
    "BT /F1 20 Tf (PSMMC)Tj ET",
  ].join("\n");
  const compressed = zlib.deflateSync(Buffer.from(textLayer, "latin1"));
  return Buffer.concat([
    Buffer.from(`%PDF-1.6\n6 0 obj <</Filter/FlateDecode/Length ${compressed.length}>>stream\n`, "latin1"),
    compressed,
    Buffer.from("\nendstream\nendobj\n%%EOF", "latin1"),
  ]);
}

pass("default verifier registry contains only heart certificates; SCFHS has no online verifier", () => {
  assert.deepStrictEqual(Object.keys(verification.DEFAULT_VERIFICATION_SOURCES).sort(), [
    "acls_certificate", "bls_certificate", "nrp_certificate", "pals_certificate",
  ]);
  assert.strictEqual(verification.DEFAULT_VERIFICATION_SOURCES.scfhs_license, undefined);
  assert.strictEqual(verification.DEFAULT_VERIFICATION_SOURCES.kfmc_id, undefined);
  assert.strictEqual(verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate.officialUrl, "https://shacpr.org.sa/home/Index");
});


pass("SCFHS remains blocking with a 60 day warning but uses internal document review only", () => {
  assert.strictEqual(platform.OFFICIAL_REQUIREMENT_KEYS.has("scfhs_license"), false);
  assert.strictEqual(platform.SIXTY_DAY_REQUIREMENT_KEYS.has("scfhs_license"), true);
  assert.strictEqual(platform.BUILTIN_REQUIREMENTS.scfhs_license.verificationMode, "internal");
  assert.strictEqual(platform.BUILTIN_REQUIREMENTS.scfhs_license.officialVerificationEligible, false);
  assert.strictEqual(platform.BUILTIN_REQUIREMENTS.scfhs_license.bookable, false);
});

pass("official verification disposition rejects only authoritative negative results", () => {
  assert.strictEqual(verification.officialVerificationDisposition("officially_verified"), "approve");
  assert.strictEqual(verification.officialVerificationDisposition("official_invalid"), "reject");
  assert.strictEqual(verification.officialVerificationDisposition("official_mismatch"), "reject");
  assert.strictEqual(verification.officialVerificationDisposition("revoked"), "reject");
  assert.strictEqual(verification.officialVerificationDisposition("source_unavailable"), "review");
  assert.strictEqual(verification.officialVerificationDisposition("preliminary_mismatch"), "review");
  assert.strictEqual(verification.officialVerificationDisposition("needs_review"), "review");
});

pass("legacy SCFHS official settings are normalized back to internal review", () => {
  const normalized = platform.sanitizeRequirementInput({
    key: "scfhs_license",
    displayName: "SCFHS License",
    documentType: "pdf",
    bookingPolicy: "not_bookable",
  }, {
    key: "scfhs_license",
    displayName: "SCFHS License",
    verificationMode: "official",
    officialVerificationEligible: true,
    documentType: "pdf",
    bookingPolicy: "not_bookable",
    blockingBehavior: "blocking",
    warningDays: 60,
  });
  assert.strictEqual(normalized.verificationMode, "internal");
  assert.strictEqual(normalized.officialVerificationEligible, false);
  assert.strictEqual(normalized.warningDays, 60);
});

pass("approved future Fire booking becomes Booked using the date only", () => {
  const status = platform.resolvePersonnelCredentialStatus({
    asOfDate: "2026-09-15",
    requirementKey: "fire_response_certificate",
    required: true,
    hasCredential: true,
    expiryRequired: true,
    expiryDate: "2026-09-14",
    bookingApproved: true,
    bookingDate: "2026-10-20",
  });
  assert.deepStrictEqual(status, { status: "Booked", reason: "approved_booking", bookingDate: "2026-10-20" });
});

pass("passed Fire booking date returns to Expired until a new credential is approved", () => {
  const status = platform.resolvePersonnelCredentialStatus({
    asOfDate: "2026-10-21",
    requirementKey: "fire_response_certificate",
    required: true,
    hasCredential: true,
    expiryRequired: true,
    expiryDate: "2026-09-14",
    bookingApproved: true,
    bookingDate: "2026-10-20",
  });
  assert.deepStrictEqual(status, { status: "Expired", reason: "booking_deadline_passed", bookingDate: "2026-10-20" });
});

pass("SHA eCertificate ID is extracted from read certificate text", () => {
  assert.strictEqual(verification.extractLookupValue("eCertificate ID : 00701011507861", "sha"), "00701011507861");
});

pass("SHA eCertificate ID survives OCR spacing", () => {
  assert.strictEqual(verification.extractLookupValue("eCertificate ID : 007 010 115 078 61", "sha"), "00701011507861");
});

pass("AHA eCard Code survives OCR spacing while unlabeled numeric text is rejected", () => {
  assert.strictEqual(verification.extractLookupValue("eCard Code: 265 603 122 934", "aha"), "265603122934");
  const candidate = verification.buildVerificationCandidate({
    key: "bls_certificate",
    signalText: "American Heart Association BLS Provider 265 603 122 934 Renew By Jun 2028",
    legacyVerificationUrl: null,
    source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
    barcodeValues: [],
  });
  assert.strictEqual(candidate.provider, "aha");
  assert.strictEqual(candidate.lookupValue, "");
});

pass("AHA generic international route is never mistaken for an eCard Code", () => {
  assert.strictEqual(verification.extractAhaCodeFromTrustedUrl("https://ecards.heart.org/international"), "");
});

pass("PDF AcroForm fields expose Renew By and eCard Code before generic PDF noise", () => {
  const fields = verification.extractPdfAcroFormSignalsFromText(
    "<</Subtype/Widget/T(Student Name)/V(TEST USER)>>>> " +
    "<</Subtype/Widget/T(Renew By)/V(Jun 2027)>>>> " +
    "<</Subtype/Widget/T(eCard Code)/V(265602988561)>>>>"
  );
  assert.match(fields, /Student Name: TEST USER/);
  assert.match(fields, /Renew By: Jun 2027/);
  assert.match(fields, /eCard Code: 265602988561/);
});

pass("Canon searchable SHA PDF text layer exposes eCertificate ID and Expired date", () => {
  const signal = verification.extractPdfVerificationSignals(searchableShaPdf("89752155008"));
  assert.match(signal, /^YAZEED ALOTAIBI Registration ID: 351491/);
  assert.match(signal, /Expired: Apr 14 2028/);
  assert.strictEqual(verification.extractLookupValue(signal, "sha"), "89752155008");
  const facts = verification.buildCertificateFacts({
    key: "acls_certificate",
    signalText: signal,
    employeeName: "YAZEED ALOTAIBI",
    barcodeValues: [],
  });
  assert.strictEqual(facts.holderName, "YAZEED ALOTAIBI");
  assert.strictEqual(facts.nameMatched, true);
  assert.strictEqual(facts.expiryDate, "2028-04-14");
  assert.strictEqual(facts.expiryPrecision, "day");
  const candidate = verification.buildVerificationCandidate({
    key: "acls_certificate",
    signalText: signal,
    legacyVerificationUrl: null,
    source: verification.DEFAULT_VERIFICATION_SOURCES.acls_certificate,
    barcodeValues: [],
  });
  assert.strictEqual(candidate.provider, "sha");
  assert.strictEqual(candidate.mode, "automatic");
  assert.strictEqual(candidate.lookupValue, "89752155008");
});

pass("second Canon searchable SHA PDF keeps its distinct eCertificate ID", () => {
  const signal = verification.extractPdfVerificationSignals(searchableShaPdf("89751173256"));
  assert.strictEqual(verification.extractLookupValue(signal, "sha"), "89751173256");
  assert.deepStrictEqual(verification.parseDocumentDate("Apr 14 2028"), { date: "2028-04-14", precision: "day" });
});

pass("AHA numeric month-year renew-by becomes the last real day of the month", () => {
  assert.deepStrictEqual(verification.parseDocumentDate("06/2027"), { date: "2027-06-30", precision: "month" });
  assert.deepStrictEqual(verification.parseDocumentDate("02-2028"), { date: "2028-02-29", precision: "month" });
});

pass("course mismatch remains correct when a BLS certificate is submitted for ACLS", () => {
  const facts = verification.buildCertificateFacts({
    key: "acls_certificate",
    signalText: "American Heart Association BLS Provider TEST USER has successfully completed Renew By: Jun 2027 eCard Code: 265602988561",
    employeeName: "TEST USER",
    barcodeValues: [],
  });
  assert.strictEqual(facts.courseMatched, false);
});

pass("SHA direct result URL is detected as automatic", () => {
  const candidate = verification.buildVerificationCandidate({
    key: "bls_certificate",
    signalText: "Saudi Heart Association https://shacpr.org.sa/Certificates/VerifyCertificate?param=AbC%2F123%3D%3D",
    legacyVerificationUrl: null,
    source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
    barcodeValues: [],
  });
  assert.strictEqual(candidate.provider, "sha");
  assert.strictEqual(candidate.mode, "automatic");
  assert.match(candidate.directUrl, /^https:\/\/shacpr\.org\.sa\/Certificates\/VerifyCertificate\?param=/);
});

pass("SHA ID-only certificate becomes automatic lookup candidate", () => {
  const candidate = verification.buildVerificationCandidate({
    key: "bls_certificate",
    signalText: "Saudi Heart Association SHA BLS Provider eCertificate ID: 29962122514 Expires: 17/02/2027",
    legacyVerificationUrl: null,
    source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
    barcodeValues: [],
  });
  assert.strictEqual(candidate.provider, "sha");
  assert.strictEqual(candidate.mode, "automatic");
  assert.strictEqual(candidate.lookupValue, "29962122514");
  assert.strictEqual(candidate.officialUrl, "https://shacpr.org.sa/home/Index");
});

pass("Unicode lookalike SHA hostname is never trusted", () => {
  const candidate = verification.buildVerificationCandidate({
    key: "bls_certificate",
    signalText: "https://shаcpr.org.sa/Certificates/VerifyCertificate?param=ABC%3D%3D",
    legacyVerificationUrl: null,
    source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
    barcodeValues: [],
  });
  assert.strictEqual(candidate.directUrl, "");
});

pass("AHA trusted QR extracts only an explicitly labeled eCard code from URL", () => {
  const candidate = verification.buildVerificationCandidate({
    key: "acls_certificate",
    signalText: "American Heart Association ACLS Provider Renew By: Jun 2028",
    legacyVerificationUrl: null,
    source: verification.DEFAULT_VERIFICATION_SOURCES.acls_certificate,
    barcodeValues: ["https://ecards.heart.org/student/myecards?ecardcode=123456789012"],
  });
  assert.strictEqual(candidate.provider, "aha");
  assert.strictEqual(candidate.status, "preliminary_pending");
  assert.strictEqual(candidate.lookupValue, "123456789012");
  assert.strictEqual(candidate.officialUrl, "https://ecards.heart.org/student/myecards?pid=ahaecard.employerStudentSearch");
});

pass("AHA documented RQI route extracts one explicitly labeled certificate code", () => {
  assert.strictEqual(verification.extractAhaCodeFromTrustedUrl("https://heart.org/RQIverify?code=AB12CD345678"), "AB12CD345678");
});

pass("SHA live form parser preserves hidden browser fields and discovers the certificate input", () => {
  const form = verification.shaFormDescriptor(`<form method="post" action="/Certificates/VerifyECertificate"><input type="hidden" name="__RequestVerificationToken" value="TOKEN123"><input name="eCertificateID" placeholder="Enter eCertificate ID"><button type="submit">Verify</button></form>`);
  assert.strictEqual(form.actionUrl, "https://shacpr.org.sa/Certificates/VerifyECertificate");
  assert.strictEqual(form.certificateField, "eCertificateID");
  assert.deepStrictEqual(form.hidden, [["__RequestVerificationToken", "TOKEN123"]]);
});

pass("untrusted AHA-looking barcode is not trusted", () => {
  assert.strictEqual(verification.trustedAhaBarcodeUrl("https://example.com/ecard/123"), null);
});

pass("printed AHA URL remains document text and never becomes trusted QR evidence", () => {
  const candidate = verification.buildVerificationCandidate({
    key: "bls_certificate",
    signalText: "American Heart Association BLS Provider TEST USER has successfully completed Renew By: Jun 2027 eCard Code: 265603122934 https://ecards.heart.org/international",
    legacyVerificationUrl: null,
    source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
    barcodeValues: [],
  });
  const facts = verification.buildCertificateFacts({
    key: "bls_certificate",
    signalText: "American Heart Association BLS Provider TEST USER has successfully completed Renew By: Jun 2027 eCard Code: 265603122934 https://ecards.heart.org/international",
    employeeName: "TEST USER",
    barcodeValues: [],
  });
  assert.strictEqual(candidate.status, "preliminary_pending");
  assert.strictEqual(facts.barcodeTrusted, null);
  assert.strictEqual(facts.barcodeDetected, false);
  assert.strictEqual(facts.securityEvidence.qrPresent, false);
  assert.strictEqual(facts.printedOfficialUrl, "https://ecards.heart.org/international");
});


pass("AHA Renew By month-year becomes month-end with precision retained", () => {
  const facts = verification.buildCertificateFacts({
    key: "bls_certificate",
    signalText: "American Heart Association BLS Provider TEST USER has successfully completed Renew By: Jun 2027 eCard Code: 265603122934",
    employeeName: "TEST USER",
    barcodeValues: ["https://ecards.heart.org/student/myecards?eCard=265603122934"],
  });
  assert.strictEqual(facts.expiryDate, "2027-06-30");
  assert.strictEqual(facts.expiryPrecision, "month");
  assert.strictEqual(facts.nameMatched, true);
  assert.strictEqual(facts.courseMatched, true);
  assert.strictEqual(facts.barcodeTrusted, true);
});

pass("exact DD/MM/YYYY expiry is extracted", () => {
  const parsed = verification.parseDocumentDate("14/08/2027");
  assert.deepStrictEqual(parsed, { date: "2027-08-14", precision: "day" });
});

pass("SCFHS keeps document parsing but creates no online verification candidate", () => {
  const signalText = "SCFHS Registration Number: 9876543 Expiry Date: 14/08/2027";
  const candidate = verification.buildVerificationCandidate({
    key: "scfhs_license",
    signalText,
    legacyVerificationUrl: null,
    source: verification.DEFAULT_VERIFICATION_SOURCES.scfhs_license,
    barcodeValues: [],
  });
  assert.strictEqual(candidate, null);
  assert.strictEqual(verification.extractLookupValue(signalText, "scfhs"), "9876543");
  const facts = verification.buildCertificateFacts({ key: "scfhs_license", signalText, employeeName: "TEST USER", barcodeValues: [] });
  assert.strictEqual(facts.expiryDate, "2027-08-14");
});

const shaHtml = ({ name, course, from, expiry, status = "Active" }) => `
<html><body>
<h1>Certificate Details</h1>
<div>Certificate Holder Name: ${name}</div>
<div>Course Name: ${course}</div>
<div>Certificate Valid From:${from}</div>
<div>Certificate Expiry Date:${expiry}</div>
${status == null ? "" : `<div>Certificate Status: ${status}</div>`}
<h3>About Us</h3>
</body></html>`;

for (const [key, course] of [
  ["bls_certificate", "SHA BLS Provider"],
  ["acls_certificate", "SHA ACLS Provider"],
  ["pals_certificate", "SHA PALS Provider"],
  ["nrp_certificate", "SHA NRP Provider"],
]) {
  pass(`SHA parser recognizes ${course}`, () => {
    const parsed = verification.parseSaudiHeartVerificationHtml(shaHtml({ name: "TEST USER", course, from: "07-Feb-2026", expiry: "07-Feb-2028" }));
    assert.strictEqual(parsed.status, "found");
    assert.strictEqual(parsed.courseName, course);
    assert.strictEqual(parsed.expiryDate, "2028-02-07");
    assert.strictEqual(parsed.credentialStatus, "Active");
  });
}

pass("name comparison tolerates extra middle names but not another person", () => {
  assert.strictEqual(verification.comparePersonName("ABDUL RAHMAN AL ZAHRANI", "ABDUL MOHAMMED RAHMAN AL ZAHRANI"), true);
  assert.strictEqual(verification.comparePersonName("ABDUL RAHMAN AL ZAHRANI", "MOHAMMED AL HARBI"), false);
});

(async () => {
  const oldFetch = global.fetch;
  try {
    global.fetch = async () => ({
      status: 200,
      ok: true,
      headers: { get: () => null },
      text: async () => shaHtml({ name: "TEST USER", course: "SHA ACLS Provider", from: "07-Feb-2026", expiry: "07-Feb-2028" }),
    });
    const result = await verification.resolveSubmissionVerification({
      key: "acls_certificate",
      buffer: Buffer.from("%PDF-1.4 https://shacpr.org.sa/Certificates/VerifyCertificate?param=AbC%2F123%3D%3D Certificate Expiry Date: 07-Feb-2028"),
      ocrText: "TEST USER SHA ACLS Provider Certificate Expiry Date: 07-Feb-2028",
      barcodeValues: [],
      legacyVerificationUrl: null,
      source: verification.DEFAULT_VERIFICATION_SOURCES.acls_certificate,
      employeeName: "TEST USER",
      documentExpiryDate: "2028-02-07",
    });
    assert.strictEqual(result.status, "officially_verified");
    assert.strictEqual(result.courseMatched, true);
    assert.strictEqual(result.nameMatched, true);
    assert.strictEqual(result.expiryMatched, true);
    assert.strictEqual(result.expirySource, "official_sha");
    console.log("PASS SHA automatic resolver returns official data and auto expiry"); checks += 1;

    let shaLookupCalls = 0;
    global.fetch = async (url, options = {}) => {
      shaLookupCalls += 1;
      assert.strictEqual(String(url), "https://shacpr.org.sa/Certificates/VerifyECertificate/29962122514");
      assert.strictEqual(String(options.method || "GET").toUpperCase(), "GET");
      return {
        status: 200,
        ok: true,
        headers: { get: () => null },
        text: async () => shaHtml({ name: "TEST USER", course: "SHA BLS Provider", from: "17-Feb-2025", expiry: "17-Feb-2027" }),
      };
    };
    const idResult = await verification.resolveSubmissionVerification({
      key: "bls_certificate",
      buffer: Buffer.from("%PDF-1.4 eCertificate ID: 29962122514 Expires: 17/02/2027"),
      ocrText: "Saudi Heart Association TEST USER SHA BLS Provider eCertificate ID: 29962122514 Expires: 17/02/2027",
      barcodeValues: [],
      legacyVerificationUrl: null,
      source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
      employeeName: "TEST USER",
      documentExpiryDate: "2027-02-17",
    });
    assert.strictEqual(idResult.status, "officially_verified");
    assert.strictEqual(idResult.lookupValue, "29962122514");
    assert.strictEqual(idResult.expiryDate, "2027-02-17");
    assert.strictEqual(idResult.officialEvidence.credentialStatus, "Active");
    assert.strictEqual(shaLookupCalls, 1);
    console.log("PASS SHA eCertificate ID direct official result is preferred and status-aware"); checks += 1;

    let shaFallbackCalls = 0;
    global.fetch = async (url, options = {}) => {
      shaFallbackCalls += 1;
      if (shaFallbackCalls === 1) {
        assert.strictEqual(String(url), "https://shacpr.org.sa/Certificates/VerifyECertificate/29962122514");
        return { status: 404, ok: false, headers: { get: () => null }, text: async () => "" };
      }
      if (shaFallbackCalls === 2) {
        assert.strictEqual(String(url), "https://shacpr.org.sa/home/Index");
        assert.strictEqual(options.method, "GET");
        return {
          status: 200,
          ok: true,
          headers: { getSetCookie: () => ["SHA_SESSION=abc123; Path=/; Secure"], get: () => null },
          text: async () => `<form method="post" action="/Certificates/VerifyECertificate"><input type="hidden" name="__RequestVerificationToken" value="TOKEN123"><input name="eCertificateID" placeholder="Enter eCertificate ID"><button type="submit">Verify</button></form>`,
        };
      }
      assert.strictEqual(String(url), "https://shacpr.org.sa/Certificates/VerifyECertificate");
      assert.strictEqual(options.method, "POST");
      assert.match(String(options.body), /eCertificateID=29962122514/);
      assert.match(String(options.body), /__RequestVerificationToken=TOKEN123/);
      assert.strictEqual(options.headers.cookie, "SHA_SESSION=abc123");
      return {
        status: 200,
        ok: true,
        headers: { get: () => null },
        text: async () => shaHtml({ name: "TEST USER", course: "SHA BLS Provider", from: "17-Feb-2025", expiry: "17-Feb-2027" }),
      };
    };
    const fallbackResult = await verification.resolveSubmissionVerification({
      key: "bls_certificate",
      buffer: Buffer.from("%PDF-1.4 eCertificate ID: 29962122514 Expires: 17/02/2027"),
      ocrText: "Saudi Heart Association TEST USER SHA BLS Provider eCertificate ID: 29962122514 Expires: 17/02/2027",
      barcodeValues: [],
      legacyVerificationUrl: null,
      source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
      employeeName: "TEST USER",
      documentExpiryDate: "2027-02-17",
    });
    assert.strictEqual(fallbackResult.status, "officially_verified");
    assert.strictEqual(fallbackResult.officialEvidence.credentialStatus, "Active");
    assert.strictEqual(shaFallbackCalls, 3);
    console.log("PASS SHA ID lookup safely falls back to the official form when direct ID route is unavailable"); checks += 1;

    let ahaEmployerCalls = 0;
    global.fetch = async () => {
      ahaEmployerCalls += 1;
      if (ahaEmployerCalls === 1) {
        return {
          status: 200,
          ok: true,
          headers: { getSetCookie: () => [], get: () => null },
          text: async () => `<form method="post" action="/student/myecards?pid=ahaecard.employerStudentSearch"><span>Employer verification</span><input name="ecardcode" placeholder="eCard Code"><button type="submit">Verify</button></form>`,
        };
      }
      return {
        status: 200,
        ok: true,
        headers: { get: () => null },
        text: async () => `<table><tr><td>265603122934</td><td>TEST USER</td><td>BLS Provider</td><td>Jun 2027</td><td>Active</td></tr></table>`,
      };
    };
    const aha = await verification.resolveSubmissionVerification({
      key: "bls_certificate",
      buffer: Buffer.from("%PDF-1.4"),
      ocrText: "American Heart Association BLS Provider TEST USER has successfully completed Renew By: Jun 2027 eCard Code: 265603122934",
      barcodeValues: ["https://ecards.heart.org/student/myecards?eCard=265603122934"],
      legacyVerificationUrl: null,
      source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
      employeeName: "TEST USER",
      documentExpiryDate: "2027-06-30",
    });
    assert.strictEqual(aha.status, "officially_verified");
    assert.strictEqual(aha.lookupValue, "265603122934");
    assert.strictEqual(aha.barcodeTrusted, true);
    assert.strictEqual(aha.expiryDate, "2027-06-30");
    assert.strictEqual(ahaEmployerCalls, 2);
    console.log("PASS AHA employer verification + holder + course + expiry yields official verification"); checks += 1;

    global.fetch = async () => ({
      status: 200,
      ok: true,
      headers: { get: (name) => String(name).toLowerCase() === "content-type" ? "text/html; charset=utf-8" : null },
      text: async () => `<html><body>BLS Provider American Heart Association TEST USER has successfully completed the cognitive and skills evaluations. Renew By: Jun 2027 eCard Code: 265603122934</body></html>`,
    });
    const ahaOfficial = await verification.resolveSubmissionVerification({
      key: "bls_certificate",
      buffer: Buffer.from("%PDF-1.4"),
      ocrText: "American Heart Association BLS Provider TEST USER has successfully completed Renew By: Jun 2027 eCard Code: 265603122934",
      barcodeValues: ["https://ecards.heart.org/Student/MyeCards/OpenECard?eCardGuid=1D7AF652-A464-4C00-A6CB-750F6DCF42DB"],
      legacyVerificationUrl: null,
      source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
      employeeName: "TEST USER",
      documentExpiryDate: "2027-06-30",
    });
    assert.strictEqual(ahaOfficial.status, "officially_verified");
    assert.strictEqual(ahaOfficial.lookupValue, "265603122934");
    assert.strictEqual(ahaOfficial.expiryDate, "2027-06-30");
    assert.strictEqual(ahaOfficial.expirySource, "official_aha");
    console.log("PASS AHA specific official eCard link can be verified server-side"); checks += 1;

    let invalidCalls = 0;
    global.fetch = async (url, options = {}) => {
      invalidCalls += 1;
      if (invalidCalls === 1) return { status: 200, ok: true, headers: { getSetCookie: () => [], get: () => null }, text: async () => `<form action="/Certificates/VerifyECertificate"><input name="eCertificateID" placeholder="Enter eCertificate ID"></form>` };
      return { status: 200, ok: true, headers: { get: () => null }, text: async () => `<html><body>Invalid eCertificate ID</body></html>` };
    };
    const invalidId = await verification.resolveSubmissionVerification({
      key: "bls_certificate",
      buffer: Buffer.from("%PDF-1.4"),
      ocrText: "Saudi Heart Association TEST USER SHA BLS Provider eCertificate ID: 29962122514 Expires: 17/02/2027",
      barcodeValues: [],
      legacyVerificationUrl: null,
      source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
      employeeName: "TEST USER",
      documentExpiryDate: "2027-02-17",
    });
    assert.strictEqual(invalidId.status, "official_invalid");
    assert.strictEqual(invalidId.officialEvidence.status, "invalid");
    assert.strictEqual(invalidId.errorCode, "");
    console.log("PASS SHA official invalid ID is surfaced as an official result without approval"); checks += 1;

    global.fetch = async () => ({
      status: 200,
      ok: true,
      headers: { get: () => null },
      text: async () => shaHtml({ name: "TEST USER", course: "SHA BLS Provider", from: "17-Feb-2025", expiry: "17-Feb-2027", status: null }),
    });
    const missingStatus = await verification.resolveSubmissionVerification({
      key: "bls_certificate",
      buffer: Buffer.from("%PDF-1.4 https://shacpr.org.sa/Certificates/VerifyCertificate?param=AbC%3D%3D"),
      ocrText: "Saudi Heart Association TEST USER SHA BLS Provider Expires: 17/02/2027",
      barcodeValues: [],
      legacyVerificationUrl: null,
      source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
      employeeName: "TEST USER",
      documentExpiryDate: "2027-02-17",
    });
    assert.strictEqual(missingStatus.status, "official_inconclusive");
    assert.strictEqual(missingStatus.officialCredentialStatusAcceptable, false);
    console.log("PASS SHA positive-looking result without credential status remains human review"); checks += 1;

    global.fetch = async () => { throw new Error("network_down"); };
    const unavailable = await verification.resolveSubmissionVerification({
      key: "bls_certificate",
      buffer: Buffer.from("%PDF-1.4 https://shacpr.org.sa/Certificates/VerifyCertificate?param=AbC%3D%3D"),
      ocrText: "TEST USER SHA BLS Provider Expires: 07-Feb-2028",
      barcodeValues: [],
      legacyVerificationUrl: null,
      source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
      employeeName: "TEST USER",
      documentExpiryDate: "2028-02-07",
    });
    assert.strictEqual(unavailable.status, "source_unavailable");
    console.log("PASS verifier outage fails soft to review instead of rejecting"); checks += 1;
  } finally {
    global.fetch = oldFetch;
  }

  console.log(`PERSONNEL PLATFORM VERIFICATION RESOLVER v1.1.8 VERIFICATION BEHAVIOR SMOKE: ${checks} checks passed`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
