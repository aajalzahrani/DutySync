"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const {
  DEVICE_ACCOUNT_BINDINGS_COLLECTION,
  DeviceAccountBindingError,
  claimDeviceAccountBinding,
  releaseDeviceAccountBindingsForAuthUid,
} = require("../functions/deviceAccountBinding");

const ROOT = path.resolve(__dirname, "..");
let passed = 0;

function check(label, callback) {
  callback();
  passed += 1;
  console.log(`PASS ${label}`);
}

async function checkAsync(label, callback) {
  await callback();
  passed += 1;
  console.log(`PASS ${label}`);
}

function source(relative) {
  return fs.readFileSync(path.join(ROOT, relative), "utf8");
}

function fakeDb() {
  const collections = new Map();
  const bucket = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  const snapshotFor = (ref) => {
    const row = bucket(ref.collectionName).get(ref.id);
    return { exists: row !== undefined, id: ref.id, ref, data: () => row ? { ...row } : undefined };
  };
  const collection = (name) => ({
    doc(id) {
      return { collectionName: name, id };
    },
    where(field, operator, value) {
      assert.equal(operator, "==");
      return {
        limit(max) {
          return {
            async get() {
              const docs = [];
              for (const [id, row] of bucket(name)) {
                if (row?.[field] !== value) continue;
                const ref = { collectionName: name, id };
                docs.push({ id, ref, data: () => ({ ...row }) });
                if (docs.length >= max) break;
              }
              return { empty: docs.length === 0, size: docs.length, docs };
            },
          };
        },
      };
    },
  });
  return {
    _collections: collections,
    collection,
    async runTransaction(callback) {
      const transaction = {
        get: async (ref) => snapshotFor(ref),
        create(ref, value) {
          const target = bucket(ref.collectionName);
          if (target.has(ref.id)) throw new Error("already-exists");
          target.set(ref.id, { ...value });
        },
        set(ref, value, options) {
          const target = bucket(ref.collectionName);
          const previous = target.get(ref.id) || {};
          target.set(ref.id, options?.merge ? { ...previous, ...value } : { ...value });
        },
      };
      return callback(transaction);
    },
    batch() {
      const deletes = [];
      return {
        delete(ref) { deletes.push(ref); },
        async commit() {
          deletes.forEach((ref) => bucket(ref.collectionName).delete(ref.id));
        },
      };
    },
  };
}

const fakeAdmin = {
  firestore: {
    FieldValue: {
      serverTimestamp: () => ({ serverTimestamp: true }),
    },
  },
};

function actor(uid, employeeId = "1306", overrides = {}) {
  return {
    uid,
    linkedAuthUid: uid,
    employeeId,
    employeeDocumentId: `doc-${employeeId}`,
    accessAllowed: true,
    ...overrides,
  };
}

function payload(identifier, platform = "android") {
  return {
    schemaVersion: 1,
    platform,
    applicationId: platform === "android" ? "com.aajalzahrani.staffreqsnew" : "com.aajalzahrani.dutysyncios",
    deviceIdentifier: identifier,
    appVersion: "1.18.0",
    buildNumber: "136",
  };
}

(async () => {
  const db = fakeDb();
  const first = await claimDeviceAccountBinding({ db, admin: fakeAdmin, actor: actor("uid-a"), payload: payload("abcdef1234567890") });
  check("first eligible account binds the physical device", () => assert.equal(first.status, "bound"));

  check("raw physical identifier is never persisted", () => {
    const row = db._collections.get(DEVICE_ACCOUNT_BINDINGS_COLLECTION).get(first.deviceKey);
    assert.equal(JSON.stringify(row).includes("abcdef1234567890"), false);
    assert.equal(row.ownerAuthUid, "uid-a");
  });

  await checkAsync("same account can verify the same device idempotently", async () => {
    const result = await claimDeviceAccountBinding({ db, admin: fakeAdmin, actor: actor("uid-a"), payload: payload("abcdef1234567890") });
    assert.equal(result.status, "verified");
    assert.equal(result.deviceKey, first.deviceKey);
  });

  await checkAsync("same account can bind a second physical device", async () => {
    const result = await claimDeviceAccountBinding({ db, admin: fakeAdmin, actor: actor("uid-a"), payload: payload("1111222233334444") });
    assert.equal(result.status, "bound");
    assert.notEqual(result.deviceKey, first.deviceKey);
  });

  await checkAsync("a second account is denied on an already bound device", async () => {
    await assert.rejects(
      claimDeviceAccountBinding({ db, admin: fakeAdmin, actor: actor("uid-b", "2407"), payload: payload("abcdef1234567890") }),
      (error) => error instanceof DeviceAccountBindingError && error.code === "device-account-conflict",
    );
  });

  await checkAsync("inactive accounts cannot reserve a device", async () => {
    const before = db._collections.get(DEVICE_ACCOUNT_BINDINGS_COLLECTION).size;
    await assert.rejects(
      claimDeviceAccountBinding({ db, admin: fakeAdmin, actor: actor("uid-c", "3000", { accessAllowed: false }), payload: payload("9999000011112222") }),
      (error) => error instanceof DeviceAccountBindingError && error.code === "employee-access-blocked",
    );
    assert.equal(db._collections.get(DEVICE_ACCOUNT_BINDINGS_COLLECTION).size, before);
  });

  await checkAsync("unexpected application identifiers are denied", async () => {
    await assert.rejects(
      claimDeviceAccountBinding({ db, admin: fakeAdmin, actor: actor("uid-c", "3000"), payload: { ...payload("9999000011112222"), applicationId: "example.invalid" } }),
      (error) => error instanceof DeviceAccountBindingError && error.code === "invalid-application-id",
    );
  });

  await checkAsync("explicit administrative release deletes only the selected account bindings", async () => {
    await claimDeviceAccountBinding({ db, admin: fakeAdmin, actor: actor("uid-b", "2407"), payload: payload("aaaabbbbccccdddd") });
    const released = await releaseDeviceAccountBindingsForAuthUid({ db, authUid: "uid-a" });
    assert.equal(released.released, 2);
    const rows = [...db._collections.get(DEVICE_ACCOUNT_BINDINGS_COLLECTION).values()];
    assert.equal(rows.length, 1);
    assert.equal(rows[0].ownerAuthUid, "uid-b");
  });

  const client = source("app/security/deviceAccountBinding.ts");
  check("client uses the SDK 54 native identifiers and bypasses web", () => {
    assert.ok(client.includes("Application.getAndroidId()"));
    assert.ok(client.includes("Application.getIosIdForVendorAsync()"));
    assert.ok(client.includes("if (!platform) return null"));
  });
  check("client routes device binding callable through guardedFunctions", () => {
    assert.ok(client.includes("from '../viewAs/guardedFunctions'"));
    assert.equal(client.includes("from 'firebase/functions'"), false);
  });

  const login = source("app/auth/useLoginController.ts");
  check("normal login verifies the device before establishing the app session", () => {
    const binding = login.indexOf("ensureCurrentDeviceAccountBinding({ force: true })");
    const session = login.indexOf("setSessionUser(user, 'verified')");
    assert.ok(binding >= 0 && session > binding);
  });

  const activation = source("app/ActivateAccountScreen.tsx");
  check("first-time activation verifies the device before establishing the app session", () => {
    const binding = activation.indexOf("ensureCurrentDeviceAccountBinding({ force: true })");
    const session = activation.indexOf("setSessionUser(sessionEmployee, 'verified')");
    assert.ok(binding >= 0 && session > binding);
  });

  const app = source("App.tsx");
  check("cached startup revalidation includes device verification", () => {
    const revalidateStart = app.indexOf("async function revalidateCachedUser");
    const binding = app.indexOf("ensureCurrentDeviceAccountBinding({ force: true })", revalidateStart);
    const revalidateEnd = app.indexOf("function ForceUpdateScreen", revalidateStart);
    assert.ok(binding > revalidateStart && binding < revalidateEnd);
    assert.ok(app.includes("isDeviceAccountBindingConflict(error)"));
  });

  const session = source("app/session/AppSessionContext.tsx");
  check("authenticated session refresh rechecks device ownership without releasing on logout", () => {
    assert.ok(session.includes("await ensureCurrentDeviceAccountBinding();"));
    assert.ok(session.includes("clearDeviceAccountBindingRuntimeCache();"));
    assert.equal(session.includes("releaseDeviceAccountBindingsForAuthUid"), false);
  });

  const index = source("functions/index.js");
  check("backend exports the binding callable and releases bindings only when the employee record is deleted", () => {
    assert.ok(index.includes("exports.claimCurrentDeviceAccountBinding = functions.https.onCall"));
    assert.ok(index.includes("releaseDeviceAccountBindingsForAuthUid"));
    assert.ok(index.includes("if (!after)"));
    assert.ok(index.includes("authUid: String(before.authUid || '').trim()"));
    assert.equal(index.includes("authUid: String(after?.authUid || before.authUid || '').trim()"), false);
  });


  const authority = source("functions/employeeAuthorityMutation.js");
  check("device release is an explicit Primary Owner action instead of a logout or disable side effect", () => {
    assert.ok(authority.includes('action === "release_device_bindings"'));
    assert.ok(authority.includes('Only the primary Owner can release registered devices.'));
    assert.ok(authority.includes('releaseDeviceAccountBindingsForAuthUid({ db, authUid })'));
  });

  const management = source("app/EmployeeManagementScreen.tsx");
  check("Employee Management exposes an explicit device release action only to the Primary Owner", () => {
    assert.ok(management.includes("Release Registered Devices"));
    assert.ok(management.includes("isPrimaryOwner && selected && selected.hasAuthUid"));
    assert.ok(management.includes("releaseEmployeeDeviceBindings(selected._docId)"));
  });

  const rules = source("firestore.rules");
  check("device binding registry is server-only and excluded from the signed-in catch-all", () => {
    assert.ok(rules.includes("match /deviceAccountBindings/{document=**}"));
    assert.match(rules, /match \/deviceAccountBindings\/\{document=\*\*\} \{\r?\n\s*allow read, write: if false;/);
    assert.doesNotMatch(rules, /match \/\{collectionId\}\//);
    assert.match(rules, /match \/\{document=\*\*\} \{\r?\n\s*allow read, write: if false;/);
    assert.equal(rules.replace(/\r\n/g, '\n'), execFileSync('git', ['show',
      '1bb6a31c032ff1059ffb10d485c4708a1ca31f67:firestore.rules']).toString('utf8'));
  });

  console.log(`DUTYSYNC DEVICE ACCOUNT BINDING SMOKE: ${passed} checks passed`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
