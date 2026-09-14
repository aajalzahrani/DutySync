"use strict";

const assert = require("assert");
const verification = require("../functions/personnelSubmission");

let checks = 0;
function pass(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS ${name}`);
}

pass("default verifier registry contains only BLS ACLS PALS NRP SCFHS", () => {
  assert.deepStrictEqual(Object.keys(verification.DEFAULT_VERIFICATION_SOURCES).sort(), [
    "acls_certificate", "bls_certificate", "nrp_certificate", "pals_certificate", "scfhs_license",
  ]);
  assert.strictEqual(verification.DEFAULT_VERIFICATION_SOURCES.kfmc_id, undefined);
});

pass("SHA direct result URL is detected as automatic", () => {
  const candidate = verification.buildVerificationCandidate({
    key: "bls_certificate",
    signalText: "Saudi Heart Association https://shacpr.org.sa/Certificates/VerifyCertificate?param=AbC%2F123%3D%3D",
    legacyVerificationUrl: null,
    source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
  });
  assert.strictEqual(candidate.provider, "sha");
  assert.strictEqual(candidate.mode, "automatic");
  assert.match(candidate.directUrl, /^https:\/\/shacpr\.org\.sa\/Certificates\/VerifyCertificate\?param=/);
});

pass("Unicode lookalike SHA hostname is never trusted", () => {
  const candidate = verification.buildVerificationCandidate({
    key: "bls_certificate",
    signalText: "https://shаcpr.org.sa/Certificates/VerifyCertificate?param=ABC%3D%3D", // Cyrillic a
    legacyVerificationUrl: null,
    source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
  });
  assert.notStrictEqual(candidate.mode, "automatic");
  assert.strictEqual(candidate.directUrl, "");
});

pass("AHA certificate becomes assisted and extracts eCard code", () => {
  const candidate = verification.buildVerificationCandidate({
    key: "acls_certificate",
    signalText: "American Heart Association ACLS Provider eCard Code: 123456789012",
    legacyVerificationUrl: null,
    source: verification.DEFAULT_VERIFICATION_SOURCES.acls_certificate,
  });
  assert.strictEqual(candidate.provider, "aha");
  assert.strictEqual(candidate.status, "assisted");
  assert.strictEqual(candidate.lookupValue, "123456789012");
  assert.strictEqual(candidate.officialUrl, "https://ecards.heart.org/student/myecards");
});

pass("SCFHS uses official assisted route and extracts a reference", () => {
  const candidate = verification.buildVerificationCandidate({
    key: "scfhs_license",
    signalText: "SCFHS Registration Number: 9876543",
    legacyVerificationUrl: null,
    source: verification.DEFAULT_VERIFICATION_SOURCES.scfhs_license,
  });
  assert.strictEqual(candidate.provider, "scfhs");
  assert.strictEqual(candidate.status, "assisted");
  assert.strictEqual(candidate.lookupValue, "9876543");
  assert.match(candidate.officialUrl, /^https:\/\/scfhs\.org\.sa\//);
});

const shaHtml = ({ name, course, from, expiry }) => `
<html><body>
<h1>Certificate Details</h1>
<div>Certificate Holder Name: ${name}</div>
<div>Course Name: ${course}</div>
<div>Certificate Valid From:${from}</div>
<div>Certificate Expiry Date:${expiry}</div>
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
    assert.strictEqual(parsed.validFrom, "2026-02-07");
    assert.strictEqual(parsed.expiryDate, "2028-02-07");
    const candidate = verification.buildVerificationCandidate({ key, signalText: "Saudi Heart Association", legacyVerificationUrl: null, source: verification.DEFAULT_VERIFICATION_SOURCES[key] });
    assert.strictEqual(candidate.provider, "sha");
  });
}

pass("SHA invalid response is explicit", () => {
  const parsed = verification.parseSaudiHeartVerificationHtml("<h1>Invalid eCertificate ID</h1>");
  assert.strictEqual(parsed.status, "invalid");
});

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
      buffer: Buffer.from("%PDF-1.4 https://shacpr.org.sa/Certificates/VerifyCertificate?param=AbC%2F123%3D%3D"),
      ocrText: "",
      legacyVerificationUrl: null,
      source: verification.DEFAULT_VERIFICATION_SOURCES.acls_certificate,
      employeeName: "TEST USER",
      expiryDate: "2028-02-07",
    });
    assert.strictEqual(result.status, "officially_verified");
    assert.strictEqual(result.courseMatched, true);
    assert.strictEqual(result.nameMatched, true);
    assert.strictEqual(result.expiryMatched, true);
    console.log("PASS SHA automatic resolver returns officially_verified only on full match"); checks += 1;

    global.fetch = async () => ({ status: 200, ok: true, headers: { get: () => null }, text: async () => "<h1>Invalid eCertificate ID</h1>" });
    const invalid = await verification.resolveSubmissionVerification({
      key: "acls_certificate",
      buffer: Buffer.from("%PDF-1.4 https://shacpr.org.sa/Certificates/VerifyCertificate?param=Invalid%3D%3D"),
      ocrText: "",
      legacyVerificationUrl: null,
      source: verification.DEFAULT_VERIFICATION_SOURCES.acls_certificate,
      employeeName: "TEST USER",
      expiryDate: "2028-02-07",
    });
    assert.strictEqual(invalid.status, "official_invalid");
    console.log("PASS SHA explicit invalid result remains official_invalid"); checks += 1;

    global.fetch = async () => { throw new Error("network_down"); };
    const unavailable = await verification.resolveSubmissionVerification({
      key: "bls_certificate",
      buffer: Buffer.from("%PDF-1.4 https://shacpr.org.sa/Certificates/VerifyCertificate?param=AbC%3D%3D"),
      ocrText: "",
      legacyVerificationUrl: null,
      source: verification.DEFAULT_VERIFICATION_SOURCES.bls_certificate,
      employeeName: "TEST USER",
      expiryDate: "2028-02-07",
    });
    assert.strictEqual(unavailable.status, "source_unavailable");
    console.log("PASS verifier outage fails soft to review instead of rejecting"); checks += 1;
  } finally {
    global.fetch = oldFetch;
  }

  console.log(`PERSONNEL PLATFORM VERIFICATION RESOLVER v1.0.0 VERIFICATION BEHAVIOR SMOKE: ${checks} checks passed`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
