"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : "";
}

function hasFlag(name) {
  return process.argv.includes(name);
}

const projectRoot = path.resolve(arg("--root") || process.cwd());
const credentialPath = path.resolve(arg("--credentials") || path.join(projectRoot, "serviceAccountKey.json"));
const expectedProject = arg("--project") || "staff-request-app";
const expectedTotal = Number(arg("--expected-total") || 60);
const outputPath = arg("--output") ? path.resolve(arg("--output")) : "";
const apply = hasFlag("--apply");
const finalizeRetirement = hasFlag("--finalize-retirement");
const dryRun = hasFlag("--dry-run") || (!apply && !finalizeRetirement);
const confirm = arg("--confirm");

if (apply && finalizeRetirement) {
  throw new Error("Choose either --apply or --finalize-retirement, not both.");
}
if (apply && confirm !== "CUTOVER_EXISTING_ORIENTEES_TO_DUTYSYNC") {
  throw new Error("Apply mode requires --confirm CUTOVER_EXISTING_ORIENTEES_TO_DUTYSYNC");
}
if (finalizeRetirement && confirm !== "FINALIZE_ORIENTEE_EXCEL_RETIREMENT") {
  throw new Error("Finalize mode requires --confirm FINALIZE_ORIENTEE_EXCEL_RETIREMENT");
}

if (!fs.existsSync(credentialPath)) {
  throw new Error(`Credential file not found: ${credentialPath}`);
}

const credentials = JSON.parse(fs.readFileSync(credentialPath, "utf8"));
if (credentials.project_id !== expectedProject) {
  throw new Error(`Credential project mismatch. Expected ${expectedProject}, found ${credentials.project_id}.`);
}

const admin = require(path.join(projectRoot, "functions", "node_modules", "firebase-admin"));
const {
  canonicalEmployeeId,
  normalizeEmail,
  normalizeName,
} = require(path.join(projectRoot, "functions", "employeeIdentity"));

admin.initializeApp({
  credential: admin.credential.cert(credentials),
  projectId: expectedProject,
});

const db = admin.firestore();
const AUTHORITY = "dutysync_app";
const AUTHORITY_VERSION = 1;
const CUTOVER_VERSION = 1;

function text(value) {
  return String(value ?? "").trim();
}

function canonical(value) {
  const id = canonicalEmployeeId(value);
  if (!id || !/^A\d+$/.test(id)) {
    throw new Error(`Invalid Orientee identity encountered: ${String(value ?? "")}`);
  }
  return id;
}

function sha256(value) {
  return crypto.createHash("sha256").update(String(value ?? ""), "utf8").digest("hex");
}

function claimRef(kind, value) {
  return db.collection("orienteeDirectoryClaims").doc(`${kind}_${sha256(`${kind}:${String(value || "")}`)}`);
}

function profileFromDirectory(data, id) {
  const nested = data?.orienteeProfile || {};
  return {
    orienteeId: id,
    displayName: normalizeName(data?.displayName || nested.displayName || nested.emailDisplayName || ""),
    gender: text(data?.gender || nested.gender),
    level: text(data?.level || nested.level),
    phoneNumber: text(data?.phoneNumber || nested.phoneNumber),
    kfmcEmail: normalizeEmail(data?.kfmcEmail || nested.kfmcEmail || nested.email || ""),
    startDate: text(data?.startDate || nested.startDate),
    finishDate: text(data?.finishDate || nested.finishDate),
    orienteeActive: data?.orienteeActive !== false,
  };
}

function validateProfile(profile) {
  if (!profile.displayName) throw new Error(`${profile.orienteeId}: Full Name is missing.`);
  if (!['Male', 'Female'].includes(profile.gender)) throw new Error(`${profile.orienteeId}: invalid Gender '${profile.gender}'.`);
  if (!['Beginner', 'Intermediate', 'Advance'].includes(profile.level)) throw new Error(`${profile.orienteeId}: invalid Level '${profile.level}'.`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(profile.startDate)) throw new Error(`${profile.orienteeId}: invalid Start Date.`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(profile.finishDate)) throw new Error(`${profile.orienteeId}: invalid Finish Date.`);
  if (profile.finishDate < profile.startDate) throw new Error(`${profile.orienteeId}: Finish Date is before Start Date.`);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(profile.kfmcEmail)) throw new Error(`${profile.orienteeId}: invalid email.`);
  if (!profile.phoneNumber) throw new Error(`${profile.orienteeId}: Mobile is missing.`);
}

function employeeFingerprint(data) {
  return sha256(JSON.stringify({
    employeeId: text(data?.employeeId),
    employeeIdNormalized: text(data?.employeeIdNormalized),
    orienteeProfileRef: text(data?.orienteeProfileRef),
    profileAuthority: text(data?.profileAuthority),
    profileAuthorityVersion: Number(data?.profileAuthorityVersion || 0),
    authUid: text(data?.authUid),
    accountStatus: text(data?.accountStatus),
    email: normalizeEmail(data?.email),
  }));
}

function directoryFingerprint(data, id) {
  const profile = profileFromDirectory(data, id);
  return sha256(JSON.stringify({
    profile,
    profileAuthority: text(data?.profileAuthority),
    profileAuthorityVersion: Number(data?.profileAuthorityVersion || 0),
    profileRevision: Number(data?.profileRevision || 0),
  }));
}

async function buildPlan() {
  const [directorySnap, employeeSnap] = await Promise.all([
    db.collection("orienteeDirectory").get(),
    db.collection("employees").get(),
  ]);

  const employeesByCanonical = new Map();
  for (const doc of employeeSnap.docs) {
    const data = doc.data() || {};
    let id = "";
    try {
      id = canonicalEmployeeId(data.employeeIdNormalized || data.employeeId || doc.id);
    } catch {
      continue;
    }
    if (!id) continue;
    if (!employeesByCanonical.has(id)) employeesByCanonical.set(id, []);
    employeesByCanonical.get(id).push(doc);
  }

  if (Number.isFinite(expectedTotal) && expectedTotal > 0 && directorySnap.size !== expectedTotal) {
    throw new Error(`Orientee count drift. Expected ${expectedTotal}, found ${directorySnap.size}.`);
  }

  const emailOwners = new Map();
  const plan = [];

  for (const directoryDoc of directorySnap.docs) {
    const data = directoryDoc.data() || {};
    const id = canonical(data.orienteeIdNormalized || data.orienteeId || directoryDoc.id);
    if (directoryDoc.id !== id) throw new Error(`${id}: directory document ID mismatch (${directoryDoc.id}).`);

    const profile = profileFromDirectory(data, id);
    validateProfile(profile);

    if (emailOwners.has(profile.kfmcEmail) && emailOwners.get(profile.kfmcEmail) !== id) {
      throw new Error(`Duplicate Orientee email across ${emailOwners.get(profile.kfmcEmail)} and ${id}.`);
    }
    emailOwners.set(profile.kfmcEmail, id);

    const mirrors = employeesByCanonical.get(id) || [];
    if (mirrors.length !== 1) throw new Error(`${id}: expected exactly one employee mirror, found ${mirrors.length}.`);
    const employeeDoc = mirrors[0];
    const employee = employeeDoc.data() || {};
    const expectedRef = `orienteeDirectory/${directoryDoc.id}`;
    if (text(employee.orienteeProfileRef) && text(employee.orienteeProfileRef) !== expectedRef) {
      throw new Error(`${id}: employee mirror points to '${text(employee.orienteeProfileRef)}', expected '${expectedRef}'.`);
    }

    const idClaim = await claimRef("id", id).get();
    if (idClaim.exists && text(idClaim.data()?.ownerOrienteeId) !== id) {
      throw new Error(`${id}: ID claim is owned by another Orientee.`);
    }

    const emailClaim = await claimRef("email", profile.kfmcEmail).get();
    if (emailClaim.exists && text(emailClaim.data()?.ownerOrienteeId) !== id) {
      throw new Error(`${id}: email claim is owned by another Orientee.`);
    }

    const managed = text(data.profileAuthority).toLowerCase() === AUTHORITY;
    plan.push({
      id,
      directoryId: directoryDoc.id,
      employeeDocumentId: employeeDoc.id,
      profile,
      managed,
      directoryFingerprint: directoryFingerprint(data, id),
      employeeFingerprint: employeeFingerprint(employee),
      currentRevision: Math.max(0, Number(data.profileRevision || 0)),
    });
  }

  plan.sort((a, b) => a.id.localeCompare(b.id, "en"));
  return plan;
}

async function migrateOne(item, runId) {
  const directoryRef = db.collection("orienteeDirectory").doc(item.directoryId);
  const employeeRef = db.collection("employees").doc(item.employeeDocumentId);
  const idClaimRef = claimRef("id", item.id);
  const emailClaimRef = claimRef("email", item.profile.kfmcEmail);
  const nowMs = Date.now();
  const nextRevision = Math.max(1, item.currentRevision);
  const profileHash = sha256(JSON.stringify(item.profile));

  await db.runTransaction(async (transaction) => {
    const [directorySnap, employeeSnap, idClaimSnap, emailClaimSnap] = await Promise.all([
      transaction.get(directoryRef),
      transaction.get(employeeRef),
      transaction.get(idClaimRef),
      transaction.get(emailClaimRef),
    ]);

    if (!directorySnap.exists || !employeeSnap.exists) {
      throw new Error(`${item.id}: profile linkage changed during cutover.`);
    }

    const liveDirectory = directorySnap.data() || {};
    const liveEmployee = employeeSnap.data() || {};
    if (directoryFingerprint(liveDirectory, item.id) !== item.directoryFingerprint) {
      throw new Error(`${item.id}: directory profile changed after preflight. Re-run dry-run.`);
    }
    if (employeeFingerprint(liveEmployee) !== item.employeeFingerprint) {
      throw new Error(`${item.id}: employee mirror changed after preflight. Re-run dry-run.`);
    }
    if (idClaimSnap.exists && text(idClaimSnap.data()?.ownerOrienteeId) !== item.id) {
      throw new Error(`${item.id}: ID claim conflict detected during cutover.`);
    }
    if (emailClaimSnap.exists && text(emailClaimSnap.data()?.ownerOrienteeId) !== item.id) {
      throw new Error(`${item.id}: email claim conflict detected during cutover.`);
    }

    transaction.set(directoryRef, {
      profileAuthority: AUTHORITY,
      profileAuthorityVersion: AUTHORITY_VERSION,
      profileRevision: nextRevision,
      profileUpdatedAtMs: nowMs,
      profileUpdatedByEmployeeId: "system_cutover",
      profileUpdatedByName: "DutySync",
      sourceOfTruthCutoverVersion: CUTOVER_VERSION,
      sourceOfTruthCutoverRunId: runId,
      sourceOfTruthCutoverAtMs: nowMs,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    transaction.set(employeeRef, {
      profileAuthority: AUTHORITY,
      profileAuthorityVersion: AUTHORITY_VERSION,
      orienteeProfileHash: profileHash,
      orienteeProfileUpdatedAtMs: nowMs,
      sourceOfTruthCutoverVersion: CUTOVER_VERSION,
      sourceOfTruthCutoverRunId: runId,
      sourceOfTruthCutoverAtMs: nowMs,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    transaction.set(idClaimRef, {
      kind: "id",
      ownerOrienteeId: item.id,
      updatedAtMs: nowMs,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    transaction.set(emailClaimRef, {
      kind: "email",
      ownerOrienteeId: item.id,
      email: item.profile.kfmcEmail,
      updatedAtMs: nowMs,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    if (!item.managed) {
      const auditRef = directoryRef.collection("profileAudit").doc(`cutover_${runId}_${nextRevision}`);
      transaction.create(auditRef, {
        schemaVersion: 1,
        action: "source_of_truth_cutover",
        profileRevision: nextRevision,
        orienteeId: item.id,
        changedFields: ["profileAuthority"],
        before: item.profile,
        after: item.profile,
        changedByEmployeeId: "system_cutover",
        changedByName: "DutySync",
        changedAtMs: nowMs,
        cutoverRunId: runId,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  });
}

async function verifyCutover(plan) {
  const failures = [];
  let managed = 0;
  for (const item of plan) {
    const directorySnap = await db.collection("orienteeDirectory").doc(item.directoryId).get();
    if (!directorySnap.exists) {
      failures.push(`${item.id}: directory profile missing after cutover.`);
      continue;
    }
    const data = directorySnap.data() || {};
    const id = canonical(data.orienteeIdNormalized || data.orienteeId || directorySnap.id);
    if (id !== item.id) failures.push(`${item.id}: identity changed after cutover.`);
    if (text(data.profileAuthority).toLowerCase() !== AUTHORITY) failures.push(`${item.id}: directory is not app-owned.`);
    else managed += 1;

    const employeeSnap = await db.collection("employees").doc(item.employeeDocumentId).get();
    if (!employeeSnap.exists) failures.push(`${item.id}: employee mirror missing after cutover.`);
    else if (text(employeeSnap.data()?.profileAuthority).toLowerCase() !== AUTHORITY) failures.push(`${item.id}: employee mirror is not app-owned.`);

    const profile = profileFromDirectory(data, item.id);
    const idClaim = await claimRef("id", item.id).get();
    const emailClaim = await claimRef("email", profile.kfmcEmail).get();
    if (!idClaim.exists || text(idClaim.data()?.ownerOrienteeId) !== item.id) failures.push(`${item.id}: ID claim missing or invalid.`);
    if (!emailClaim.exists || text(emailClaim.data()?.ownerOrienteeId) !== item.id) failures.push(`${item.id}: email claim missing or invalid.`);
  }
  return { managed, failures };
}

async function main() {
  const plan = await buildPlan();
  const alreadyManaged = plan.filter((item) => item.managed).length;
  const pending = plan.filter((item) => !item.managed);
  const runId = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);

  const report = {
    projectId: expectedProject,
    mode: dryRun ? "DRY_RUN" : "APPLY",
    total: plan.length,
    alreadyManaged,
    pending: pending.length,
    invalid: 0,
    productionMutation: apply ? "PLANNED" : "NONE",
    rosterWrites: 0,
    scheduleWrites: 0,
    authWrites: 0,
    numericCounterpartWrites: 0,
  };

  if (dryRun) {
    console.log(JSON.stringify(report, null, 2));
    if (outputPath) fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    return;
  }

  if (finalizeRetirement) {
    if (pending.length !== 0) {
      throw new Error(`Cannot finalize Excel retirement while ${pending.length} Orientee profiles are not app-owned.`);
    }
    const settingsRef = db.collection("settings").doc("orienteeDataDirectory");
    const settingsSnap = await settingsRef.get();
    const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
    if (settings.appAuthorityCutoverComplete !== true) {
      throw new Error("Cannot finalize Excel retirement before app-authority cutover is complete.");
    }
    await settingsRef.set({
      excelRetirement: "complete",
      excelRetiredAt: admin.firestore.FieldValue.serverTimestamp(),
      sourceOfTruth: AUTHORITY,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    report.mode = "FINALIZE_RETIREMENT";
    report.productionMutation = "COMPLETED";
    report.excelRetirement = "COMPLETE";
    report.finalManaged = alreadyManaged;
    console.log(JSON.stringify(report, null, 2));
    if (outputPath) fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    return;
  }

  console.log(`Applying source-of-truth cutover to ${pending.length} legacy profiles (${alreadyManaged} already managed)...`);
  for (let index = 0; index < pending.length; index += 1) {
    const item = pending[index];
    await migrateOne(item, runId);
    console.log(`[${index + 1}/${pending.length}] ${item.id}: migrated`);
  }

  const verification = await verifyCutover(plan);
  if (verification.failures.length) {
    throw new Error(`Post-cutover verification failed:\n${verification.failures.join("\n")}`);
  }
  if (verification.managed !== plan.length) {
    throw new Error(`Post-cutover count mismatch. Expected ${plan.length}, managed ${verification.managed}.`);
  }

  await db.collection("settings").doc("orienteeDataDirectory").set({
    appAuthorityCutoverComplete: true,
    appAuthorityCutoverVersion: CUTOVER_VERSION,
    appAuthorityCutoverRunId: runId,
    appAuthorityCutoverCount: verification.managed,
    appAuthorityCutoverAt: admin.firestore.FieldValue.serverTimestamp(),
    sourceOfTruth: AUTHORITY,
    excelRetirement: "pending_final_parity",
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });

  report.productionMutation = "COMPLETED";
  report.migrated = pending.length;
  report.finalManaged = verification.managed;
  report.excelRetirement = "NOT_YET_PENDING_FINAL_PARITY";
  report.runId = runId;

  console.log(JSON.stringify(report, null, 2));
  if (outputPath) fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

main()
  .catch((error) => {
    console.error(error?.stack || error?.message || String(error));
    process.exitCode = 1;
  })
  .finally(async () => {
    if (admin.apps.length) {
      await admin.app().delete().catch(() => null);
    }
  });
