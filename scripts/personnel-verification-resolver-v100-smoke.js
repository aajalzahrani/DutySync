"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = process.argv[2] || process.cwd();
const read = (name) => fs.readFileSync(path.join(root, name), "utf8").replace(/\r\n/g, "\n");
const backend = read("functions/personnelSubmission.js");
const employee = read("app/PersonnelFileScreen.tsx");
const control = read("app/StaffPersonnelFileLookupScreen.tsx");
const service = read("app/personnelControlCenterService.ts");
let checks = 0;
function check(name, condition) {
  assert(condition, name);
  checks += 1;
  console.log(`PASS ${name}`);
}

check("verification registry is limited to BLS ACLS PALS NRP SCFHS", backend.includes("const DEFAULT_VERIFICATION_SOURCES") && !backend.includes('kfmc_id: Object.freeze({ requirementKey: "kfmc_id"'));
check("SHA official search URL is exact HTTPS", backend.includes('https://shacpr.org.sa/Certificates/VerifyECertificate'));
check("AHA official eCard URL is exact HTTPS", backend.includes('https://ecards.heart.org/student/myecards'));
check("SCFHS official validity URL is exact HTTPS", backend.includes('https://scfhs.org.sa/portaleservices/Pages/RegistrationValidity.aspx?lang=en-us'));
check("SHA automatic fetch validates exact trusted host", backend.includes('hostAllowed(parsed.host, ["shacpr.org.sa"])'));
check("SHA redirects are manually validated", backend.includes('redirect: "manual"') && backend.includes('sha_redirect_untrusted'));
check("SHA automatic fetch is bounded by timeout", backend.includes('setTimeout(() => controller.abort(), 4500)'));
check("verifier outage returns source_unavailable instead of reject", backend.includes('result.status = "source_unavailable"'));
check("positive SHA result requires name course and expiry match", backend.includes('result.nameMatched === true && result.courseMatched === true && result.expiryMatched === true'));
check("official invalid result is represented explicitly", backend.includes('result.status = "official_invalid"'));
check("no automatic canonical approval was introduced", !backend.includes('autoApproval: true'));
check("PDF signal extraction uses built-in zlib only", backend.includes('require("zlib")') && backend.includes('inflateSync') && !backend.includes('pdf-parse'));
check("default sources merge with existing configurable sources", backend.includes('mergeVerificationSource(key, snap.exists') && backend.includes('new Set([...Object.keys(DEFAULT_VERIFICATION_SOURCES), ...custom.keys()])'));
check("employee no longer enters a verification URL", !employee.includes('Verification link') && !employee.includes('setVerificationUrl') && !employee.includes('verificationUrl,'));
check("employee still selects expiry date for safe canonical status", employee.includes("requirement.expiryRequired !== false ? 'New expiry date'"));
check("employee upload still preserves current approved record during review", employee.includes('Your existing approved record stays active while this update is reviewed.'));
check("employee UI avoids OCR technical wording", !employee.includes('Image text pre-check completed'));
check("review UI exposes official verification state", control.includes('Officially verified') && control.includes('Open official result'));
check("review UI exposes AHA/SCFHS assisted source links", control.includes('Verify with official source') && control.includes('Check {item.providerName'));
check("review UI no longer opens arbitrary legacy verification URLs", !control.includes('Open verification link'));
check("legacy link can open only after trusted source match", control.includes('p.verificationSourceMatched === true') && control.includes('Open trusted verification link'));
check("review UI uses employee-facing document wording", control.includes('Document checks') && control.includes('EXTRACTED DOCUMENT TEXT'));
check("control service carries verification result as typed data", service.includes('officially_verified') && service.includes('providerName?: string'));
check("no new client listener was introduced", !/onSnapshot\s*\(/.test(control + service + employee));
check("no polling or AppState loop was introduced", !/setInterval\s*\(/.test(control + service + employee) && !/AppState/.test(control + service + employee));
check("no new callable action is required for verification", !backend.includes('refresh_submission_verification') && !backend.includes('verify_submission'));

console.log(`PERSONNEL PLATFORM VERIFICATION RESOLVER v1.0.0 VERIFICATION STATIC SMOKE: ${checks} checks passed`);
