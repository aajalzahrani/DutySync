'use strict';

// Both scans must be ordered by document ID and run while the trusted seeder
// holds the operational edit fence. Only the isolated target is writable here.
async function reconcileSeedCollection({ source, target, writer, targetRef, digestRow }) {
  const sourceRows = source[Symbol.asyncIterator]();
  const targetRows = target[Symbol.asyncIterator]();
  let [left, right] = await Promise.all([sourceRows.next(), targetRows.next()]);
  const changes = { added: 0, updated: 0, removed: 0, unchanged: 0 };
  let count = 0;

  while (!left.done || !right.done) {
    // Firestore orders document IDs by UTF-8 bytes, unlike JavaScript's
    // UTF-16 relational operators for IDs containing supplementary characters.
    const comparison = left.done ? 1 : right.done ? -1 : Buffer.compare(
      Buffer.from(left.value.id), Buffer.from(right.value.id),
    );
    if (comparison > 0) {
      await writer.delete(targetRef(right.value.id), right.value.data());
      changes.removed++;
      right = await targetRows.next();
      continue;
    }

    const next = left.value;
    const expected = digestRow(next);
    count++;
    if (comparison < 0) {
      await writer.set(targetRef(next.id), next.data());
      changes.added++;
    } else {
      if (expected === digestRow(right.value)) {
        changes.unchanged++;
      } else {
        await writer.set(targetRef(next.id), next.data());
        changes.updated++;
      }
      right = await targetRows.next();
    }
    left = await sourceRows.next();
  }

  await writer.flush();
  return { count, changes };
}

module.exports = { reconcileSeedCollection };
