const XLSX = require("xlsx");

const PERSONNEL_FILE_ALIASES = new Set([
  "pf",
  "personnelfile",
  "personnelfiles",
  "personalfile",
  "personalfiles",
  "files",
  "personnelfilesxlsx",
  "personnelfilexlsx",
  "personalfilesxlsx",
  "personalfilexlsx",
]);

const COLUMN_ALIASES = {
  employeeId: [
    "KFMC ID",
    "KFMCID",
    "Employee ID",
    "Emp ID",
    "Badge",
    "Badge ID",
    "Staff ID",
    "ID",
  ],
  staffName: [
    "Staff Name",
    "Employee Name",
    "Name",
    "Full Name",
  ],
  certificate: [
    "Certificate",
    "Certificate Name",
    "Requirement",
    "Course",
    "Training",
  ],
  expiryDate: [
    "Expiry Date",
    "Expiration Date",
    "Expire Date",
    "Valid Until",
    "Valid To",
  ],
  status: [
    "Status",
    "Certificate Status",
  ],
  bookingDate: [
    "Booking Date",
    "Booked Date",
    "Booking",
  ],
  itemType: [
    "Item Type",
    "Type",
  ],
  lineManager1: [
    "Line Manager1",
    "Line Manager 1",
    "Line Manager",
    "Manager 1",
  ],
  lineManager2: [
    "Line Manager2",
    "Line Manager 2",
    "Manager 2",
  ],
};

const PERSONNEL_FILE_INVALID_MESSAGE = "Invalid Personnel Files.xlsx. Please upload the official Personnel file.";
const REQUIRED_COLUMNS = ["employeeId", "staffName", "certificate", "expiryDate"];

const PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS = {
  bls_certificate: true,
  acls_certificate: true,
  pals_certificate: true,
  nrp_certificate: true,
  scfhs_license: true,
  medical_malpractice_insurance: true,
  fire_response_certificate: true,
  disaster_management_certificate: true,
  basic_infection_control_skills_license_bicsl: true,
  cyber_security_certificate: false,
  isbar_certificate: false,
  basic_radiation_safety_certificate: false,
  bg_machine_certificate: false,
  kfmc_id: false,
};

const DEFAULT_SETTINGS = {
  enabled: false,
  employeeHomeCardEnabled: true,
  legacyImportEnabled: true,
  enforcement: {
    enabled: false,
    blockSwap: false,
    blockDaysOff: false,
    blockBooking: false,
  },
  rules: {
    expiredBlocks: true,
    missingRequiredBlocks: true,
    nearlyExpiredBlocks: false,
    bookedDoesNotBlock: true,
  },
  blockingCertificateKeys: PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS,
};

function normalizeFileAlias(value) {
  const base = String(value || "")
    .split(/[\\/]/)
    .pop()
    .replace(/\.[^.]+$/, "");
  return base.toLowerCase().replace(/[^a-z0-9]+/g, "").trim();
}

function isPersonnelFileName(fileName) {
  return PERSONNEL_FILE_ALIASES.has(normalizeFileAlias(fileName));
}

function normalizeEmployeeId(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const digitsOnly = raw.replace(/[^0-9]/g, "");
  if (digitsOnly) return digitsOnly.replace(/^0+/, "") || "0";
  return raw.replace(/\s+/g, "").toUpperCase();
}

function normalizeHeaderToken(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function normalizeCellText(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function isRowEmpty(row) {
  return !Array.isArray(row) || row.every((cell) => !normalizeCellText(cell));
}

function getHeaderMatch(cellValue, aliases) {
  const token = normalizeHeaderToken(cellValue);
  if (!token) return "";
  for (const alias of aliases) {
    if (token === normalizeHeaderToken(alias)) return alias;
  }
  return "";
}

function detectHeaderCandidate(row) {
  const columns = {};
  const normalizedHeaders = [];

  (row || []).forEach((cell, index) => {
    const label = normalizeCellText(cell);
    const token = normalizeHeaderToken(label);
    if (!token) return;
    normalizedHeaders.push(token);

    Object.entries(COLUMN_ALIASES).forEach(([key, aliases]) => {
      if (columns[key]) return;
      const matchedAlias = getHeaderMatch(label, aliases);
      if (matchedAlias) {
        columns[key] = {
          index,
          header: label,
          alias: matchedAlias,
          normalized: token,
        };
      }
    });
  });

  const requiredHits = REQUIRED_COLUMNS.filter((key) => !!columns[key]).length;
  const optionalHits = Object.keys(columns).length - requiredHits;

  return {
    columns,
    normalizedHeaders: Array.from(new Set(normalizedHeaders)),
    requiredHits,
    optionalHits,
    isValid: requiredHits === REQUIRED_COLUMNS.length,
    score: requiredHits * 100 + optionalHits,
  };
}

function previewRows(rows, count = 5) {
  return (rows || []).slice(0, count).map((row) => (Array.isArray(row) ? row.slice(0, 12) : row));
}

function toIsoDate(value) {
  if (!value && value !== 0) return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const date = new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d));
      return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
    }
  }
  const raw = String(value || "").trim();
  if (!raw) return "";

  const parsedDate = new Date(raw);
  if (!Number.isNaN(parsedDate.getTime())) return parsedDate.toISOString().slice(0, 10);

  const parts = raw.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (parts) {
    const day = Number(parts[1]);
    const month = Number(parts[2]) - 1;
    const year = Number(parts[3].length === 2 ? `20${parts[3]}` : parts[3]);
    const date = new Date(Date.UTC(year, month, day));
    if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
  }

  return "";
}

function normalizeStatus(value, expiryDate, bookingDate) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw.includes("book")) return "Booked";
  if (raw.includes("near") || raw.includes("soon") || raw.includes("expiring")) return "Nearly Expired";
  if (raw.includes("active") || raw.includes("valid") || raw.includes("complete") || raw.includes("done")) return "Active";
  if (raw.includes("missing") || raw.includes("required")) return "Missing Required";
  if (raw.includes("expir")) return "Expired";
  if (bookingDate) return "Booked";
  if (expiryDate) {
    const expiryMs = new Date(`${expiryDate}T00:00:00`).getTime();
    if (!Number.isNaN(expiryMs) && expiryMs < Date.now()) return "Expired";
  }
  return raw ? normalizeCellText(value) : "Unknown";
}

function normalizePersonnelStatusForLogic(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw.includes("book")) return "booked";
  if (raw.includes("near") || raw.includes("soon") || raw.includes("expiring")) return "nearly_expired";
  if (raw.includes("active") || raw.includes("valid") || raw.includes("complete") || raw.includes("done")) return "active";
  if (raw.includes("missing") || raw.includes("required")) return "missing_required";
  if (raw.includes("expir")) return "expired";
  return raw.replace(/[^a-z0-9]+/g, "_");
}

function certificateKey(value) {
  return String(value || "certificate")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "certificate";
}

function getRowValue(row, columnInfo) {
  if (!columnInfo) return "";
  return row[columnInfo.index];
}

function buildPersonnelItem(row, detectedColumns, settings) {
  const certificateName = normalizeCellText(getRowValue(row, detectedColumns.certificate));
  const expiryDate = toIsoDate(getRowValue(row, detectedColumns.expiryDate));
  const bookingDate = toIsoDate(getRowValue(row, detectedColumns.bookingDate));
  const status = normalizeStatus(getRowValue(row, detectedColumns.status), expiryDate, bookingDate);
  const key = certificateKey(certificateName || getRowValue(row, detectedColumns.itemType) || "certificate");
  const isBlockingCertificate = settings.blockingCertificateKeys[key] !== false;
  const normalizedStatus = normalizePersonnelStatusForLogic(status);
  const blocksSwap = isBlockingCertificate
    && (normalizedStatus === "expired" ? settings.rules.expiredBlocks : true)
    && (normalizedStatus === "missing_required" ? settings.rules.missingRequiredBlocks : true)
    && (normalizedStatus === "nearly_expired" ? settings.rules.nearlyExpiredBlocks : true)
    && !(normalizedStatus === "booked" && bookingDate && settings.rules.bookedDoesNotBlock);

  return {
    certificateKey: key,
    certificateName: certificateName || key,
    certificate: certificateName || key,
    status,
    employeeVisibleStatus: status,
    expiryDate: expiryDate || null,
    bookingDate: bookingDate || null,
    itemType: normalizeCellText(getRowValue(row, detectedColumns.itemType)) || "Certificate",
    required: normalizedStatus === "missing_required",
    blocksSwap,
    blocksDaysOff: blocksSwap,
    blocksBooking: blocksSwap,
  };
}

function itemStatusPriority(item) {
  const status = normalizePersonnelStatusForLogic(item.status || item.employeeVisibleStatus);
  if (status === "active") return 5;
  if (status === "nearly_expired") return 4;
  if (status === "booked" && item.bookingDate) return 3;
  if (status === "expired") return 2;
  if (status === "missing_required") return 1;
  return 0;
}

function itemDateScore(value) {
  if (!value) return 0;
  const ms = new Date(`${value}T00:00:00`).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function comparePersonnelItems(candidate, current) {
  const candidatePriority = itemStatusPriority(candidate);
  const currentPriority = itemStatusPriority(current);
  if (candidatePriority !== currentPriority) return candidatePriority - currentPriority;

  const candidateExpiry = itemDateScore(candidate.expiryDate);
  const currentExpiry = itemDateScore(current.expiryDate);
  if (candidateExpiry !== currentExpiry) return candidateExpiry - currentExpiry;

  const candidateBooking = itemDateScore(candidate.bookingDate);
  const currentBooking = itemDateScore(current.bookingDate);
  if (candidateBooking !== currentBooking) return candidateBooking - currentBooking;

  return 0;
}

function consolidatePersonnelItems(items) {
  const byCertificate = new Map();
  for (const item of items) {
    const key = item.certificateKey || certificateKey(item.certificateName || item.certificate || "certificate");
    const normalized = { ...item, certificateKey: key };
    const current = byCertificate.get(key);
    if (!current || comparePersonnelItems(normalized, current) > 0) {
      byCertificate.set(key, normalized);
    }
  }

  return Array.from(byCertificate.values()).sort((a, b) =>
    String(a.certificateName || a.certificateKey || "").localeCompare(String(b.certificateName || b.certificateKey || ""))
  );
}

function summarizeConsolidatedItems(items, settings) {
  const summary = {
    totalRecords: items.length,
    active: 0,
    nearlyExpired: 0,
    expired: 0,
    booked: 0,
    missingRequired: 0,
    actionNeeded: 0,
    blockingIssues: 0,
    compliant: true,
  };
  const blockingReasons = [];

  items.forEach((item) => {
    const status = normalizePersonnelStatusForLogic(item.status || item.employeeVisibleStatus);
    if (status === "active") summary.active += 1;
    if (status === "nearly_expired") {
      summary.nearlyExpired += 1;
      summary.actionNeeded += 1;
    }
    if (status === "expired") {
      summary.expired += 1;
      summary.actionNeeded += 1;
    }
    if (status === "booked") summary.booked += 1;
    if (status === "missing_required") {
      summary.missingRequired += 1;
      summary.actionNeeded += 1;
    }

    const blockingCertificate = settings.blockingCertificateKeys[item.certificateKey] !== false;
    const isBookedSafe = status === "booked" && !!item.bookingDate && settings.rules.bookedDoesNotBlock;
    const blocks =
      blockingCertificate
      && !isBookedSafe
      && (
        (status === "expired" && settings.rules.expiredBlocks)
        || (status === "missing_required" && settings.rules.missingRequiredBlocks)
        || (status === "nearly_expired" && settings.rules.nearlyExpiredBlocks)
      );

    if (blocks) {
      summary.blockingIssues += 1;
      blockingReasons.push(`${status}_${item.certificateKey}`);
    }
  });

  summary.compliant = summary.blockingIssues === 0;

  return {
    summary,
    restrictions: {
      canRequestSwap: summary.blockingIssues === 0,
      canRequestDaysOff: summary.blockingIssues === 0,
      canRequestBooking: settings.enforcement.blockBooking ? summary.blockingIssues === 0 : true,
      blockingReasons,
    },
  };
}

function normalizePersonnelSettings(raw) {
  return {
    enabled: typeof raw?.enabled === "boolean" ? raw.enabled : DEFAULT_SETTINGS.enabled,
    employeeHomeCardEnabled: typeof raw?.employeeHomeCardEnabled === "boolean"
      ? raw.employeeHomeCardEnabled
      : DEFAULT_SETTINGS.employeeHomeCardEnabled,
    legacyImportEnabled: raw?.legacyImportEnabled !== false,
    enforcement: {
      enabled: typeof raw?.enforcement?.enabled === "boolean" ? raw.enforcement.enabled : DEFAULT_SETTINGS.enforcement.enabled,
      blockSwap: typeof raw?.enforcement?.blockSwap === "boolean" ? raw.enforcement.blockSwap : DEFAULT_SETTINGS.enforcement.blockSwap,
      blockDaysOff: typeof raw?.enforcement?.blockDaysOff === "boolean" ? raw.enforcement.blockDaysOff : DEFAULT_SETTINGS.enforcement.blockDaysOff,
      blockBooking: typeof raw?.enforcement?.blockBooking === "boolean" ? raw.enforcement.blockBooking : DEFAULT_SETTINGS.enforcement.blockBooking,
    },
    rules: {
      expiredBlocks: typeof raw?.rules?.expiredBlocks === "boolean" ? raw.rules.expiredBlocks : DEFAULT_SETTINGS.rules.expiredBlocks,
      missingRequiredBlocks: typeof raw?.rules?.missingRequiredBlocks === "boolean" ? raw.rules.missingRequiredBlocks : DEFAULT_SETTINGS.rules.missingRequiredBlocks,
      nearlyExpiredBlocks: typeof raw?.rules?.nearlyExpiredBlocks === "boolean" ? raw.rules.nearlyExpiredBlocks : DEFAULT_SETTINGS.rules.nearlyExpiredBlocks,
      bookedDoesNotBlock: typeof raw?.rules?.bookedDoesNotBlock === "boolean" ? raw.rules.bookedDoesNotBlock : DEFAULT_SETTINGS.rules.bookedDoesNotBlock,
    },
    blockingCertificateKeys: {
      ...PERSONNEL_BLOCKING_CERTIFICATE_DEFAULTS,
      ...(raw?.blockingCertificateKeys || {}),
    },
  };
}

function analyzeSheetForPersonnelFile(sheetName, sheet) {
  const matrix = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    defval: "",
    raw: false,
    blankrows: false,
  });
  const firstTwentyRows = matrix.slice(0, 20);
  const candidates = [];

  firstTwentyRows.forEach((row, rowIndex) => {
    if (isRowEmpty(row)) return;
    const detection = detectHeaderCandidate(row);
    candidates.push({
      rowIndex,
      columns: detection.columns,
      normalizedHeaders: detection.normalizedHeaders,
      requiredHits: detection.requiredHits,
      optionalHits: detection.optionalHits,
      isValid: detection.isValid,
      score: detection.score,
      rowPreview: row.slice(0, 20),
    });
  });

  const bestCandidate = candidates.sort((a, b) => b.score - a.score || a.rowIndex - b.rowIndex)[0] || null;
  if (!bestCandidate || !bestCandidate.isValid) {
    return {
      sheetName,
      sheetRef: sheet["!ref"] || "",
      previewRows: previewRows(matrix),
      headerRowIndex: bestCandidate ? bestCandidate.rowIndex : -1,
      detectedColumns: bestCandidate ? bestCandidate.columns : {},
      normalizedHeaders: bestCandidate ? bestCandidate.normalizedHeaders : [],
      validRowCount: 0,
      rowsAfterHeader: 0,
      isValid: false,
      score: bestCandidate ? bestCandidate.score : 0,
      reason: "Required headers were not found together within the first 20 rows.",
      matrix,
    };
  }

  const rowsAfterHeader = matrix.slice(bestCandidate.rowIndex + 1);
  let validRowCount = 0;
  rowsAfterHeader.forEach((row) => {
    if (isRowEmpty(row)) return;
    const employeeIdNormalized = normalizeEmployeeId(getRowValue(row, bestCandidate.columns.employeeId));
    const certificateName = normalizeCellText(getRowValue(row, bestCandidate.columns.certificate));
    if (employeeIdNormalized && certificateName) validRowCount += 1;
  });

  return {
    sheetName,
    sheetRef: sheet["!ref"] || "",
    previewRows: previewRows(matrix),
    headerRowIndex: bestCandidate.rowIndex,
    detectedColumns: bestCandidate.columns,
    normalizedHeaders: bestCandidate.normalizedHeaders,
    validRowCount,
    rowsAfterHeader: rowsAfterHeader.length,
    isValid: true,
    score: bestCandidate.score + validRowCount,
    matrix,
  };
}

function formatColumnDiagnostics(columns) {
  return Object.fromEntries(
    Object.entries(columns || {}).map(([key, value]) => [
      key,
      value ? `${value.header} @ col ${value.index + 1}` : "",
    ])
  );
}

function buildWorkbookFailureDiagnostics({ fileName, sheetNames, inspectedSheets, reason }) {
  const details = inspectedSheets.map((sheet) => ({
    sheetName: sheet.sheetName,
    sheetRef: sheet.sheetRef,
    headerRowIndex: sheet.headerRowIndex >= 0 ? sheet.headerRowIndex + 1 : null,
    normalizedHeaders: sheet.normalizedHeaders,
    detectedColumns: formatColumnDiagnostics(sheet.detectedColumns),
    first5RowsPreview: sheet.previewRows,
    reason: sheet.reason || "",
  }));

  return {
    fileName,
    reason,
    checkedSheetNames: sheetNames,
    sheets: details,
  };
}

function createPersonnelFileValidationError(diagnostics) {
  try {
    console.log("Personnel File validation failed:", JSON.stringify(diagnostics, null, 2));
  } catch  {
    console.log("Personnel File validation failed:", diagnostics);
  }
  const error = new Error(PERSONNEL_FILE_INVALID_MESSAGE);
  error.code = "invalid-personnel-file";
  error.publicMessage = PERSONNEL_FILE_INVALID_MESSAGE;
  error.diagnostics = diagnostics;
  return error;
}

function extractPersonnelRecordsFromSheet(analysis, settings) {
  const grouped = new Map();
  let skippedRows = 0;
  let validRows = 0;

  const rows = analysis.matrix.slice(analysis.headerRowIndex + 1);
  rows.forEach((row) => {
    if (isRowEmpty(row)) return;

    const employeeIdRaw = normalizeCellText(getRowValue(row, analysis.detectedColumns.employeeId));
    const employeeIdNormalized = normalizeEmployeeId(employeeIdRaw);
    const staffName = normalizeCellText(getRowValue(row, analysis.detectedColumns.staffName));
    const certificateName = normalizeCellText(getRowValue(row, analysis.detectedColumns.certificate));

    if (!employeeIdNormalized || !certificateName) {
      skippedRows += 1;
      return;
    }

    validRows += 1;
    const current = grouped.get(employeeIdNormalized) || {
      employeeIdNormalized,
      employeeIdRaw,
      staffName,
      lineManager1: normalizeCellText(getRowValue(row, analysis.detectedColumns.lineManager1)),
      lineManager2: normalizeCellText(getRowValue(row, analysis.detectedColumns.lineManager2)),
      rawItems: [],
    };

    if (!current.staffName && staffName) current.staffName = staffName;
    if (!current.employeeIdRaw && employeeIdRaw) current.employeeIdRaw = employeeIdRaw;
    current.rawItems.push(buildPersonnelItem(row, analysis.detectedColumns, settings));
    grouped.set(employeeIdNormalized, current);
  });

  const employees = Array.from(grouped.values()).map((record) => {
    const items = consolidatePersonnelItems(record.rawItems);
    const { summary, restrictions } = summarizeConsolidatedItems(items, settings);
    return {
      ...record,
      items,
      summary,
      restrictions,
      rawItemCount: record.rawItems.length,
      consolidatedItemCount: items.length,
    };
  }).sort((a, b) => String(a.staffName || "").localeCompare(String(b.staffName || "")));

  return {
    employees,
    groupedEmployees: employees.length,
    validRows,
    skippedRows,
  };
}

function scanPersonnelWorkbookFromBuffer(buffer, fileName = "Personnel File.xlsx", settings = DEFAULT_SETTINGS) {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const sheetNames = Array.isArray(workbook.SheetNames) ? workbook.SheetNames : [];
  if (!sheetNames.length) {
    throw createPersonnelFileValidationError(buildWorkbookFailureDiagnostics({
      fileName,
      sheetNames,
      inspectedSheets: [],
      reason: "Workbook has no sheets.",
    }));
  }

  const inspectedSheets = sheetNames.map((sheetName) =>
    analyzeSheetForPersonnelFile(sheetName, workbook.Sheets[sheetName])
  );

  const selectedSheet = inspectedSheets
    .filter((sheet) => sheet.isValid)
    .sort((a, b) => b.score - a.score || a.headerRowIndex - b.headerRowIndex)[0];

  if (!selectedSheet) {
    throw createPersonnelFileValidationError(buildWorkbookFailureDiagnostics({
      fileName,
      sheetNames,
      inspectedSheets,
      reason: "Could not find KFMC ID + Staff Name + Certificate + Expiry Date headers in the first 20 rows of any sheet.",
    }));
  }

  const extracted = extractPersonnelRecordsFromSheet(selectedSheet, settings);

  return {
    fileName,
    workbookSheetNames: sheetNames,
    checkedSheets: inspectedSheets,
    selectedSheetName: selectedSheet.sheetName,
    selectedSheetRef: selectedSheet.sheetRef,
    headerRowIndex: selectedSheet.headerRowIndex,
    detectedColumns: selectedSheet.detectedColumns,
    previewRows: selectedSheet.previewRows,
    validRows: extracted.validRows,
    skippedRows: extracted.skippedRows,
    groupedEmployees: extracted.groupedEmployees,
    employees: extracted.employees,
  };
}

function scanPersonnelWorkbookFromBase64(base64, fileName, settings = DEFAULT_SETTINGS) {
  const clean = String(base64 || "").trim();
  if (!clean) {
    throw createPersonnelFileValidationError(buildWorkbookFailureDiagnostics({
      fileName,
      sheetNames: [],
      inspectedSheets: [],
      reason: "File content is empty.",
    }));
  }
  return scanPersonnelWorkbookFromBuffer(Buffer.from(clean, "base64"), fileName, settings);
}

async function loadPersonnelSettings(db) {
  const snap = await db.collection("settings").doc("personnelFile").get();
  return normalizePersonnelSettings(snap.exists ? snap.data() || {} : {});
}

function createPersonnelFileImportPausedError() {
  const error = new Error("Personnel File legacy import is paused in Personnel File Control Center.");
  error.code = "personnel_file_import_paused";
  error.publicMessage = "Personnel File import is paused. Resume it from Personnel File Control Center before importing a new Personnel file.";
  error.nonRetryable = true;
  return error;
}

async function importPersonnelFileFromBase64(ctx, payload = {}) {
  const { admin, db } = ctx;
  const fileName = String(payload.fileName || "Personnel File.xlsx").trim() || "Personnel File.xlsx";
  const fileContentBase64 = String(payload.fileContentBase64 || "").trim();
  if (!fileContentBase64) {
    throw createPersonnelFileValidationError(buildWorkbookFailureDiagnostics({
      fileName,
      sheetNames: [],
      inspectedSheets: [],
      reason: "File content is required.",
    }));
  }

  const settings = await loadPersonnelSettings(db);
  if (settings.legacyImportEnabled === false) throw createPersonnelFileImportPausedError();
  const scanned = scanPersonnelWorkbookFromBase64(fileContentBase64, fileName, settings);
  const sourceLabel = String(payload.source || "manual_upload").trim().toLowerCase() === "google_drive"
    ? "Google Drive"
    : String(payload.source || "manual_upload").trim().toLowerCase() === "onedrive"
      ? "OneDrive"
      : "Manual Upload";

  const batchSize = 450;
  let batch = db.batch();
  let pending = 0;
  let written = 0;
  const now = admin.firestore.FieldValue.serverTimestamp();

  for (const employee of scanned.employees) {
    const ref = db.collection("personnelFiles").doc(employee.employeeIdNormalized);
    batch.set(ref, {
      employeeId: employee.employeeIdNormalized,
      employeeIdNormalized: employee.employeeIdNormalized,
      employeeIdRaw: employee.employeeIdRaw,
      staffName: employee.staffName,
      lineManager1: employee.lineManager1,
      lineManager2: employee.lineManager2,
      sourceFile: fileName,
      source: payload.source || "manual_upload",
      lastSyncedAt: now,
      updatedAt: now,
      summary: employee.summary,
      restrictions: employee.restrictions,
      items: employee.items,
    }, { merge: true });
    pending += 1;
    written += 1;
    if (pending >= batchSize) {
      await batch.commit();
      batch = db.batch();
      pending = 0;
    }
  }

  if (pending > 0) await batch.commit();

  await db.collection("settings").doc("personnelFile").set({
    enabled: true,
    employeeHomeCardEnabled: true,
    lastSyncAt: now,
    lastSyncSource: payload.source || "manual_upload",
    lastSyncFileName: fileName,
    lastSyncRows: scanned.validRows + scanned.skippedRows,
    lastSyncEmployees: scanned.groupedEmployees,
    lastSelectedSheet: scanned.selectedSheetName,
    lastHeaderRowIndex: scanned.headerRowIndex + 1,
    updatedAt: now,
  }, { merge: true });

  await db.collection("personnelFileSyncRuns").add({
    source: payload.source || "manual_upload",
    fileName,
    selectedSheet: scanned.selectedSheetName,
    headerRowIndex: scanned.headerRowIndex + 1,
    rowsCount: scanned.validRows + scanned.skippedRows,
    skippedRows: scanned.skippedRows,
    employeesCount: scanned.groupedEmployees,
    docsWritten: written,
    createdAt: now,
  });

  return {
    importKind: "personnel_file",
    rosterType: "personnel_file",
    employeesCount: scanned.groupedEmployees,
    rowsCount: scanned.validRows + scanned.skippedRows,
    skippedRows: scanned.skippedRows,
    validRows: scanned.validRows,
    errorsCount: 0,
    warningsCount: scanned.skippedRows > 0 ? 1 : 0,
    selectedSheetName: scanned.selectedSheetName,
    headerRowIndex: scanned.headerRowIndex + 1,
    detectedColumns: formatColumnDiagnostics(scanned.detectedColumns),
    issueErrors: [],
    issueWarnings: scanned.skippedRows > 0
      ? [{ message: `${scanned.skippedRows} Personnel File row(s) were skipped because KFMC ID or Certificate was empty.` }]
      : [],
    message: `Personnel File imported from ${sourceLabel}: ${written} employee file(s) updated from ${scanned.validRows + scanned.skippedRows} row(s).`,
  };
}

module.exports = {
  PERSONNEL_FILE_INVALID_MESSAGE,
  importPersonnelFileFromBase64,
  isPersonnelFileName,
  scanPersonnelWorkbookFromBuffer,
  scanPersonnelWorkbookFromBase64,
  normalizeEmployeeId,
  normalizePersonnelStatusForLogic,
  consolidatePersonnelItems,
  normalizePersonnelSettings,
  summarizeConsolidatedItems,
  certificateKey,
  createPersonnelFileImportPausedError,
};
