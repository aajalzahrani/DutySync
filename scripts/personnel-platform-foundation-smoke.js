"use strict";

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const platform = require("../functions/personnelFilePlatform");

function expectStatus(input, expected) {
  const result = platform.resolvePersonnelCredentialStatus(input);
  assert.strictEqual(result.status, expected, `${JSON.stringify(input)} -> ${result.status}, expected ${expected}`);
  return result;
}

// Deterministic date-only status engine. Expiry date itself is still valid.
expectStatus({ requirementKey: "bls_certificate", asOfDate: "2026-09-14", expiryDate: "2026-11-14" }, "Active");
expectStatus({ requirementKey: "bls_certificate", asOfDate: "2026-09-14", expiryDate: "2026-11-13" }, "Nearly Expired");
expectStatus({ requirementKey: "bls_certificate", asOfDate: "2026-09-14", expiryDate: "2026-09-14" }, "Nearly Expired");
expectStatus({ requirementKey: "bls_certificate", asOfDate: "2026-09-14", expiryDate: "2026-09-13" }, "Expired");
expectStatus({ requirementKey: "cyber_security_certificate", asOfDate: "2026-09-14", expiryDate: "2026-10-15" }, "Active");
expectStatus({ requirementKey: "cyber_security_certificate", asOfDate: "2026-09-14", expiryDate: "2026-10-14" }, "Nearly Expired");
expectStatus({ requirementKey: "fire_response_certificate", asOfDate: "2026-09-14", expiryDate: "2026-09-01", bookingApproved: true, bookingDate: "2026-09-20" }, "Booked");
expectStatus({ requirementKey: "fire_response_certificate", asOfDate: "2026-09-14", expiryDate: "2026-09-01", bookingApproved: true, bookingDate: "2026-09-13" }, "Expired");
expectStatus({ requirementKey: "fire_response_certificate", asOfDate: "2026-09-14", expiryDate: "2026-09-01", validApprovedReplacement: true }, "Active");
expectStatus({ requirementKey: "fire_response_certificate", asOfDate: "2026-09-14", hasCredential: false, required: true }, "Missing Required");

assert.strictEqual(platform.warningDaysForRequirement("BLS Certificate"), 60);
assert.strictEqual(platform.warningDaysForRequirement("scfhs_license"), 60);
assert.strictEqual(platform.warningDaysForRequirement("fire_response_certificate"), 30);
assert.strictEqual(platform.certificateReplacementAllowed("Active"), false);
assert.strictEqual(platform.certificateReplacementAllowed("Nearly Expired"), true);
assert.strictEqual(platform.certificateReplacementAllowed("Booked"), true);
assert.strictEqual(platform.certificateReplacementAllowed("Expired"), true);

assert.strictEqual(platform.isPersonnel9QCode("9Q"), true);
assert.strictEqual(platform.isPersonnel9QCode(" 9q12 "), true);
assert.strictEqual(platform.isPersonnel9QCode("19Q12"), false);
assert.strictEqual(platform.isPersonnel9QCode("9D12"), false);

for (const key of ["bls_certificate", "acls_certificate", "pals_certificate", "nrp_certificate"]) {
  assert.strictEqual(platform.BUILTIN_REQUIREMENTS[key].officialVerificationEligible, true, `${key} must be official-verification eligible`);
  assert.strictEqual(platform.BUILTIN_REQUIREMENTS[key].warningDays, 60, `${key} must use the 60-day threshold`);
}
assert.strictEqual(platform.BUILTIN_REQUIREMENTS.scfhs_license.officialVerificationEligible, false, "SCFHS must remain internal-review only");
assert.strictEqual(platform.BUILTIN_REQUIREMENTS.scfhs_license.verificationMode, "internal", "SCFHS must not expose an online verifier");
assert.strictEqual(platform.BUILTIN_REQUIREMENTS.scfhs_license.warningDays, 60, "SCFHS must retain the 60-day threshold");
assert.strictEqual(platform.BUILTIN_REQUIREMENTS.fire_response_certificate.bookable, true);
assert.strictEqual(platform.BUILTIN_REQUIREMENTS.scfhs_license.bookable, false);
assert.strictEqual(platform.BUILTIN_REQUIREMENTS.medical_malpractice_insurance.maxPages, 5);
assert.strictEqual(platform.BUILTIN_REQUIREMENTS.cyber_security_certificate.maxPages, 1);
assert.strictEqual(platform.BUILTIN_REQUIREMENTS.kfmc_id.documentType, "image_or_pdf");
assert.strictEqual(platform.MAX_PDF_BYTES, 5 * 1024 * 1024);

assert.throws(() => platform.sanitizeRequirementInput({
  key: "cyber_security_certificate",
  displayName: "Cyber Security Certificate",
  officialVerificationEligible: true,
  verificationMode: "official",
}), /official_verification_not_allowed/);
assert.throws(() => platform.sanitizeRequirementInput({
  key: "scfhs_license",
  displayName: "SCFHS License",
  bookingPolicy: "bookable",
  verificationMode: "official",
  officialVerificationEligible: true,
}), /scfhs_not_bookable/);
assert.throws(() => platform.sanitizeRequirementInput({
  key: "fire_response_certificate",
  displayName: "Fire Response Certificate",
  bookingPolicy: "not_bookable",
}), /fire_response_must_be_bookable/);

const settings = platform.mergeSettings({ legacyImportEnabled: false, enforcement: { blockSwap: true } });
assert.strictEqual(settings.legacyImportEnabled, false);
assert.strictEqual(settings.enforcement.blockSwap, true);
assert.strictEqual(settings.enforcement.blockDaysOff, false);

const rules = fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8");
assert(rules.includes("match /personnelFiles/{employeeId}"), "Personnel Files must have an explicit rules block");
assert(rules.includes("allow write: if false;"), "Personnel Files must be server-authoritative");
assert(rules.includes('function canReadPersonnelFile(personnelEmployeeId)') && rules.includes('allow read: if canReadPersonnelFile(employeeId);'), 'Personnel must use the explicit scoped predicate, not a global management grant');
assert(rules.includes('principal.data.employeeId in get(/databases/$(database)/documents/employeeAccessScopes/$(personnelEmployeeId)).data.managerIds'), 'Line Manager Personnel reads must retain protected manager scope');
assert(rules.includes("collectionId != 'personnelFiles'"), "Generic signed-in fallback must exclude Personnel Files");
assert(rules.includes("collectionId != 'personnelRequirementCatalog'"), "Generic fallback must exclude Requirement Catalog");
assert(rules.includes("collectionId != 'personnelAuditEvents'"), "Generic fallback must exclude Personnel audit events");
const writableSettings=rules.match(/settingId in \[([\s\S]*?)\]/)?.[1] || '';
assert(writableSettings.includes("'coverage'") && !writableSettings.includes("'personnelFile'"), "Direct settings writes must use an explicit allowlist excluding Personnel settings");

const storageRules = fs.readFileSync(path.join(__dirname, "..", "storage.rules"), "utf8");
assert(storageRules.includes("match /personnel-submissions/{document=**}"));
assert(storageRules.includes("allow read, write: if false;"), "Personnel Storage must remain fail-closed to clients");

const firebaseJson = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "firebase.json"), "utf8"));
assert.strictEqual(firebaseJson.storage?.rules, "storage.rules");

const functionIndex = fs.readFileSync(path.join(__dirname, "..", "functions", "index.js"), "utf8");
assert(functionIndex.includes("exports.personnelFileControlApi"), "Personnel Control callable must be exported");
assert(functionIndex.includes("exports.purgeInactivePersonnelFileOnEmployeeInactive"), "Inactive Personnel purge trigger must be exported");
assert(functionIndex.includes("isPersonnelFileImportPausedError"), "Legacy Personnel import pause must be handled by import routes");

const sync = fs.readFileSync(path.join(__dirname, "..", "functions", "personnelFileSync.js"), "utf8");
assert(sync.includes("legacyImportEnabled"), "Personnel import must read its dedicated pause flag");
assert(sync.includes("personnel_file_import_paused"), "Paused Personnel imports must fail with a dedicated code");

const profile = fs.readFileSync(path.join(__dirname, "..", "app", "ProfileGroupDetailScreen.tsx"), "utf8");
assert(profile.includes("httpsCallable(cloudFunctions, 'personnelFileControlApi')"), "Existing Personnel controls must write through the server authority");
assert(!profile.includes("setDoc(doc(db, 'settings', 'personnelFile')"), "Existing Personnel controls must not directly write sensitive settings");

console.log("PASS Personnel Platform Foundation smoke");
