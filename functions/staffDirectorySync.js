const crypto = require("crypto");
const XLSX = require("xlsx");

const STAFF_DATA_ROSTER_TYPE = "staff_data";
const ORIENTEE_DATA_ROSTER_TYPE = "orientee_data";

const STAFF_DATA_FILE_NAMES = [
  "staff data",
  "staff_data",
  "staff-data",
];

const ORIENTEE_DATA_FILE_NAMES = [
  "orientee data",
  "orientee_data",
  "orientee-data",
];

const STAFF_HEADER_ALIASES = {
  status: ["status"],
  hhcEmployeeId: ["hhc employee id", "hhc id", "hhcemployeeid"],
  employeeId: ["employee id", "emp id", "staff id", "id", "badge", "badge id", "kfmc id"],
  gender: ["gender"],
  mobile: ["mobile", "phone", "phone number", "mobile number"],
  email: ["email", "e-mail", "work email", "kfmc email"],
  displayName: ["e mail display name", "email display name", "staff name", "employee name", "name", "full name", "display name"],
  hiringDate: ["respiratory hiring date", "hiring date", "hire date", "joining date"],
  position: ["position", "job title"],
  jobCategory: ["job category/ leadership position", "job category", "leadership position"],
  department: ["department"],
  section: ["section"],
  lineManager1: ["line manager", "line manager 1", "manager"],
  lineManager2: ["2nd level line manager", "second level line manager", "line manager 2"],
  workingAreas: ["working areas", "working area", "area"],
  religion: ["religion"],
  lastWorkingDate: ["last working date", "last work date", "termination date"],
  itemType: ["item type"],
  path: ["path"],
};

const ORIENTEE_HEADER_ALIASES = {
  orienteeId: ["orientee id", "orienteeid", "employee id", "id"],
  displayName: ["email display name", "e mail display name", "orientee name", "name", "full name", "display name"],
  gender: ["gender"],
  phoneNumber: ["phone number", "phone", "mobile", "mobile number"],
  startDate: ["orientee start date", "start date"],
  finishDate: ["orientee finish date", "finish date", "end date"],
  level: ["level"],
  kfmcEmail: ["kfmc email", "email", "e-mail"],
  itemType: ["item type"],
  path: ["path"],
};

function normalizeRosterTypeForDirectory(value, fileName = "") {
  const v = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (v === STAFF_DATA_ROSTER_TYPE || v === "staff" || v === "staff_directory") return STAFF_DATA_ROSTER_TYPE;
  if (v === ORIENTEE_DATA_ROSTER_TYPE || v === "orientee" || v === "orientee_directory") return ORIENTEE_DATA_ROSTER_TYPE;
  if (isStaffDataFileName(fileName)) return STAFF_DATA_ROSTER_TYPE;
  if (isOrienteeDataFileName(fileName)) return ORIENTEE_DATA_ROSTER_TYPE;
  return "";
}

function isStaffDataFileName(fileName) {
  const name = String(fileName || "").trim().toLowerCase();
  return STAFF_DATA_FILE_NAMES.some((marker) => name.includes(marker));
}

function isOrienteeDataFileName(fileName) {
  const name = String(fileName || "").trim().toLowerCase();
  return ORIENTEE_DATA_FILE_NAMES.some((marker) => name.includes(marker));
}

function normalizeEmployeeId(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  return /^\d+$/.test(raw) ? raw.replace(/^0+(?=\d)/, "") : raw;
}

function normalizeText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function normalizeHeader(value) {
  return normalizeText(value).toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function aliasSet(aliases) {
  return new Set(aliases.map(normalizeHeader));
}

function normalizeIsoDate(value) {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }

  const text = normalizeText(value);
  if (!text) return null;

  const mdy = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (mdy) {
    const month = Number(mdy[1]);
    const day = Number(mdy[2]);
    let year = Number(mdy[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  const parsed = new Date(text.includes("T") ? text : `${text}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function todayIsoRiyadh() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Riyadh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${lookup.year}-${lookup.month}-${lookup.day}`;
}

function normalizeReligion(value) {
  const text = normalizeText(value).toLowerCase();
  if (text === "muslim") return "Muslim";
  if (text === "non-muslim" || text === "non muslim" || text === "nonmuslim") return "Non-Muslim";
  return "Unknown";
}

function makeHash(value) {
  return crypto.createHash("sha1").update(JSON.stringify(value)).digest("hex");
}

function addToken(tokens, value) {
  const raw = normalizeText(value).toLowerCase();
  if (!raw) return;
  const compact = raw.replace(/\s+/g, "");
  [raw, compact].forEach((token) => {
    if (!token || token.length < 2) return;
    tokens.add(token);
    if (token.length <= 32) {
      for (let i = 2; i <= Math.min(token.length, 16); i++) tokens.add(token.slice(0, i));
    }
  });
  raw.split(/[^a-z0-9@.+]+/i).filter(Boolean).forEach((part) => {
    if (part.length < 2) return;
    tokens.add(part);
    for (let i = 2; i <= Math.min(part.length, 16); i++) tokens.add(part.slice(0, i));
  });
}

function makeSearchTokens(values) {
  const tokens = new Set();
  values.forEach((value) => addToken(tokens, value));
  return Array.from(tokens).slice(0, 120);
}

function findHeaderRow(rows, aliases, requiredKeys) {
  const aliasLookup = Object.fromEntries(
    Object.entries(aliases).map(([key, names]) => [key, aliasSet(names)])
  );

  for (let rowIndex = 0; rowIndex < Math.min(rows.length, 20); rowIndex++) {
    const row = rows[rowIndex] || [];
    const columns = {};
    row.forEach((cell, columnIndex) => {
      const header = normalizeHeader(cell);
      if (!header) return;
      Object.entries(aliasLookup).forEach(([key, names]) => {
        if (columns[key] == null && names.has(header)) columns[key] = columnIndex;
      });
    });

    const missing = requiredKeys.filter((key) => columns[key] == null);
    if (!missing.length) {
      return { rowIndex, columns };
    }
  }

  return null;
}

function selectSheetWithHeaders(workbook, aliases, requiredKeys) {
  const checkedSheets = [];
  for (const sheetName of workbook.SheetNames || []) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false });
    const header = findHeaderRow(rows, aliases, requiredKeys);
    checkedSheets.push({ sheetName, firstRows: rows.slice(0, 5) });
    if (header) {
      return { sheetName, rows, headerRowIndex: header.rowIndex, columns: header.columns, checkedSheets };
    }
  }
  return { sheetName: "", rows: [], headerRowIndex: -1, columns: {}, checkedSheets };
}

function rowToRaw(row, headerRow, columns) {
  const raw = {};
  Object.entries(columns).forEach(([key, index]) => {
    const header = normalizeText(headerRow[index] || key);
    raw[header || key] = normalizeText(row[index]);
  });
  return raw;
}

function getCell(row, columns, key) {
  const index = columns[key];
  return index == null ? "" : normalizeText(row[index]);
}

function isStaffActive(status, lastWorkingDateIso) {
  if (normalizeText(status).toLowerCase() !== "active") return false;
  if (!lastWorkingDateIso) return true;
  return lastWorkingDateIso > todayIsoRiyadh();
}

function isOrienteeActive(finishDateIso) {
  if (!finishDateIso) return true;
  return finishDateIso > todayIsoRiyadh();
}

function parseStaffRows(fileName, fileContentBase64) {
  const workbook = XLSX.read(Buffer.from(fileContentBase64, "base64"), { type: "buffer", cellDates: true });
  const selected = selectSheetWithHeaders(workbook, STAFF_HEADER_ALIASES, ["employeeId", "displayName", "status"]);
  if (!selected.sheetName) {
    throw new Error(`Invalid Staff Data.xlsx. Missing required Staff Data headers. fileName=${fileName}; checkedSheets=${JSON.stringify(selected.checkedSheets.map((s) => s.sheetName))}`);
  }

  const headerRow = selected.rows[selected.headerRowIndex] || [];
  const records = [];
  for (let i = selected.headerRowIndex + 1; i < selected.rows.length; i++) {
    const row = selected.rows[i] || [];
    const employeeIdRaw = getCell(row, selected.columns, "employeeId");
    const hhcEmployeeId = getCell(row, selected.columns, "hhcEmployeeId");
    const employeeIdNormalized = normalizeEmployeeId(employeeIdRaw || hhcEmployeeId);
    const displayName = getCell(row, selected.columns, "displayName");
    if (!employeeIdNormalized || !displayName) continue;

    const lastWorkingDate = normalizeIsoDate(getCell(row, selected.columns, "lastWorkingDate"));
    const staffProfile = {
      status: getCell(row, selected.columns, "status"),
      hhcEmployeeId,
      employeeId: employeeIdRaw,
      gender: getCell(row, selected.columns, "gender"),
      mobile: getCell(row, selected.columns, "mobile"),
      email: getCell(row, selected.columns, "email").toLowerCase(),
      displayName,
      hiringDate: normalizeIsoDate(getCell(row, selected.columns, "hiringDate")),
      position: getCell(row, selected.columns, "position"),
      jobCategory: getCell(row, selected.columns, "jobCategory"),
      leadershipPosition: getCell(row, selected.columns, "jobCategory"),
      department: getCell(row, selected.columns, "department"),
      section: getCell(row, selected.columns, "section"),
      lineManager1: getCell(row, selected.columns, "lineManager1"),
      lineManager2: getCell(row, selected.columns, "lineManager2"),
      workingAreas: getCell(row, selected.columns, "workingAreas"),
      religion: normalizeReligion(getCell(row, selected.columns, "religion")),
      lastWorkingDate,
      itemType: getCell(row, selected.columns, "itemType"),
      path: getCell(row, selected.columns, "path"),
      raw: rowToRaw(row, headerRow, selected.columns),
    };

    const searchTokens = makeSearchTokens([
      employeeIdRaw,
      employeeIdNormalized,
      hhcEmployeeId,
      displayName,
      staffProfile.mobile,
      staffProfile.email,
      staffProfile.department,
      staffProfile.section,
      staffProfile.position,
    ]);

    records.push({
      employeeIdNormalized,
      employeeIdRaw,
      staffProfile,
      staffActive: isStaffActive(staffProfile.status, lastWorkingDate),
      staffSearchTokens: searchTokens,
      staffDataHash: makeHash({ staffProfile, staffActive: isStaffActive(staffProfile.status, lastWorkingDate), staffSearchTokens: searchTokens }),
    });
  }

  return {
    workbookSheets: workbook.SheetNames || [],
    selectedSheet: selected.sheetName,
    headerRowIndex: selected.headerRowIndex,
    records,
  };
}

function parseOrienteeRows(fileName, fileContentBase64) {
  const workbook = XLSX.read(Buffer.from(fileContentBase64, "base64"), { type: "buffer", cellDates: true });
  const selected = selectSheetWithHeaders(workbook, ORIENTEE_HEADER_ALIASES, ["orienteeId", "displayName"]);
  if (!selected.sheetName) {
    throw new Error(`Invalid Orientee Data.xlsx. Missing required Orientee Data headers. fileName=${fileName}; checkedSheets=${JSON.stringify(selected.checkedSheets.map((s) => s.sheetName))}`);
  }

  const headerRow = selected.rows[selected.headerRowIndex] || [];
  const records = [];
  for (let i = selected.headerRowIndex + 1; i < selected.rows.length; i++) {
    const row = selected.rows[i] || [];
    const orienteeId = normalizeText(getCell(row, selected.columns, "orienteeId"));
    const displayName = getCell(row, selected.columns, "displayName");
    if (!orienteeId || !displayName) continue;

    const finishDate = normalizeIsoDate(getCell(row, selected.columns, "finishDate"));
    const startDate = normalizeIsoDate(getCell(row, selected.columns, "startDate"));
    const orienteeActive = isOrienteeActive(finishDate);
    const record = {
      orienteeId,
      displayName,
      gender: getCell(row, selected.columns, "gender"),
      phoneNumber: getCell(row, selected.columns, "phoneNumber"),
      startDate,
      finishDate,
      level: getCell(row, selected.columns, "level"),
      kfmcEmail: getCell(row, selected.columns, "kfmcEmail").toLowerCase(),
      itemType: getCell(row, selected.columns, "itemType"),
      path: getCell(row, selected.columns, "path"),
      orienteeActive,
      raw: rowToRaw(row, headerRow, selected.columns),
    };
    record.searchTokens = makeSearchTokens([
      orienteeId,
      displayName,
      record.phoneNumber,
      record.kfmcEmail,
      record.level,
    ]);
    record.sourceHash = makeHash(record);
    records.push(record);
  }

  return {
    workbookSheets: workbook.SheetNames || [],
    selectedSheet: selected.sheetName,
    headerRowIndex: selected.headerRowIndex,
    records,
  };
}

async function getExistingDocs(db, collectionName, ids) {
  const refs = ids.map((id) => db.collection(collectionName).doc(id));
  const docs = new Map();
  for (let i = 0; i < refs.length; i += 450) {
    const chunk = refs.slice(i, i + 450);
    if (!chunk.length) continue;
    const snaps = await db.getAll(...chunk);
    snaps.forEach((snap) => docs.set(snap.id, snap.exists ? snap.data() || {} : null));
  }
  return docs;
}

async function commitBatch(db, writes) {
  let written = 0;
  for (let i = 0; i < writes.length; i += 450) {
    const batch = db.batch();
    writes.slice(i, i + 450).forEach((write) => write(batch));
    await batch.commit();
    written += Math.min(450, writes.length - i);
  }
  return written;
}

async function importStaffDataFromBase64({ admin, db }, { fileName, fileContentBase64, source = "manual_upload" }) {
  const parsed = parseStaffRows(fileName, fileContentBase64);
  const ids = Array.from(new Set(parsed.records.map((r) => r.employeeIdNormalized)));
  const existing = await getExistingDocs(db, "employees", ids);
  const writes = [];
  let skipped = 0;

  parsed.records.forEach((record) => {
    const previous = existing.get(record.employeeIdNormalized);
    if (previous && previous.staffDataHash === record.staffDataHash) {
      skipped += 1;
      return;
    }
    writes.push((batch) => {
      batch.set(db.collection("employees").doc(record.employeeIdNormalized), {
        employeeId: record.employeeIdNormalized,
        staffActive: record.staffActive,
        staffProfile: record.staffProfile,
        staffSearchTokens: record.staffSearchTokens,
        staffDataHash: record.staffDataHash,
        staffDataSyncedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
  });

  const written = await commitBatch(db, writes);
  await db.collection("settings").doc("staffDataDirectory").set({
    lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
    lastSyncFileName: String(fileName || "Staff Data.xlsx"),
    lastSyncRows: parsed.records.length,
    lastSyncEmployees: ids.length,
    lastSelectedSheet: parsed.selectedSheet,
    lastSource: source,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  return {
    ok: true,
    importKind: STAFF_DATA_ROSTER_TYPE,
    rosterType: STAFF_DATA_ROSTER_TYPE,
    fileName,
    selectedSheet: parsed.selectedSheet,
    rowsCount: parsed.records.length,
    employeesCount: ids.length,
    written,
    skipped,
    errorsCount: 0,
    warningsCount: 0,
    message: `Staff Data imported: ${written} updated, ${skipped} unchanged, ${ids.length} staff indexed.`,
  };
}

async function importOrienteeDataFromBase64({ admin, db }, { fileName, fileContentBase64, source = "manual_upload" }) {
  const parsed = parseOrienteeRows(fileName, fileContentBase64);
  const ids = Array.from(new Set(parsed.records.map((r) => r.orienteeId)));
  const existingDirectory = await getExistingDocs(db, "orienteeDirectory", ids);
  const existingEmployees = await getExistingDocs(db, "employees", ids);
  const writes = [];
  let skippedDirectory = 0;
  let skippedEmployee = 0;
  let protectedRoleSkips = 0;

  parsed.records.forEach((record) => {
    const previousDirectory = existingDirectory.get(record.orienteeId);
    if (previousDirectory && previousDirectory.sourceHash === record.sourceHash) {
      skippedDirectory += 1;
    } else {
      writes.push((batch) => {
        batch.set(db.collection("orienteeDirectory").doc(record.orienteeId), {
          ...record,
          syncedAt: admin.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
      });
    }

    const employeePrevious = existingEmployees.get(record.orienteeId) || {};
    const previousRole = String(employeePrevious.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    const protectedRole = ["owner", "operation", "line_manager", "supervisor"].includes(previousRole);
    if (protectedRole) {
      protectedRoleSkips += 1;
      return;
    }

    const employeeHash = makeHash({
      email: record.kfmcEmail,
      staffActive: record.orienteeActive,
      summary: {
        displayName: record.displayName,
        phoneNumber: record.phoneNumber,
        kfmcEmail: record.kfmcEmail,
        startDate: record.startDate,
        finishDate: record.finishDate,
        level: record.level,
      },
    });
    if (employeePrevious && employeePrevious.orienteeDataHash === employeeHash) {
      skippedEmployee += 1;
      return;
    }

    writes.push((batch) => {
      batch.set(db.collection("employees").doc(record.orienteeId), {
        employeeId: record.orienteeId,
        email: record.kfmcEmail || employeePrevious.email || "",
        employeeName: record.displayName,
        fullName: record.displayName,
        role: "orientee",
        staffActive: record.orienteeActive,
        orienteeProfileRef: `orienteeDirectory/${record.orienteeId}`,
        orienteeProfileSummary: {
          displayName: record.displayName,
          phoneNumber: record.phoneNumber,
          kfmcEmail: record.kfmcEmail,
          startDate: record.startDate,
          finishDate: record.finishDate,
          level: record.level,
        },
        orienteeDataHash: employeeHash,
        orienteeSyncedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
    });
  });

  const written = await commitBatch(db, writes);
  await db.collection("settings").doc("orienteeDataDirectory").set({
    lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
    lastSyncFileName: String(fileName || "Orientee Data.xlsx"),
    lastSyncRows: parsed.records.length,
    lastSyncEmployees: ids.length,
    lastSelectedSheet: parsed.selectedSheet,
    lastSource: source,
    protectedRoleSkips,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  return {
    ok: true,
    importKind: ORIENTEE_DATA_ROSTER_TYPE,
    rosterType: ORIENTEE_DATA_ROSTER_TYPE,
    fileName,
    selectedSheet: parsed.selectedSheet,
    rowsCount: parsed.records.length,
    employeesCount: ids.length,
    written,
    skipped: skippedDirectory + skippedEmployee,
    protectedRoleSkips,
    errorsCount: 0,
    warningsCount: protectedRoleSkips,
    message: `Orientee Data imported: ${written} updates, ${ids.length} orientees indexed${protectedRoleSkips ? `, ${protectedRoleSkips} protected app roles preserved` : ""}.`,
  };
}

module.exports = {
  STAFF_DATA_ROSTER_TYPE,
  ORIENTEE_DATA_ROSTER_TYPE,
  importStaffDataFromBase64,
  importOrienteeDataFromBase64,
  isStaffDataFileName,
  isOrienteeDataFileName,
  normalizeRosterTypeForDirectory,
  normalizeEmployeeId,
};
