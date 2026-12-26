"use strict";

const POLICY_MODES = new Set(["off", "recommended", "mandatory_store", "mandatory_ota", "maintenance"]);
const PLATFORMS = new Set(["ios", "android", "web"]);
const AD_STATUSES = new Set(["draft", "published", "paused", "archived"]);
const POLICY_CONFIRMATION = "PUBLISH MANDATORY POLICY";
const MAX_HISTORY = 50;
const MAX_ROUTED_ADVERTISEMENTS = 20;

function text(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function nullableText(value, max = 500) {
  const valueText = text(value, max);
  return valueText || null;
}

function normalizeUpdateId(value) {
  return text(value, 160).toLowerCase();
}

function normalizeBlockedUpdateIds(value) {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map((item) => normalizeUpdateId(item)).filter(Boolean))).slice(0, 50);
}

function normalizeVersion(value) {
  const version = text(value, 40).replace(/^v/i, "");
  if (!version) return null;
  if (!/^\d+(?:\.\d+){0,3}(?:-[0-9A-Za-z.-]+)?$/.test(version)) return null;
  return version;
}

function compareVersions(left, right) {
  const leftParts = String(left || "0").split("-")[0].split(".").map((part) => Number(part) || 0);
  const rightParts = String(right || "0").split("-")[0].split(".").map((part) => Number(part) || 0);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] || 0) - (rightParts[index] || 0);
    if (difference !== 0) return difference > 0 ? 1 : -1;
  }
  return 0;
}

function finiteInteger(value, field, minimum = 0) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum) throw new Error(`invalid_${field}`);
  return parsed;
}

function timestampMillis(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value?.toMillis === "function") return value.toMillis();
  const parsed = typeof value === "number" ? value : Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

function httpsUrl(value, field, allowEmpty = true) {
  const clean = text(value, 1000);
  if (!clean && allowEmpty) return null;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== "https:") throw new Error("protocol");
    return parsed.toString();
  } catch {
    throw new Error(`invalid_${field}`);
  }
}

function normalizePlatformPolicy(input, platform) {
  const raw = input && typeof input === "object" ? input : {};
  const minimumBuildField = platform === "android" ? "minimumVersionCode" : "minimumBuildNumber";
  const latestBuildField = platform === "android" ? "latestVersionCode" : "latestBuildNumber";
  return {
    minimumApplicationVersion: normalizeVersion(raw.minimumApplicationVersion),
    [minimumBuildField]: finiteInteger(raw[minimumBuildField], minimumBuildField),
    latestApplicationVersion: normalizeVersion(raw.latestApplicationVersion),
    [latestBuildField]: finiteInteger(raw[latestBuildField], latestBuildField),
    storeUrl: httpsUrl(raw.storeUrl, `${platform}_store_url`),
    requiredRuntimeVersion: nullableText(raw.requiredRuntimeVersion, 80),
    // v2 deliberately clears the exact-ID pin. Old clients treat null as
    // unrestricted; new clients use the timestamp floor/blocklist below.
    requiredUpdateId: null,
    minimumOtaCreatedAt: timestampMillis(raw.minimumOtaCreatedAt),
    blockedUpdateIds: normalizeBlockedUpdateIds(raw.blockedUpdateIds),
  };
}

function normalizePolicyDraft(input) {
  const raw = input && typeof input === "object" ? input : {};
  const mode = text(raw.mode || "off", 40).toLowerCase();
  if (!POLICY_MODES.has(mode)) throw new Error("invalid_policy_mode");
  const effectiveAt = timestampMillis(raw.effectiveAt);
  const expiresAt = timestampMillis(raw.expiresAt);
  if (raw.effectiveAt && effectiveAt === null) throw new Error("invalid_effective_at");
  if (raw.expiresAt && expiresAt === null) throw new Error("invalid_expires_at");
  if (effectiveAt !== null && expiresAt !== null && expiresAt <= effectiveAt) throw new Error("invalid_policy_window");
  const ios = normalizePlatformPolicy(raw.ios, "ios");
  const android = normalizePlatformPolicy(raw.android, "android");
  return {
    schemaVersion: 2,
    status: "draft",
    mode,
    ios,
    android,
    web: {
      minimumPortalRevision: finiteInteger(raw.web?.minimumPortalRevision, "minimum_portal_revision"),
      maintenanceEnabled: raw.web?.maintenanceEnabled === true,
    },
    message: {
      en: text(raw.message?.en, 600),
      ar: text(raw.message?.ar, 600),
    },
    effectiveAt,
    expiresAt: mode==='mandatory_ota'?null:expiresAt,
    gracePeriodMinutes: mode==='mandatory_ota'?0:(finiteInteger(raw.gracePeriodMinutes, "grace_period_minutes") || 0),
    allowOfflineGrace: mode==='mandatory_ota'?false:raw.allowOfflineGrace === true,
  };
}

function safeNonNegativeInteger(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function normalizeAdsSettings(value, source = "appSettings/ads") {
  const raw = value && typeof value === "object" ? value : {};
  return {
    enabled: raw.enabled !== false,
    revision: safeNonNegativeInteger(raw.revision),
    source,
    updatedAt: raw.updatedAt || null,
    updatedBy: raw.updatedBy || null,
  };
}

function normalizeLegacyVersionControl(value) {
  const raw = value && typeof value === "object" ? value : {};
  return {
    forceUpdate: raw.forceUpdate === true,
    minimumIosBuildNumber: safeNonNegativeInteger(raw.minimumIosBuildNumber),
    minimumAndroidVersionCode: safeNonNegativeInteger(raw.minimumAndroidVersionCode),
    iosStoreUrl: nullableText(raw.iosStoreUrl, 1000),
    androidStoreUrl: nullableText(raw.androidStoreUrl, 1000),
    message: text(raw.message, 600),
    latestVersionName: text(raw.latestVersionName, 80),
    appControlRevision: safeNonNegativeInteger(raw.appControlRevision),
    managedByAppControl: raw.managedByAppControl === true,
    updatedAt: raw.updatedAt || null,
  };
}

function legacyPolicyFromVersionControl(value, status = "published") {
  const legacy = normalizeLegacyVersionControl(value);
  const native = {
    minimumApplicationVersion: null,
    latestApplicationVersion: legacy.latestVersionName || null,
    requiredRuntimeVersion: null,
    requiredUpdateId: null,
    minimumOtaCreatedAt: null,
    blockedUpdateIds: [],
  };
  return {
    schemaVersion: 2,
    status,
    mode: legacy.forceUpdate ? "mandatory_store" : "off",
    ios: {
      ...native,
      minimumBuildNumber: legacy.minimumIosBuildNumber || null,
      latestBuildNumber: null,
      storeUrl: legacy.iosStoreUrl,
    },
    android: {
      ...native,
      minimumVersionCode: legacy.minimumAndroidVersionCode || null,
      latestVersionCode: null,
      storeUrl: legacy.androidStoreUrl,
    },
    web: { minimumPortalRevision: null, maintenanceEnabled: false },
    message: { en: legacy.message, ar: "" },
    effectiveAt: null,
    expiresAt: null,
    gracePeriodMinutes: 0,
    allowOfflineGrace: false,
    revision: 0,
  };
}

function legacyVersionControlFromPolicy(policy, revision, updatedAt) {
  const latestVersionName = text(
    policy?.ios?.latestApplicationVersion || policy?.android?.latestApplicationVersion,
    80,
  );
  return {
    forceUpdate: policy?.mode === "mandatory_store" || policy?.mode === "mandatory_ota",
    minimumIosBuildNumber: safeNonNegativeInteger(policy?.ios?.minimumBuildNumber),
    minimumAndroidVersionCode: safeNonNegativeInteger(policy?.android?.minimumVersionCode),
    iosStoreUrl: nullableText(policy?.ios?.storeUrl, 1000),
    androidStoreUrl: nullableText(policy?.android?.storeUrl, 1000),
    message: text(policy?.message?.en || policy?.message?.ar, 600),
    latestVersionName,
    appControlRevision: safeNonNegativeInteger(revision),
    managedByAppControl: true,
    updatedAt,
  };
}

function validatePolicy(policy, knownReleases = []) {
  const errors = [];
  const warnings = [];
  if ((policy.mode === "mandatory_store" || policy.mode === "recommended") && !policy.ios.storeUrl && !policy.android.storeUrl) {
    errors.push("A Store URL is required for Store update policies.");
  }
  if (policy.mode === "mandatory_store") {
    for (const platform of ["ios", "android"]) {
      const native = policy[platform];
      const minimumBuild = native.minimumBuildNumber ?? native.minimumVersionCode;
      if ((native.minimumApplicationVersion || minimumBuild) && !native.storeUrl) {
        errors.push(`${platform.toUpperCase()} requires a Store URL when a minimum release is configured.`);
      }
    }
  }
  if (policy.mode === "mandatory_ota") {
    let constrainedPlatforms = 0;
    for (const platform of ["ios", "android"]) {
      const platformPolicy = policy[platform];
      const hasFloor = Number(platformPolicy.minimumOtaCreatedAt || 0) > 0;
      const hasBlockedIds = Array.isArray(platformPolicy.blockedUpdateIds) && platformPolicy.blockedUpdateIds.length > 0;
      if (!hasFloor && !hasBlockedIds) continue;
      constrainedPlatforms += 1;
      if (!platformPolicy.requiredRuntimeVersion) {
        errors.push(`${platform.toUpperCase()} requires a runtime version when an OTA floor or blocklist is configured.`);
      }
    }
    if (!constrainedPlatforms) {
      errors.push("Mandatory OTA requires a minimum OTA date or at least one blocked Update ID.");
    }
  }
  if (policy.mode === "maintenance" && !policy.message.en && !policy.message.ar) {
    errors.push("A maintenance message is required.");
  }
  const latestByPlatform = new Map();
  knownReleases.forEach((release) => {
    const platform = text(release.platform).toLowerCase();
    if (!PLATFORMS.has(platform)) return;
    const existing = latestByPlatform.get(platform);
    const build = Number(release.buildNumber ?? release.versionCode ?? 0);
    if (!existing || build > Number(existing.buildNumber ?? existing.versionCode ?? 0)) latestByPlatform.set(platform, release);
  });
  for (const platform of ["ios", "android"]) {
    const platformPolicy = policy[platform];
    const known = latestByPlatform.get(platform);
    const minimumBuild = Number(platformPolicy.minimumBuildNumber ?? platformPolicy.minimumVersionCode ?? 0);
    const latestBuild = Number(known?.buildNumber ?? known?.versionCode ?? platformPolicy.latestBuildNumber ?? platformPolicy.latestVersionCode ?? 0);
    if (minimumBuild && latestBuild && minimumBuild > latestBuild) warnings.push(`${platform.toUpperCase()} minimum build exceeds the latest known release.`);
    if (platformPolicy.minimumApplicationVersion && known?.applicationVersion && compareVersions(platformPolicy.minimumApplicationVersion, known.applicationVersion) > 0) {
      warnings.push(`${platform.toUpperCase()} minimum version exceeds the latest known release.`);
    }
  }
  return { valid: errors.length === 0, errors, warnings, requiresCriticalConfirmation: warnings.length > 0 || policy.mode === "mandatory_store" || policy.mode === "mandatory_ota" || policy.mode === "maintenance" };
}

function normalizeAdvertisement(input, existingId) {
  const raw = input && typeof input === "object" ? input : {};
  const id = text(existingId || raw.id, 120).replace(/[^A-Za-z0-9_-]/g, "");
  const startsAt = timestampMillis(raw.startsAt);
  const endsAt = timestampMillis(raw.endsAt);
  if (raw.startsAt && startsAt === null) throw new Error("invalid_ad_start");
  if (raw.endsAt && endsAt === null) throw new Error("invalid_ad_end");
  if (startsAt !== null && endsAt !== null && endsAt <= startsAt) throw new Error("invalid_ad_window");
  const platforms = Array.from(new Set((Array.isArray(raw.platforms) ? raw.platforms : []).map((value) => text(value, 20).toLowerCase()).filter((value) => PLATFORMS.has(value))));
  const allowedRoles = Array.from(new Set((Array.isArray(raw.allowedRoles) ? raw.allowedRoles : []).map((value) => text(value, 40).toLowerCase()).filter(Boolean)));
  const placements = Array.from(new Set((Array.isArray(raw.placements) ? raw.placements : []).map((value) => text(value, 80)).filter(Boolean)));
  if (!raw.titleEn && !raw.titleAr) throw new Error("missing_ad_title");
  if (!platforms.length) throw new Error("missing_ad_platforms");
  if (!placements.length) throw new Error("missing_ad_placements");
  return {
    schemaVersion: 1,
    id: id || null,
    status: "draft",
    type: text(raw.type || "announcement", 40),
    titleAr: text(raw.titleAr, 180),
    titleEn: text(raw.titleEn, 180),
    bodyAr: text(raw.bodyAr, 800),
    bodyEn: text(raw.bodyEn, 800),
    imageUrl: httpsUrl(raw.imageUrl, "ad_image_url"),
    destinationUrl: httpsUrl(raw.destinationUrl, "ad_destination_url"),
    platforms,
    placements,
    allowedRoles,
    priority: finiteInteger(raw.priority, "ad_priority") || 0,
    startsAt,
    endsAt,
    dismissible: raw.dismissible !== false,
    maximumImpressions: finiteInteger(raw.maximumImpressions, "maximum_impressions"),
  };
}

function normalizeAdvertisementRouting(value) {
  const result = {};
  if (!value || typeof value !== "object") return result;
  Object.entries(value).forEach(([rawRole, rawIds]) => {
    const role = text(rawRole, 40).toLowerCase();
    if (!role || !Array.isArray(rawIds)) return;
    const ids = Array.from(new Set(rawIds.map((id) => text(id, 120)).filter(Boolean))).slice(0, MAX_ROUTED_ADVERTISEMENTS);
    if (ids.length) result[role] = ids;
  });
  return result;
}

function updateAdvertisementRouting(value, advertisementId, advertisement) {
  const routing = normalizeAdvertisementRouting(value);
  Object.keys(routing).forEach((role) => {
    const remaining = routing[role].filter((id) => id !== advertisementId);
    if (remaining.length) routing[role] = remaining;
    else delete routing[role];
  });
  if (advertisement?.status !== "published") return routing;
  const roles = Array.isArray(advertisement.allowedRoles) && advertisement.allowedRoles.length
    ? advertisement.allowedRoles.map((role) => text(role, 40).toLowerCase()).filter(Boolean)
    : ["all"];
  Array.from(new Set(roles)).forEach((role) => {
    routing[role] = [...(routing[role] || []), advertisementId].slice(-MAX_ROUTED_ADVERTISEMENTS);
  });
  return routing;
}

function safeActor(actor) {
  return {
    uid: actor.callerUid,
    employeeId: text(actor.data.employeeIdNormalized || actor.data.employeeId || actor.id, 100),
  };
}

function changedFields(previous, next) {
  const keys = new Set([...Object.keys(previous || {}), ...Object.keys(next || {})]);
  return Array.from(keys).filter((key) => JSON.stringify(previous?.[key] ?? null) !== JSON.stringify(next?.[key] ?? null)).sort();
}

function mapError(error, functions) {
  if (error instanceof functions.https.HttpsError) return error;
  const code = text(error?.message || error, 100);
  const invalid = code.startsWith("invalid_") || code.startsWith("missing_");
  return new functions.https.HttpsError(invalid ? "invalid-argument" : "internal", invalid ? code.replaceAll("_", " ") : "App Control request failed.");
}

function createAppControlHandlers({ functions, admin, db, normalizeRole, evaluateEmployeeAccess, todayIsoRiyadh }) {
  const serverTimestamp = () => admin.firestore.FieldValue.serverTimestamp();

  async function findUniqueEmployee(field, value) {
    const clean = text(value, 320);
    if (!clean) return null;
    const snapshot = await db.collection("employees").where(field, "==", clean).limit(2).get();
    if (snapshot.empty || snapshot.size !== 1) return null;
    const employee = snapshot.docs[0];
    return { id: employee.id, data: employee.data() || {} };
  }

  async function assertOwner(context, payload = {}) {
    let uid = text(context?.auth?.uid, 200);
    let tokenEmail = text(context?.auth?.token?.email, 320).toLowerCase();
    const suppliedToken = text(payload?.idToken || payload?.authToken, 5000);

    if ((!uid || !tokenEmail) && suppliedToken) {
      try {
        const decoded = await admin.auth().verifyIdToken(suppliedToken);
        uid = uid || text(decoded?.uid, 200);
        tokenEmail = tokenEmail || text(decoded?.email, 320).toLowerCase();
      } catch (error) {
        console.log("App Control token verification failed:", error?.code || error?.message || error);
      }
    }

    if (!uid) {
      throw new functions.https.HttpsError("unauthenticated", "Authentication is required. Please sign out and sign in again.");
    }

    let employee = await findUniqueEmployee("authUid", uid);
    if (!employee && tokenEmail) employee = await findUniqueEmployee("email", tokenEmail);
    if (!employee) {
      throw new functions.https.HttpsError("permission-denied", "Your signed-in account is not linked to a unique employee record.");
    }

    const data = employee.data || {};
    if (!evaluateEmployeeAccess(data, todayIsoRiyadh()).allowed || normalizeRole(data.role) !== "owner") {
      throw new functions.https.HttpsError("permission-denied", "Only an active Owner can use App Control.");
    }
    return { id: employee.id, data, callerUid: uid };
  }

  async function loadKnownReleases() {
    const snapshot = await db.collection("appControlKnownReleases").orderBy("createdAt", "desc").limit(50).get();
    return snapshot.docs.map((document) => ({ id: document.id, ...document.data() }));
  }

  async function writeAudit(transaction, actor, action, previousRevision, newRevision, before, after, result = "success") {
    const ref = db.collection("appControlAuditLogs").doc();
    transaction.create(ref, {
      schemaVersion: 1,
      action,
      previousRevision: previousRevision ?? null,
      newRevision: newRevision ?? null,
      actor: safeActor(actor),
      changedFields: changedFields(before, after),
      result,
      createdAt: serverTimestamp(),
    });
  }

  async function load(payload, context) {
    const actor = await assertOwner(context, payload);
    const [runtime, draft, history, adDrafts, ads, advertisementHistory, knownReleases, legacyVersionControl, adsSettingsSnapshot] = await Promise.all([
      db.collection("appControlRuntime").doc("current").get(),
      db.collection("appControlDrafts").doc("releasePolicy").get(),
      db.collection("appControlPolicyHistory").orderBy("revision", "desc").limit(MAX_HISTORY).get(),
      db.collection("appControlAdvertisementDrafts").orderBy("updatedAt", "desc").limit(50).get(),
      db.collection("appControlAdvertisements").orderBy("priority", "desc").limit(50).get(),
      db.collection("appControlAdvertisementHistory").orderBy("createdAt", "desc").limit(100).get(),
      loadKnownReleases(),
      db.collection("settings").doc("appVersionControl").get(),
      db.collection("appSettings").doc("ads").get(),
    ]);
    const legacy = legacyVersionControl.exists
      ? normalizeLegacyVersionControl(legacyVersionControl.data() || {})
      : null;
    const runtimeData = runtime.exists
      ? { id: runtime.id, ...runtime.data() }
      : legacy
        ? legacyPolicyFromVersionControl(legacy, "published")
        : null;
    const draftData = draft.exists
      ? { id: draft.id, ...draft.data() }
      : legacy
        ? legacyPolicyFromVersionControl(legacy, "draft")
        : null;
    return {
      ok: true,
      actor: safeActor(actor),
      runtime: runtimeData,
      draft: draftData,
      runtimeSource: runtime.exists
        ? "appControlRuntime/current"
        : legacy
          ? "settings/appVersionControl"
          : "none",
      legacyVersionControl: legacy,
      adsSettings: adsSettingsSnapshot.exists
        ? normalizeAdsSettings(adsSettingsSnapshot.data() || {}, "appSettings/ads")
        : normalizeAdsSettings({ enabled: true, revision: 0 }, "default"),
      history: history.docs.map((document) => ({ id: document.id, ...document.data() })),
      advertisementDrafts: adDrafts.docs.map((document) => ({ id: document.id, ...document.data() })),
      advertisements: ads.docs.map((document) => ({ id: document.id, ...document.data() })),
      advertisementHistory: advertisementHistory.docs.map((document) => ({ id: document.id, ...document.data() })),
      knownReleases,
    };
  }

  async function savePolicyDraft(payload, context) {
    const actor = await assertOwner(context, payload);
    const policy = normalizePolicyDraft(payload?.draft);
    const expectedRevision = finiteInteger(payload?.expectedRevision, "expected_revision") || 0;
    return db.runTransaction(async (transaction) => {
      const ref = db.collection("appControlDrafts").doc("releasePolicy");
      const snapshot = await transaction.get(ref);
      const previous = snapshot.exists ? snapshot.data() : null;
      const currentRevision = Number(previous?.revision || 0);
      if (currentRevision !== expectedRevision) throw new functions.https.HttpsError("aborted", "The draft changed. Reload and try again.");
      const revision = currentRevision + 1;
      const next = { ...policy, revision, updatedAt: serverTimestamp(), updatedBy: safeActor(actor), basePublishedRevision: Number(previous?.basePublishedRevision || 0) };
      transaction.set(ref, next, { merge: false });
      await writeAudit(transaction, actor, "save_policy_draft", currentRevision, revision, previous, next);
      return { ok: true, revision };
    }).catch((error) => { throw mapError(error, functions); });
  }

  async function validatePolicyDraft(payload, context) {
    await assertOwner(context, payload);
    try {
      const policy = normalizePolicyDraft(payload?.draft);
      return { ok: true, policy, ...(validatePolicy(policy, await loadKnownReleases())) };
    } catch (error) {
      throw mapError(error, functions);
    }
  }

  async function publishPolicy(payload, context) {
    const actor = await assertOwner(context, payload);
    const expectedRuntimeRevision=payload?.expectedRuntimeRevision===undefined?null:finiteInteger(payload.expectedRuntimeRevision,'expected_runtime_revision');
    const expectedDraftRevision = finiteInteger(payload?.expectedDraftRevision, "expected_draft_revision") || 0;
    const confirmation = text(payload?.confirmation, 100);
    const knownReleases = await loadKnownReleases();
    return db.runTransaction(async (transaction) => {
      const draftRef = db.collection("appControlDrafts").doc("releasePolicy");
      const runtimeRef = db.collection("appControlRuntime").doc("current");
      const legacyRef = db.collection("settings").doc("appVersionControl");
      const [draftSnapshot, runtimeSnapshot] = await Promise.all([transaction.get(draftRef), transaction.get(runtimeRef)]);
      if (!draftSnapshot.exists) throw new functions.https.HttpsError("failed-precondition", "Save a draft first.");
      const draft = draftSnapshot.data() || {};
      if (Number(draft.revision || 0) !== expectedDraftRevision) throw new functions.https.HttpsError("aborted", "The draft changed. Reload and try again.");
      const policy = normalizePolicyDraft(draft);
      const validation = validatePolicy(policy, knownReleases);
      if (!validation.valid) throw new functions.https.HttpsError("failed-precondition", validation.errors.join(" "));
      if (validation.requiresCriticalConfirmation && confirmation !== POLICY_CONFIRMATION) {
        throw new functions.https.HttpsError("failed-precondition", `Type ${POLICY_CONFIRMATION} to publish this policy.`);
      }
      const previous = runtimeSnapshot.exists ? runtimeSnapshot.data() : null;
      if(expectedRuntimeRevision!==null&&Number(previous?.revision||0)!==expectedRuntimeRevision)throw new functions.https.HttpsError("aborted","The update policy changed. Reload and try again.");
      const revision = Number(previous?.revision || 0) + 1;
      const published = {
        ...policy,
        status: "published",
        revision,
        advertisementIdsByRole: normalizeAdvertisementRouting(previous?.advertisementIdsByRole),
        advertisementRoutingRevision: Number(previous?.advertisementRoutingRevision || 0),
        publishedAt: serverTimestamp(),
        publishedBy: safeActor(actor),
        updatedAt: serverTimestamp(),
        updatedBy: safeActor(actor),
      };
      transaction.set(runtimeRef, published, { merge: false });
      transaction.set(legacyRef, legacyVersionControlFromPolicy(published, revision, serverTimestamp()), { merge: true });
      transaction.create(db.collection("appControlPolicyHistory").doc(String(revision).padStart(8, "0")), { ...published, snapshotRevision: revision, createdAt: serverTimestamp() });
      transaction.set(draftRef, { ...draft, basePublishedRevision: revision, updatedAt: serverTimestamp() }, { merge: false });
      await writeAudit(transaction, actor, "publish_policy", Number(previous?.revision || 0), revision, previous, published);
      return { ok: true, revision, warnings: validation.warnings };
    }).catch((error) => { throw mapError(error, functions); });
  }

  async function rollbackPolicy(payload, context) {
    const actor = await assertOwner(context, payload);
    const targetRevision = finiteInteger(payload?.targetRevision, "target_revision", 1);
    const expectedRevision = finiteInteger(payload?.expectedRevision, "expected_revision") || 0;
    return db.runTransaction(async (transaction) => {
      const runtimeRef = db.collection("appControlRuntime").doc("current");
      const historyRef = db.collection("appControlPolicyHistory").doc(String(targetRevision).padStart(8, "0"));
      const legacyRef = db.collection("settings").doc("appVersionControl");
      const [runtimeSnapshot, historySnapshot] = await Promise.all([transaction.get(runtimeRef), transaction.get(historyRef)]);
      if (!historySnapshot.exists) throw new functions.https.HttpsError("not-found", "Policy revision not found.");
      const previous = runtimeSnapshot.exists ? runtimeSnapshot.data() : null;
      if (Number(previous?.revision || 0) !== expectedRevision) throw new functions.https.HttpsError("aborted", "The published policy changed. Reload and try again.");
      const revision = expectedRevision + 1;
      const historical = historySnapshot.data() || {};
      const restored = {
        ...normalizePolicyDraft(historical),
        status: "published",
        revision,
        advertisementIdsByRole: normalizeAdvertisementRouting(previous?.advertisementIdsByRole),
        advertisementRoutingRevision: Number(previous?.advertisementRoutingRevision || 0),
        rolledBackFromRevision: targetRevision,
        publishedAt: serverTimestamp(),
        publishedBy: safeActor(actor),
        updatedAt: serverTimestamp(),
        updatedBy: safeActor(actor),
      };
      transaction.set(runtimeRef, restored, { merge: false });
      transaction.set(legacyRef, legacyVersionControlFromPolicy(restored, revision, serverTimestamp()), { merge: true });
      transaction.create(db.collection("appControlPolicyHistory").doc(String(revision).padStart(8, "0")), { ...restored, snapshotRevision: revision, createdAt: serverTimestamp() });
      await writeAudit(transaction, actor, "rollback_policy", expectedRevision, revision, previous, restored);
      return { ok: true, revision };
    }).catch((error) => { throw mapError(error, functions); });
  }

  async function registerKnownRelease(payload, context) {
    const actor = await assertOwner(context, payload);
    const platform = text(payload?.platform, 20).toLowerCase();
    if (!PLATFORMS.has(platform)) throw new functions.https.HttpsError("invalid-argument", "Invalid platform.");
    const applicationVersion = normalizeVersion(payload?.applicationVersion);
    const buildNumber = finiteInteger(payload?.buildNumber ?? payload?.versionCode, "release_build", 1);
    if (!applicationVersion || !buildNumber) throw new functions.https.HttpsError("invalid-argument", "Version and build are required.");
    const id = `${platform}_${applicationVersion.replace(/[^0-9A-Za-z.-]/g, "_")}_${buildNumber}`;
    const ref = db.collection("appControlKnownReleases").doc(id);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (snapshot.exists) return;
      const release = { schemaVersion: 1, platform, applicationVersion, buildNumber, runtimeVersion: nullableText(payload?.runtimeVersion, 80), updateId: nullableText(payload?.updateId, 160), source: "owner_validated", createdAt: serverTimestamp(), createdBy: safeActor(actor) };
      transaction.create(ref, release);
      await writeAudit(transaction, actor, "register_known_release", null, null, null, release);
    });
    return { ok: true, id };
  }

  async function saveAdvertisementDraft(payload, context) {
    const actor = await assertOwner(context, payload);
    const normalized = normalizeAdvertisement(payload?.advertisement, payload?.advertisementId);
    const ref = normalized.id ? db.collection("appControlAdvertisementDrafts").doc(normalized.id) : db.collection("appControlAdvertisementDrafts").doc();
    const expectedRevision = finiteInteger(payload?.expectedRevision, "expected_revision") || 0;
    return db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const previous = snapshot.exists ? snapshot.data() : null;
      const currentRevision = Number(previous?.revision || 0);
      if (currentRevision !== expectedRevision) throw new functions.https.HttpsError("aborted", "The advertisement changed. Reload and try again.");
      const revision = currentRevision + 1;
      const next = { ...normalized, id: ref.id, revision, status: "draft", updatedAt: serverTimestamp(), updatedBy: safeActor(actor) };
      transaction.set(ref, next, { merge: false });
      await writeAudit(transaction, actor, "save_advertisement_draft", currentRevision, revision, previous, next);
      return { ok: true, advertisementId: ref.id, revision };
    }).catch((error) => { throw mapError(error, functions); });
  }

  async function publishAdvertisement(payload, context) {
    const actor = await assertOwner(context, payload);
    const advertisementId = text(payload?.advertisementId, 120);
    const expectedRevision = finiteInteger(payload?.expectedRevision, "expected_revision") || 0;
    if (!advertisementId) throw new functions.https.HttpsError("invalid-argument", "Advertisement ID is required.");
    return db.runTransaction(async (transaction) => {
      const draftRef = db.collection("appControlAdvertisementDrafts").doc(advertisementId);
      const publishedRef = db.collection("appControlAdvertisements").doc(advertisementId);
      const runtimeRef = db.collection("appControlRuntime").doc("current");
      const [draftSnapshot, publishedSnapshot, runtimeSnapshot] = await Promise.all([transaction.get(draftRef), transaction.get(publishedRef), transaction.get(runtimeRef)]);
      if (!draftSnapshot.exists) throw new functions.https.HttpsError("not-found", "Advertisement draft not found.");
      const draft = draftSnapshot.data() || {};
      if (Number(draft.revision || 0) !== expectedRevision) throw new functions.https.HttpsError("aborted", "The advertisement changed. Reload and try again.");
      const previous = publishedSnapshot.exists ? publishedSnapshot.data() : null;
      const revision = Number(previous?.revision || 0) + 1;
      const published = { ...normalizeAdvertisement(draft, advertisementId), id: advertisementId, status: "published", revision, publishedAt: serverTimestamp(), publishedBy: safeActor(actor), updatedAt: serverTimestamp() };
      transaction.set(publishedRef, published, { merge: false });
      transaction.create(db.collection("appControlAdvertisementHistory").doc(`${advertisementId}_${String(revision).padStart(8, "0")}`), { ...published, createdAt: serverTimestamp() });
      const runtime = runtimeSnapshot.exists ? runtimeSnapshot.data() || {} : {};
      transaction.set(runtimeRef, {
        advertisementIdsByRole: updateAdvertisementRouting(runtime.advertisementIdsByRole, advertisementId, published),
        advertisementRoutingRevision: Number(runtime.advertisementRoutingRevision || 0) + 1,
        advertisementRoutingUpdatedAt: serverTimestamp(),
      }, { merge: true });
      await writeAudit(transaction, actor, "publish_advertisement", Number(previous?.revision || 0), revision, previous, published);
      return { ok: true, advertisementId, revision };
    }).catch((error) => { throw mapError(error, functions); });
  }

  async function setAdvertisementStatus(payload, context, status) {
    const actor = await assertOwner(context, payload);
    if (!AD_STATUSES.has(status) || status === "draft") throw new functions.https.HttpsError("invalid-argument", "Invalid advertisement status.");
    const advertisementId = text(payload?.advertisementId, 120);
    const expectedRevision = finiteInteger(payload?.expectedRevision, "expected_revision") || 0;
    return db.runTransaction(async (transaction) => {
      const ref = db.collection("appControlAdvertisements").doc(advertisementId);
      const runtimeRef = db.collection("appControlRuntime").doc("current");
      const [snapshot, runtimeSnapshot] = await Promise.all([transaction.get(ref), transaction.get(runtimeRef)]);
      if (!snapshot.exists) throw new functions.https.HttpsError("not-found", "Advertisement not found.");
      const previous = snapshot.data() || {};
      if (Number(previous.revision || 0) !== expectedRevision) throw new functions.https.HttpsError("aborted", "The advertisement changed. Reload and try again.");
      const revision = expectedRevision + 1;
      const next = { ...previous, status, revision, updatedAt: serverTimestamp(), updatedBy: safeActor(actor) };
      transaction.set(ref, next, { merge: false });
      transaction.create(db.collection("appControlAdvertisementHistory").doc(`${advertisementId}_${String(revision).padStart(8, "0")}`), { ...next, createdAt: serverTimestamp() });
      const runtime = runtimeSnapshot.exists ? runtimeSnapshot.data() || {} : {};
      transaction.set(runtimeRef, {
        advertisementIdsByRole: updateAdvertisementRouting(runtime.advertisementIdsByRole, advertisementId, next),
        advertisementRoutingRevision: Number(runtime.advertisementRoutingRevision || 0) + 1,
        advertisementRoutingUpdatedAt: serverTimestamp(),
      }, { merge: true });
      await writeAudit(transaction, actor, `${status}_advertisement`, expectedRevision, revision, previous, next);
      return { ok: true, advertisementId, revision, status };
    }).catch((error) => { throw mapError(error, functions); });
  }

  async function rollbackAdvertisement(payload, context) {
    const actor = await assertOwner(context, payload);
    const advertisementId = text(payload?.advertisementId, 120);
    const expectedRevision = finiteInteger(payload?.expectedRevision, "expected_revision", 1);
    const targetRevision = finiteInteger(payload?.targetRevision, "target_revision", 1);
    if (!advertisementId || !expectedRevision || !targetRevision) throw new functions.https.HttpsError("invalid-argument", "Advertisement and revisions are required.");
    return db.runTransaction(async (transaction) => {
      const publishedRef = db.collection("appControlAdvertisements").doc(advertisementId);
      const historyRef = db.collection("appControlAdvertisementHistory").doc(`${advertisementId}_${String(targetRevision).padStart(8, "0")}`);
      const runtimeRef = db.collection("appControlRuntime").doc("current");
      const [publishedSnapshot, historySnapshot, runtimeSnapshot] = await Promise.all([
        transaction.get(publishedRef),
        transaction.get(historyRef),
        transaction.get(runtimeRef),
      ]);
      if (!publishedSnapshot.exists || !historySnapshot.exists) throw new functions.https.HttpsError("not-found", "Advertisement revision not found.");
      const previous = publishedSnapshot.data() || {};
      if (Number(previous.revision || 0) !== expectedRevision) throw new functions.https.HttpsError("aborted", "The advertisement changed. Reload and try again.");
      const revision = expectedRevision + 1;
      const restored = {
        ...normalizeAdvertisement(historySnapshot.data() || {}, advertisementId),
        id: advertisementId,
        status: "published",
        revision,
        rolledBackFromRevision: targetRevision,
        publishedAt: serverTimestamp(),
        publishedBy: safeActor(actor),
        updatedAt: serverTimestamp(),
        updatedBy: safeActor(actor),
      };
      transaction.set(publishedRef, restored, { merge: false });
      transaction.create(db.collection("appControlAdvertisementHistory").doc(`${advertisementId}_${String(revision).padStart(8, "0")}`), { ...restored, createdAt: serverTimestamp() });
      const runtime = runtimeSnapshot.exists ? runtimeSnapshot.data() || {} : {};
      transaction.set(runtimeRef, {
        advertisementIdsByRole: updateAdvertisementRouting(runtime.advertisementIdsByRole, advertisementId, restored),
        advertisementRoutingRevision: Number(runtime.advertisementRoutingRevision || 0) + 1,
        advertisementRoutingUpdatedAt: serverTimestamp(),
      }, { merge: true });
      await writeAudit(transaction, actor, "rollback_advertisement", expectedRevision, revision, previous, restored);
      return { ok: true, advertisementId, revision };
    }).catch((error) => { throw mapError(error, functions); });
  }

  async function updateAdsSettings(payload, context) {
    const actor = await assertOwner(context, payload);
    if (typeof payload?.enabled !== "boolean") {
      throw new functions.https.HttpsError("invalid-argument", "Ads enabled must be true or false.");
    }
    const expectedRevision = finiteInteger(payload?.expectedRevision, "expected_revision") || 0;
    return db.runTransaction(async (transaction) => {
      const ref = db.collection("appSettings").doc("ads");
      const snapshot = await transaction.get(ref);
      const previous = snapshot.exists ? normalizeAdsSettings(snapshot.data() || {}) : normalizeAdsSettings({ enabled: true, revision: 0 }, "default");
      const currentRevision = Number(previous.revision || 0);
      if (currentRevision !== expectedRevision) {
        throw new functions.https.HttpsError("aborted", "Mobile Ads settings changed. Reload and try again.");
      }
      const revision = currentRevision + 1;
      const next = {
        enabled: payload.enabled,
        revision,
        source: "app-control",
        updatedAt: serverTimestamp(),
        updatedBy: safeActor(actor),
      };
      transaction.set(ref, next, { merge: false });
      await writeAudit(transaction, actor, "update_mobile_ads_settings", currentRevision, revision, previous, next);
      return {
        ok: true,
        settings: {
          enabled: payload.enabled,
          revision,
          source: "appSettings/ads",
          updatedBy: safeActor(actor),
        },
      };
    }).catch((error) => { throw mapError(error, functions); });
  }

  return {
    load,
    savePolicyDraft,
    validatePolicyDraft,
    previewPolicyImpact: validatePolicyDraft,
    publishPolicy,
    rollbackPolicy,
    registerKnownRelease,
    saveAdvertisementDraft,
    publishAdvertisement,
    pauseAdvertisement: (payload, context) => setAdvertisementStatus(payload, context, "paused"),
    resumeAdvertisement: (payload, context) => setAdvertisementStatus(payload, context, "published"),
    archiveAdvertisement: (payload, context) => setAdvertisementStatus(payload, context, "archived"),

    rollbackAdvertisement,
    updateAdsSettings,
  };
}

module.exports = {
  POLICY_CONFIRMATION,
  compareVersions,
  normalizePolicyDraft,
  validatePolicy,
  normalizeAdvertisement,
  normalizeAdvertisementRouting,
  normalizeAdsSettings,
  updateAdvertisementRouting,
  createAppControlHandlers,
};
