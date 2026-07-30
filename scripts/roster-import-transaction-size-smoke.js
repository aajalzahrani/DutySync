"use strict";

const assert = require("assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const rosterSync = require(path.join(ROOT, "functions", "rosterSync"));
const {
  DEFAULT_MAX_ESTIMATED_BYTES,
  DEFAULT_MAX_OPERATIONS,
  createBoundedBatchWriter,
} = require(path.join(ROOT, "functions", "rosterImportBatchWriter"));
const {
  acquireOneDriveImportLease,
  releaseOneDriveImportLease,
} = require(path.join(ROOT, "functions", "rosterImportLease"));

const checks = [];

async function check(name, run) {
  await run();
  checks.push(name);
  console.log(`PASS ${name}`);
}

function clone(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(clone);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]));
  }
  return value;
}

function mergeData(previous, next) {
  return { ...(previous || {}), ...(next || {}) };
}

function createMemoryFirestore(initialEntries = []) {
  const store = new Map(initialEntries.map(([key, value]) => [key, clone(value)]));
  const commits = [];
  const transactions = [];
  let commitAttempts = 0;
  let failCommitAttempt = 0;
  let failCode = 3;
  let transactionChain = Promise.resolve();

  function makeRef(collectionName, id) {
    const ref = {
      collectionName,
      id,
      path: `${collectionName}/${id}`,
      async get() {
        return makeSnapshot(ref);
      },
      async set(data, options) {
        applySet(ref, data, options);
      },
    };
    return ref;
  }

  function makeSnapshot(ref) {
    const exists = store.has(ref.path);
    return {
      id: ref.id,
      ref,
      exists,
      data: () => clone(store.get(ref.path)),
    };
  }

  function applySet(ref, data, options) {
    const next = clone(data);
    store.set(ref.path, options?.merge ? mergeData(store.get(ref.path), next) : next);
  }

  function applyOperations(operations) {
    operations.forEach((operation) => {
      if (operation.type === "set") applySet(operation.ref, operation.data, operation.options);
      if (operation.type === "delete") store.delete(operation.ref.path);
    });
  }

  function querySnapshots(collectionName, filters) {
    const prefix = `${collectionName}/`;
    return Array.from(store.entries())
      .filter(([key]) => key.startsWith(prefix) && !key.slice(prefix.length).includes("/"))
      .map(([key]) => {
        const id = key.slice(prefix.length);
        return makeSnapshot(makeRef(collectionName, id));
      })
      .filter((snapshot) => filters.every(({ field, operator, value }) => {
        const data = snapshot.data() || {};
        const actual = field === "__name__" ? snapshot.id : data[field];
        if (operator === "in") return Array.isArray(value) && value.includes(actual);
        if (operator === "==") return actual === value;
        throw new Error(`Unsupported fake query operator: ${operator}`);
      }));
  }

  const db = {
    collection(collectionName) {
      function makeQuery(filters = [], limitCount = Infinity) {
        return {
          where(field, operator, value) {
            return makeQuery([...filters, { field, operator, value }], limitCount);
          },
          limit(value) {
            return makeQuery(filters, value);
          },
          async get() {
            const docs = querySnapshots(collectionName, filters).slice(0, limitCount);
            return { docs, empty: docs.length === 0 };
          },
          doc(id) {
            return makeRef(collectionName, id);
          },
        };
      }
      return makeQuery();
    },
    batch() {
      const operations = [];
      return {
        set(ref, data, options) {
          operations.push({ type: "set", ref, data: clone(data), options });
        },
        delete(ref) {
          operations.push({ type: "delete", ref });
        },
        async commit() {
          commitAttempts += 1;
          if (failCommitAttempt && commitAttempts === failCommitAttempt) {
            const error = new Error("Injected Firestore commit failure.");
            error.code = failCode;
            throw error;
          }
          applyOperations(operations);
          commits.push(operations.map((operation) => ({
            type: operation.type,
            path: operation.ref.path,
            data: clone(operation.data),
          })));
        },
      };
    },
    runTransaction(run) {
      const execute = async () => {
        const operations = [];
        const transaction = {
          async get(ref) {
            return makeSnapshot(ref);
          },
          set(ref, data, options) {
            operations.push({ type: "set", ref, data: clone(data), options });
          },
          delete(ref) {
            operations.push({ type: "delete", ref });
          },
        };
        const result = await run(transaction);
        applyOperations(operations);
        transactions.push(operations.map((operation) => ({
          type: operation.type,
          path: operation.ref.path,
          data: clone(operation.data),
        })));
        return result;
      };
      const pending = transactionChain.then(execute, execute);
      transactionChain = pending.catch(() => {});
      return pending;
    },
  };

  return {
    db,
    store,
    commits,
    transactions,
    setFailure(attempt, code = 3) {
      failCommitAttempt = attempt;
      failCode = code;
    },
    clearFailure() {
      failCommitAttempt = 0;
    },
    getCommitAttempts() {
      return commitAttempts;
    },
  };
}

const admin = {
  firestore: {
    FieldPath: { documentId: () => "__name__" },
    FieldValue: { serverTimestamp: () => "__SERVER_TIMESTAMP__" },
    Timestamp: {
      fromMillis(value) {
        return { millis: value, toDate: () => new Date(value) };
      },
    },
  },
};

function workbookPath(fileName) {
  const candidates = [
    process.env.DUTYSYNC_ROSTER_AUDIT_DIR
      ? path.join(process.env.DUTYSYNC_ROSTER_AUDIT_DIR, fileName)
      : "",
    path.join(ROOT, "audit-input-period5", fileName),
    path.join(
      os.homedir(),
      "OneDrive - King Fahad Medical City",
      "New folder",
      "RCA Schedules",
      fileName
    ),
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  assert.ok(found, `Controlled workbook fixture is required: ${fileName}`);
  return found;
}

function workbookBase64(fileName) {
  return fs.readFileSync(workbookPath(fileName)).toString("base64");
}

async function importWorkbook(fake, fileName, rosterType, importId, progress = []) {
  const originalLog = console.log;
  if (rosterType === "ambulatory") console.log = () => {};
  try {
    return await rosterSync.importScheduleFromBase64(
      { admin, db: fake.db },
      {
        fileName,
        fileContentBase64: workbookBase64(fileName),
        rosterTypeHint: rosterType,
        source: "controlled-test",
        importId,
        onProgress: async (item) => progress.push(item),
      }
    );
  } finally {
    console.log = originalLog;
  }
}

async function main() {
  await check("bounded writer splits more than 500 mutations", async () => {
    const fake = createMemoryFirestore();
    const writer = createBoundedBatchWriter({ db: fake.db });
    for (let index = 0; index < 620; index += 1) {
      await writer.set(fake.db.collection("test").doc(String(index)), { employeeId: `00${index}` });
    }
    await writer.flush();
    assert.equal(fake.commits.length, 5);
    assert.ok(fake.commits.every((batch) => batch.length <= DEFAULT_MAX_OPERATIONS));
  });

  await check("byte ceiling splits a payload larger than one Firestore request", async () => {
    const fake = createMemoryFirestore();
    const writer = createBoundedBatchWriter({ db: fake.db });
    const largeText = "x".repeat(400 * 1024);
    for (let index = 0; index < 40; index += 1) {
      await writer.set(fake.db.collection("large").doc(String(index)), { largeText });
    }
    await writer.flush();
    const stats = writer.getStats();
    assert.ok(stats.batchesCommitted > 1);
    assert.ok(stats.maxEstimatedBytesInBatch <= DEFAULT_MAX_ESTIMATED_BYTES);
  });

  await check("INVALID_ARGUMENT is not retried by the bounded writer", async () => {
    const fake = createMemoryFirestore();
    fake.setFailure(1, 3);
    const writer = createBoundedBatchWriter({ db: fake.db });
    await writer.set(fake.db.collection("test").doc("one"), { value: 1 });
    await assert.rejects(writer.flush(), (error) => error.code === 3);
    assert.equal(fake.getCommitAttempts(), 1);
  });

  await check("employee identifiers remain strings and leading zeros are preserved", async () => {
    const parsed = rosterSync.__debug.parseEmployeeCell("Example Employee (001306)");
    assert.equal(parsed.employeeId, "001306");
    assert.equal(parsed.employeeIdNormalized, "1306");
    const fake = createMemoryFirestore();
    const writer = createBoundedBatchWriter({ db: fake.db });
    await writer.set(fake.db.collection("identity").doc("001306"), {
      employeeId: "001306",
      employeeIdNormalized: "1306",
    });
    await writer.flush();
    assert.equal(fake.store.get("identity/001306").employeeId, "001306");
  });

  await check("the real Ambulatory workbook remains a bounded small import", async () => {
    const fake = createMemoryFirestore();
    const result = await importWorkbook(
      fake,
      "Period 5-June 28th to August 8th (Ambulatory-ED-Tech).xlsx",
      "ambulatory",
      "ambulatory_fixture_generation"
    );
    assert.ok(result.rowsCount > 0);
    assert.ok(result.writeMetrics.schedules.maxOperationsInBatch <= DEFAULT_MAX_OPERATIONS);
    assert.ok(result.writeMetrics.schedules.maxEstimatedBytesInBatch <= DEFAULT_MAX_ESTIMATED_BYTES);
  });

  await check("the actual CC-scale workbook cannot enter one oversized batch", async () => {
    const fake = createMemoryFirestore();
    const progress = [];
    const result = await importWorkbook(
      fake,
      "Period 5-June 28th to August 8th (CC).xlsx",
      "cc",
      "cc_fixture_generation",
      progress
    );
    assert.ok(result.rowsCount > 5000);
    assert.ok(result.employeeResult.total > 100);
    assert.ok(result.writeMetrics.schedules.batchesCommitted > 1);
    for (const metrics of Object.values(result.writeMetrics).filter(Boolean)) {
      assert.ok(metrics.maxOperationsInBatch <= DEFAULT_MAX_OPERATIONS);
      assert.ok(metrics.maxEstimatedBytesInBatch <= DEFAULT_MAX_ESTIMATED_BYTES);
    }
    assert.deepEqual(
      progress.filter((item) => ["parsing", "validating", "activating", "completed"].includes(item.currentPhase))
        .map((item) => item.currentPhase),
      ["parsing", "validating", "activating", "completed"]
    );
    const active = fake.store.get("rosterUploads/cc");
    assert.equal(active.latestUploadKey, result.uploadKey);
    assert.equal(active.importId, "cc_fixture_generation");
    for (const [key, data] of fake.store.entries()) {
      if (/^(rosterDailyCoverage|swapAvailabilityIndex)\//.test(key)) {
        assert.equal(data.importId, "cc_fixture_generation");
      }
    }
    console.log("CC controlled metrics", JSON.stringify({
      sourceRows: result.rowsCount,
      employeeDocuments: result.employeeResult.total,
      coverageDocuments: result.coverageResult.total,
      swapDocuments: result.swapIndexResult.total,
      scheduleBatches: result.writeMetrics.schedules.batchesCommitted,
      scheduleMaxOperations: result.writeMetrics.schedules.maxOperationsInBatch,
      scheduleMaxEstimatedBytes: result.writeMetrics.schedules.maxEstimatedBytesInBatch,
      coverageBatches: result.writeMetrics.coverage.batchesCommitted,
      coverageMaxOperations: result.writeMetrics.coverage.maxOperationsInBatch,
      coverageMaxEstimatedBytes: result.writeMetrics.coverage.maxEstimatedBytesInBatch,
      swapBatches: result.writeMetrics.swapIndexes.batchesCommitted,
      swapMaxOperations: result.writeMetrics.swapIndexes.maxOperationsInBatch,
      swapMaxEstimatedBytes: result.writeMetrics.swapIndexes.maxEstimatedBytesInBatch,
      maxOperationsInBatch: Math.max(
        result.writeMetrics.schedules.maxOperationsInBatch,
        result.writeMetrics.coverage.maxOperationsInBatch,
        result.writeMetrics.swapIndexes.maxOperationsInBatch
      ),
      maxEstimatedBytesInBatch: Math.max(
        result.writeMetrics.schedules.maxEstimatedBytesInBatch,
        result.writeMetrics.coverage.maxEstimatedBytesInBatch,
        result.writeMetrics.swapIndexes.maxEstimatedBytesInBatch
      ),
    }));
  });

  await check("mostly unchanged CC data skips schedule and dependent rewrites", async () => {
    const fake = createMemoryFirestore();
    await importWorkbook(fake, "Period 5-June 28th to August 8th (CC).xlsx", "cc", "cc_stable_generation");
    const commitsBefore = fake.commits.length;
    const result = await importWorkbook(fake, "Period 5-June 28th to August 8th (CC).xlsx", "cc", "cc_stable_generation");
    assert.equal(result.employeeResult.written, 0);
    assert.equal(result.coverageResult.written, 0);
    assert.equal(result.swapIndexResult.written, 0);
    assert.equal(fake.commits.length, commitsBefore);
  });

  await check("a changed generation still writes only documents whose hashes changed", async () => {
    const fake = createMemoryFirestore();
    await importWorkbook(fake, "Period 5-June 28th to August 8th (CC).xlsx", "cc", "cc_diff_base");
    const targetKey = Array.from(fake.store.keys()).find((key) => key.startsWith("employeeRosters/cc_"));
    assert.ok(targetKey);
    fake.store.get(targetKey).rosterHash = "changed-for-diff-test";
    const result = await importWorkbook(
      fake,
      "Period 5-June 28th to August 8th (CC).xlsx",
      "cc",
      "cc_diff_next"
    );
    assert.equal(result.employeeResult.written, 1);
    assert.equal(result.employeeResult.skipped, result.employeeResult.total - 1);
    assert.equal(result.coverageResult.written, 0);
    assert.equal(result.swapIndexResult.written, 0);
    assert.equal(fake.store.get(targetKey).importId, "cc_diff_next");
  });

  await check("many stale schedules are deleted in bounded chunks after dependent writes", async () => {
    const fake = createMemoryFirestore();
    await importWorkbook(fake, "Period 5-June 28th to August 8th (CC).xlsx", "cc", "cc_stale_generation");
    for (let index = 0; index < 350; index += 1) {
      fake.store.set(`employeeRosters/stale_${index}`, {
        rosterType: "cc",
        period: 5,
        year: 2026,
        employeeId: `S${index}`,
        employeeIdNormalized: `S${index}`,
        shifts: {},
      });
    }
    const result = await importWorkbook(fake, "Period 5-June 28th to August 8th (CC).xlsx", "cc", "cc_stale_generation");
    assert.equal(result.employeeResult.deleted, 350);
    assert.ok(result.writeMetrics.staleSchedules.batchesCommitted >= 3);
    assert.ok(result.writeMetrics.staleSchedules.maxOperationsInBatch <= DEFAULT_MAX_OPERATIONS);
    const firstDeleteBatch = fake.commits.findIndex((batch) => batch.some((operation) => operation.type === "delete"));
    const lastDependentBatch = fake.commits.reduce(
      (latest, batch, index) => batch.some((operation) =>
        operation.path.startsWith("rosterDailyCoverage/") ||
        operation.path.startsWith("swapAvailabilityIndex/")
      ) ? index : latest,
      -1
    );
    assert.ok(firstDeleteBatch > lastDependentBatch);
  });

  await check("failure halfway preserves the prior active pointer and retry resumes safely", async () => {
    const fake = createMemoryFirestore([
      ["rosterUploads/cc", { latestUploadKey: "cc_2026_p4", importId: "previous_generation" }],
      ["employeeRosters/cc_previous_2026_p4", { rosterType: "cc", period: 4, year: 2026 }],
    ]);
    fake.setFailure(2, 14);
    await assert.rejects(
      importWorkbook(fake, "Period 5-June 28th to August 8th (CC).xlsx", "cc", "cc_retry_generation")
    );
    assert.equal(fake.store.get("rosterUploads/cc").latestUploadKey, "cc_2026_p4");
    assert.ok(fake.store.has("employeeRosters/cc_previous_2026_p4"));

    fake.clearFailure();
    const result = await importWorkbook(
      fake,
      "Period 5-June 28th to August 8th (CC).xlsx",
      "cc",
      "cc_retry_generation"
    );
    assert.equal(fake.store.get("rosterUploads/cc").latestUploadKey, result.uploadKey);
    const ccRosterKeys = Array.from(fake.store.keys()).filter((key) => key.startsWith("employeeRosters/cc_"));
    assert.equal(ccRosterKeys.length, new Set(ccRosterKeys).size);
  });

  await check("two concurrent imports cannot hold the same active lease", async () => {
    const fake = createMemoryFirestore();
    const settingsRef = fake.db.collection("settings").doc("oneDriveScheduleSync");
    const input = { db: fake.db, admin, settingsRef, fileName: "CC.xlsx", rosterType: "cc", eventId: "event" };
    const [first, second] = await Promise.all([
      acquireOneDriveImportLease({ ...input, jobId: "job-a", nowMs: 1000 }),
      acquireOneDriveImportLease({ ...input, jobId: "job-b", nowMs: 1000 }),
    ]);
    assert.equal(Number(first.acquired) + Number(second.acquired), 1);
    const owner = first.acquired ? "job-a" : "job-b";
    const other = first.acquired ? "job-b" : "job-a";
    await releaseOneDriveImportLease({ db: fake.db, admin, settingsRef, jobId: other });
    assert.equal(fake.store.get(settingsRef.path).importLockJobId, owner);
    await releaseOneDriveImportLease({ db: fake.db, admin, settingsRef, jobId: owner });
    assert.equal(fake.store.get(settingsRef.path).importLockJobId, "");
  });

  await check("production source uses bounded batches and a metadata-only activation transaction", async () => {
    const rosterSource = fs.readFileSync(path.join(ROOT, "functions", "rosterSync.js"), "utf8");
    const indexSource = fs.readFileSync(path.join(ROOT, "functions", "index.js"), "utf8");
    assert.match(rosterSource, /createBoundedBatchWriter/);
    assert.doesNotMatch(rosterSource, /commitWhenFull/);
    assert.match(rosterSource, /const uploadRef = db\.collection\("rosterUploads"\)/);
    assert.match(rosterSource, /db\.runTransaction\(async \(transaction\) => \{[\s\S]*transaction\.set\(uploadRef/s);
    assert.match(indexSource, /isDeadlineExceededError\(error\)/);
    assert.doesNotMatch(indexSource, /isInvalidArgumentError\(error\)/);
  });

  console.log(`Roster import transaction-size smoke: ${checks.length} checks passed.`);
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exit(1);
});
