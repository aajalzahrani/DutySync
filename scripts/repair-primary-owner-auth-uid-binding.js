"use strict";

const fs = require("fs");
const path = require("path");

const PROJECT_ID = "staff-request-app";
const DATABASE_ID = "(default)";
const EMPLOYEE_DOCUMENT_ID = "7838";
const EMPLOYEE_ID = "7838";
const VERIFIED_UID = "p2G8rNwRmTf2QhNrlZOKA55UWwJ2";
const REQUIRED_ROLE = "owner";

const projectRoot = path.resolve(__dirname, "..");
const admin = require(path.join(projectRoot, "functions", "node_modules", "firebase-admin"));
const {
  canonicalEmployeeId,
  evaluateEmployeeAccess,
  normalizeEmail,
  todayIsoRiyadh,
} = require(path.join(projectRoot, "functions", "employeeIdentity"));
const { normalizeRole } = require(path.join(projectRoot, "functions", "roles"));
const {
  EMPLOYEE_AUTH_UID_BINDINGS_COLLECTION,
  claimEmployeeAuthUidBinding,
} = require(path.join(projectRoot, "functions", "employeeAuthUidBinding"));

function hasFlag(name) {
  return process.argv.includes(name);
}

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : "";
}

function fail(message) {
  throw new Error(message);
}

function assertOwnerEmployee({ employee, employeeDocumentId, employeeId }) {
  if (employeeDocumentId !== EMPLOYEE_DOCUMENT_ID || employeeId !== EMPLOYEE_ID) fail("Owner identity mismatch.");
  if (normalizeRole(employee.role) !== REQUIRED_ROLE) fail("Target employee is not the Primary Owner.");
  if (!evaluateEmployeeAccess(employee, todayIsoRiyadh()).allowed) fail("Primary Owner is not currently active.");
  const currentUid = String(employee.authUid || "").trim();
  if (currentUid && currentUid !== VERIFIED_UID) fail("Primary Owner is linked to a different Firebase Auth UID.");
}

async function inspectState(db, auth) {
  const employeeRef = db.collection("employees").doc(EMPLOYEE_DOCUMENT_ID);
  const registryRef = db.collection(EMPLOYEE_AUTH_UID_BINDINGS_COLLECTION).doc(VERIFIED_UID);
  const [employeeSnapshot, registrySnapshot, legacySnapshot, authUser] = await Promise.all([
    employeeRef.get(),
    registryRef.get(),
    db.collection("employees").where("authUid", "==", VERIFIED_UID).limit(2).get(),
    auth.getUser(VERIFIED_UID),
  ]);
  if (!employeeSnapshot.exists) fail("Primary Owner employee document is missing.");
  const employee = employeeSnapshot.data() || {};
  const employeeId = canonicalEmployeeId(employee.employeeIdNormalized || employee.employeeId || employeeSnapshot.id);
  assertOwnerEmployee({ employee, employeeDocumentId: employeeSnapshot.id, employeeId });
  if (authUser.disabled) fail("Verified Firebase Auth account is disabled.");
  const employeeEmail = normalizeEmail(employee.email);
  const authEmail = normalizeEmail(authUser.email);
  if (!employeeEmail || !authEmail || employeeEmail !== authEmail) fail("Primary Owner employee/Auth email mismatch.");

  const registry = registrySnapshot.exists ? registrySnapshot.data() || {} : null;
  if (registry && (
    String(registry.employeeDocumentId || "").trim() !== EMPLOYEE_DOCUMENT_ID
    || String(registry.employeeId || "").trim() !== EMPLOYEE_ID
  )) fail("Verified UID registry is owned by another employee.");
  if (legacySnapshot.size > 1 || legacySnapshot.docs.some((document) => document.id !== EMPLOYEE_DOCUMENT_ID)) {
    fail("Verified UID already appears on another employee document.");
  }

  return {
    employee,
    employeeDocumentId: employeeSnapshot.id,
    employeeId,
    registryExists: Boolean(registry),
    employeeHasVerifiedUid: String(employee.authUid || "").trim() === VERIFIED_UID,
    legacyMatchCount: legacySnapshot.size,
  };
}

async function main() {
  const apply = hasFlag("--apply");
  const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
  if (apply && !emulator && (!hasFlag("--confirm-production-write") || !hasFlag("--confirm-reviewed-uid-registry"))) {
    fail("Production apply requires both --confirm-production-write and --confirm-reviewed-uid-registry.");
  }
  if (!emulator && argument("--project") !== PROJECT_ID) fail(`Production access requires --project ${PROJECT_ID}.`);

  const appOptions = { projectId: emulator ? (process.env.GCLOUD_PROJECT || "demo-dutysync-p0a") : PROJECT_ID };
  if (!emulator) {
    const credentialPath = path.resolve(argument("--credentials") || path.join(projectRoot, "serviceAccountKey.json"));
    if (!fs.existsSync(credentialPath)) fail(`Credential file not found: ${credentialPath}`);
    const serviceAccount = JSON.parse(fs.readFileSync(credentialPath, "utf8"));
    if (serviceAccount.project_id !== PROJECT_ID) fail("Credential project mismatch.");
    appOptions.credential = admin.credential.cert(serviceAccount);
  }

  const app = admin.initializeApp(appOptions, `owner-uid-repair-${Date.now()}`);
  const db = admin.firestore(app);
  const auth = admin.auth(app);
  try {
    const before = await inspectState(db, auth);
    console.log(JSON.stringify({
      mode: apply ? "apply" : "dry-run",
      project: appOptions.projectId,
      database: DATABASE_ID,
      employeeDocumentId: EMPLOYEE_DOCUMENT_ID,
      registryExists: before.registryExists,
      employeeHasVerifiedUid: before.employeeHasVerifiedUid,
      legacyMatchCount: before.legacyMatchCount,
      wouldClaim: !before.registryExists || !before.employeeHasVerifiedUid,
    }, null, 2));
    if (!apply) return;

    const result = await claimEmployeeAuthUidBinding({
      db,
      admin,
      uid: VERIFIED_UID,
      employeeDocumentId: EMPLOYEE_DOCUMENT_ID,
      canonicalEmployeeId,
      validateEmployee: assertOwnerEmployee,
    });
    const after = await inspectState(db, auth);
    if (!after.registryExists || !after.employeeHasVerifiedUid || after.legacyMatchCount !== 1) {
      fail("Post-repair invariant verification failed.");
    }
    console.log(JSON.stringify({ ok: true, status: result.status, registryCreated: true, uidMatchCount: 1 }, null, 2));
  } finally {
    await app.delete();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Owner UID binding repair failed: ${error.message || error}`);
    process.exitCode = 1;
  });
}

module.exports = {
  PROJECT_ID,
  DATABASE_ID,
  EMPLOYEE_DOCUMENT_ID,
  EMPLOYEE_ID,
  VERIFIED_UID,
  REQUIRED_ROLE,
  assertOwnerEmployee,
  inspectState,
  main,
};
