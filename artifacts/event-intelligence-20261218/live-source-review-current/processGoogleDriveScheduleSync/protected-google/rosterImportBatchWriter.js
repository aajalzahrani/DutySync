"use strict";

const DEFAULT_MAX_OPERATIONS = 150;
const DEFAULT_MAX_ESTIMATED_BYTES = 8 * 1024 * 1024;
const DEFAULT_INDEX_AMPLIFICATION_FACTOR = 4;
const DEFAULT_DELETE_ESTIMATED_BYTES = 256 * 1024;

function utf8Bytes(value) {
  return Buffer.byteLength(String(value ?? ""), "utf8");
}

function estimateValueBytes(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return 1;
  if (typeof value === "string") return utf8Bytes(value) + 1;
  if (typeof value === "number") return 8;
  if (typeof value === "boolean") return 1;
  if (typeof value === "bigint") return utf8Bytes(value.toString());
  if (Buffer.isBuffer(value)) return value.length;
  if (value instanceof Date) return 16;
  if (typeof value !== "object") return utf8Bytes(value);

  if (seen.has(value)) return 32;
  seen.add(value);

  const constructorName = String(value.constructor?.name || "");
  if (/FieldValue|Transform|Timestamp|GeoPoint|DocumentReference/i.test(constructorName)) {
    seen.delete(value);
    return 64;
  }

  if (Array.isArray(value)) {
    const bytes = value.reduce((total, item) => total + estimateValueBytes(item, seen) + 2, 8);
    seen.delete(value);
    return bytes;
  }

  const bytes = Object.entries(value).reduce(
    (total, [key, item]) => total + utf8Bytes(key) + estimateValueBytes(item, seen) + 4,
    16
  );
  seen.delete(value);
  return bytes;
}

function estimateSetOperationBytes(ref, data, indexAmplificationFactor = DEFAULT_INDEX_AMPLIFICATION_FACTOR) {
  const documentBytes = estimateValueBytes(data);
  const pathBytes = utf8Bytes(ref?.path || ref?.id || "");
  return Math.ceil((documentBytes + pathBytes + 256) * indexAmplificationFactor);
}

function estimateDeleteOperationBytes(ref, existingData, indexAmplificationFactor = DEFAULT_INDEX_AMPLIFICATION_FACTOR) {
  if (!existingData) return DEFAULT_DELETE_ESTIMATED_BYTES;
  return estimateSetOperationBytes(ref, existingData, indexAmplificationFactor);
}

function makeOversizedWriteError(ref, estimatedBytes, maxEstimatedBytes) {
  const error = new Error(
    `Roster import document ${String(ref?.path || ref?.id || "unknown")} is too large for a safe Firestore batch.`
  );
  error.code = "roster-import/write-too-large";
  error.safeMessage = "A generated schedule document exceeded the safe import size limit.";
  error.estimatedBytes = estimatedBytes;
  error.maxEstimatedBytes = maxEstimatedBytes;
  return error;
}

function createBoundedBatchWriter({
  db,
  maxOperations = DEFAULT_MAX_OPERATIONS,
  maxEstimatedBytes = DEFAULT_MAX_ESTIMATED_BYTES,
  indexAmplificationFactor = DEFAULT_INDEX_AMPLIFICATION_FACTOR,
  onCommit = null,
} = {}) {
  if (!db || typeof db.batch !== "function") throw new Error("Firestore db.batch() is required.");

  let batch = db.batch();
  let pendingOperations = 0;
  let pendingEstimatedBytes = 0;
  const stats = {
    batchesCommitted: 0,
    operationsCommitted: 0,
    estimatedBytesCommitted: 0,
    maxOperationsInBatch: 0,
    maxEstimatedBytesInBatch: 0,
  };

  async function flush() {
    if (!pendingOperations) return;
    const committedOperations = pendingOperations;
    const committedEstimatedBytes = pendingEstimatedBytes;
    try {
      await batch.commit();
    } catch (caught) {
      const error = caught instanceof Error ? caught : new Error(String(caught || "Firestore batch commit failed."));
      error.writeProgress = {
        ...stats,
        pendingOperations: committedOperations,
        pendingEstimatedBytes: committedEstimatedBytes,
      };
      throw error;
    }
    stats.batchesCommitted += 1;
    stats.operationsCommitted += committedOperations;
    stats.estimatedBytesCommitted += committedEstimatedBytes;
    stats.maxOperationsInBatch = Math.max(stats.maxOperationsInBatch, committedOperations);
    stats.maxEstimatedBytesInBatch = Math.max(stats.maxEstimatedBytesInBatch, committedEstimatedBytes);
    if (typeof onCommit === "function") {
      await onCommit({
        ...stats,
        committedOperations,
        committedEstimatedBytes,
      });
    }
    batch = db.batch();
    pendingOperations = 0;
    pendingEstimatedBytes = 0;
  }

  async function reserve(ref, estimatedBytes) {
    if (estimatedBytes > maxEstimatedBytes) {
      throw makeOversizedWriteError(ref, estimatedBytes, maxEstimatedBytes);
    }
    if (
      pendingOperations > 0 &&
      (pendingOperations + 1 > maxOperations || pendingEstimatedBytes + estimatedBytes > maxEstimatedBytes)
    ) {
      await flush();
    }
  }

  return {
    async set(ref, data, options) {
      const estimatedBytes = estimateSetOperationBytes(ref, data, indexAmplificationFactor);
      await reserve(ref, estimatedBytes);
      batch.set(ref, data, options);
      pendingOperations += 1;
      pendingEstimatedBytes += estimatedBytes;
    },
    // Reserve the entire pair BEFORE either mutation is staged, so a batch
    // boundary can never commit the roster without the matching attestation.
    async setPair(firstRef, firstData, firstOptions, secondRef, secondData, secondOptions) {
      const firstBytes = estimateSetOperationBytes(firstRef, firstData, indexAmplificationFactor);
      const secondBytes = estimateSetOperationBytes(secondRef, secondData, indexAmplificationFactor);
      if (maxOperations < 2 || firstBytes > maxEstimatedBytes || secondBytes > maxEstimatedBytes
          || firstBytes + secondBytes > maxEstimatedBytes) {
        throw makeOversizedWriteError(firstRef, firstBytes + secondBytes, maxEstimatedBytes);
      }
      if (pendingOperations > 0 && (pendingOperations + 2 > maxOperations
          || pendingEstimatedBytes + firstBytes + secondBytes > maxEstimatedBytes)) await flush();
      batch.set(firstRef, firstData, firstOptions);
      batch.set(secondRef, secondData, secondOptions);
      pendingOperations += 2;
      pendingEstimatedBytes += firstBytes + secondBytes;
    },
    async delete(ref, existingData = null) {
      const estimatedBytes = estimateDeleteOperationBytes(ref, existingData, indexAmplificationFactor);
      await reserve(ref, estimatedBytes);
      batch.delete(ref);
      pendingOperations += 1;
      pendingEstimatedBytes += estimatedBytes;
    },
    flush,
    getStats() {
      return {
        ...stats,
        pendingOperations,
        pendingEstimatedBytes,
        maxOperations,
        maxEstimatedBytes,
        indexAmplificationFactor,
      };
    },
  };
}

module.exports = {
  DEFAULT_INDEX_AMPLIFICATION_FACTOR,
  DEFAULT_MAX_ESTIMATED_BYTES,
  DEFAULT_MAX_OPERATIONS,
  createBoundedBatchWriter,
  estimateDeleteOperationBytes,
  estimateSetOperationBytes,
  estimateValueBytes,
};
