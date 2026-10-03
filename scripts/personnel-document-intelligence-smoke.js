"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const intelligence = require(path.join(ROOT, "functions", "personnelDocumentIntelligence"));
const REAL_REGRESSION_FIXTURE = process.env.DUTYSYNC_PERSONNEL_REGRESSION_PDF
  || "C:\\Users\\abdul\\Downloads\\DutySync-ISBAR-Regression-14978-ORIGINAL.pdf";
const REAL_FIRE_RESPONSE_FIXTURE = process.env.DUTYSYNC_FIRE_RESPONSE_REGRESSION_PDF
  || "C:\\Users\\abdul\\Downloads\\Alaa Mohammed A Alnaji - Fire Response.pdf";
const REAL_MALPRACTICE_FIXTURE = process.env.DUTYSYNC_MALPRACTICE_REGRESSION_PDF
  || "C:\\Users\\abdul\\Downloads\\mmp-malath_en تامين.pdf";

let assertions = 0;
function check(condition, message) {
  assert.ok(condition, message);
  assertions += 1;
  console.log(`PASS ${assertions}: ${message}`);
}

function checkEligible(analysis, message) {
  if (!analysis?.internalAutoApprovalEligible) {
    console.error("REGRESSION DIAGNOSTIC", JSON.stringify({
      extractionMethod: analysis?.extractionMethod || "",
      reviewReasonCodes: analysis?.reviewReasonCodes || [],
      facts: analysis?.facts || null,
    }, null, 2));
  }
  check(analysis?.internalAutoApprovalEligible === true, message);
}

const fakeRasterProvider = async () => ({
  pageCount: 1,
  previewPages: [{ buffer: Buffer.from("dutysync-regression-page"), width: 1200, height: 800, contentType: "image/jpeg" }],
});

function pdfEscape(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function buildPdf(pageLines) {
  const pages = pageLines.map((lines) => Array.isArray(lines) ? lines : [lines]);
  const objects = new Map();
  const pageIds = pages.map((_, index) => 4 + index * 2);
  objects.set(1, "<< /Type /Catalog /Pages 2 0 R >>");
  objects.set(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  objects.set(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  pages.forEach((lines, index) => {
    const pageId = pageIds[index];
    const contentId = pageId + 1;
    const commands = ["BT", "/F1 11 Tf", "54 770 Td"];
    lines.forEach((line, lineIndex) => {
      if (lineIndex > 0) commands.push("0 -22 Td");
      commands.push(`(${pdfEscape(line)}) Tj`);
    });
    commands.push("ET");
    const stream = `${commands.join("\n")}\n`;
    objects.set(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`);
    objects.set(contentId, `<< /Length ${Buffer.byteLength(stream, "ascii")} >>\nstream\n${stream}endstream`);
  });

  const maxId = Math.max(...objects.keys());
  let output = "%PDF-1.4\n%DutySync\n";
  const offsets = [0];
  for (let id = 1; id <= maxId; id += 1) {
    offsets[id] = Buffer.byteLength(output, "ascii");
    output += `${id} 0 obj\n${objects.get(id)}\nendobj\n`;
  }
  const xref = Buffer.byteLength(output, "ascii");
  output += `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= maxId; id += 1) output += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  output += `trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output, "ascii");
}

const catalog = [
  { key: "isbar_certificate", displayName: "ISBAR Certificate", enabled: true, expiryRequired: true },
  { key: "fire_response_certificate", displayName: "Fire Response Certificate", enabled: true, expiryRequired: true },
  { key: "bls_certificate", displayName: "BLS Certificate", enabled: true, expiryRequired: true },
  { key: "scfhs_license", displayName: "SCFHS License", enabled: true, expiryRequired: true },
  { key: "medical_malpractice_insurance", displayName: "Medical Malpractice Insurance", enabled: true, expiryRequired: true, maxPages: 5 },
  { key: "kfmc_id", displayName: "KFMC ID", enabled: true, expiryRequired: true },
];

async function main() {
  check(intelligence.normalizeEmployeeReference("014978") === "14978", "Leading-zero employee IDs normalize canonically");
  check(intelligence.normalizeEmployeeReference("A0017") === "A0017", "Alphanumeric employee IDs remain strings without destructive zero trimming");
  check(intelligence.comparePersonName("Tahani Aqeel Dally Al Enizy", "Tahani  Aqeel Dally Al-Enizy") === true, "Employee name matching tolerates formatting differences");
  const bilingualName = intelligence.comparePersonNameEvidence("Ali Saleh", "\u0639\u0644\u064a \u0635\u0627\u0644\u062d");
  check(bilingualName.matched === true && bilingualName.mode === "bilingual_transliteration" && bilingualName.basis === "arabic_latin_transliteration", "Arabic and English names produce explicit bilingual supporting evidence");
  check(intelligence.plusOneCalendarYear("2026-09-21") === "2027-09-21", "Derived expiry adds one calendar year");
  check(intelligence.plusOneCalendarYear("2024-02-29") === "2025-02-28", "Leap-day derived expiry remains a valid calendar date");
  check(intelligence.parseDocumentDate("2027 - 09 - 21") === "2027-09-21", "Dates tolerate PDF.js spacing around separators");
  check(intelligence.parseDocumentDate("٢٠٢٧-٠٩-٢١") === "2027-09-21", "Arabic-Indic date digits normalize to Gregorian ASCII digits");
  check(intelligence.parseDocumentDate("2027–09–21") === "2027-09-21", "Unicode date dashes normalize safely");
  check(intelligence.parseDocumentDate("21 September 2026") === "2026-09-21", "Spaced month-name dates normalize");
  check(intelligence.parseDocumentDate("21September2026") === "2026-09-21", "Compact month-name dates normalize");
  check(intelligence.parseDocumentDate("15 - Sep - 2026") === "2026-09-15", "Spaced day-month-name dates normalize");
  check(intelligence.parseDocumentDate("٢١ سبتمبر ٢٠٢٦") === "2026-09-21", "Arabic month-name dates normalize");
  check(intelligence.cleanText("Successful Completio n Expirati on date") === "Successful completion expiration date", "Common PDF/OCR split field keywords are repaired without document-specific hardcoding");
  check(intelligence.issuerEvidenceCompatible("King Fahad Medical City", "KFMC") === true, "Issuer acronym evidence is treated as compatible rather than contradictory");

  const isbarText = [
    "ISBAR Online Competency Certificate of Completion",
    "Employee Name: Tahani Aqeel Dally Al Enizy",
    "Employee ID: 014978",
    "Issuer: King Fahad Medical City",
    "Completion Date: 21/09/2026",
  ];
  const isbarPdf = buildPdf([isbarText]);
  const isbar = await intelligence.analyzePersonnelDocument({
    buffer: isbarPdf,
    detectedFamily: "pdf",
    requirement: catalog[0],
    catalog,
    expectedEmployee: { employeeId: "14978", employeeName: "Tahani Aqeel Dally Al Enizy" },
    maxPages: 1,
    ocrProvider: async () => { throw new Error("OCR must not run for a valid native text layer"); },
  });
  check(isbar.extractionMethod === "native_pdf_text", "Native PDF text is preferred over OCR");
  check(isbar.ocrUsed === false, "OCR is skipped when native PDF text is sufficient");
  check(isbar.pageCount === 1 && isbar.pageCountVerified === true, "PDF page count is read from the PDF parser");
  check(isbar.previewPages.length === 0, "Document Intelligence does not render preview pages");
  check(isbar.facts.certificateTypeKey === "isbar_certificate" && isbar.facts.certificateTypeMatched === true, "ISBAR is detected from document content");
  check(isbar.facts.holderName === "Tahani Aqeel Dally Al Enizy", "ISBAR holder name is extracted");
  check(isbar.facts.nameMatched === true, "ISBAR employee name matches");
  check(isbar.facts.employeeReference === "014978", "Printed ISBAR employee reference is preserved");
  check(isbar.facts.employeeReferenceNormalized === "14978" && isbar.facts.employeeIdMatched === true, "014978 matches canonical employee 14978");
  check(isbar.facts.issuer === "King Fahad Medical City", "ISBAR issuer is detected");
  check(isbar.facts.completionDate === "2026-09-21", "ISBAR completion date is detected");
  check(isbar.facts.printedExpiryDate === "", "ISBAR correctly records no printed expiry");
  check(isbar.facts.expiryDate === "2027-09-21", "ISBAR expiry derives to 21/09/2027");
  check(isbar.facts.expirySource === "derived_issue_plus_one_year", "ISBAR derived expiry provenance is explicit");
  checkEligible(isbar, "Clean ISBAR submission is eligible for internal auto approval");

  const longLayoutIsbarText = "ISBAR Online Competency Certificate of Completion This certificate recognizes successful performance in all assigned learning modules and confirms the participant met the required competency objectives and standards for safe clinical communication. Employee Name: Tahani Aqeel Dally Al Enizy Employee ID: 014978 King Fahad Medical City awarded this credential to the employee on 21/09/2026";
  const longLayoutIsbarFacts = intelligence.buildDocumentFacts({
    text: longLayoutIsbarText,
    requirement: catalog[0],
    catalog,
    expectedEmployee: { employeeId: "14978", employeeName: "Tahani Aqeel Dally Al Enizy" },
  });
  const longLayoutIsbarDecision = intelligence.evaluateInternalAutoApproval({ requirement: catalog[0], facts: longLayoutIsbarFacts, textAvailable: true, pageCountVerified: true, duplicate: false, extractionMethod: "native_pdf_text", ocrConfidence: null });
  check(longLayoutIsbarFacts.completionDate === "2026-09-21" && longLayoutIsbarFacts.expiryDate === "2027-09-21", "Long-layout ISBAR completion evidence remains discoverable beyond narrow text windows");
  check(longLayoutIsbarDecision.eligible === true, "Long-layout ISBAR remains eligible under generic credential rules");

  const singleUnlabeledDateIsbarFacts = intelligence.buildDocumentFacts({
    text: "ISBAR Online Competency Tahani Aqeel Dally Al Enizy Employee ID 014978 King Fahad Medical City 21/09/2026",
    requirement: catalog[0],
    catalog,
    expectedEmployee: { employeeId: "14978", employeeName: "Tahani Aqeel Dally Al Enizy" },
  });
  check(singleUnlabeledDateIsbarFacts.completionDate === "2026-09-21" && singleUnlabeledDateIsbarFacts.expiryDate === "2027-09-21", "A single unambiguous date on an eligible internal credential can resolve completion when PDF layout drops the label");

  check(fs.existsSync(REAL_REGRESSION_FIXTURE), "The real Personnel regression fixture is available");
  const realFixture = await intelligence.analyzePersonnelDocument({
    buffer: fs.readFileSync(REAL_REGRESSION_FIXTURE),
    detectedFamily: "pdf",
    requirement: catalog[0],
    catalog,
    expectedEmployee: { employeeId: "14978", employeeName: "Tahani Aqeel Dally Al Enizy" },
    maxPages: 1,
    ocrProvider: async () => { throw new Error("OCR must not run for the real native-text fixture"); },
    rasterProvider: async () => { throw new Error("Rasterization must not run for the real native-text ISBAR fixture"); },
  });
  check(realFixture.extractionMethod === "native_pdf_text" && realFixture.ocrUsed === false, "The real regression fixture uses native PDF text without OCR");
  check(realFixture.previewPages.length === 0, "The real regression fixture is analyzed without invoking preview rendering");
  check(realFixture.facts.employeeIdMatched === true && realFixture.facts.nameMatched === true, "The real regression fixture resolves its expected employee evidence");
  check(realFixture.facts.completionDate === "2026-09-21" && realFixture.facts.expiryDate === "2027-09-21" && realFixture.facts.expirySource === "derived_issue_plus_one_year", "The real ISBAR fixture preserves completion and derived-expiry evidence");
  checkEligible(realFixture, "The real regression fixture remains eligible under generic credential rules");

  const fireResponse = await intelligence.analyzePersonnelDocument({
    buffer: buildPdf([[
      "Fire Response Plan",
      "Employee Name: Test User",
      "Employee ID: 020496",
      "Issuer: King Fahad Medical City",
      "Completion Date: 21September2026",
      "Expiration date: 2027-09-21",
    ]]),
    detectedFamily: "pdf",
    requirement: catalog[1],
    catalog,
    expectedEmployee: { employeeId: "20496", employeeName: "Test User" },
    maxPages: 1,
    ocrProvider: async () => { throw new Error("OCR must not run for a native-text Fire Response fixture"); },
  });
  check(fireResponse.facts.certificateTypeKey === "fire_response_certificate" && fireResponse.facts.certificateTypeMatched === true, "Fire Response Plan is identified through generic catalog evidence");
  check(fireResponse.facts.employeeReference === "020496" && fireResponse.facts.employeeReferenceNormalized === "20496" && fireResponse.facts.employeeIdMatched === true, "Fire Response employee reference preserves printed value and matches the canonical ID");
  check(fireResponse.facts.issuer === "King Fahad Medical City", "Fire Response issuer is detected");
  check(fireResponse.facts.completionDate === "2026-09-21", "Compact completion date is parsed generically");
  check(fireResponse.facts.printedExpiryDate === "2027-09-21" && fireResponse.facts.expiryDate === "2027-09-21", "Printed Fire Response expiry is extracted");
  check(fireResponse.facts.expirySource === "printed", "Printed Fire Response expiry is never replaced by a derived date");
  check(fireResponse.internalAutoApprovalEligible === true && fireResponse.reviewReasonCodes.length === 0, "Complete Fire Response evidence is eligible for internal auto approval");


  const productionFireText = "CERTIFICATE Awarded to Alaa Mohammed A Alnaji ID# 020496 For Successful Completio n of the Fire Response Plan Offered by Environmental Safety Administration held on ( 21 September 2026 ) At King Fahad Medical City (KFMC) , Riyadh. 2026 - 75209 Expiration date: 2027 - 09 - 21 Eng. Abdullah Al Eid Director of Environmental Safety Administration of King Fahd Medical City, Riyadh.";
  const productionFireFacts = intelligence.buildDocumentFacts({
    text: productionFireText,
    requirement: catalog[1],
    catalog,
    expectedEmployee: { employeeId: "20496", employeeName: "Alaa Mohammed Alnaji" },
  });
  check(productionFireFacts.holderName === "Alaa Mohammed A Alnaji" && productionFireFacts.employeeIdMatched === true, "Production-shaped Fire Response text resolves holder and employee reference");
  check(productionFireFacts.completionDate === "2026-09-21", "Production-shaped Fire Response text resolves the parenthesized completion date");
  check(productionFireFacts.printedExpiryDate === "2027-09-21" && productionFireFacts.expirySource === "printed", "Production-shaped PDF.js spacing preserves printed expiry provenance");
  const productionFireDecision = intelligence.evaluateInternalAutoApproval({ requirement: catalog[1], facts: productionFireFacts, textAvailable: true, pageCountVerified: true, duplicate: false, extractionMethod: "native_pdf_text", ocrConfidence: null });
  check(productionFireDecision.eligible === true, "Production-shaped Fire Response text is cleanly auto-approval eligible when not a duplicate");

  check(fs.existsSync(REAL_FIRE_RESPONSE_FIXTURE), "The real Fire Response PDF regression fixture is available");
  const realFireResponse = await intelligence.analyzePersonnelDocument({
    buffer: fs.readFileSync(REAL_FIRE_RESPONSE_FIXTURE),
    detectedFamily: "pdf",
    requirement: catalog[1],
    catalog,
    expectedEmployee: { employeeId: "20496", employeeName: "Alaa Mohammed Alnaji" },
    maxPages: 1,
    ocrProvider: async () => { throw new Error("OCR must not run when the real Fire Response native text resolves required facts"); },
    rasterProvider: async () => { throw new Error("Rasterization must not run when the real Fire Response native text resolves required facts"); },
  });
  check(realFireResponse.facts.completionDate === "2026-09-21", "Real Fire Response bytes resolve the printed completion date through the production parser");
  check(realFireResponse.facts.printedExpiryDate === "2027-09-21" && realFireResponse.facts.expiryDate === "2027-09-21", "Real Fire Response bytes resolve the printed expiry through the production parser");
  check(realFireResponse.facts.expirySource === "printed", "Real Fire Response bytes preserve printed provenance");
  checkEligible(realFireResponse, "Real Fire Response bytes remain cleanly eligible for internal auto approval");

  const nativeNeedsAugmentation = await intelligence.analyzePersonnelDocument({
    buffer: buildPdf([[
      "Fire Response Plan",
      "Employee ID: 020496",
      "Issuer: King Fahad Medical City",
      "This native text layer is readable and long enough but its required expiry field is missing from extraction",
    ]]),
    detectedFamily: "pdf",
    requirement: catalog[1],
    catalog,
    expectedEmployee: { employeeId: "20496", employeeName: "Alaa Mohammed Alnaji" },
    maxPages: 1,
    ocrProvider: async () => ({ text: productionFireText, confidence: 0.97 }),
    rasterProvider: fakeRasterProvider,
  });
  check(nativeNeedsAugmentation.extractionMethod === "native_pdf_text_plus_ocr" && nativeNeedsAugmentation.ocrUsed === true, "Readable native text with missing required facts gets one evidence-aware OCR augmentation");
  check(nativeNeedsAugmentation.facts.expiryDate === "2027-09-21" && nativeNeedsAugmentation.internalAutoApprovalEligible === true, "Evidence-aware OCR can fill a real missing required fact without forcing review");

  const lowConfidenceAugmentation = await intelligence.analyzePersonnelDocument({
    buffer: buildPdf([[
      "Fire Response Plan",
      "Employee ID: 020496",
      "Issuer: King Fahad Medical City",
      "This native text layer is readable and long enough but its required expiry field is missing from extraction",
    ]]),
    detectedFamily: "pdf",
    requirement: catalog[1],
    catalog,
    expectedEmployee: { employeeId: "20496", employeeName: "Alaa Mohammed Alnaji" },
    maxPages: 1,
    ocrProvider: async () => ({ text: productionFireText, confidence: 0.61 }),
    rasterProvider: fakeRasterProvider,
  });
  check(lowConfidenceAugmentation.internalAutoApprovalEligible === false && lowConfidenceAugmentation.reviewReasonCodes.includes("ocr_low_confidence"), "Low-confidence evidence augmentation stays in human review");

  const conflictingAugmentation = await intelligence.analyzePersonnelDocument({
    buffer: buildPdf([[
      "Fire Response Plan",
      "Employee ID: 020496",
      "Issuer: King Fahad Medical City",
      "This native text layer is readable but its required expiry field is missing",
    ]]),
    detectedFamily: "pdf",
    requirement: catalog[1],
    catalog,
    expectedEmployee: { employeeId: "20496", employeeName: "Alaa Mohammed Alnaji" },
    maxPages: 1,
    ocrProvider: async () => ({
      text: "Fire Response Plan Awarded to Another Person ID# 099999 Issuer: Another Hospital Expiration date: 2027-09-21",
      confidence: 0.98,
    }),
    rasterProvider: fakeRasterProvider,
  });
  check(conflictingAugmentation.internalAutoApprovalEligible === false && conflictingAugmentation.reviewReasonCodes.includes("employee_identity_ambiguous"), "Conflicting native and OCR identity evidence cannot auto approve");

  const separatedConflictFacts = {
    ...productionFireFacts,
    identityConflict: false,
    certificateTypeConflict: true,
    issuerConflict: true,
  };
  const separatedConflictDecision = intelligence.evaluateInternalAutoApproval({
    requirement: catalog[1],
    facts: separatedConflictFacts,
    textAvailable: true,
    pageCountVerified: true,
    duplicate: false,
    extractionMethod: "native_pdf_text_plus_ocr",
    ocrConfidence: 0.98,
  });
  check(separatedConflictDecision.codes.includes("credential_type_ambiguous") && separatedConflictDecision.codes.includes("issuer_unconfirmed") && !separatedConflictDecision.codes.includes("employee_identity_ambiguous"), "Type and issuer conflicts remain distinct structured review reasons");

  const bilingualFacts = intelligence.buildDocumentFacts({
    text: "Fire Response Plan \u0627\u0633\u0645 \u0627\u0644\u0645\u0648\u0638\u0641: \u0639\u0644\u064a \u0635\u0627\u0644\u062d Employee ID: 020496 Issuer: King Fahad Medical City Expiration date: 2027-09-21",
    requirement: catalog[1],
    catalog,
    expectedEmployee: { employeeId: "20496", employeeName: "Ali Saleh" },
  });
  check(bilingualFacts.nameMatched === true && bilingualFacts.nameMatchMode === "bilingual_transliteration" && bilingualFacts.nameMatchBasis === "arabic_latin_transliteration", "Bilingual holder matching stores mode and machine-safe basis");
  const bilingualDecision = intelligence.evaluateInternalAutoApproval({ requirement: catalog[1], facts: bilingualFacts, textAvailable: true, pageCountVerified: true, duplicate: false });
  check(bilingualDecision.eligible === true, "Bilingual name evidence may support approval when the employee reference also matches");
  const bilingualWithoutId = { ...bilingualFacts, employeeReference: "", employeeReferenceNormalized: "", employeeIdMatched: null };
  const bilingualWithoutIdDecision = intelligence.evaluateInternalAutoApproval({ requirement: catalog[1], facts: bilingualWithoutId, textAvailable: true, pageCountVerified: true, duplicate: false });
  check(bilingualWithoutIdDecision.eligible === false && bilingualWithoutIdDecision.codes.includes("employee_name_approximate_only") && bilingualWithoutIdDecision.codes.includes("employee_id_missing"), "Bilingual transliteration alone cannot auto approve identity");

  const blsFacts = intelligence.buildDocumentFacts({
    text: "BLS Provider Certificate Employee Name: Test User Employee ID: 001306 Issuer: Saudi Heart Association Issue Date: 21/09/2026",
    requirement: catalog[2],
    catalog,
    expectedEmployee: { employeeId: "1306", employeeName: "Test User" },
  });
  check(blsFacts.expiryDate === "" && blsFacts.expirySource === "", "Life Support expiry is never derived from issue date");

  const scfhsFacts = intelligence.buildDocumentFacts({
    text: "SCFHS License Employee Name: Test User Employee ID: 001306 Issuer: Saudi Commission for Health Specialties Issue Date: 21/09/2026",
    requirement: catalog[3],
    catalog,
    expectedEmployee: { employeeId: "1306", employeeName: "Test User" },
  });
  check(scfhsFacts.expiryDate === "", "SCFHS expiry is never derived from issue date");

  const insurancePrinted = intelligence.buildDocumentFacts({
    text: "Medical Malpractice Insurance Employee Name: Test User Employee ID: 001306 Issuer: Safe Insurance Policy Number: POL-7788 Effective Date: 21/09/2026 Policy Expiry: 20/09/2027",
    requirement: catalog[4],
    catalog,
    expectedEmployee: { employeeId: "1306", employeeName: "Test User" },
  });
  check(insurancePrinted.expiryDate === "2027-09-20" && insurancePrinted.expirySource === "printed", "Insurance uses the printed policy expiry");
  check(insurancePrinted.policyNumber === "POL-7788", "Insurance policy number is extracted");
  const insuranceDecision = intelligence.evaluateInternalAutoApproval({
    requirement: catalog[4],
    facts: insurancePrinted,
    textAvailable: true,
    pageCountVerified: true,
    duplicate: false,
    extractionMethod: "native_pdf_text",
    ocrConfidence: null,
  });
  check(insuranceDecision.eligible === true, "Complete Medical Malpractice Insurance evidence is not forced to manual review");

  const insuranceLayoutText = "SCHEDULE MEDICAL MALPRACTICE INSURANCE POLICY NO 617107570 Policy 15-Sep-2026 Issuance Date As per MALATH standard Medical Malpractice Policy Wordings AFNAN ALI A Full Name ALATYAH National ID / Iqama ID 1091747301 Period of from 01-Oct-2026 Insurance To 30-Sep-2027 inception date of insurance coverage 01-Oct-2026";
  const insuranceLayoutFacts = intelligence.buildDocumentFacts({
    text: insuranceLayoutText,
    requirement: catalog[4],
    catalog,
    expectedEmployee: { employeeId: "", employeeName: "AFNAN ALI A ALATYAH" },
  });
  check(insuranceLayoutFacts.holderName === "AFNAN ALI A ALATYAH" && insuranceLayoutFacts.nameMatched === true, "Table-order Medical Malpractice text resolves the holder around a displaced Full Name label");
  check(insuranceLayoutFacts.policyNumber === "617107570", "Table-order Medical Malpractice text resolves the policy number without a colon");
  check(insuranceLayoutFacts.issueDate === "2026-09-15" && insuranceLayoutFacts.effectiveDate === "2026-10-01", "Table-order Medical Malpractice text resolves issuance and coverage start dates");
  check(insuranceLayoutFacts.expiryDate === "2027-09-30" && insuranceLayoutFacts.expirySource === "printed", "Table-order Medical Malpractice text resolves the real policy end date without deriving one year");
  check(insuranceLayoutFacts.issuer === "MALATH" && insuranceLayoutFacts.insurer === "MALATH", "Medical Malpractice insurer evidence is retained as structured document data");

  check(fs.existsSync(REAL_MALPRACTICE_FIXTURE), "The real Medical Malpractice PDF regression fixture is available");
  const realMalpractice = await intelligence.analyzePersonnelDocument({
    buffer: fs.readFileSync(REAL_MALPRACTICE_FIXTURE),
    detectedFamily: "pdf",
    requirement: catalog[4],
    catalog,
    expectedEmployee: { employeeId: "", employeeName: "AFNAN ALI A ALATYAH" },
    maxPages: 5,
    ocrProvider: async () => ({
      text: "SCHEDULE MEDICAL MALPRACTICE INSURANCE POLICY NO 617107570 Policy Issuance Date 15-Sep-2026 Full Name AFNAN ALI A ALATYAH Insurer MALATH Period of Insurance from 01-Oct-2026 To 30-Sep-2027",
      confidence: 0.97,
    }),
    rasterProvider: fakeRasterProvider,
  });
  check(realMalpractice.pageCount === 2 && realMalpractice.facts.policyNumber === "617107570", "Real multi-page Medical Malpractice bytes keep the actual page count and policy number");
  check(realMalpractice.facts.effectiveDate === "2026-10-01" && realMalpractice.facts.expiryDate === "2027-09-30", "Real Medical Malpractice bytes resolve coverage start and policy expiry");
  check(realMalpractice.facts.expirySource === "printed", "Real Medical Malpractice bytes preserve printed expiry provenance");
  checkEligible(realMalpractice, "Complete real Medical Malpractice evidence can remain eligible for internal auto approval");
  const insuranceMissing = intelligence.buildDocumentFacts({
    text: "Medical Malpractice Insurance Employee Name: Test User Employee ID: 001306 Issuer: Safe Insurance Issue Date: 21/09/2026",
    requirement: catalog[4],
    catalog,
    expectedEmployee: { employeeId: "1306", employeeName: "Test User" },
  });
  check(insuranceMissing.expiryDate === "", "Insurance without policy expiry remains review-based");

  const unrelatedRangeFacts = intelligence.buildDocumentFacts({
    text: "Fire Response Plan Employee Name: Test User Employee ID: 020496 Issuer: King Fahad Medical City Training window from 21/09/2026 to 30/09/2026",
    requirement: catalog[1],
    catalog,
    expectedEmployee: { employeeId: "20496", employeeName: "Test User" },
  });
  check(unrelatedRangeFacts.printedExpiryDate === "" && unrelatedRangeFacts.expiryDate === "", "A generic non-insurance date range is never misclassified as a printed credential expiry");

  const kfmcFacts = intelligence.buildDocumentFacts({
    text: "KFMC ID Employee Name: Test User Employee ID: 001306 Issuer: King Fahad Medical City Issue Date: 21/09/2026",
    requirement: catalog[5],
    catalog,
    expectedEmployee: { employeeId: "1306", employeeName: "Test User" },
  });
  check(kfmcFacts.expiryDate === "", "KFMC ID does not derive expiry from issue date");
  const nationalFacts = intelligence.buildDocumentFacts({
    text: "National ID Employee Name: Test User Employee ID: 001306 Issue Date: 21/09/2026",
    requirement: { key: "national_id", displayName: "National ID", enabled: true, expiryRequired: true },
    catalog: [...catalog, { key: "national_id", displayName: "National ID", enabled: true }],
    expectedEmployee: { employeeId: "1306", employeeName: "Test User" },
  });
  check(nationalFacts.expiryDate === "", "National ID remains outside PDF-derived expiry flow");

  const mismatch = intelligence.buildDocumentFacts({
    text: "ISBAR Online Competency Employee Name: Another Person Employee ID: 099999 Issuer: King Fahad Medical City Completion Date: 21/09/2026",
    requirement: catalog[0],
    catalog,
    expectedEmployee: { employeeId: "14978", employeeName: "Tahani Aqeel Dally Al Enizy" },
  });
  check(mismatch.employeeIdMatched === false && mismatch.nameMatched === false, "Employee identity mismatch is detected");
  const mismatchDecision = intelligence.evaluateInternalAutoApproval({ requirement: catalog[0], facts: mismatch, textAvailable: true, pageCountVerified: true, duplicate: false });
  check(mismatchDecision.eligible === false, "Employee mismatch cannot auto approve");

  const ambiguous = intelligence.detectCertificateType("ISBAR Online Competency and Fire Response Certificate", catalog, "isbar_certificate");
  check(ambiguous.ambiguous === true && ambiguous.matched === false, "Ambiguous certificate evidence requires review");
  const duplicateDecision = intelligence.evaluateInternalAutoApproval({ requirement: catalog[0], facts: isbar.facts, textAvailable: true, pageCountVerified: true, duplicate: true });
  check(duplicateDecision.eligible === false && duplicateDecision.reasons.some((value) => value.includes("already submitted")), "Duplicate documents cannot auto approve");

  const imageOnlyPdf = buildPdf([[" "]]);
  const ocrFallback = await intelligence.analyzePersonnelDocument({
    buffer: imageOnlyPdf,
    detectedFamily: "pdf",
    requirement: catalog[0],
    catalog,
    expectedEmployee: { employeeId: "14978", employeeName: "Tahani Aqeel Dally Al Enizy" },
    maxPages: 1,
    ocrProvider: async () => ({ text: isbarText.join(" "), confidence: 0.97 }),
    rasterProvider: fakeRasterProvider,
  });
  check(ocrFallback.extractionMethod === "ocr_fallback" && ocrFallback.ocrUsed === true, "Scanned PDF uses OCR fallback only when native text is insufficient");
  check(ocrFallback.internalAutoApprovalEligible === true, "Strong consistent OCR evidence remains eligible for auto approval");
  const lowConfidenceOcr = await intelligence.analyzePersonnelDocument({
    buffer: imageOnlyPdf,
    detectedFamily: "pdf",
    requirement: catalog[0],
    catalog,
    expectedEmployee: { employeeId: "14978", employeeName: "Tahani Aqeel Dally Al Enizy" },
    maxPages: 1,
    ocrProvider: async () => ({ text: isbarText.join(" "), confidence: 0.62 }),
    rasterProvider: fakeRasterProvider,
  });
  check(lowConfidenceOcr.internalAutoApprovalEligible === false && lowConfidenceOcr.reviewReasonCodes.includes("ocr_low_confidence"), "Low-confidence OCR remains review-based with a structured reason");

  await assert.rejects(() => intelligence.analyzePdf({ buffer: Buffer.from("%PDF-1.4\nnot-a-pdf"), maxPages: 1, ocrProvider: async () => "" }));
  assertions += 1;
  console.log(`PASS ${assertions}: Malformed PDF is rejected`);
  await assert.rejects(() => intelligence.analyzePdf({ buffer: Buffer.from("%PDF-1.4\n/Encrypt 9 0 R\n%%EOF"), maxPages: 1, ocrProvider: async () => "" }), /pdf_password_protected/);
  assertions += 1;
  console.log(`PASS ${assertions}: Encrypted PDF is rejected`);

  const twoPage = buildPdf([["Page one valid native text for DutySync certificate review"], ["Page two valid native text for DutySync certificate review"]]);
  await assert.rejects(() => intelligence.analyzePdf({ buffer: twoPage, maxPages: 1, ocrProvider: async () => "" }), /pdf_page_limit_exceeded/);
  assertions += 1;
  console.log(`PASS ${assertions}: Standard certificate rejects more than one page`);
  const fivePage = buildPdf(Array.from({ length: 5 }, (_, index) => [`Insurance page ${index + 1} contains valid native document text`]));
  const fiveResult = await intelligence.analyzePdf({ buffer: fivePage, maxPages: 5, ocrProvider: async () => "" });
  check(fiveResult.pageCount === 5 && fiveResult.previewPages.length === 0, "Insurance accepts five pages without coupling intelligence to preview rendering");
  const sixPage = buildPdf(Array.from({ length: 6 }, (_, index) => [`Insurance page ${index + 1} contains valid native document text`]));
  await assert.rejects(() => intelligence.analyzePdf({ buffer: sixPage, maxPages: 5, ocrProvider: async () => "" }), /pdf_page_limit_exceeded/);
  assertions += 1;
  console.log(`PASS ${assertions}: Insurance rejects more than five pages`);

  const fiveMbLimit = 5 * 1024 * 1024;
  const submissionModule = require(path.join(ROOT, "functions", "personnelSubmission"));
  assert.throws(() => submissionModule.decodeSubmissionBase64(Buffer.alloc(fiveMbLimit + 1).toString("base64")), /invalid_file/);
  assertions += 1;
  console.log(`PASS ${assertions}: Files larger than 5 MB are rejected`);

  const viewerSource = fs.readFileSync(path.join(ROOT, "app", "PersonnelDocumentViewer.tsx"), "utf8");
  const employeeScreen = fs.readFileSync(path.join(ROOT, "app", "PersonnelFileScreen.tsx"), "utf8");
  const controlScreen = fs.readFileSync(path.join(ROOT, "app", "StaffPersonnelFileLookupScreen.tsx"), "utf8");
  const submissionSource = fs.readFileSync(path.join(ROOT, "functions", "personnelSubmission.js"), "utf8");
  const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  check(viewerSource.includes("PersonnelDocumentViewer") && viewerSource.includes("loadPreview"), "In-app viewer uses private preview pages");
  check(viewerSource.includes("Print.printAsync") && viewerSource.includes("Sharing.shareAsync"), "Print and Share remain explicit viewer actions");
  check(employeeScreen.includes("loadMyPersonnelSubmissionPreview") && controlScreen.includes("loadPersonnelSubmissionPreview"), "Employee and reviewer surfaces use the real preview callable path");
  check(!controlScreen.includes("openPersonnelPdfEvidence"), "View PDF no longer opens the system share sheet");
  check(submissionSource.includes("personnel_submission_auto_approved") && submissionSource.includes("documentDetails"), "Auto approval promotes canonical records with document details and audit");
  check(submissionSource.includes("personnel_submission_auto_rejected") && submissionSource.includes("officialVerificationDisposition"), "Authoritative official failures reject without entering the human review queue");
  check(submissionSource.includes("previewStatus: detected.family === \"pdf\" ? \"pending\""), "PDF upload records preview work without rendering during intelligence");
  check(submissionSource.includes("previewPages: []"), "Submission intelligence stores no rendered page payload");
  check(employeeScreen.includes("entry.storageAvailable === false"), "Approved legacy PDFs remain reachable before a preview exists");
  const intelligenceSource = fs.readFileSync(path.join(ROOT, "functions", "personnelDocumentIntelligence.js"), "utf8");
  check(!intelligenceSource.includes('require("@napi-rs/canvas")'), "Document Intelligence does not load the native PDF renderer in-process");
  check(intelligenceSource.includes("native_pdf_text_plus_ocr") && intelligenceSource.includes("evidenceGapsForOcr"), "Document Intelligence uses evidence-aware OCR only when native facts are incomplete");
  check(intelligenceSource.includes("rasterProvider = renderPdfPagesIsolated") && intelligenceSource.includes("rasterProvider({ buffer, maxPages, scale: 2 })"), "OCR rasterization stays isolated by default while remaining dependency-injectable for regression tests");
  check(!fs.readFileSync(path.join(ROOT, "functions", "personnelDocumentIntelligence.js"), "utf8").includes("document.destroy()"), "PDF lifecycle does not call unsupported document.destroy()");
  check(!packageJson.dependencies["react-native-pdf"] && !packageJson.dependencies["react-native-webview"], "No new mobile PDF or WebView dependency is introduced");

  console.log(`\nPersonnel Document Intelligence smoke: PASS (${assertions} assertions)`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
