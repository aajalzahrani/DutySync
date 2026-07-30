const fs = require("fs");
const path = require("path");

const { initializeApp, deleteApp } = require("firebase/app");
const {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
} = require("firebase/auth");

const {
  getFirestore,
  doc,
  getDoc,
} = require("firebase/firestore/lite");

const targetDate = process.argv[2];
const outputPath = process.argv[3];

const email = process.env.DUTYSYNC_AUDIT_EMAIL;
const password = process.env.DUTYSYNC_AUDIT_PASSWORD;

if (!targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
  throw new Error("Target date must use YYYY-MM-DD.");
}

if (!outputPath) {
  throw new Error("Output path is required.");
}

if (!email || !password) {
  throw new Error("Firebase email/password were not supplied.");
}

const googleServicesPath = path.join(process.cwd(), "google-services.json");

if (!fs.existsSync(googleServicesPath)) {
  throw new Error(`Missing file: ${googleServicesPath}`);
}

const googleServices = JSON.parse(
  fs.readFileSync(googleServicesPath, "utf8")
);

const projectInfo = googleServices.project_info || {};
const clients = Array.isArray(googleServices.client)
  ? googleServices.client
  : [];

const selectedClient =
  clients.find((client) => {
    const packageName =
      client?.client_info?.android_client_info?.package_name || "";

    return packageName === "com.aajalzahrani.staffreqsnew";
  }) ||
  clients[0];

if (!selectedClient) {
  throw new Error("No Firebase Android client found in google-services.json.");
}

const apiKey =
  selectedClient?.api_key?.[0]?.current_key || "";

const appId =
  selectedClient?.client_info?.mobilesdk_app_id || "";

const projectId =
  projectInfo.project_id || "";

if (!apiKey || !appId || !projectId) {
  throw new Error(
    "Could not extract apiKey, appId, or projectId from google-services.json."
  );
}

const firebaseConfig = {
  apiKey,
  appId,
  projectId,
  authDomain: `${projectId}.firebaseapp.com`,
  storageBucket: projectInfo.storage_bucket || undefined,
};

function toPlain(value) {
  if (value === null || value === undefined) return value;

  if (typeof value?.toDate === "function") {
    return value.toDate().toISOString();
  }

  if (Array.isArray(value)) {
    return value.map(toPlain);
  }

  if (typeof value === "object") {
    const result = {};

    for (const [key, nestedValue] of Object.entries(value)) {
      result[key] = toPlain(nestedValue);
    }

    return result;
  }

  return value;
}

function employeeKey(item, index) {
  if (!item || typeof item !== "object") {
    return `row-${index + 1}`;
  }

  return String(
    item.employeeId ||
    item.employeeID ||
    item.staffId ||
    item.id ||
    item.employeeNumber ||
    item.name ||
    item.fullName ||
    item.employeeName ||
    `row-${index + 1}`
  ).trim();
}

function employeeLine(item, index) {
  if (!item || typeof item !== "object") {
    return `${index + 1}. ${String(item)}`;
  }

  const employeeId =
    item.employeeId ||
    item.employeeID ||
    item.staffId ||
    item.id ||
    item.employeeNumber ||
    "";

  const name =
    item.name ||
    item.fullName ||
    item.employeeName ||
    item.staffName ||
    "";

  const code =
    item.code ||
    item.shiftCode ||
    item.scheduleCode ||
    item.rawCode ||
    "";

  const shift =
    item.targetShift ||
    item.shift ||
    item.sourceShift ||
    "";

  const area =
    item.targetArea ||
    item.area ||
    item.sourceArea ||
    item.rosterType ||
    item.group ||
    "";

  const source =
    item.sourceRoster ||
    item.sourceFile ||
    item.fileName ||
    "";

  return [
    `${index + 1}.`,
    `ID=${employeeId || "-"}`,
    `NAME=${name || "-"}`,
    `CODE=${code || "-"}`,
    `SHIFT=${shift || "-"}`,
    `AREA=${area || "-"}`,
    `SOURCE=${source || "-"}`,
  ].join(" | ");
}

function scanValue(value, currentPath, results, targets) {
  if (Array.isArray(value)) {
    if (targets.has(value.length)) {
      results.push(
        `${currentPath}.length = ${value.length}`
      );
    }

    value.forEach((item, index) => {
      scanValue(
        item,
        `${currentPath}[${index}]`,
        results,
        targets
      );
    });

    return;
  }

  if (value && typeof value === "object") {
    for (const [key, nestedValue] of Object.entries(value)) {
      scanValue(
        nestedValue,
        currentPath ? `${currentPath}.${key}` : key,
        results,
        targets
      );
    }

    return;
  }

  if (typeof value === "number" && targets.has(value)) {
    results.push(`${currentPath} = ${value}`);
  }
}

function collectArrays(value, currentPath, arrays) {
  if (Array.isArray(value)) {
    arrays.push({
      path: currentPath,
      values: value,
    });

    value.forEach((item, index) => {
      collectArrays(
        item,
        `${currentPath}[${index}]`,
        arrays
      );
    });

    return;
  }

  if (value && typeof value === "object") {
    for (const [key, nestedValue] of Object.entries(value)) {
      collectArrays(
        nestedValue,
        currentPath ? `${currentPath}.${key}` : key,
        arrays
      );
    }
  }
}

function collectNumbers(value, currentPath, numbers) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      collectNumbers(
        item,
        `${currentPath}[${index}]`,
        numbers
      );
    });

    return;
  }

  if (value && typeof value === "object") {
    for (const [key, nestedValue] of Object.entries(value)) {
      collectNumbers(
        nestedValue,
        currentPath ? `${currentPath}.${key}` : key,
        numbers
      );
    }

    return;
  }

  if (typeof value === "number") {
    numbers.push({
      path: currentPath,
      value,
    });
  }
}

async function readDocument(db, collectionName, documentId) {
  const snapshot = await getDoc(
    doc(db, collectionName, documentId)
  );

  return {
    path: `${collectionName}/${documentId}`,
    exists: snapshot.exists(),
    data: snapshot.exists()
      ? toPlain(snapshot.data())
      : null,
  };
}

async function readLoadStats(db, date, shift, group) {
  const candidates = [
    `${date}_${shift.toUpperCase()}_${group.toUpperCase()}`,
    `${date}_${shift.toLowerCase()}_${group.toUpperCase()}`,
  ];

  for (const documentId of candidates) {
    const result = await readDocument(
      db,
      "loadStatsShifts",
      documentId
    );

    if (result.exists) return result;
  }

  return {
    path: candidates
      .map((id) => `loadStatsShifts/${id}`)
      .join(" OR "),
    exists: false,
    data: null,
  };
}

function appendDocumentReport(lines, documentResult, targets) {
  lines.push("");
  lines.push("=".repeat(120));
  lines.push(`DOCUMENT: ${documentResult.path}`);
  lines.push(`EXISTS: ${documentResult.exists ? "YES" : "NO"}`);

  if (!documentResult.exists) {
    return;
  }

  const data = documentResult.data;

  lines.push("");
  lines.push("TOP-LEVEL FIELDS:");
  lines.push(Object.keys(data).sort().join(", "));

  const numbers = [];
  collectNumbers(data, "", numbers);

  lines.push("");
  lines.push("ALL NUMERIC FIELDS:");

  if (!numbers.length) {
    lines.push("(none)");
  } else {
    for (const item of numbers) {
      lines.push(`${item.path} = ${item.value}`);
    }
  }

  const arrays = [];
  collectArrays(data, "", arrays);

  lines.push("");
  lines.push("ALL ARRAY LENGTHS:");

  if (!arrays.length) {
    lines.push("(none)");
  } else {
    for (const arrayInfo of arrays) {
      const uniqueEmployees = new Set(
        arrayInfo.values.map(employeeKey)
      );

      lines.push(
        `${arrayInfo.path}.length = ${arrayInfo.values.length}` +
        ` | unique keys = ${uniqueEmployees.size}`
      );
    }
  }

  lines.push("");
  lines.push("FIELDS MATCHING DASHBOARD NUMBERS:");

  const matches = [];
  scanValue(data, "", matches, targets);

  if (!matches.length) {
    lines.push("(no direct numeric or array-length match)");
  } else {
    matches.forEach((match) => lines.push(match));
  }

  lines.push("");
  lines.push("ARRAY CONTENTS / STAFF NAMES:");

  if (!arrays.length) {
    lines.push("(none)");
  } else {
    for (const arrayInfo of arrays) {
      lines.push("");
      lines.push(
        `--- ${arrayInfo.path} (${arrayInfo.values.length}) ---`
      );

      arrayInfo.values.forEach((item, index) => {
        lines.push(employeeLine(item, index));
      });
    }
  }

  lines.push("");
  lines.push("FULL DOCUMENT JSON:");
  lines.push(JSON.stringify(data, null, 2));
}

async function main() {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);

  const credential = await signInWithEmailAndPassword(
    auth,
    email,
    password
  );

  const lines = [];

  lines.push("DutySync Live Dashboard Calculation Audit");
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push(`Project: ${projectId}`);
  lines.push(`Date audited: ${targetDate}`);
  lines.push(`Authenticated UID: ${credential.user.uid}`);
  lines.push(`Authenticated email: ${credential.user.email || email}`);
  lines.push("");
  lines.push(
    "Visible dashboard targets from screenshot:"
  );
  lines.push(
    "DAY: CC=21, GC=17, ER=3, TOTAL=41"
  );
  lines.push(
    "NIGHT: CC=20, GC=14, ER=4, TOTAL=38"
  );

  const targets = new Set([
    3, 4, 13, 14, 17, 20, 21, 38, 41,
  ]);

  const documents = [];

  documents.push(
    await readDocument(db, "settings", "coverage")
  );

  for (const rosterType of [
    "cc",
    "gc",
    "ambulatory",
    "admin",
  ]) {
    documents.push(
      await readDocument(
        db,
        "rosterDailyCoverage",
        `${targetDate}_${rosterType}`
      )
    );
  }

  for (const shift of ["DAY", "NIGHT"]) {
    for (const group of ["CC", "GC", "ER"]) {
      documents.push(
        await readLoadStats(
          db,
          targetDate,
          shift,
          group
        )
      );
    }
  }

  documents.push(
    await readLoadStats(
      db,
      targetDate,
      "CLINIC",
      "CLINICS"
    )
  );

  for (const documentResult of documents) {
    appendDocumentReport(
      lines,
      documentResult,
      targets
    );
  }

  lines.push("");
  lines.push("=".repeat(120));
  lines.push("QUICK DOCUMENT SUMMARY:");

  for (const documentResult of documents) {
    if (!documentResult.exists) {
      lines.push(`${documentResult.path} | MISSING`);
      continue;
    }

    const arrays = [];
    collectArrays(documentResult.data, "", arrays);

    const summary = arrays
      .map((item) => `${item.path}=${item.values.length}`)
      .join(", ");

    lines.push(
      `${documentResult.path} | ${summary || "no arrays"}`
    );
  }

  fs.writeFileSync(
    outputPath,
    lines.join("\r\n"),
    "utf8"
  );

  await signOut(auth).catch(() => {});
  await deleteApp(app).catch(() => {});

  console.log("");
  console.log("Dashboard audit created successfully:");
  console.log(outputPath);
}

main().catch((error) => {
  console.error("");
  console.error("Dashboard audit failed:");
  console.error(error?.stack || error?.message || error);
  process.exitCode = 1;
});